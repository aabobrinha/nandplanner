use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Wry, plugin::{Builder, PluginHandle, TauriPlugin}};

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("android-agenda")
        .setup(|app, api| {
            app.manage(api.register_android_plugin("com.nandplanner.app", "AgendaPlugin")?);
            Ok(())
        })
        .build()
}

pub fn set_account(app: &AppHandle, account: Option<&str>) -> Result<(), String> {
    app.state::<PluginHandle<Wry>>()
        .run_mobile_plugin::<Value>("configure", json!({"account": account}))
        .map(|_| ())
        .map_err(|e| e.to_string())
}

pub async fn invoke(app: &AppHandle, account: String, mut request: Value) -> Result<Value, String> {
    request.as_object_mut().ok_or("Requisição de notificações inválida.")?
        .insert("account".into(), json!(account));
    app.state::<PluginHandle<Wry>>()
        .run_mobile_plugin_async("agenda", request)
        .await
        .map_err(|e| e.to_string())
}
