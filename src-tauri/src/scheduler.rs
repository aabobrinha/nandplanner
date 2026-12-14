//! Agendador de lembretes. Roda numa thread do processo Rust e funciona com o app na bandeja.
//!
//! Formato do lembrete (JSON salvo pelo frontend, ver `src/types.ts`):
//! - `at`: "YYYY-MM-DDTHH:MM" (horário local absoluto), ou
//! - `relative`: { days, time } relativo ao prazo (`due`) da tarefa em `target`
//! - `repeat`: none | daily | weekdays | weekly | monthly
//! - `notify`, `fullscreen`, `sound`, `soundId`
//! - `lastFired`, `snoozedUntil`, `createdAt`, `enabled`

use crate::audio::{Audio, AudioCmd};
use crate::db::Db;
use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, Weekday};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
#[cfg(desktop)]
use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

/// Registra o AppUserModelID do app no Windows (nome e ícone mostrados nas notificações).
/// Sem isso, fora do instalador (`tauri dev`) a notificação sai como "Windows PowerShell".
#[cfg(windows)]
pub fn register_app_id(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let icon = app.path().app_data_dir()?.join("notification-icon.png");
    std::fs::write(&icon, include_bytes!("../icons/128x128.png"))?;
    let key = windows_registry::CURRENT_USER
        .create(format!(r"Software\Classes\AppUserModelId\{}", app.config().identifier))?;
    key.set_string("DisplayName", "nandplanner")?;
    key.set_string("IconUri", icon.to_string_lossy())?;
    Ok(())
}

/// Notificação do sistema; clicar nela abre a janela principal em `target` (quadro/elemento/tarefa).
/// `silent`: o próprio alarme já toca som.
pub fn notify(app: &AppHandle, title: &str, body: &str, target: Value, silent: bool) {
    #[cfg(windows)]
    {
        use tauri_winrt_notification::{Sound, Toast};
        let handle = app.clone();
        let shown = Toast::new(&app.config().identifier)
            .title(title)
            .text1(body)
            .sound(if silent { None } else { Some(Sound::Default) })
            .on_activated(move |_| {
                crate::show_main(&handle);
                let _ = handle.emit_to("main", "focus-target", target.clone());
                Ok(())
            })
            .show();
        if shown.is_ok() {
            return;
        }
    }
    #[cfg(not(windows))]
    let _ = (target, silent);
    let _ = app.notification().builder().title(title).body(body).show();
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAlarm {
    pub reminder_id: String,
    pub title: String,
    pub body: String,
    pub task_id: Option<String>,
    pub element_id: Option<String>,
    pub board_id: Option<String>,
    pub fired_at: String,
    pub fullscreen: bool,
    pub sound: bool,
}

#[derive(Default)]
pub struct Alarms(pub Mutex<Vec<ActiveAlarm>>);

pub struct AssetsDir(pub PathBuf);

pub const FMT: &str = "%Y-%m-%dT%H:%M";

pub fn parse_dt(s: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(s, FMT)
        .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S"))
        .or_else(|_| NaiveDateTime::parse_from_str(s.get(0..19).unwrap_or(s), "%Y-%m-%dT%H:%M:%S"))
        .ok()
}

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(|x| x.as_str()).filter(|x| !x.is_empty())
}
fn b(v: &Value, k: &str) -> bool {
    v.get(k).and_then(|x| x.as_bool()).unwrap_or(false)
}

fn add_months(d: NaiveDateTime, n: u32) -> Option<NaiveDateTime> {
    let total = d.month0() + n;
    let y = d.year() + (total / 12) as i32;
    let m = total % 12 + 1;
    // dia 31 em mês curto: usa o último dia do mês
    let mut day = d.day();
    loop {
        if let Some(nd) = NaiveDate::from_ymd_opt(y, m, day) {
            return Some(nd.and_time(d.time()));
        }
        if day <= 28 {
            return None;
        }
        day -= 1;
    }
}

