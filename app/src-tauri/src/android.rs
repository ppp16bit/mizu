use serde::{Deserialize, Serialize, de::DeserializeOwned};
use tauri::{
    AppHandle, Manager, Runtime, State,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

use crate::exchange::Entry;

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

#[derive(Serialize)]
struct SharedFile<'a> {
    name: &'a str,
}

#[derive(Deserialize)]
struct SharedFiles {
    files: Vec<Entry>,
}

#[derive(Deserialize)]
struct Contents {
    text: String,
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
    async fn ask<T: DeserializeOwned>(
        &self,
        command: &str,
        payload: impl Serialize,
    ) -> Result<T, String> {
        self.0
            .run_mobile_plugin_async(command, payload)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn open_link(&self, url: String) -> Result<(), String> {
        self.ask("openLink", Link { url }).await
    }
}

/// Asks the user for the folder shared with the other devices. Android remembers the answer.
#[tauri::command]
pub async fn choose_shared_folder(app: AppHandle) -> Result<(), String> {
    let folder = crate::shared_folder(app.clone())?.path;
    let storage = app.path().home_dir().map_err(|error| error.to_string())?;
    // Android names the places of the shared storage from its root.
    let path = folder.strip_prefix(storage).unwrap_or(&folder).display();
    let start = SharedFile {
        name: &path.to_string(),
    };
    app.state::<System<tauri::Wry>>()
        .ask("chooseFolder", start)
        .await
}

pub async fn list_shared(app: &AppHandle) -> Result<Vec<Entry>, String> {
    let system = app.state::<System<tauri::Wry>>();
    let found: SharedFiles = system.ask("listFolder", ()).await?;
    Ok(found.files)
}

pub async fn read_shared(app: &AppHandle, name: &str) -> Result<String, String> {
    let system = app.state::<System<tauri::Wry>>();
    let contents: Contents = system.ask("readFile", SharedFile { name }).await?;
    Ok(contents.text)
}

pub async fn remove_shared(app: &AppHandle, name: &str) -> Result<(), String> {
    let system = app.state::<System<tauri::Wry>>();
    system.ask("removeFile", SharedFile { name }).await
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
