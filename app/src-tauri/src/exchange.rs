//! The folder that another program, like Syncthing, keeps equal on every device. Each device writes
//! one file with its own state and reads the ones of the others. Images are files of their own, and so
//! is the look of the app, which the interface stores and joins.

use std::{
    collections::BTreeMap,
    ffi::OsStr,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{Deserialize, Serialize, de::IgnoredAny};

use crate::{
    state::{Joining, Problem, State},
    store::Store,
};

/// The images read or written at a time, so that many of them never fill the memory.
const BATCH: usize = 8;
const IMAGE: &str = ".picture";
const LOOK: &str = ".look";
/// What the interface recognizes to ask for the folder again. The other case, "folder not chosen",
/// comes from `SystemPlugin.kt`.
const ANOTHER: &str = "another folder";

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Entry {
    name: String,
    size: u64,
    /// Milliseconds since 1970.
    modified: i64,
}

pub struct Folder {
    pub path: PathBuf,
    #[cfg(target_os = "android")]
    pub app: tauri::AppHandle,
}

/// What was read and written so far, to do nothing while nothing changes.
#[derive(Default)]
pub struct Exchange {
    others: BTreeMap<String, (Entry, Result<State, Problem>)>,
    images: BTreeMap<String, String>,
    published: String,
    /// The look of this device, once it has one to send.
    look: Option<String>,
    look_sent: bool,
    seen_looks: BTreeMap<String, Entry>,
    /// The looks of the others that the interface did not take yet.
    new_looks: BTreeMap<String, String>,
    settled: Option<(Vec<Entry>, u64, Report)>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Report {
    /// Whether the other devices have something new for this one.
    pending: bool,
    /// Whether another device sent its look.
    look: bool,
    /// Images that did not arrive yet.
    missing: usize,
    problems: Vec<Problem>,
    /// When another device last wrote its file, or nothing before the first one.
    last: Option<i64>,
    path: String,
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

impl Folder {
    /// Moves a finished file into place. The draft stays out of the folder, so it is never sent.
    fn write(&self, name: &str, contents: &str) -> io::Result<()> {
        let parent = self.path.parent().ok_or_else(|| invalid("no parent"))?;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            return Err(invalid("invalid name"));
        }
        let draft = parent.join(format!("{name}.tmp"));
        fs::write(&draft, contents)?;
        fs::rename(draft, self.path.join(name))
    }

    /// Writes a file even if another program wrote over it. Android refuses to replace such a file,
    /// but lets the chosen folder take it out.
    async fn put(&self, name: &str, contents: &str) -> Result<(), String> {
        let Err(error) = self.write(name, contents) else {
            return Ok(());
        };
        self.remove(name).await.map_err(|_| error.to_string())?;
        self.write(name, contents)
            .map_err(|error| error.to_string())
    }
}

#[cfg(not(target_os = "android"))]
#[allow(clippy::unused_async, reason = "Android has to wait for the system")]
impl Folder {
    async fn list(&self) -> Result<Vec<Entry>, String> {
        let list = || -> Result<Vec<Entry>, Box<dyn std::error::Error>> {
            let mut entries = Vec::new();
            for entry in fs::read_dir(&self.path)? {
                let entry = entry?;
                let data = entry.metadata()?;
                if let (true, Ok(name)) = (data.is_file(), entry.file_name().into_string()) {
                    let age = data.modified()?.duration_since(std::time::UNIX_EPOCH)?;
                    entries.push(Entry {
                        name,
                        size: data.len(),
                        modified: i64::try_from(age.as_millis())?,
                    });
                }
            }
            Ok(entries)
        };
        list().map_err(|error| error.to_string())
    }

    async fn read(&self, name: &str) -> Result<String, String> {
        fs::read_to_string(self.path.join(name)).map_err(|error| error.to_string())
    }

    async fn remove(&self, name: &str) -> Result<(), String> {
        fs::remove_file(self.path.join(name)).map_err(|error| error.to_string())
    }
}

/// Android only lets the app read what other apps wrote through the folder chosen by the user.
#[cfg(target_os = "android")]
impl Folder {
    async fn list(&self) -> Result<Vec<Entry>, String> {
        crate::android::list_shared(&self.app).await
    }

    async fn read(&self, name: &str) -> Result<String, String> {
        crate::android::read_shared(&self.app, name).await
    }

    async fn remove(&self, name: &str) -> Result<(), String> {
        crate::android::remove_shared(&self.app, name).await
    }
}

/// Uses the records for a moment, never while waiting for a file.
fn with_store<T>(
    shared: &Mutex<Option<Store>>,
    apply: impl FnOnce(&mut Store) -> rusqlite::Result<T>,
) -> Result<T, String> {
    let mut guard = shared.lock().map_err(|error| error.to_string())?;
    let store = guard.as_mut().ok_or("records are not loaded")?;
    apply(store).map_err(|error| error.to_string())
}

fn file_of(state: &State) -> String {
    format!("mizu-{}.json", state.device)
}

fn look_of(state: &State) -> String {
    format!("mizu-{}{LOOK}", state.device)
}

impl Exchange {
    /// Sends what changed here and reads what changed there, without touching the records.
    pub async fn look(
        &mut self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
    ) -> Result<Report, String> {
        fs::create_dir_all(&folder.path).map_err(|error| error.to_string())?;
        let mut entries = folder.list().await?;
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        let changes = with_store(shared, |store| Ok(store.changes()))?;
        if let Some((before, at, report)) = &self.settled
            && (before, *at) == (&entries, changes)
        {
            return Ok(report.clone());
        }
        self.settled = None;
        let state = self.publish(folder, shared, &entries).await?;
        let own = file_of(&state);
        self.read_others(folder, &entries, &own).await;
        self.send_look(folder, &entries, &state).await?;
        let mut half = self.read_looks(folder, &entries, &state).await;
        let more = self.send_images(folder, shared, &entries, &state).await?;
        let mut joining = self.joining(state.clone());
        self.read_images(folder, &entries, &joining.missing).await;
        if !self.images.is_empty() {
            joining = self.joining(state);
        }
        let problems = self
            .others
            .values()
            .filter_map(|(_, file)| file.as_ref().err());
        let mut report = Report {
            pending: joining.changes_records(),
            look: !self.new_looks.is_empty(),
            missing: joining.missing.len(),
            problems: problems.copied().collect(),
            last: self.others.values().map(|(entry, _)| entry.modified).max(),
            path: folder.path.display().to_string(),
        };
        report.problems.append(&mut half);
        report.problems.sort_unstable();
        report.problems.dedup();
        // A file that could not be read is worth another try.
        let whole = !report.problems.contains(&Problem::Unreadable);
        if !report.pending && !report.look && !more && whole {
            // The files written just now are part of what stays the same.
            let mut entries = folder.list().await?;
            entries.sort_by(|a, b| a.name.cmp(&b.name));
            self.settled = Some((entries, changes, report.clone()));
        }
        Ok(report)
    }

    /// Receives the look of this device, to be sent by the next look at the folder.
    pub fn show(&mut self, look: String) {
        if self.look.as_ref() != Some(&look) {
            self.look = Some(look);
            self.look_sent = false;
            self.settled = None;
        }
    }

    pub fn take_looks(&mut self) -> Vec<String> {
        std::mem::take(&mut self.new_looks).into_values().collect()
    }

    /// Whether the user turned the exchange on since the app started.
    #[cfg(not(target_os = "android"))]
    pub fn is_on(&self) -> bool {
        !self.published.is_empty()
    }

    /// Stores what the last look found and returns the days whose texts were joined.
    pub fn join(&mut self, shared: &Mutex<Option<Store>>) -> Result<Vec<String>, String> {
        self.settled = None;
        let others: Vec<_> = self
            .others
            .values()
            .filter_map(|(_, file)| file.as_ref().ok())
            .collect();
        let joining = with_store(shared, |store| store.join(&others, &self.images))?;
        self.images.clear();
        Ok(joining.joined.into_iter().collect())
    }

    fn joining(&self, state: State) -> Joining {
        let others: Vec<_> = self
            .others
            .values()
            .filter_map(|(_, file)| file.as_ref().ok())
            .collect();
        Joining::new(state, &others, &self.images)
    }

    /// Writes the file of this device when it is missing or no longer says what is here.
    async fn publish(
        &mut self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
        entries: &[Entry],
    ) -> Result<State, String> {
        let mut state = with_store(shared, |store| store.state())?;
        let name = file_of(&state);
        let mut there = String::new();
        if entries.iter().any(|entry| entry.name == name) {
            // Half a file is no reason to stop, because it is written again below.
            there = folder.read(&name).await.unwrap_or_default();
            if there != self.published
                && State::parse(&there).is_ok_and(|file| file.clock > state.clock)
            {
                // The database went back in time or was copied to another device. What that file
                // has is read like the one of any other device.
                state = with_store(shared, |store| {
                    store.rename_device()?;
                    store.state()
                })?;
                there.clear();
            }
        }
        let contents = serde_json::to_string(&state).map_err(|error| error.to_string())?;
        if contents != there {
            let name = file_of(&state);
            folder.put(&name, &contents).await?;
            if !folder.list().await?.iter().any(|entry| entry.name == name) {
                return Err(ANOTHER.into());
            }
        }
        self.published = contents;
        Ok(state)
    }

    async fn read_others(&mut self, folder: &Folder, entries: &[Entry], own: &str) {
        let is_other = |entry: &&Entry| entry.name.ends_with(".json") && entry.name != own;
        let entries: Vec<_> = entries.iter().filter(is_other).collect();
        self.others
            .retain(|name, _| entries.iter().any(|entry| entry.name == *name));
        for entry in entries {
            let known = self.others.get(&entry.name);
            if known.is_some_and(|(before, file)| before == entry && file.is_ok()) {
                continue;
            }
            let file = match folder.read(&entry.name).await {
                Ok(contents) => State::parse(&contents),
                Err(_) => Err(Problem::Unreadable),
            };
            self.others
                .insert(entry.name.clone(), (entry.clone(), file));
        }
    }

    /// Writes the look of this device when it is missing or no longer the one in use.
    async fn send_look(
        &mut self,
        folder: &Folder,
        entries: &[Entry],
        state: &State,
    ) -> Result<(), String> {
        let Some(look) = &self.look else {
            return Ok(());
        };
        let name = look_of(state);
        let there = entries
            .iter()
            .any(|entry| entry.name == name && entry.size == look.len() as u64);
        let same = there && (self.look_sent || folder.read(&name).await.as_ref() == Ok(look));
        if !same {
            folder.put(&name, look).await?;
        }
        self.look_sent = true;
        Ok(())
    }

    /// Reads the looks of the others that changed, and tells when one is not whole yet.
    async fn read_looks(
        &mut self,
        folder: &Folder,
        entries: &[Entry],
        state: &State,
    ) -> Vec<Problem> {
        let own = look_of(state);
        let mut problems = Vec::new();
        for entry in entries {
            let known = self.seen_looks.get(&entry.name) == Some(entry);
            if known || !entry.name.ends_with(LOOK) || entry.name == own {
                continue;
            }
            match folder.read(&entry.name).await {
                Ok(look) if serde_json::from_str::<IgnoredAny>(&look).is_ok() => {
                    self.seen_looks.insert(entry.name.clone(), entry.clone());
                    self.new_looks.insert(entry.name.clone(), look);
                }
                _ => {
                    // The rest can arrive with the size and the time of the look before it.
                    self.seen_looks.remove(&entry.name);
                    problems.push(Problem::Unreadable);
                }
            }
        }
        problems
    }

    /// Puts the images of this device in the folder and takes out the deleted ones. Returns whether
    /// there is more to do.
    async fn send_images(
        &self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
        entries: &[Entry],
        state: &State,
    ) -> Result<bool, String> {
        let here = |name: &str| entries.iter().any(|entry| entry.name == name);
        let mut absent = state
            .pictures()
            .map(|id| (id, format!("{id}{IMAGE}")))
            .filter(|(_, name)| !here(name));
        for (id, name) in absent.by_ref().take(BATCH) {
            if let Some(image) = with_store(shared, |store| store.image(id))? {
                folder.put(&name, &image).await?;
            }
        }
        for entry in entries {
            let id = entry.name.strip_suffix(IMAGE);
            if id.is_some_and(|id| state.deleted_picture(id)) {
                folder.remove(&entry.name).await?;
            }
        }
        Ok(absent.next().is_some())
    }

    /// Reads some of the images that are missing here, once they are whole.
    async fn read_images(&mut self, folder: &Folder, entries: &[Entry], missing: &[(String, u64)]) {
        if !self.images.is_empty() {
            return;
        }
        let whole = missing.iter().filter(|(id, size)| {
            let name = format!("{id}{IMAGE}");
            entries
                .iter()
                .any(|entry| entry.name == name && entry.size == *size)
        });
        for (id, _) in whole.take(BATCH) {
            if let Ok(image) = folder.read(&format!("{id}{IMAGE}")).await
                && image.starts_with("data:image/")
            {
                self.images.insert(id.clone(), image);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const DAY: &str = "2026-12-23";

    struct Device {
        shared: Mutex<Option<Store>>,
        exchange: Exchange,
        folder: Folder,
    }

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mizu-{name}-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        path
    }

    impl Device {
        fn new(home: &Path) -> Self {
            Self {
                shared: Mutex::new(Some(Store::in_memory())),
                exchange: Exchange::default(),
                folder: Folder {
                    path: home.join("Sync"),
                },
            }
        }

        fn change(&self, apply: impl FnOnce(&mut Store) -> rusqlite::Result<()>) {
            with_store(&self.shared, apply).unwrap();
        }

        fn look(&mut self) -> Result<Report, String> {
            let look = self.exchange.look(&self.folder, &self.shared);
            tauri::async_runtime::block_on(look)
        }

        /// Takes everything that is there and returns the last report.
        fn meet(&mut self) -> Report {
            for _ in 0..20 {
                let report = self.look().unwrap();
                if !report.pending && self.exchange.settled.is_some() {
                    return report;
                }
                if report.pending {
                    self.exchange.join(&self.shared).unwrap();
                }
            }
            panic!("never settles");
        }

        fn records(&self) -> serde_json::Value {
            let records = with_store(&self.shared, |store| store.load()).unwrap();
            serde_json::to_value(records).unwrap()
        }

        fn pictures(&self) -> usize {
            with_store(&self.shared, |store| store.load_pictures(None))
                .unwrap()
                .len()
        }

        fn file(&self) -> PathBuf {
            let state = with_store(&self.shared, |store| store.state()).unwrap();
            self.folder.path.join(file_of(&state))
        }
    }

    fn write_memo(device: &Device, text: &str) {
        device.change(|store| store.save_memo(DAY, text));
    }

    #[test]
    fn devices_meet_in_the_folder() {
        let home = folder("meet");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        write_memo(&a, "Um");
        assert_eq!(a.meet().last, None);
        // More pictures than fit in one look.
        for index in 0..20 {
            let picture = json!({
                "id": format!("p{index}"), "day": DAY, "task": null,
                "image": format!("data:image/webp;base64,{index}"),
            });
            a.change(|store| store.save_picture(&serde_json::from_value(picture).unwrap()));
        }
        a.meet();
        let report = b.meet();
        assert!(report.last.is_some() && report.missing == 0 && report.problems.is_empty());
        assert_eq!(b.records(), a.records());
        assert_eq!(b.pictures(), 20);
        a.meet();

        // Nothing is written while nothing changes.
        let written = |device: &Device| fs::metadata(device.file()).unwrap().modified().unwrap();
        let before = (written(&a), written(&b));
        for _ in 0..3 {
            assert!(!a.look().unwrap().pending && !b.look().unwrap().pending);
        }
        assert_eq!((written(&a), written(&b)), before);

        b.change(|store| store.delete_picture("p3"));
        write_memo(&b, "Dois");
        b.meet();
        a.meet();
        assert_eq!(a.records()["memos"][DAY], "Dois");
        assert_eq!(a.pictures(), 19);
        assert!(!a.folder.path.join("p3.picture").exists());
        let drafts = fs::read_dir(&home).unwrap().count();
        assert_eq!(drafts, 1);
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn looks_travel_apart_from_the_records() {
        let home = folder("looks");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        a.meet();
        b.meet();
        // Without a look there is no file, and an older app only knows the ones of the records.
        assert_eq!(fs::read_dir(home.join("Sync")).unwrap().count(), 2);

        a.exchange.show(r#"{"look":1}"#.into());
        assert!(!a.look().unwrap().look);
        let report = b.look().unwrap();
        assert!(report.look && !report.pending && report.problems.is_empty());
        // It waits until the interface can take it, and comes once.
        assert!(b.look().unwrap().look);
        assert_eq!(b.exchange.take_looks(), [r#"{"look":1}"#]);
        assert!(!b.meet().look);

        // The same look is not written again after a restart, and an erased one is.
        let file = a.file().with_extension("look");
        let written = || fs::metadata(&file).unwrap().modified().unwrap();
        let before = written();
        a.exchange = Exchange::default();
        a.exchange.show(r#"{"look":1}"#.into());
        a.meet();
        assert_eq!(written(), before);
        fs::remove_file(&file).unwrap();
        a.meet();
        assert!(file.exists());

        fs::write(&file, r#"{"loo"#).unwrap();
        b.exchange.take_looks();
        let report = b.look().unwrap();
        assert_eq!(
            (report.look, report.problems),
            (false, vec![Problem::Unreadable])
        );
        a.exchange.show(r#"{"look":2}"#.into());
        a.meet();
        assert!(b.look().unwrap().look);
        assert_eq!(b.exchange.take_looks(), [r#"{"look":2}"#]);
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn files_and_images_still_arriving_are_read_later() {
        let home = folder("arriving");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        write_memo(&a, "Um");
        let picture = json!({ "id": "p", "day": DAY, "task": null, "image": "data:image/a" });
        a.change(|store| store.save_picture(&serde_json::from_value(picture).unwrap()));
        a.meet();
        let whole = fs::read_to_string(a.file()).unwrap();
        fs::write(a.file(), &whole[..whole.len() / 2]).unwrap();
        fs::write(home.join("Sync/p.picture"), "data:ima").unwrap();
        fs::write(
            home.join("Sync/newer.json"),
            r#"{"app":"mizu-sync","version":99}"#,
        )
        .unwrap();

        let report = b.look().unwrap();
        assert_eq!(report.problems, [Problem::Newer, Problem::Unreadable]);
        assert!(!report.pending);
        fs::write(a.file(), &whole).unwrap();
        let report = b.meet();
        assert_eq!((report.missing, report.problems), (1, vec![Problem::Newer]));
        assert_eq!(b.records()["memos"][DAY], "Um");
        fs::write(home.join("Sync/p.picture"), "data:image/a").unwrap();
        assert_eq!(b.meet().missing, 0);
        assert_eq!(b.pictures(), 1);
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn a_device_never_writes_over_another_with_its_name() {
        let home = folder("name");
        let mut a = Device::new(&home);
        a.meet();
        let first = a.file();
        // The database goes back to before the last changes, which are still in the folder.
        write_memo(&a, "Só na pasta");
        a.meet();
        let kept = fs::read_to_string(&first).unwrap();
        let state = State::parse(&kept).unwrap();
        let mut old = Device::new(&home);
        old.change(|store| store.take_name(&state.device));
        old.meet();
        assert_ne!(old.file(), first);
        assert_eq!(fs::read_to_string(&first).unwrap(), kept);
        assert_eq!(old.records()["memos"][DAY], "Só na pasta");
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn an_erased_folder_is_filled_again_and_erases_nothing() {
        let home = folder("erased");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        write_memo(&a, "Um");
        a.meet();
        b.meet();
        fs::remove_dir_all(home.join("Sync")).unwrap();
        a.meet();
        assert_eq!(b.meet().problems, []);
        assert_eq!(a.records()["memos"][DAY], "Um");
        assert_eq!(b.records()["memos"][DAY], "Um");
        assert!(a.file().exists() && b.file().exists());

        fs::remove_dir_all(home.join("Sync")).unwrap();
        fs::write(home.join("Sync"), "").unwrap();
        assert!(a.look().is_err());
        fs::remove_dir_all(&home).unwrap();
    }
}
