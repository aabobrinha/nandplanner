mod audio;
mod db;
mod scheduler;

use audio::{Audio, AudioCmd};
use chrono::{Duration, Local};
use db::Db;
use scheduler::{Alarms, AssetsDir, ActiveAlarm, FMT};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

static QUITTING: AtomicBool = AtomicBool::new(false);

// ---------- banco de dados ----------

async fn blocking<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn cloud_session(app: AppHandle, url: String, key: String, token: Option<String>) -> Result<Option<String>, String> {
    blocking(move || {
        let user = app.state::<Db>().configure(url, key, token)?;
        if user.is_none() {
            app.state::<Alarms>().0.lock().unwrap().clear();
            scheduler::after_alarm_removed(&app);
        }
        Ok(user)
    }).await
}

/// "Usar apenas localmente": sem conta, dados no SQLite deste computador.
#[tauri::command]
async fn local_session(app: AppHandle) -> Result<(), String> {
    blocking(move || {
        app.state::<Db>().configure_local(&app.state::<AssetsDir>().0)?;
        let _ = app.emit("data-changed", "reminders");
        Ok(())
    }).await
}

#[tauri::command]
fn cloud_invalidate(db: State<Db>) { db.clear_cache(); }

#[tauri::command]
async fn legacy_count(app: AppHandle) -> Result<usize, String> {
    blocking(move || Ok(db::legacy_rows(&app.state::<AssetsDir>().0)?.len())).await
}

#[tauri::command]
async fn legacy_import(app: AppHandle) -> Result<usize, String> {
    blocking(move || app.state::<Db>().import_legacy(&app.state::<AssetsDir>().0)).await
}

#[tauri::command]
async fn db_list(app: AppHandle, table: String, parent: Option<String>) -> Result<Vec<Value>, String> {
    blocking(move || {
        let db = app.state::<Db>();
        let rows = db.list_fresh(&table, parent.as_deref())?;
        let missing = db.missing_assets(&app.state::<AssetsDir>().0, &rows);
        if !missing.is_empty() { fetch_assets(app.clone(), missing); }
        Ok(rows) // os dados voltam na hora; as imagens chegam depois (evento "asset-ready")
    }).await
}

/// Arquivos sendo baixados agora (não baixa o mesmo duas vezes quando quadros são abertos em seguida).
static FETCHING: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> = std::sync::LazyLock::new(Default::default);

/// Baixa os arquivos em segundo plano, 4 de cada vez, e avisa a interface a cada um que chega.
fn fetch_assets(app: AppHandle, names: Vec<String>) {
    let queue: Vec<String> = {
        let mut busy = FETCHING.lock().unwrap();
        names.into_iter().filter(|n| busy.insert(n.clone())).collect()
    };
    if queue.is_empty() { return; }
    let queue = std::sync::Arc::new(std::sync::Mutex::new(queue));
    for _ in 0..4 {
        let (app, queue) = (app.clone(), queue.clone());
        std::thread::spawn(move || loop {
            let Some(name) = queue.lock().unwrap().pop() else { break };
            let ok = app.state::<Db>().asset(&app.state::<AssetsDir>().0, &name).is_ok();
            FETCHING.lock().unwrap().remove(&name);
            if ok { let _ = app.emit("asset-ready", &name); }
        });
    }
}

#[tauri::command]
async fn db_put(app: AppHandle, table: String, rows: Vec<Value>) -> Result<(), String> {
    blocking(move || app.state::<Db>().put(&table, &rows)).await
}

#[tauri::command]
async fn db_delete(app: AppHandle, table: String, ids: Vec<String>) -> Result<(), String> {
    blocking(move || app.state::<Db>().delete(&table, &ids)).await
}

#[tauri::command]
async fn db_delete_by_parent(app: AppHandle, table: String, parent: String) -> Result<(), String> {
    blocking(move || app.state::<Db>().delete_by_parent(&table, &parent)).await
}

// ---------- arquivos (imagens, sons) ----------

fn safe_ext(ext: &str) -> String {
    let e: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
    if e.is_empty() { "bin".into() } else { e.to_lowercase() }
}

const MAX_ASSET: usize = 50 * 1024 * 1024;