/// Última ocorrência <= now (ou None se a primeira ainda não chegou).
fn latest_occurrence(base: NaiveDateTime, repeat: &str, now: NaiveDateTime) -> Option<NaiveDateTime> {
    if base > now {
        return None;
    }
    match repeat {
        "daily" | "weekdays" => {
            let days = (now - base).num_days();
            let mut occ = base + Duration::days(days);
            if occ > now {
                occ -= Duration::days(1);
            }
            if repeat == "weekdays" {
                while occ >= base && matches!(occ.weekday(), Weekday::Sat | Weekday::Sun) {
                    occ -= Duration::days(1);
                }
                if occ < base {
                    return None;
                }
            }
            Some(occ)
        }
        "weekly" => {
            let weeks = (now - base).num_days() / 7;
            let mut occ = base + Duration::weeks(weeks);
            if occ > now {
                occ -= Duration::weeks(1);
            }
            Some(occ)
        }
        "monthly" => {
            let mut last = base;
            let mut n = 1;
            while let Some(next) = add_months(base, n) {
                if next > now {
                    break;
                }
                last = next;
                n += 1;
                if n > 1200 {
                    break;
                }
            }
            Some(last)
        }
        _ => Some(base),
    }
}

/// Horário base do lembrete (absoluto ou relativo ao prazo da tarefa).
pub fn base_time(rem: &Value, db: &Db) -> Option<NaiveDateTime> {
    if let Some(off) = event_offset(rem) {
        let ev = event_of(rem, db)?;
        let date = NaiveDate::parse_from_str(s(&ev, "date")?, "%Y-%m-%d").ok()?;
        return Some(date.and_time(event_time(&ev)) - Duration::minutes(off));
    }
    if let Some(rel) = rem.get("relative").filter(|v| v.is_object()) {
        let task_id = rem.get("target").and_then(|t| s(t, "id"))?;
        let task = db.get("tasks", task_id).ok()??;
        if s(&task, "status") == Some("feito") {
            return None;
        }
        let due = NaiveDate::parse_from_str(s(&task, "due")?, "%Y-%m-%d").ok()?;
        let days = rel.get("days").and_then(|d| d.as_i64()).unwrap_or(1);
        let time = s(rel, "time")
            .and_then(|t| NaiveTime::parse_from_str(t, "%H:%M").ok())
            .unwrap_or_else(|| NaiveTime::from_hms_opt(9, 0, 0).unwrap());
        return Some((due - Duration::days(days)).and_time(time));
    }
    parse_dt(s(rem, "at")?)
}

fn event_offset(rem: &Value) -> Option<i64> {
    let is_event = rem.get("target").and_then(|t| s(t, "kind")) == Some("event");
    if !is_event {
        return None;
    }
    rem.get("eventOffset").and_then(|v| v.as_i64())
}

fn event_of(rem: &Value, db: &Db) -> Option<Value> {
    let id = rem.get("target").and_then(|t| s(t, "id"))?;
    db.get("events", id).ok()?
}

/// Horário de início do evento (dia inteiro: 09:00).
fn event_time(ev: &Value) -> NaiveTime {
    let all_day = ev.get("allDay").and_then(|v| v.as_bool()).unwrap_or(true);
    s(ev, "start")
        .filter(|_| !all_day)
        .and_then(|t| NaiveTime::parse_from_str(t, "%H:%M").ok())
        .unwrap_or_else(|| NaiveTime::from_hms_opt(9, 0, 0).unwrap())
}

/// Ocorrência de evento cancelada ou depois do fim da repetição?
fn skipped(rem: &Value, db: &Db, occ: NaiveDateTime) -> bool {
    let Some(off) = event_offset(rem) else { return false };
    let Some(ev) = event_of(rem, db) else { return true };
    let day = (occ + Duration::minutes(off)).date().format("%Y-%m-%d").to_string();
    if let Some(until) = s(&ev, "repeatUntil") {
        if day.as_str() > until {
            return true;
        }
    }
    let d = day.as_str();
    let cancelled = ev
        .get("exceptions")
        .and_then(|x| x.as_array())
        .is_some_and(|a| a.iter().any(|x| x.as_str() == Some(d)));
    // férias: intervalos { from, to } inclusivos (igual a inPause em src/lib/events.ts)
    let paused = ev.get("pauses").and_then(|x| x.as_array()).is_some_and(|a| {
        a.iter().any(|p| matches!((s(p, "from"), s(p, "to")), (Some(f), Some(t)) if f <= d && d <= t))
    });
    cancelled || paused
}

