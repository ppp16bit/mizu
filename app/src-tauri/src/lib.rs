mod store;

use std::{error::Error, sync::Mutex};

use store::{Habit, Records, Store, Task};
use tauri::{AppHandle, Manager, State};

/// Empty until the interface loads the records, so it can report a failure to open them.
type Shared = Mutex<Option<Store>>;

fn change(
    shared: &Shared,
    apply: impl FnOnce(&mut Store) -> rusqlite::Result<()>,
) -> Result<(), String> {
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
fn save_log(
    shared: State<Shared>,
    habit_id: String,
    day: String,
    value: i64,
) -> Result<(), String> {
    change(&shared, |store| store.save_log(&habit_id, &day, value))
}

#[tauri::command]
fn save_task(shared: State<Shared>, task: Task) -> Result<(), String> {
    change(&shared, |store| store.save_task(&task))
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
    tauri::Builder::default()
        .manage(Shared::default())
        .invoke_handler(tauri::generate_handler![
            frameless,
            load,
            save_habit,
            save_log,
            save_task,
            order_habits,
            order_tasks,
            order_by_time
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Mizu");
}
