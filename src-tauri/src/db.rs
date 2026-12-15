//! Supabase é o único armazenamento ativo. Este cache existe somente em RAM.
use reqwest::blocking::{Client, RequestBuilder, Response};
use serde_json::{json, Value};
use std::{collections::HashMap, path::{Path, PathBuf}, sync::Mutex, time::{Duration, Instant}};

pub const TABLES: &[&str] = &["boards", "elements", "tasks", "tags", "events", "reminders", "sounds", "settings"];
pub const MAX_ASSET: usize = 50 * 1024 * 1024;
#[derive(Clone)]
struct Session { url: String, key: String, token: String, user: String }
/// Modo "usar apenas localmente": SQLite no computador (o mesmo nandplanner.db da versão antiga) e arquivos em assets/.
struct Local { conn: rusqlite::Connection, assets: PathBuf }
#[derive(Default)]
struct Backend {
    session: Option<Session>,
    local: Option<Local>,
    cache: HashMap<String, (Instant, Vec<Value>)>,
    #[cfg(test)]
    memory: bool,
}
pub struct Db { client: Client, backend: Mutex<Backend> }

fn check_table(table: &str) -> Result<(), String> {
    if TABLES.contains(&table) { Ok(()) } else { Err("coleção desconhecida".into()) }
}
pub fn check_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 240 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') || name.contains("..") {
        Err("nome de arquivo inválido".into())
    } else { Ok(()) }
}
fn response(request: RequestBuilder) -> Result<Response, String> {
    let res = request.send().map_err(|_| "Não foi possível acessar o Supabase. Verifique a conexão.".to_string())?;
    if res.status().is_success() { return Ok(res); }
    let status = res.status();
    if status.as_u16() == 401 { return Err("Sessão expirada. Entre novamente na sua conta.".into()); }
    let message = res.json::<Value>().ok().and_then(|v| v.get("message").or_else(|| v.get("error")).and_then(Value::as_str).map(str::to_string));
    Err(format!("Supabase ({status}): {}", message.unwrap_or_else(|| "não foi possível concluir a operação".into())))
}
fn request(client: &Client, s: &Session, method: reqwest::Method, route: &str) -> RequestBuilder {
    client.request(method, format!("{}{}", s.url, route)).header("apikey", &s.key).bearer_auth(&s.token)
}
fn session(b: &Backend) -> Result<&Session, String> {
    b.session.as_ref().ok_or_else(|| "Entre na sua conta para acessar os dados.".into())
}
fn records(s: &Session, table: &str, rows: &[Value]) -> Result<Vec<Value>, String> {
    rows.iter().map(|row| {
        let id = row.get("id").and_then(Value::as_str).filter(|id| !id.is_empty() && id.len() <= 200).ok_or("objeto sem id válido")?;
        Ok(json!({"user_id": s.user, "collection": table, "id": id, "parent": if table == "elements" { row.get("boardId") } else { None }, "data": row}))
    }).collect()
}
impl Db {
    pub fn new() -> Result<Self, String> {
        let client = Client::builder().connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(45)).build().map_err(|e| e.to_string())?;
        Ok(Self { client, backend: Mutex::new(Backend::default()) })
    }
    #[cfg(test)]
    pub fn memory() -> Self {
        let db = Self::new().unwrap(); db.backend.lock().unwrap().memory = true; db
    }
    pub fn configure(&self, url: String, key: String, token: Option<String>) -> Result<Option<String>, String> {
        let mut b = self.backend.lock().unwrap();
        b.local = None;
        let Some(token) = token else { b.session = None; b.cache.clear(); return Ok(None); };
        let parsed = reqwest::Url::parse(&url).map_err(|_| "URL do Supabase inválida")?;
        if parsed.scheme() != "https" || !parsed.host_str().is_some_and(|h| h.ends_with(".supabase.co")) || parsed.path() != "/" || !parsed.username().is_empty() || parsed.password().is_some() || parsed.query().is_some() || parsed.fragment().is_some() {
            return Err("Use a URL HTTPS do seu projeto Supabase.".into());
        }
        if !key.starts_with("sb_publishable_") { return Err("Use somente a chave publicável do projeto.".into()); }
        let mut s = Session { url: url.trim_end_matches('/').into(), key, token, user: String::new() };
        let user: Value = response(request(&self.client, &s, reqwest::Method::GET, "/auth/v1/user"))?.json().map_err(|_| "Resposta de autenticação inválida")?;
        s.user = user.get("id").and_then(Value::as_str).ok_or("Conta não identificada")?.to_string();
        uuid::Uuid::parse_str(&s.user).map_err(|_| "Conta inválida")?;
        if b.session.as_ref().map(|old| (&old.url, &old.user)) != Some((&s.url, &s.user)) { b.cache.clear(); }
        let id = s.user.clone(); b.session = Some(s); Ok(Some(id))
    }
    /// Liga o modo local: sem conta e sem internet. Usa o banco do computador (cria se não existir).
    pub fn configure_local(&self, root: &Path) -> Result<(), String> {
        std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
        let conn = rusqlite::Connection::open(root.join("nandplanner.db")).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;").map_err(|e| e.to_string())?;
        for t in TABLES {
            conn.execute_batch(&format!(
                "CREATE TABLE IF NOT EXISTS {t} (id TEXT PRIMARY KEY, parent TEXT, data TEXT NOT NULL, updated INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS {t}_parent ON {t}(parent);"
            )).map_err(|e| e.to_string())?;
        }
        let assets = root.join("assets");
        std::fs::create_dir_all(&assets).map_err(|e| e.to_string())?;
        let mut b = self.backend.lock().unwrap();
        b.session = None; b.cache.clear(); b.local = Some(Local { conn, assets });
        Ok(())
    }
    pub fn is_local(&self) -> bool { self.backend.lock().unwrap().local.is_some() }
    pub fn user(&self) -> Result<String, String> {
        let b = self.backend.lock().unwrap();
        if b.local.is_some() { return Ok("local".into()); }
        Ok(session(&b)?.user.clone())
    }
    pub fn clear_cache(&self) { self.backend.lock().unwrap().cache.clear(); }
    pub fn list(&self, table: &str, parent: Option<&str>) -> Result<Vec<Value>, String> { self.read(table, parent, false) }
    pub fn list_fresh(&self, table: &str, parent: Option<&str>) -> Result<Vec<Value>, String> { self.read(table, parent, true) }
    fn read(&self, table: &str, parent: Option<&str>, fresh: bool) -> Result<Vec<Value>, String> {
        check_table(table)?;
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local { return local_list(&l.conn, table, parent); }
        let cache_key = format!("{table}:{}", parent.unwrap_or(""));
        if let Some((at, rows)) = b.cache.get(&cache_key) {
            #[cfg(test)]
            if b.memory { return Ok(rows.clone()); }
            if !fresh && at.elapsed() < Duration::from_secs(15) { return Ok(rows.clone()); }
        }
        #[cfg(test)]
        if b.memory { return Ok(Vec::new()); }
        let s = session(&b)?;
        let mut out = Vec::new();
        loop {
            let offset = out.len();
            let mut req = request(&self.client, s, reqwest::Method::GET, "/rest/v1/np_records")
                .query(&[("select", "data"), ("user_id", &format!("eq.{}", s.user)), ("collection", &format!("eq.{table}")), ("order", "id.asc"), ("offset", &offset.to_string()), ("limit", "500")]);
            if let Some(p) = parent { req = req.query(&[("parent", format!("eq.{p}"))]); }
            let rows: Vec<Value> = response(req)?.json().map_err(|_| "Dados inválidos recebidos do Supabase")?;
            let count = rows.len(); out.extend(rows.into_iter().map(|r| r["data"].clone()));
            if count < 500 { break; }
        }
        b.cache.insert(cache_key, (Instant::now(), out.clone())); Ok(out)
    }
    pub fn get(&self, table: &str, id: &str) -> Result<Option<Value>, String> {
        check_table(table)?;
        if let Some(l) = &self.backend.lock().unwrap().local { return local_get(&l.conn, table, id); }
        Ok(self.list(table, None)?.into_iter().find(|v| v.get("id").and_then(Value::as_str) == Some(id)))
    }
    pub fn claim_reminder(&self, expected: &Value, fired_at: &str, snooze: bool) -> Result<bool, String> {
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local {
            // mesma regra da função do Supabase: só registra se o lembrete não mudou desde a leitura
            let id = expected.get("id").and_then(Value::as_str).ok_or("lembrete sem id")?;
            let Some(mut cur) = local_get(&l.conn, "reminders", id)? else { return Ok(false) };
            if &cur != expected { return Ok(false); }
            if let Some(o) = cur.as_object_mut() {
                if snooze { o.insert("snoozedUntil".into(), Value::Null); } else { o.insert("lastFired".into(), Value::String(fired_at.into())); }
            }
            local_put(&l.conn, "reminders", &[cur])?;
            return Ok(true);
        }
        let s = session(&b)?;
        let claimed = response(request(&self.client, s, reqwest::Method::POST, "/rest/v1/rpc/np_claim_reminder")
            .json(&json!({"reminder_id":expected["id"], "expected":expected, "fired_at":fired_at, "snooze":snooze})))?
            .json::<bool>().map_err(|_| "Resposta de alarme inválida")?;
        b.cache.remove("reminders:"); Ok(claimed)
    }
    pub fn snooze_reminder(&self, id: &str, until: &str) -> Result<(), String> {
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local {
            if let Some(mut cur) = local_get(&l.conn, "reminders", id)? {
                if let Some(o) = cur.as_object_mut() { o.insert("snoozedUntil".into(), Value::String(until.into())); }
                local_put(&l.conn, "reminders", &[cur])?;
            }
            return Ok(());
        }
        let s = session(&b)?;
        response(request(&self.client, s, reqwest::Method::POST, "/rest/v1/rpc/np_snooze_reminder")
            .json(&json!({"reminder_id":id, "until_at":until})))?;
        b.cache.remove("reminders:"); Ok(())
    }
    pub fn put(&self, table: &str, rows: &[Value]) -> Result<(), String> {
        check_table(table)?;
        if rows.is_empty() { return Ok(()); }
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local { return local_put(&l.conn, table, rows); }
        #[cfg(test)]
        if b.memory {
            let (_, saved) = b.cache.entry(format!("{table}:")).or_insert((Instant::now(), Vec::new()));
            for row in rows { saved.retain(|r| r["id"] != row["id"]); saved.push(row.clone()); }
            return Ok(());
        }
        let s = session(&b)?;
        let values = records(s, table, rows)?;
        response(request(&self.client, s, reqwest::Method::POST, "/rest/v1/np_records")
            .query(&[("on_conflict", "user_id,collection,id")]).header("Prefer", "resolution=merge-duplicates,return=minimal").json(&values))?;
        b.cache.retain(|key, _| !key.starts_with(&format!("{table}:"))); Ok(())
    }
    pub fn delete(&self, table: &str, ids: &[String]) -> Result<(), String> {
        check_table(table)?;
        if ids.is_empty() { return Ok(()); }
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local {
            let tx = l.conn.unchecked_transaction().map_err(|e| e.to_string())?;
            for id in ids {
                tx.execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id]).map_err(|e| e.to_string())?;
                // como o gatilho do Supabase: apagar um quadro apaga os elementos dele
                if table == "boards" { tx.execute("DELETE FROM elements WHERE parent = ?1", [id]).map_err(|e| e.to_string())?; }
            }
            return tx.commit().map_err(|e| e.to_string());
        }
        let s = session(&b)?;
        for chunk in ids.chunks(100) {
            let filter = format!("in.({})", chunk.iter().map(|id| serde_json::to_string(id).unwrap()).collect::<Vec<_>>().join(","));
            response(request(&self.client, s, reqwest::Method::DELETE, "/rest/v1/np_records")
                .query(&[("user_id", format!("eq.{}", s.user)), ("collection", format!("eq.{table}")), ("id", filter)]))?;
        }
        b.cache.clear(); Ok(())
    }
    pub fn delete_by_parent(&self, table: &str, parent: &str) -> Result<(), String> {
        check_table(table)?;
        let mut b = self.backend.lock().unwrap();
        if let Some(l) = &b.local {
            l.conn.execute(&format!("DELETE FROM {table} WHERE parent = ?1"), [parent]).map_err(|e| e.to_string())?;
            return Ok(());
        }
        let s = session(&b)?;
        response(request(&self.client, s, reqwest::Method::DELETE, "/rest/v1/np_records")
            .query(&[("user_id", format!("eq.{}", s.user)), ("collection", format!("eq.{table}")), ("parent", format!("eq.{parent}"))]))?;
        b.cache.clear(); Ok(())
    }
    pub fn cache_dir(&self, root: &Path) -> Result<PathBuf, String> {
        if let Some(l) = &self.backend.lock().unwrap().local { return Ok(l.assets.clone()); }
        let path = root.join("cloud-cache").join(self.user()?);
        std::fs::create_dir_all(&path).map_err(|e| e.to_string())?; Ok(path)
    }
    pub fn upload(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        check_name(name)?;
        if bytes.len() > MAX_ASSET { return Err("Arquivo maior que 50 MB".into()); }
        let b = self.backend.lock().unwrap();
        if let Some(l) = &b.local {
            let path = l.assets.join(name);
            let tmp = path.with_extension("saving");
            std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
            return std::fs::rename(tmp, path).map_err(|e| e.to_string());
        }
        let s = session(&b)?;
        response(request(&self.client, s, reqwest::Method::POST, &format!("/storage/v1/object/np-assets/{}/{name}", s.user))
            .header("Content-Type", "application/octet-stream").header("x-upsert", "true").body(bytes.to_vec()))?; Ok(())
    }
    /// Caminho do arquivo no cache local, sem baixar (pode ainda não existir).
    pub fn cached_path(&self, root: &Path, name: &str) -> Result<PathBuf, String> {
        check_name(name)?;
        Ok(self.cache_dir(root)?.join(name))
    }
    pub fn asset(&self, root: &Path, name: &str) -> Result<PathBuf, String> {
        check_name(name)?;
        let path = self.cache_dir(root)?.join(name);
        if path.is_file() { return Ok(path); }
        if self.is_local() { return Err(format!("Arquivo ausente: {name}")); }
        // arquivo da versão local antiga (mesmo nome = mesmo conteúdo, foi ele que a importação enviou): copia sem rede
        let legacy = root.join("assets").join(name);
        if legacy.is_file() {
            let tmp = path.with_extension("copy");
            if std::fs::copy(&legacy, &tmp).is_ok() && std::fs::rename(&tmp, &path).is_ok() { return Ok(path); }
            let _ = std::fs::remove_file(&tmp);
        }
        // a trava do banco não fica presa durante o download (senão salvar/listar esperam cada imagem baixar)
        let s = session(&self.backend.lock().unwrap())?.clone();
        let bytes = response(request(&self.client, &s, reqwest::Method::GET, &format!("/storage/v1/object/authenticated/np-assets/{}/{name}", s.user)))?
            .bytes().map_err(|_| "Falha ao baixar arquivo")?;
        if bytes.len() > MAX_ASSET { return Err("Arquivo maior que 50 MB".into()); }
        let tmp = path.with_extension("download");
        std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        std::fs::rename(tmp, &path).map_err(|e| e.to_string())?; Ok(path)
    }
    pub fn delete_asset(&self, root: &Path, name: &str) -> Result<(), String> {
        check_name(name)?;
        if let Some(l) = &self.backend.lock().unwrap().local {
            let _ = std::fs::remove_file(l.assets.join(name));
            return Ok(());
        }
        let b = self.backend.lock().unwrap(); let s = session(&b)?;
        response(request(&self.client, s, reqwest::Method::DELETE, "/storage/v1/object/np-assets")
            .json(&json!({"prefixes": [format!("{}/{name}", s.user)]})))?;
        let _ = std::fs::remove_file(root.join("cloud-cache").join(&s.user).join(name)); Ok(())
    }
    /// Arquivos citados pelos registros que ainda não estão no cache local.
    pub fn missing_assets(&self, root: &Path, rows: &[Value]) -> Vec<String> {
        let mut names = Vec::new(); for row in rows { asset_names(row, &mut names); }
        names.sort(); names.dedup();
        names.into_iter().filter(|n| self.cached_path(root, n).map(|p| !p.is_file()).unwrap_or(false)).collect()
    }
    pub fn import_legacy(&self, root: &Path) -> Result<usize, String> {
        let rows = legacy_rows(root)?;
        if rows.is_empty() { return Ok(0); }
        for table in TABLES {
            if !self.list_fresh(table, None)?.is_empty() { return Err("A conta já possui dados. A importação exige uma conta vazia.".into()); }
        }
        let mut names = Vec::new(); for row in &rows { asset_names(&row["data"], &mut names); }
        names.sort(); names.dedup();
        for name in &names {
            check_name(name)?;
            let bytes = std::fs::read(root.join("assets").join(name)).map_err(|_| format!("Arquivo local ausente: {name}. A importação não foi concluída."))?;
            self.upload(name, &bytes)?;
        }
        let mut b = self.backend.lock().unwrap(); let s = session(&b)?;
        response(request(&self.client, s, reqwest::Method::POST, "/rest/v1/rpc/np_import_legacy").json(&json!({"rows": rows})))?;
        b.cache.clear(); Ok(rows.len())
    }
}
// ---------- modo local (SQLite) ----------
fn local_list(conn: &rusqlite::Connection, table: &str, parent: Option<&str>) -> Result<Vec<Value>, String> {
    let sql = match parent { Some(_) => format!("SELECT data FROM {table} WHERE parent = ?1"), None => format!("SELECT data FROM {table}") };
    let mut st = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let map = |r: &rusqlite::Row| r.get::<_, String>(0);
    let rows: Vec<String> = match parent {
        Some(p) => st.query_map([p], map).map_err(|e| e.to_string())?.flatten().collect(),
        None => st.query_map([], map).map_err(|e| e.to_string())?.flatten().collect(),
    };
    Ok(rows.into_iter().filter_map(|s| serde_json::from_str(&s).ok()).collect())
}
fn local_get(conn: &rusqlite::Connection, table: &str, id: &str) -> Result<Option<Value>, String> {
    let mut st = conn.prepare(&format!("SELECT data FROM {table} WHERE id = ?1")).map_err(|e| e.to_string())?;
    let mut rows = st.query([id]).map_err(|e| e.to_string())?;
    match rows.next().map_err(|e| e.to_string())? {
        Some(r) => Ok(serde_json::from_str(&r.get::<_, String>(0).map_err(|e| e.to_string())?).ok()),
        None => Ok(None),
    }
}
fn local_put(conn: &rusqlite::Connection, table: &str, rows: &[Value]) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    {
        let mut st = tx.prepare(&format!(
            "INSERT INTO {table} (id, parent, data, updated) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET parent = excluded.parent, data = excluded.data, updated = excluded.updated"
        )).map_err(|e| e.to_string())?;
        let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
        for row in rows {
            let id = row.get("id").and_then(Value::as_str).filter(|id| !id.is_empty()).ok_or("objeto sem id")?;
            let parent = if table == "elements" { row.get("boardId").and_then(Value::as_str) } else { None };
            st.execute(rusqlite::params![id, parent, row.to_string(), ts]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}
fn asset_names(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::Object(obj) => for (key, value) in obj {
            if key == "file" || key == "thumbnail" {
                if let Some(name) = value.as_str().filter(|s| !s.is_empty()) { out.push(name.to_string()); }
            } else { asset_names(value, out); }
        },
        Value::Array(items) => for item in items { asset_names(item, out); },
        _ => {},
    }
}
pub fn legacy_rows(root: &Path) -> Result<Vec<Value>, String> {
    let path = root.join("nandplanner.db");
    if !path.exists() { return Ok(Vec::new()); }
    let conn = rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let mut rows = Vec::new();
    for table in TABLES {
        let mut stmt = conn.prepare(&format!("select id, parent, data from {table}")).map_err(|e| e.to_string())?;
        let items = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, String>(2)?))).map_err(|e| e.to_string())?;
        for item in items {
            let (id, parent, data) = item.map_err(|e| e.to_string())?;
            let data: Value = serde_json::from_str(&data).map_err(|_| "O banco local contém um registro inválido")?;
            rows.push(json!({"collection": table, "id": id, "parent": parent, "data": data}));
        }
    }
    Ok(rows)
}
#[cfg(test)]
mod local_tests {
    use super::*;
    #[test]
    fn local_mode_roundtrip() {
        let dir = std::env::temp_dir().join(format!("np-local-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::new().unwrap();
        db.configure_local(&dir).unwrap();
        assert_eq!(db.user().unwrap(), "local");
        db.put("boards", &[json!({"id": "b1", "name": "Quadro"})]).unwrap();
        db.put("elements", &[json!({"id": "e1", "boardId": "b1"}), json!({"id": "e2", "boardId": "b2"})]).unwrap();
        assert_eq!(db.list("elements", Some("b1")).unwrap().len(), 1);
        let rem = json!({"id": "r1", "lastFired": null});
        db.put("reminders", &[rem.clone()]).unwrap();
        assert!(db.claim_reminder(&rem, "2026-12-14T10:00", false).unwrap());
        assert!(!db.claim_reminder(&rem, "2026-12-14T10:00", false).unwrap(), "segundo disparo recusado");
        assert_eq!(db.get("reminders", "r1").unwrap().unwrap()["lastFired"], "2026-12-14T10:00");
        db.snooze_reminder("r1", "2026-12-14T11:00").unwrap();
        assert_eq!(db.get("reminders", "r1").unwrap().unwrap()["snoozedUntil"], "2026-12-14T11:00");
        db.upload("a.png", b"png").unwrap();
        assert!(db.asset(&dir, "a.png").unwrap().is_file());
        db.delete("boards", &["b1".into()]).unwrap();
        assert!(db.list("elements", Some("b1")).unwrap().is_empty(), "elementos do quadro apagado somem");
        drop(db);
        // reabrir: os dados continuam lá
        let db = Db::new().unwrap();
        db.configure_local(&dir).unwrap();
        assert_eq!(db.list("elements", None).unwrap().len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
    /// Confere uma CÓPIA do banco real (pasta em NP_REAL_COPY): `cargo test real_copy -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn real_copy_reads() {
        let Ok(dir) = std::env::var("NP_REAL_COPY") else { return };
        let db = Db::new().unwrap();
        db.configure_local(Path::new(&dir)).unwrap();
        for t in TABLES { println!("{t}: {}", db.list(t, None).unwrap().len()); }
        for b in db.list("boards", None).unwrap() {
            let id = b["id"].as_str().unwrap();
            println!("quadro {:?}: {} elementos", b["name"], db.list("elements", Some(id)).unwrap().len());
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_collections_and_paths() {
        assert!(check_table("tasks").is_ok()); assert!(check_table("tasks; drop table").is_err());
        for name in ["../secret", "a/b", "a\\b", "", ".."] { assert!(check_name(name).is_err()); }
        assert!(check_name("image-123.png").is_ok());
    }
    #[test]
    fn extracts_assets_and_preserves_json() {
        let row = json!({"id":"e1", "boardId":"b1", "data":{"file":"a.png"},"thumbnail":null});
        let mut names = Vec::new(); asset_names(&row, &mut names); assert_eq!(names, vec!["a.png"]);
        let s = Session { url:"".into(), key:"".into(), token:"".into(), user:"u1".into() };
        let wrapped = records(&s, "elements", &[row.clone()]).unwrap();
        assert_eq!(wrapped[0]["parent"], "b1"); assert_eq!(wrapped[0]["data"], row);
        assert!(records(&s, "tasks", &[json!({"title":"sem id"})]).is_err());
    }
    #[test]
    fn signed_out_cannot_read_or_write() {
        let db = Db::new().unwrap(); assert!(db.list("tasks", None).is_err());
        assert!(db.put("tasks", &[json!({"id":"t1"})]).is_err()); assert!(db.user().is_err());
    }
}
