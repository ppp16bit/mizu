#[cfg(target_os = "android")]
mod android;
mod exchange;
mod folder;
mod history;
mod state;
mod store;

#[cfg(not(target_os = "android"))]
use std::process::Command;
use std::{collections::BTreeMap, error::Error, path::PathBuf, sync::Mutex};

use exchange::{Exchange, Folder, Report};
use store::{Habit, Look, Picture, Records, SavedCopy, Series, Store, Task};
use tauri::{AppHandle, Manager, State};

/// Empty until the interface loads the records, so it can report a failure to open them.
type Shared = Mutex<Option<Store>>;

fn change<T>(
    shared: &Shared,
    apply: impl FnOnce(&mut Store) -> rusqlite::Result<T>,
) -> Result<T, String> {
    let mut guard = shared.lock().map_err(|error| error.to_string())?;
    let store = guard.as_mut().ok_or("records are not loaded")?;
    apply(store).map_err(|error| error.to_string())
}

fn open(app: &AppHandle) -> Result<Store, Box<dyn Error>> {
    let folder = app.path().app_data_dir()?;
    std::fs::create_dir_all(&folder)?;
    Store::open(&folder.join("mizu.db"))
}

/// Whether the page has to draw its own title bar. macOS keeps the system one.
#[tauri::command]
fn frameless(app: AppHandle) -> bool {
    cfg!(desktop)
        && app
            .config()
            .app
            .windows
            .iter()
            .any(|window| !window.decorations)
}

