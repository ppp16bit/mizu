use serde::Serialize;
use tauri::{
    Manager, Runtime, State,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

/// What only the system can do, answered by `SystemPlugin.kt` in the Android project.
pub struct System<R: Runtime>(PluginHandle<R>);

#[derive(Serialize)]
struct Link {
    url: String,
}

#[derive(Serialize)]
struct Bars {
    dark: bool,
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("system")
        .setup(|app, api| {
            let handle = api.register_android_plugin("app.mizu.organizer", "SystemPlugin")?;
            app.manage(System(handle));
            Ok(())
        })
        .build()
}

impl<R: Runtime> System<R> {
    async fn ask(&self, command: &str, payload: impl Serialize) -> Result<(), String> {
        self.0
            .run_mobile_plugin_async(command, payload)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn open_link(&self, url: String) -> Result<(), String> {
        self.ask("openLink", Link { url }).await
    }
}

/// Draws the symbols of the system bars for the theme of the app, which may not be the system's.
#[tauri::command]
pub async fn paint_bars(system: State<'_, System<tauri::Wry>>, dark: bool) -> Result<(), String> {
    system.ask("paintBars", Bars { dark }).await
}

/// Goes back to where the user was before Mizu and keeps it running.
#[tauri::command]
pub async fn leave(system: State<'_, System<tauri::Wry>>) -> Result<(), String> {
    system.ask("leave", ()).await
}