fn repeat_of(rem: &Value, db: &Db) -> String {
    if event_offset(rem).is_some() {
        if let Some(ev) = event_of(rem, db) {
            return s(&ev, "repeat").unwrap_or("none").to_string();
        }
    }
    s(rem, "repeat").unwrap_or("none").to_string()
}

/// Próxima ocorrência depois de `c` (para repetições).
fn step(base: NaiveDateTime, c: NaiveDateTime, repeat: &str) -> Option<NaiveDateTime> {
    match repeat {
        "monthly" => {
            let mut n = 1;
            loop {
                let x = add_months(base, n)?;
                if x > c {
                    return Some(x);
                }
                n += 1;
                if n > 2400 {
                    return None;
                }
            }
        }
        "weekly" => Some(c + Duration::weeks(1)),
        "weekdays" => {
            let mut x = c + Duration::days(1);
            while matches!(x.weekday(), Weekday::Sat | Weekday::Sun) {
                x += Duration::days(1);
            }
            Some(x)
        }
        "daily" => Some(c + Duration::days(1)),
        _ => None,
    }
}

/// Próxima ocorrência futura (para mostrar na interface).
pub fn next_occurrence(rem: &Value, db: &Db, now: NaiveDateTime) -> Option<NaiveDateTime> {
    if let Some(sn) = s(rem, "snoozedUntil").and_then(parse_dt) {
        if sn > now {
            return Some(sn);
        }
    }
    let base = base_time(rem, db)?;
    let repeat = repeat_of(rem, db);
    // primeira candidata > now
    let mut c = if base > now {
        base
    } else {
        let latest = latest_occurrence(base, &repeat, now)?;
        step(base, latest, &repeat)?
    };
    for _ in 0..800 {
        if !skipped(rem, db, c) {
            return Some(c);
        }
        c = step(base, c, &repeat)?;
    }
    None
}

/// Se o lembrete deve disparar agora, devolve (ocorrência, é_soneca).
fn due_now(rem: &Value, db: &Db, now: NaiveDateTime) -> Option<(NaiveDateTime, bool)> {
    if rem.get("enabled").and_then(|e| e.as_bool()) == Some(false) {
        return None;
    }
    if let Some(sn) = s(rem, "snoozedUntil").and_then(parse_dt) {
        return if sn <= now { Some((sn, true)) } else { None };
    }
    let base = base_time(rem, db)?;
    let occ = latest_occurrence(base, &repeat_of(rem, db), now)?;
    if skipped(rem, db, occ) {
        return None;
    }
    if let Some(created) = s(rem, "createdAt").and_then(parse_dt) {
        // ocorrências anteriores à criação do lembrete não disparam
        if occ < created - Duration::seconds(59) {
            return None;
        }
    }
    if let Some(last) = s(rem, "lastFired").and_then(parse_dt) {
        if occ <= last {
            return None;
        }
    }
    Some((occ, false))
}

fn sound_path(app: &AppHandle, db: &Db, rem: &Value) -> Option<PathBuf> {
    let settings = db.get("settings", "app").ok().flatten();
    let sound_id = s(rem, "soundId")
        .map(|x| x.to_string())
        .or_else(|| settings.as_ref().and_then(|st| s(st, "defaultSoundId")).map(|x| x.to_string()))?;
    let snd = db.get("sounds", &sound_id).ok()??;
    let file = s(&snd, "file")?;
    let dir = &app.state::<AssetsDir>().0;
    db.asset(dir, file).ok()
}

pub fn volume(db: &Db) -> f32 {
    db.get("settings", "app")
        .ok()
        .flatten()
        .and_then(|st| st.get("volume").and_then(|v| v.as_f64()))
        .map(|v| v.clamp(0.0, 1.0) as f32)
        .unwrap_or(1.0)
}

