//! Armazenamento local em SQLite.
//!
//! Cada coleção é uma tabela `(id, parent, data, updated)`: `data` guarda o objeto
//! inteiro em JSON (camelCase, igual ao frontend) e `parent` é usado para filtrar
//! (ex.: elementos por quadro). Assim o esquema fica estável enquanto os tipos evoluem.

use rusqlite::{params, Connection};
use serde_json::Value;
use std::path::Path;
use std::sync::Mutex;

pub const TABLES: &[&str] = &[
    "boards", "elements", "tasks", "tags", "events", "reminders", "sounds", "settings",
];

/// Campo do objeto JSON usado como `parent` em cada tabela.
fn parent_field(table: &str) -> Option<&'static str> {
    match table {
        "elements" => Some("boardId"),
        _ => None,
    }
}

pub struct Db(pub Mutex<Connection>);

fn check_table(table: &str) -> Result<(), String> {
    if TABLES.contains(&table) {
        Ok(())
    } else {
        Err(format!("tabela desconhecida: {table}"))
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

impl Db {
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
            .map_err(|e| e.to_string())?;
        for t in TABLES {
            conn.execute_batch(&format!(
                "CREATE TABLE IF NOT EXISTS {t} (
                    id TEXT PRIMARY KEY,
                    parent TEXT,
                    data TEXT NOT NULL,
                    updated INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS {t}_parent ON {t}(parent);"
            ))
            .map_err(|e| e.to_string())?;
        }
        Ok(Db(Mutex::new(conn)))
    }

    pub fn list(&self, table: &str, parent: Option<&str>) -> Result<Vec<Value>, String> {
        check_table(table)?;
        let conn = self.0.lock().unwrap();
        let mut out = Vec::new();
        let mut push = |s: String| {
            if let Ok(v) = serde_json::from_str::<Value>(&s) {
                out.push(v);
            }
        };
        match parent {
            Some(p) => {
                let mut st = conn
                    .prepare(&format!("SELECT data FROM {table} WHERE parent = ?1"))
                    .map_err(|e| e.to_string())?;
                let rows = st
                    .query_map(params![p], |r| r.get::<_, String>(0))
                    .map_err(|e| e.to_string())?;
                for r in rows.flatten() {
                    push(r);
                }
            }
            None => {
                let mut st = conn
                    .prepare(&format!("SELECT data FROM {table}"))
                    .map_err(|e| e.to_string())?;
                let rows = st
                    .query_map([], |r| r.get::<_, String>(0))
                    .map_err(|e| e.to_string())?;
                for r in rows.flatten() {
                    push(r);
                }
            }
        }
        Ok(out)
    }

    pub fn get(&self, table: &str, id: &str) -> Result<Option<Value>, String> {
        check_table(table)?;
        let conn = self.0.lock().unwrap();
        let mut st = conn
            .prepare(&format!("SELECT data FROM {table} WHERE id = ?1"))
            .map_err(|e| e.to_string())?;
        let mut rows = st.query(params![id]).map_err(|e| e.to_string())?;
        if let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let s: String = r.get(0).map_err(|e| e.to_string())?;
            Ok(serde_json::from_str(&s).ok())
        } else {
            Ok(None)
        }
    }

    pub fn put(&self, table: &str, rows: &[Value]) -> Result<(), String> {
        check_table(table)?;
        let pf = parent_field(table);
        let mut conn = self.0.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut st = tx
                .prepare(&format!(
                    "INSERT INTO {table} (id, parent, data, updated) VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(id) DO UPDATE SET parent = excluded.parent, data = excluded.data, updated = excluded.updated"
                ))
                .map_err(|e| e.to_string())?;
            let ts = now_ms();
            for row in rows {
                let id = row
                    .get("id")
                    .and_then(|v| v.as_str())
                    .ok_or("objeto sem id")?;
                let parent = pf.and_then(|f| row.get(f)).and_then(|v| v.as_str());
                st.execute(params![id, parent, row.to_string(), ts])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete(&self, table: &str, ids: &[String]) -> Result<(), String> {
        check_table(table)?;
        let mut conn = self.0.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut st = tx
                .prepare(&format!("DELETE FROM {table} WHERE id = ?1"))
                .map_err(|e| e.to_string())?;
            for id in ids {
                st.execute(params![id]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete_by_parent(&self, table: &str, parent: &str) -> Result<(), String> {
        check_table(table)?;
        let conn = self.0.lock().unwrap();
        conn.execute(&format!("DELETE FROM {table} WHERE parent = ?1"), params![parent])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
