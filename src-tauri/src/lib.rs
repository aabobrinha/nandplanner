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

#[tauri::command]
fn db_list(db: State<Db>, table: String, parent: Option<String>) -> Result<Vec<Value>, String> {
    db.list(&table, parent.as_deref())
}

#[tauri::command]
fn db_put(db: State<Db>, table: String, rows: Vec<Value>) -> Result<(), String> {
    db.put(&table, &rows)
}

#[tauri::command]
fn db_delete(db: State<Db>, table: String, ids: Vec<String>) -> Result<(), String> {
    db.delete(&table, &ids)
}

#[tauri::command]
fn db_delete_by_parent(db: State<Db>, table: String, parent: String) -> Result<(), String> {
    db.delete_by_parent(&table, &parent)
}

// ---------- arquivos (imagens, sons) ----------

fn safe_ext(ext: &str) -> String {
    let e: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
    if e.is_empty() { "bin".into() } else { e.to_lowercase() }
}

const MAX_ASSET: usize = 50 * 1024 * 1024;

/// Salva bytes crus enviados pelo frontend. Header `x-ext` com a extensão.
#[tauri::command]
fn asset_save(dir: State<AssetsDir>, request: tauri::ipc::Request) -> Result<String, String> {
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
    std::fs::write(dir.0.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

/// Copia um arquivo do disco para a pasta de assets (sons importados, arquivos soltos no quadro).
#[tauri::command]
fn asset_import(dir: State<AssetsDir>, path: String) -> Result<String, String> {
    let src = std::path::Path::new(&path);
    let meta = std::fs::metadata(src).map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_ASSET {
        return Err("arquivo maior que 50 MB".into());
    }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("bin");
    let name = format!("{}.{}", uuid::Uuid::new_v4(), safe_ext(ext));
    std::fs::copy(src, dir.0.join(&name)).map_err(|e| e.to_string())?;
    Ok(name)
}

#[tauri::command]
fn asset_delete(dir: State<AssetsDir>, name: String) -> Result<(), String> {
    if name.contains(['/', '\\']) || name.contains("..") {
        return Err("nome inválido".into());
    }
    let _ = std::fs::remove_file(dir.0.join(name));
    Ok(())
}

/// Bytes de um arquivo de assets (ex.: copiar uma imagem do quadro para a área de transferência).
#[tauri::command]
fn asset_read(dir: State<AssetsDir>, name: String) -> Result<tauri::ipc::Response, String> {
    if name.contains(['/', '\\']) || name.contains("..") {
        return Err("nome inválido".into());
    }
    let bytes = std::fs::read(dir.0.join(&name)).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn assets_dir(dir: State<AssetsDir>) -> String {
    dir.0.to_string_lossy().to_string()
}

// ---------- som ----------

#[tauri::command]
fn sound_preview(db: State<Db>, dir: State<AssetsDir>, audio: State<Audio>, file: Option<String>) {
    let path = file.map(|f| dir.0.join(f)).filter(|p| p.exists());
    let _ = audio.0.send(AudioCmd::Play { path, looped: false, max_secs: 15, volume: scheduler::volume(&db) });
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
fn alarm_snooze(app: AppHandle, db: State<Db>, reminder_id: String, minutes: i64) -> Result<(), String> {
    if let Some(mut rem) = db.get("reminders", &reminder_id)? {
        let until = Local::now().naive_local() + Duration::minutes(minutes.max(1));
        if let Some(o) = rem.as_object_mut() {
            o.insert("snoozedUntil".into(), Value::String(until.format(FMT).to_string()));
        }
        db.put("reminders", &[rem])?;
        let _ = app.emit("data-changed", "reminders");
    }
    app.state::<Alarms>().0.lock().unwrap().retain(|a| a.reminder_id != reminder_id);
    scheduler::after_alarm_removed(&app);
    Ok(())
}

/// Próximo disparo de cada lembrete (id -> "YYYY-MM-DDTHH:MM"), para a interface.
#[tauri::command]
fn reminders_next(db: State<Db>) -> Result<serde_json::Map<String, Value>, String> {
    let now = Local::now().naive_local();
    let mut out = serde_json::Map::new();
    for r in db.list("reminders", None)? {
        let id = r.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        let next = scheduler::next_occurrence(&r, &db, now).map(|d| d.format(FMT).to_string());
        out.insert(id, next.map(Value::String).unwrap_or(Value::Null));
    }
    Ok(out)
}

/// Testa um lembrete (como se disparasse agora), sem alterar dados.
#[tauri::command]
fn alarm_test(app: AppHandle, db: State<Db>, title: String, fullscreen: bool, sound: bool, notify: bool, sound_id: Option<String>) {
    if notify {
        scheduler::notify(&app, &title, "Teste de lembrete", Value::Null, sound);
    }
    if sound {
        let path = sound_id
            .and_then(|id| db.get("sounds", &id).ok().flatten())
            .and_then(|s| s.get("file").and_then(|f| f.as_str()).map(|f| app.state::<AssetsDir>().0.join(f)))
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
            // Versão de desenvolvimento aberta pelo Windows (autostart ligado num `tauri dev`):
            // sem o Vite ela não funciona e abre um terminal. Apaga o registro e sai.
            #[cfg(debug_assertions)]
            if std::env::args().any(|a| a == "--hidden") {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.autolaunch().disable();
                std::process::exit(0);
            }
            let data = app.path().app_data_dir()?;
            let assets = data.join("assets");
            std::fs::create_dir_all(&assets)?;
            let db = Db::open(&data.join("nandplanner.db")).map_err(|e| e.to_string())?;
            app.manage(db);
            app.manage(AssetsDir(assets));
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
                        QUITTING.store(true, Ordering::SeqCst);
                        app.exit(0);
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
            db_list,
            db_put,
            db_delete,
            db_delete_by_parent,
            asset_save,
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