/// Salva bytes crus enviados pelo frontend. Header `x-ext` com a extensão.
#[tauri::command]
async fn asset_save(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("esperado corpo binário".into());
    };
    if bytes.len() > MAX_ASSET {
        return Err("arquivo maior que 50 MB".into());
    }
    let ext = request
        .headers()
        .get("x-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bin");
    let name = format!("{}.{}", uuid::Uuid::new_v4(), safe_ext(ext));
    let bytes = bytes.clone();
    blocking(move || {
        let db = app.state::<Db>();
        db.upload(&name, &bytes)?;
        std::fs::write(db.cache_dir(&app.state::<AssetsDir>().0)?.join(&name), bytes).map_err(|e| e.to_string())?;
        Ok(name)
    }).await
}

/// Grava a imagem exportada no caminho escolhido na janela "Salvar como" (cabeçalho x-path, codificado em URI).
#[tauri::command]
async fn export_write(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("esperado corpo binário".into()) };
    let raw = request.headers().get("x-path").and_then(|v| v.to_str().ok()).ok_or("caminho ausente")?;
    let path = std::path::PathBuf::from(urlencoding_decode(raw)?);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !["png", "jpg", "jpeg"].contains(&ext.as_str()) { return Err("Use um arquivo .png ou .jpg".into()); }
    let bytes = bytes.clone();
    blocking(move || {
        let tmp = path.with_extension(format!("{ext}.saving"));
        std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &path).map_err(|e| { let _ = std::fs::remove_file(&tmp); e.to_string() })
    }).await
}

fn urlencoding_decode(s: &str) -> Result<String, String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let h = std::str::from_utf8(&b[i + 1..i + 3]).map_err(|_| "caminho inválido")?;
            out.push(u8::from_str_radix(h, 16).map_err(|_| "caminho inválido")?);
            i += 3;
        } else { out.push(b[i]); i += 1; }
    }
    String::from_utf8(out).map_err(|_| "caminho inválido".into())
}

// ---------- pasta sincronizada (quadro exportado para leitura por IA) ----------

const SYNC_MARK: &str = ".nandplanner-export";
const SYNC_FILES: &[&str] = &["README.md", "BOARD.md", "TASKS.md", "board.json", "map.png"];

fn sync_name_ok(name: &str) -> bool {
    SYNC_FILES.contains(&name) || name.strip_prefix("assets/").is_some_and(|n| db::check_name(n).is_ok())
}

/// Write só quando o conteúdo mudou (não mexe na data do arquivo à toa).
fn write_if_changed(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    if std::fs::read(path).map(|old| old == bytes).unwrap_or(false) { return Ok(()); }
    let tmp = path.with_extension("np-saving");
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| { let _ = std::fs::remove_file(&tmp); e.to_string() })
}

/// Pasta final: a escolhida, se estiver vazia ou já for nossa; senão uma subpasta própria dentro dela
/// (nunca sobrescreve README.md etc. de um projeto).
#[tauri::command]
async fn folder_sync_prepare(dir: String, board_name: String) -> Result<String, String> {
    blocking(move || {
        let base = std::path::PathBuf::from(&dir);
        if !base.is_dir() { return Err("Pasta não encontrada.".into()); }
        let ours = |p: &std::path::Path| p.join(SYNC_MARK).is_file();
        let empty = std::fs::read_dir(&base).map_err(|e| e.to_string())?.next().is_none();
        let target = if ours(&base) || empty {
            base
        } else {
            let slug: String = board_name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else if c == ' ' { '-' } else { '_' }).collect();
            let sub = base.join(format!("{}-nandplanner", slug.trim_matches(['-', '_']).to_lowercase().chars().take(60).collect::<String>()));
            if sub.exists() && !ours(&sub) && std::fs::read_dir(&sub).map_err(|e| e.to_string())?.next().is_some() {
                return Err(format!("A pasta {} já existe e não é do nandplanner. Escolha outra.", sub.display()));
            }
            sub
        };
        std::fs::create_dir_all(target.join("assets")).map_err(|e| e.to_string())?;
        std::fs::write(target.join(SYNC_MARK), "Pasta gerada pelo nandplanner. Os arquivos aqui são reescritos a cada mudança no quadro.\n").map_err(|e| e.to_string())?;
        Ok(target.to_string_lossy().into_owned())
    }).await
}