/// No celular não há segunda janela: o alarme fica na notificação e no aviso dentro do app.
#[cfg(mobile)]
pub fn show_alarm_window(_app: &AppHandle) {}

#[cfg(desktop)]
pub fn show_alarm_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("alarm") {
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        let _ = w.set_fullscreen(true);
        let _ = w.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "alarm", WebviewUrl::App("index.html#alarm".into()))
        .title("nandplanner — alarme")
        .fullscreen(true)
        .always_on_top(true)
        .decorations(false)
        .skip_taskbar(true)
        .focused(true)
        .build();
}

pub fn emit_alarms(app: &AppHandle) {
    let list = app.state::<Alarms>().0.lock().unwrap().clone();
    let _ = app.emit("alarms-changed", list);
}

/// Atualiza a lista de alarmes ativos: para o som e fecha a janela quando não sobra nenhum.
pub fn after_alarm_removed(app: &AppHandle) {
    let (any, any_sound, any_full) = {
        let st = app.state::<Alarms>();
        let list = st.0.lock().unwrap();
        (!list.is_empty(), list.iter().any(|a| a.sound), list.iter().any(|a| a.fullscreen))
    };
    if !any_sound {
        let _ = app.state::<Audio>().0.send(AudioCmd::Stop);
    }
    if !any_full {
        if let Some(w) = app.get_webview_window("alarm") {
            let _ = w.hide();
        }
    }
    let _ = any;
    emit_alarms(app);
}

fn fire(app: &AppHandle, db: &Db, mut rem: Value, occ: NaiveDateTime, snooze: bool) {
    let id = s(&rem, "id").unwrap_or_default().to_string();
    match db.claim_reminder(&rem, &occ.format(FMT).to_string(), snooze) {
        Ok(true) => {},
        Ok(false) => return,
        Err(e) => { eprintln!("[alarme] não foi possível registrar o disparo: {e}"); return; }
    }
    // Marca como disparado antes de qualquer outra coisa (evita disparo duplo).
    if let Some(obj) = rem.as_object_mut() {
        if snooze {
            obj.insert("snoozedUntil".into(), Value::Null);
        } else {
            obj.insert("lastFired".into(), Value::String(occ.format(FMT).to_string()));
        }
    }

    let target = rem.get("target").cloned().unwrap_or(Value::Null);
    let kind = s(&target, "kind").unwrap_or("none");
    let tid = s(&target, "id").map(|x| x.to_string());
    let mut task_id = None;
    let mut element_id = None;
    let mut body = s(&rem, "note").unwrap_or_default().to_string();
    let mut title = s(&rem, "title").unwrap_or_default().to_string();
    match kind {
        "task" => {
            if let Some(t) = tid.as_deref().and_then(|t| db.get("tasks", t).ok().flatten()) {
                let tt = s(&t, "title").unwrap_or("Tarefa").to_string();
                if title.is_empty() {
                    title = tt.clone();
                } else if body.is_empty() {
                    body = tt.clone();
                }
                if let Some(due) = s(&t, "due") {
                    if let Ok(d) = NaiveDate::parse_from_str(due, "%Y-%m-%d") {
                        let extra = format!("Prazo: {}", d.format("%d/%m"));
                        body = if body.is_empty() { extra } else { format!("{body}\n{extra}") };
                    }
                }
            }
            task_id = tid;
        }
        "element" => element_id = tid,
        "event" => {
            if let Some(ev) = tid.as_deref().and_then(|t| db.get("events", t).ok().flatten()) {
                if title.is_empty() {
                    title = s(&ev, "title").unwrap_or("Evento").to_string();
                }
                if let Some(off) = event_offset(&rem) {
                    let when = if off <= 0 {
                        "Começa agora".to_string()
                    } else if off < 60 {
                        format!("Começa em {off} min")
                    } else if off % 1440 == 0 {
                        format!("Em {} dia(s)", off / 1440)
                    } else {
                        format!("Começa em {}h{:02}", off / 60, off % 60)
                    };
                    body = if body.is_empty() { when } else { format!("{when} · {body}") };
                }
            }
        }
        _ => {}
    }
    if title.is_empty() {
        title = "Lembrete".into();
    }
    let board_id = s(&target, "boardId").map(|x| x.to_string());
    let focus = serde_json::json!({ "boardId": board_id, "elementId": element_id, "taskId": task_id });
    let notify_on = b(&rem, "notify");
    let fullscreen = b(&rem, "fullscreen");
    let sound = b(&rem, "sound");

    {
        let st = app.state::<Alarms>();
        let mut list = st.0.lock().unwrap();
        list.retain(|a| a.reminder_id != id);
        list.push(ActiveAlarm {
            reminder_id: id,
            title: title.clone(),
            body: body.clone(),
            task_id,
            element_id,
            board_id,
            fired_at: Local::now().naive_local().format(FMT).to_string(),
            fullscreen,
            sound,
        });
    }

    if notify_on {
        notify(app, &title, if body.is_empty() { "nandplanner" } else { &body }, focus, sound);
    }
    if sound {
        let path = sound_path(app, db, &rem);
        let _ = app.state::<Audio>().0.send(AudioCmd::Play {
            path,
            looped: true,
            // em tela cheia toca até dispensar (com limite de 5 min); senão ~30 s
            max_secs: if fullscreen { 300 } else { 30 },
            volume: volume(db),
        });
    }
    if fullscreen {
        show_alarm_window(app);
    }
    emit_alarms(app);
    let _ = app.emit("data-changed", "reminders");
}

pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    let now = Local::now().naive_local();
    let Ok(reminders) = db.list("reminders", None) else { return };
    for rem in reminders {
        // A agenda nativa tem horários próprios no Android. Lembretes manuais seguem neste agendador.
        #[cfg(target_os = "android")]
        if is_mobile_agenda_default(&rem, &db) { continue; }
        if let Some((occ, snooze)) = due_now(&rem, &db, now) {
            fire(app, &db, rem, occ, snooze);
        }
    }
}

#[cfg(target_os = "android")]
fn is_mobile_agenda_default(rem: &Value, db: &Db) -> bool {
    let Some(target) = rem.get("target") else { return false };
    let Some(id) = s(target, "id") else { return false };
    match s(target, "kind") {
        Some("event") => event_offset(rem).is_some() && s(rem, "id") == Some(format!("evrem-{id}").as_str()),
        Some("task") if rem.get("relative").is_some_and(Value::is_object) && s(rem, "title") == Some("") => {
            db.get("tasks", id).ok().flatten().is_some_and(|task| s(rem, "createdAt") == s(&task, "createdAt"))
        }
        _ => false,
    }
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        // pequena espera para a janela principal registrar os listeners
        std::thread::sleep(std::time::Duration::from_secs(3));
        loop {
            tick(&app);
            std::thread::sleep(std::time::Duration::from_secs(5));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        parse_dt(s).unwrap()
    }

    #[test]
    fn none_fires_once_base_passed() {
        let b = dt("2026-12-10T09:00");
        assert_eq!(latest_occurrence(b, "none", dt("2026-12-10T08:59")), None);
        assert_eq!(latest_occurrence(b, "none", dt("2026-12-10T09:00")), Some(b));
        assert_eq!(latest_occurrence(b, "none", dt("2026-12-20T09:00")), Some(b));
    }

    #[test]
    fn daily_picks_latest() {
        let b = dt("2026-12-01T09:00");
        assert_eq!(latest_occurrence(b, "daily", dt("2026-12-05T08:00")), Some(dt("2026-12-04T09:00")));
        assert_eq!(latest_occurrence(b, "daily", dt("2026-12-05T09:30")), Some(dt("2026-12-05T09:00")));
    }

    #[test]
    fn weekdays_skip_weekend() {
        // 2026-12-12 é sábado, 13 domingo
        let b = dt("2026-12-07T09:00"); // segunda
        assert_eq!(latest_occurrence(b, "weekdays", dt("2026-12-13T12:00")), Some(dt("2026-12-11T09:00")));
        assert_eq!(latest_occurrence(b, "weekdays", dt("2026-12-14T09:01")), Some(dt("2026-12-14T09:00")));
    }

    #[test]
    fn weekly_and_monthly() {
        let b = dt("2026-12-01T10:00");
        assert_eq!(latest_occurrence(b, "weekly", dt("2026-12-16T09:00")), Some(dt("2026-12-15T10:00")));
        let m = dt("2026-01-31T10:00");
        // fevereiro não tem 31: usa o último dia
        assert_eq!(latest_occurrence(m, "monthly", dt("2026-03-01T00:00")), Some(dt("2026-02-28T10:00")));
        assert_eq!(latest_occurrence(m, "monthly", dt("2026-03-31T10:00")), Some(dt("2026-03-31T10:00")));
    }

    #[test]
    fn parse_variants() {
        assert!(parse_dt("2026-12-10T09:00").is_some());
        assert!(parse_dt("2026-12-10T09:00:30").is_some());
        assert!(parse_dt("2026-12-10T09:00:30.123Z").is_some());
    }
}