#[tauri::command]
fn load(app: AppHandle, shared: State<Shared>) -> Result<Records, String> {
    let mut guard = shared.lock().map_err(|error| error.to_string())?;
    let store = match guard.take() {
        Some(store) => store,
        None => open(&app).map_err(|error| error.to_string())?,
    };
    guard
        .insert(store)
        .load()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_habit(shared: State<Shared>, habit: Habit) -> Result<(), String> {
    change(&shared, |store| store.save_habit(&habit))
}

#[tauri::command]
fn delete_habit(shared: State<Shared>, id: String) -> Result<(), String> {
    change(&shared, |store| store.delete_habit(&id))
}

#[tauri::command]
fn save_log(
    shared: State<Shared>,
    habit_id: String,
    day: String,
    value: i64,
) -> Result<(), String> {
    change(&shared, |store| store.save_log(&habit_id, &day, value))
}

#[tauri::command]
fn save_note(
    shared: State<Shared>,
    habit_id: String,
    day: String,
    text: String,
) -> Result<(), String> {
    change(&shared, |store| store.save_note(&habit_id, &day, &text))
}

#[tauri::command]
fn save_task(shared: State<Shared>, task: Task) -> Result<(), String> {
    change(&shared, |store| store.save_task(&task))
}

#[tauri::command]
fn delete_task(shared: State<Shared>, id: String) -> Result<(), String> {
    change(&shared, |store| store.delete_task(&id))
}

#[tauri::command]
fn save_series(
    shared: State<Shared>,
    series: Series,
    removed: Vec<String>,
    tasks: Vec<Task>,
    cut: Option<String>,
) -> Result<(), String> {
    change(&shared, |store| {
        store.save_series(&series, &removed, &tasks, cut.as_deref())
    })
}

#[tauri::command]
fn extend_series(shared: State<Shared>, series: Series, tasks: Vec<Task>) -> Result<(), String> {
    change(&shared, |store| store.extend_series(&series, &tasks))
}

#[tauri::command]
fn save_memo(shared: State<Shared>, day: String, text: String) -> Result<(), String> {
    change(&shared, |store| store.save_memo(&day, &text))
}

#[tauri::command]
fn picture_days(shared: State<Shared>) -> Result<Vec<String>, String> {
    change(&shared, |store| store.picture_days())
}

#[tauri::command]
fn load_pictures(shared: State<Shared>, day: Option<String>) -> Result<Vec<Picture>, String> {
    change(&shared, |store| store.load_pictures(day.as_deref()))
}

#[tauri::command]
fn save_picture(shared: State<Shared>, picture: Picture) -> Result<(), String> {
    change(&shared, |store| store.save_picture(&picture))
}

#[tauri::command]
fn link_picture(shared: State<Shared>, id: String, task: Option<String>) -> Result<(), String> {
    change(&shared, |store| store.link_picture(&id, task.as_deref()))
}

#[tauri::command]
fn looks(shared: State<Shared>) -> Result<Vec<Look>, String> {
    change(&shared, |store| store.looks())
}

#[tauri::command]
fn look_settings(shared: State<Shared>, id: String) -> Result<String, String> {
    change(&shared, |store| store.look_settings(&id))
}

#[tauri::command]
fn save_look(shared: State<Shared>, look: Look) -> Result<(), String> {
    change(&shared, |store| store.save_look(&look))
}

#[tauri::command]
fn rename_look(shared: State<Shared>, id: String, name: String) -> Result<(), String> {
    change(&shared, |store| store.rename_look(&id, &name))
}

#[tauri::command]
fn delete_look(shared: State<Shared>, id: String) -> Result<(), String> {
    change(&shared, |store| store.delete_look(&id))
}

#[tauri::command]
fn save_animation(
    shared: State<Shared>,
    id: String,
    piece: u32,
    data: String,
) -> Result<(), String> {
    change(&shared, |store| store.save_animation(&id, piece, &data))
}

#[tauri::command]
fn animation(shared: State<Shared>, id: String, piece: u32) -> Result<Option<String>, String> {
    change(&shared, |store| store.animation(&id, piece))
}

#[tauri::command]
fn keep_animations(shared: State<Shared>, used: Vec<String>) -> Result<(), String> {
    change(&shared, |store| store.keep_animations(&used))
}

#[tauri::command]
fn delete_picture(shared: State<Shared>, id: String) -> Result<(), String> {
    change(&shared, |store| store.delete_picture(&id))
}

/// Anything else could name a file, another app or an option of the program that opens it.
fn is_web(url: &str) -> bool {
    url.starts_with("https://") || url.starts_with("http://")
}

/// The program of the system that opens an address in the default browser.
#[cfg(not(target_os = "android"))]
fn browser(url: &str) -> Result<Command, String> {
    let mut command = if cfg!(target_os = "windows") {
        let mut command = Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else if cfg!(target_os = "macos") {
        Command::new("open")
    } else if cfg!(target_os = "linux") {
        Command::new("xdg-open")
    } else {
        return Err("links are not supported on this system yet".into());
    };
    command.arg(url);
    Ok(command)
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn open_link(
    system: State<'_, android::System<tauri::Wry>>,
    url: String,
) -> Result<(), String> {
    if !is_web(&url) {
        return Err("invalid address".into());
    }
    system.open_link(url).await
}

/// Waits apart from the interface, since the program may last as long as the browser.
#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn open_link(url: String) -> Result<(), String> {
    if !is_web(&url) {
        return Err("invalid address".into());
    }
    let mut command = browser(&url)?;
    let status = tauri::async_runtime::spawn_blocking(move || command.status())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(status.to_string())
    }
}

/// The place for copies and notes. Android erases the documents that Tauri names together with the
/// app, so there it is in the shared downloads, which need no permission. The test app has its own.
#[cfg(target_os = "android")]
fn documents(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .home_dir()
        .map(|storage| {
            let name = if cfg!(debug_assertions) {
                "Mizu (teste)"
            } else {
                "Mizu"
            };
            storage.join("Download").join(name)
        })
        .map_err(|error| error.to_string())
}

/// The place in the documents of the user for copies and notes.
#[cfg(not(target_os = "android"))]
fn documents(app: &AppHandle) -> Result<PathBuf, String> {
    let paths = app.path();
    paths
        .document_dir()
        .or_else(|_| paths.app_data_dir())
        .map(|folder| folder.join("Mizu"))
        .map_err(|error| error.to_string())
}

/// Writes a copy of the records to the documents of the user and returns where it is.
#[tauri::command]
fn write_copy(app: AppHandle, day: String, contents: String) -> Result<String, String> {
    if !day
        .bytes()
        .all(|byte| byte.is_ascii_digit() || byte == b'-')
    {
        return Err("invalid day".into());
    }
    store::write_copy(&documents(&app)?, &day, &contents)
        .map(|path| path.display().to_string())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn write_daily_copy(app: AppHandle, day: String, contents: String) -> Result<(), String> {
    store::write_daily_copy(&documents(&app)?, &day, &contents).map_err(|error| error.to_string())
}

#[tauri::command]
fn list_copies(app: AppHandle) -> Result<Vec<SavedCopy>, String> {
    store::list_copies(&documents(&app)?).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_copy(app: AppHandle, name: String) -> Result<String, String> {
    store::read_copy(&documents(&app)?, &name).map_err(|error| error.to_string())
}

#[tauri::command]
fn restore(shared: State<Shared>, records: Records, pictures: Vec<Picture>) -> Result<(), String> {
    change(&shared, |store| store.restore(&records, &pictures))
}

/// Where the notes are and the days that already have one.
#[derive(serde::Serialize)]
struct Notes {
    path: String,
    days: Vec<String>,
}

#[tauri::command]
fn open_folder(app: AppHandle, guide: String, inbox: String) -> Result<Notes, String> {
    let path = documents(&app)?;
    let days = folder::open(&path, &guide, &inbox).map_err(|error| error.to_string())?;
    Ok(Notes {
        path: path.display().to_string(),
        days,
    })
}

#[tauri::command]
fn write_days(app: AppHandle, days: BTreeMap<String, String>) -> Result<(), String> {
    folder::write_days(&documents(&app)?, &days).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_inbox(app: AppHandle) -> Result<String, String> {
    folder::read_inbox(&documents(&app)?).map_err(|error| error.to_string())
}

#[tauri::command]
fn mark_inbox(app: AppHandle, before: String, after: String) -> Result<bool, String> {
    folder::mark_inbox(&documents(&app)?, &before, &after).map_err(|error| error.to_string())
}

/// The folder to share with the other devices, inside the one of Mizu.
fn shared_folder(app: AppHandle) -> Result<Folder, String> {
    Ok(Folder {
        path: documents(&app)?.join("Sync"),
        #[cfg(target_os = "android")]
        app,
    })
}

type Exchanging = tauri::async_runtime::Mutex<Exchange>;

#[tauri::command]
async fn look_at_devices(
    app: AppHandle,
    shared: State<'_, Shared>,
    exchange: State<'_, Exchanging>,
    look: Option<String>,
    looks: bool,
) -> Result<Report, String> {
    let folder = shared_folder(app)?;
    let mut exchange = exchange.lock().await;
    exchange.share_looks(looks);
    if let Some(look) = look {
        exchange.show(look);
    }
    exchange.look(&folder, &shared).await
}

/// The looks of the other devices that arrived since the last time.
#[tauri::command]
async fn take_looks(exchange: State<'_, Exchanging>) -> Result<Vec<String>, String> {
    Ok(exchange.lock().await.take_looks())
}

#[tauri::command]
async fn join_devices(
    shared: State<'_, Shared>,
    exchange: State<'_, Exchanging>,
) -> Result<Vec<String>, String> {
    exchange.lock().await.join(&shared)
}

#[tauri::command]
async fn leave_devices(exchange: State<'_, Exchanging>) -> Result<(), String> {
    *exchange.lock().await = Exchange::default();
    Ok(())
}

/// Sends the last changes before the app closes, since the next look would be too late.
#[cfg(desktop)]
fn say_goodbye(app: &AppHandle) {
    let look = async {
        let folder = shared_folder(app.clone())?;
        let exchange = app.state::<Exchanging>();
        let mut exchange = exchange.lock().await;
        if exchange.is_on() {
            exchange.look(&folder, &app.state::<Shared>()).await?;
        }
        Ok::<_, String>(())
    };
    // The next start sends them, so a failure here loses nothing.
    if let Err(error) = tauri::async_runtime::block_on(look) {
        eprintln!("the last changes were not sent: {error}");
    }
}

#[tauri::command]
fn order_habits(shared: State<Shared>, ids: Vec<String>) -> Result<(), String> {
    change(&shared, |store| store.order_habits(&ids))
}

#[tauri::command]
fn order_tasks(shared: State<Shared>, ids: Vec<String>, day: String) -> Result<(), String> {
    change(&shared, |store| store.order_tasks(&ids, &day))
}

#[tauri::command]
fn order_by_time(shared: State<Shared>, day: String) -> Result<(), String> {
    change(&shared, |store| store.order_by_time(&day))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android::init());
    builder
        .manage(Shared::default())
        .manage(Exchanging::default())
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "android")]
            android::paint_bars,
            #[cfg(target_os = "android")]
            android::leave,
            #[cfg(target_os = "android")]
            android::choose_shared_folder,
            frameless,
            load,
            save_habit,
            delete_habit,
            save_log,
            save_note,
            save_task,
            delete_task,
            save_series,
            extend_series,
            save_memo,
            picture_days,
            load_pictures,
            save_picture,
            link_picture,
            delete_picture,
            looks,
            look_settings,
            save_look,
            rename_look,
            delete_look,
            save_animation,
            animation,
            keep_animations,
            open_link,
            write_copy,
            write_daily_copy,
            list_copies,
            read_copy,
            restore,
            open_folder,
            write_days,
            read_inbox,
            mark_inbox,
            look_at_devices,
            join_devices,
            take_looks,
            leave_devices,
            order_habits,
            order_tasks,
            order_by_time
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Mizu")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                say_goodbye(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_reach_the_system() {
        for url in ["file:///etc/passwd", "--help", "javascript:alert(1)", ""] {
            assert!(!is_web(url));
        }
        assert!(is_web("https://example.com"));
        let command = browser("https://example.com/a b").unwrap();
        assert_eq!(
            command.get_args().last().unwrap(),
            "https://example.com/a b"
        );
    }
}