#[derive(serde::Deserialize)]
struct SyncFile { name: String, content: String }

/// Grava os arquivos de texto, copia as imagens citadas para assets/ e apaga de assets/ as que saíram do quadro.
#[tauri::command]
async fn folder_sync_write(app: AppHandle, dir: String, files: Vec<SyncFile>, assets: Vec<String>) -> Result<(), String> {
    blocking(move || {
        let base = std::path::PathBuf::from(&dir);
        if !base.join(SYNC_MARK).is_file() { return Err("A pasta sincronizada sumiu ou mudou. Escolha a pasta de novo.".into()); }
        std::fs::create_dir_all(base.join("assets")).map_err(|e| e.to_string())?;
        for f in &files {
            if !sync_name_ok(&f.name) { return Err(format!("nome inválido: {}", f.name)); }
            write_if_changed(&base.join(&f.name), f.content.as_bytes())?;
        }
        let db = app.state::<Db>();
        let root = app.state::<AssetsDir>().0.clone();
        let keep: std::collections::HashSet<&str> = assets.iter().map(String::as_str).collect();
        for name in &assets {
            db::check_name(name)?;
            let dst = base.join("assets").join(name);
            if dst.is_file() { continue; }
            if let Ok(src) = db.asset(&root, name) { let _ = std::fs::copy(src, &dst); }
        }
        if let Ok(rd) = std::fs::read_dir(base.join("assets")) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().into_owned();
                if !keep.contains(n.as_str()) && db::check_name(&n).is_ok() && e.path().is_file() { let _ = std::fs::remove_file(e.path()); }
            }
        }
        Ok(())
    }).await
}

/// Arquivo binário da pasta sincronizada (map.png). Cabeçalhos x-dir e x-name (codificados em URI).
#[tauri::command]
async fn folder_sync_binary(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("esperado corpo binário".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).ok_or("cabeçalho ausente").and_then(|v| urlencoding_decode(v).map_err(|_| "cabeçalho inválido"));
    let dir = std::path::PathBuf::from(h("x-dir")?);
    let name = h("x-name")?;
    if !sync_name_ok(&name) || !dir.join(SYNC_MARK).is_file() { return Err("destino inválido".into()); }
    let bytes = bytes.clone();
    blocking(move || write_if_changed(&dir.join(name), &bytes)).await
}

const INBOX_DIR: &str = "para-o-quadro";
const INBOX_MAX: u64 = 1024 * 1024;

fn inbox_name_ok(name: &str) -> bool {
    name.len() <= 140 && name.ends_with(".md") && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') && !name.starts_with('.')
}

#[derive(serde::Serialize)]
struct InboxFile { name: String, content: String }

/// Arquivos que o Claude escreve para o quadro (`para-o-quadro/*.md`): cria os modelos que faltam
/// (nunca sobrescreve) e devolve o conteúdo de todos.
#[tauri::command]
async fn folder_inbox_sync(dir: String, templates: Vec<SyncFile>) -> Result<Vec<InboxFile>, String> {
    blocking(move || {
        let base = std::path::PathBuf::from(&dir);
        if !base.join(SYNC_MARK).is_file() { return Err("A pasta sincronizada sumiu ou mudou. Escolha a pasta de novo.".into()); }
        let inbox = base.join(INBOX_DIR);
        if !templates.is_empty() { std::fs::create_dir_all(&inbox).map_err(|e| e.to_string())?; }
        for t in &templates {
            if !inbox_name_ok(&t.name) { return Err(format!("nome inválido: {}", t.name)); }
            let path = inbox.join(&t.name);
            if !path.exists() { std::fs::write(&path, t.content.as_bytes()).map_err(|e| e.to_string())?; }
        }
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&inbox) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                let Ok(meta) = e.metadata() else { continue };
                if !meta.is_file() || !inbox_name_ok(&name) || meta.len() > INBOX_MAX { continue; }
                if let Ok(bytes) = std::fs::read(e.path()) { out.push(InboxFile { name, content: String::from_utf8_lossy(&bytes).into_owned() }); }
            }
        }
        Ok(out)
    }).await
}

// ---------- lista de assets de um projeto (widget "Assets do jogo") ----------