#[cfg(test)]
mod event_tests {
    use super::*;

    fn temp_db() -> Db {
        Db::memory()
    }

    #[test]
    fn weekly_meeting_30_min_before_with_exception_and_until() {
        let db = temp_db();
        // reunião toda quarta 14:00 a partir de 2026-12-09
        let ev = serde_json::json!({
            "id": "e1", "title": "Reunião IC", "date": "2026-12-09", "allDay": false,
            "start": "14:00", "repeat": "weekly", "exceptions": ["2026-12-16"], "repeatUntil": "2026-12-30"
        });
        db.put("events", &[ev]).unwrap();
        let rem = serde_json::json!({
            "id": "evrem-e1", "target": {"kind": "event", "id": "e1"}, "eventOffset": 30,
            "repeat": "weekly", "enabled": true, "createdAt": "2026-12-01T00:00:00"
        });
        let p = |s: &str| parse_dt(s).unwrap();
        assert_eq!(next_occurrence(&rem, &db, p("2026-12-09T10:00")), Some(p("2026-12-09T13:30")));
        // 16/12 cancelada → pula para 23/12
        assert_eq!(next_occurrence(&rem, &db, p("2026-12-09T14:00")), Some(p("2026-12-23T13:30")));
        // dispara às 13:30 do dia 09
        assert!(due_now(&rem, &db, p("2026-12-09T13:31")).is_some());
        // no dia cancelado não dispara
        let mut fired = rem.clone();
        fired["lastFired"] = serde_json::json!("2026-12-09T13:30");
        assert!(due_now(&fired, &db, p("2026-12-16T13:31")).is_none());
        // depois de repeatUntil (30/12) não há próxima
        assert_eq!(next_occurrence(&rem, &db, p("2026-12-30T14:00")), None);
    }

    #[test]
    fn weekly_meeting_skips_vacation() {
        let db = temp_db();
        // toda segunda 10:00; férias de 21/12 a 04/01 pulam 21/12, 28/12 e 04/01
        let ev = serde_json::json!({
            "id": "e2", "title": "Daily", "date": "2026-12-14", "allDay": false, "start": "10:00",
            "repeat": "weekly", "pauses": [{"from": "2026-12-21", "to": "2027-01-04"}]
        });
        db.put("events", &[ev]).unwrap();
        let rem = serde_json::json!({
            "id": "evrem-e2", "target": {"kind": "event", "id": "e2"}, "eventOffset": 0,
            "repeat": "weekly", "enabled": true, "createdAt": "2026-12-01T00:00:00"
        });
        let p = |s: &str| parse_dt(s).unwrap();
        assert_eq!(next_occurrence(&rem, &db, p("2026-12-14T11:00")), Some(p("2027-01-11T10:00")));
        let mut fired = rem.clone();
        fired["lastFired"] = serde_json::json!("2026-12-14T10:00");
        assert!(due_now(&fired, &db, p("2026-12-28T10:01")).is_none());
    }
}