const ASSET_LIST_FILE: &str = "assets.json";
const ASSET_PHOTO_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "svg"];
const ASSET_PHOTO_MAX: u64 = 20 * 1024 * 1024;

/// Imagem dentro do projeto (a pasta que contém a pasta para IA). Recusa qualquer caminho que saia dele.
fn asset_photo_path(dir: &std::path::Path, path: &str) -> Option<std::path::PathBuf> {
    let root = std::fs::canonicalize(dir.parent()?).ok()?;
    let file = std::fs::canonicalize(root.join(path)).ok()?;
    let ext = file.extension()?.to_str()?.to_ascii_lowercase();
    let meta = std::fs::metadata(&file).ok()?;
    (file.starts_with(&root) && ASSET_PHOTO_EXT.contains(&ext.as_str()) && meta.is_file() && meta.len() <= ASSET_PHOTO_MAX).then_some(file)
}

#[derive(serde::Serialize)]
struct AssetListFile { content: String, stamps: std::collections::HashMap<String, u64> }

fn read_asset_list(base: &std::path::Path) -> Result<Option<AssetListFile>, String> {
    let path = base.join(INBOX_DIR).join(ASSET_LIST_FILE);
    if !base.join(SYNC_MARK).is_file() || !path.is_file() { return Ok(None); }
    if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > INBOX_MAX { return Err("assets.json maior que 1 MB".into()); }
    let content = String::from_utf8_lossy(&std::fs::read(&path).map_err(|e| e.to_string())?).into_owned();
    let mut stamps = std::collections::HashMap::new();
    let json: Value = serde_json::from_str(&content).unwrap_or(Value::Null);
    for photo in json["assets"].as_array().into_iter().flatten().filter_map(|a| a["photo"].as_str()) {
        let Some(file) = asset_photo_path(base, photo) else { continue };
        let time = std::fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok());
        stamps.insert(photo.to_string(), time.map_or(0, |d| d.as_millis() as u64));
    }
    Ok(Some(AssetListFile { content, stamps }))
}

/// Lista de assets da pasta para IA, com a data de cada foto. Sem a lista, devolve nulo.
#[tauri::command]
async fn asset_list_read(dir: String) -> Result<Option<AssetListFile>, String> {
    blocking(move || read_asset_list(std::path::Path::new(&dir))).await
}

/// Bytes de uma foto da lista. O caminho é a partir da raiz do projeto.
#[tauri::command]
async fn asset_list_photo(dir: String, path: String) -> Result<tauri::ipc::Response, String> {
    blocking(move || {
        let base = std::path::PathBuf::from(&dir);
        if !base.join(SYNC_MARK).is_file() { return Err("A pasta sincronizada sumiu ou mudou.".into()); }
        let file = asset_photo_path(&base, &path).ok_or("foto não encontrada")?;
        Ok(tauri::ipc::Response::new(std::fs::read(file).map_err(|e| e.to_string())?))
    }).await
}

#[cfg(test)]
mod asset_list_tests {
    use super::*;

    #[test]
    fn reads_list_and_stays_inside_project() {
        let top = std::env::temp_dir().join(format!("np-assets-{}", uuid::Uuid::new_v4()));
        let base = top.join("projeto").join("quadro");
        std::fs::create_dir_all(base.join(INBOX_DIR)).unwrap();
        std::fs::write(top.join("fora.png"), "x").unwrap();
        std::fs::write(top.join("projeto/dentro.png"), "x").unwrap();
        std::fs::write(top.join("projeto/segredo.txt"), "x").unwrap();
        let list = r#"{"assets":[{"photo":"dentro.png"},{"photo":"../fora.png"},{"photo":"segredo.txt"},{"photo":"falta.png"}]}"#;
        std::fs::write(base.join(INBOX_DIR).join(ASSET_LIST_FILE), list).unwrap();
        assert!(read_asset_list(&base).unwrap().is_none(), "sem o marcador, não lê");
        std::fs::write(base.join(SYNC_MARK), "").unwrap();
        let read = read_asset_list(&base).unwrap().unwrap();
        assert_eq!(read.stamps.keys().collect::<Vec<_>>(), ["dentro.png"]);
        let outside = top.join("fora.png");
        assert!(asset_photo_path(&base, outside.to_str().unwrap()).is_none(), "caminho absoluto fora do projeto");
        std::fs::remove_dir_all(top).unwrap();
    }
}

/// Copia um arquivo do disco para a pasta de assets (sons importados, arquivos soltos no quadro).
#[tauri::command]
async fn asset_import(app: AppHandle, path: String) -> Result<String, String> {
    blocking(move || {
    let src = std::path::Path::new(&path);
    let meta = std::fs::metadata(src).map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_ASSET {
        return Err("arquivo maior que 50 MB".into());
    }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("bin");
    let name = format!("{}.{}", uuid::Uuid::new_v4(), safe_ext(ext));
    let bytes = std::fs::read(src).map_err(|e| e.to_string())?;
    let db = app.state::<Db>();
    db.upload(&name, &bytes)?;
    std::fs::write(db.cache_dir(&app.state::<AssetsDir>().0)?.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
    }).await
}

#[tauri::command]
async fn asset_delete(app: AppHandle, name: String) -> Result<(), String> {
    blocking(move || app.state::<Db>().delete_asset(&app.state::<AssetsDir>().0, &name)).await
}

/// Bytes de um arquivo de assets (ex.: copiar uma imagem do quadro para a área de transferência).
#[tauri::command]
async fn asset_read(app: AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    blocking(move || {
    let path = app.state::<Db>().asset(&app.state::<AssetsDir>().0, &name)?;
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
    }).await
}

#[tauri::command]
async fn assets_dir(app: AppHandle) -> Result<String, String> {
    blocking(move || Ok(app.state::<Db>().cache_dir(&app.state::<AssetsDir>().0)?.to_string_lossy().into())).await
}

// ---------- som ----------

#[tauri::command]
async fn sound_preview(app: AppHandle, file: Option<String>) -> Result<(), String> {
    blocking(move || {
        let db = app.state::<Db>();
        let path = file.map(|f| db.asset(&app.state::<AssetsDir>().0, &f)).transpose()?;
        let _ = app.state::<Audio>().0.send(AudioCmd::Play { path, looped: false, max_secs: 15, volume: scheduler::volume(&db) });
        Ok(())
    }).await
}

#[tauri::command]
fn sound_stop(audio: State<Audio>) {
    let _ = audio.0.send(AudioCmd::Stop);
}

// ---------- alarmes ----------

#[tauri::command]
fn alarms_active(alarms: State<Alarms>) -> Vec<ActiveAlarm> {
    alarms.0.lock().unwrap().clone()
}

#[tauri::command]
fn alarm_dismiss(app: AppHandle, reminder_id: String) {
    app.state::<Alarms>().0.lock().unwrap().retain(|a| a.reminder_id != reminder_id);
    scheduler::after_alarm_removed(&app);
}

#[tauri::command]
fn alarm_dismiss_all(app: AppHandle) {
    app.state::<Alarms>().0.lock().unwrap().clear();
    scheduler::after_alarm_removed(&app);
}

#[tauri::command]
async fn alarm_snooze(app: AppHandle, reminder_id: String, minutes: i64) -> Result<(), String> {
    blocking(move || {
    let db = app.state::<Db>();
    let until = Local::now().naive_local() + Duration::minutes(minutes.clamp(1, 525600));
    db.snooze_reminder(&reminder_id, &until.format(FMT).to_string())?;
    let _ = app.emit("data-changed", "reminders");
    app.state::<Alarms>().0.lock().unwrap().retain(|a| a.reminder_id != reminder_id);
    scheduler::after_alarm_removed(&app);
    Ok(())
    }).await
}

/// Próximo disparo de cada lembrete (id -> "YYYY-MM-DDTHH:MM"), para a interface.
#[tauri::command]
async fn reminders_next(app: AppHandle) -> Result<serde_json::Map<String, Value>, String> {
    blocking(move || {
    let db = app.state::<Db>();
    let now = Local::now().naive_local();
    let mut out = serde_json::Map::new();
    for r in db.list("reminders", None)? {
        let id = r.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        let next = scheduler::next_occurrence(&r, &db, now).map(|d| d.format(FMT).to_string());
        out.insert(id, next.map(Value::String).unwrap_or(Value::Null));
    }
    Ok(out)
    }).await
}

/// Testa um lembrete (como se disparasse agora), sem alterar dados.
#[tauri::command]
async fn alarm_test(app: AppHandle, title: String, fullscreen: bool, sound: bool, notify: bool, sound_id: Option<String>) -> Result<(), String> {
    blocking(move || {
    let db = app.state::<Db>();
    if notify {
        scheduler::notify(&app, &title, "Teste de lembrete", Value::Null, sound);
    }
    if sound {
        let path = sound_id
            .and_then(|id| db.get("sounds", &id).ok().flatten())
            .and_then(|s| s.get("file").and_then(|f| f.as_str()).and_then(|f| db.asset(&app.state::<AssetsDir>().0, f).ok()))
            .filter(|p| p.exists());
        let _ = app.state::<Audio>().0.send(AudioCmd::Play { path, looped: false, max_secs: 10, volume: scheduler::volume(&db) });
    }
    if fullscreen {
        {
            let st = app.state::<Alarms>();
        let mut list = st.0.lock().unwrap();
            list.retain(|a| a.reminder_id != "__test__");
            list.push(ActiveAlarm {
                reminder_id: "__test__".into(),
                title,
                body: "Teste de lembrete".into(),
                task_id: None,
                element_id: None,
                board_id: None,
                fired_at: Local::now().naive_local().format(FMT).to_string(),
                fullscreen: true,
                sound,
            });
        }
        scheduler::show_alarm_window(&app);
        scheduler::emit_alarms(&app);
    }
    Ok(())
    }).await
}

// ---------- janelas ----------

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Abre a janela principal e pede para ela focar algo (tarefa, elemento, quadro).
#[tauri::command]
fn focus_main(app: AppHandle, payload: Option<Value>) {
    show_main(&app);
    if let Some(p) = payload {
        let _ = app.emit_to("main", "focus-target", p);
    }
}

/// Erros do frontend aparecem no terminal (útil em desenvolvimento).
#[tauri::command]
fn frontend_log(level: String, msg: String) {
    eprintln!("[frontend:{level}] {msg}");
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(|app| {
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            // Versão de desenvolvimento aberta pelo Windows (autostart ligado num `tauri dev`):
            // sem o Vite ela não funciona e abre um terminal. Apaga o registro e sai.
            #[cfg(debug_assertions)]
            if std::env::args().any(|a| a == "--hidden") {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.autolaunch().disable();
                std::process::exit(0);
            }
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            let db = Db::new().map_err(|e| e.to_string())?;
            app.manage(db);
            app.manage(AssetsDir(data));
            app.manage(audio::spawn());
            app.manage(Alarms::default());
            #[cfg(windows)]
            if let Err(e) = scheduler::register_app_id(app.handle()) {
                eprintln!("[nandplanner] não foi possível registrar o nome das notificações: {e}");
            }

            // Bandeja
            let open = MenuItem::with_id(app, "open", "Abrir nandplanner", true, None::<&str>)?;
            let stop = MenuItem::with_id(app, "stop", "Parar alarmes", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &stop, &quit])?;
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("nandplanner")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "open" => show_main(app),
                    "stop" => {
                        app.state::<Alarms>().0.lock().unwrap().clear();
                        scheduler::after_alarm_removed(app);
                    }
                    "quit" => {
                        show_main(app);
                        let _ = app.emit_to("main", "quit-requested", ());
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Iniciado pelo Windows com --hidden: fica só na bandeja.
            let hidden = std::env::args().any(|a| a == "--hidden");
            if !hidden {
                show_main(app.handle());
            }

            scheduler::spawn(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Fechar a janela principal só esconde (os alarmes continuam).
                if window.label() == "main" && !QUITTING.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            cloud_session,
            cloud_invalidate,
            local_session,
            legacy_count,
            legacy_import,
            db_list,
            db_put,
            db_delete,
            db_delete_by_parent,
            asset_save,
            export_write,
            folder_sync_prepare,
            folder_sync_write,
            folder_sync_binary,
            folder_inbox_sync,
            asset_list_read,
            asset_list_photo,
            asset_import,
            asset_delete,
            asset_read,
            assets_dir,
            sound_preview,
            sound_stop,
            alarms_active,
            alarm_dismiss,
            alarm_dismiss_all,
            alarm_snooze,
            alarm_test,
            reminders_next,
            focus_main,
            frontend_log,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o nandplanner");
}
