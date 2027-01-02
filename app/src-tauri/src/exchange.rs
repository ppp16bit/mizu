//! The folder that another program, like Syncthing, keeps equal on every device. Each device writes
//! one file with its own state and reads the ones of the others. Images and the looks the user keeps
//! are files of their own. So are the look of the app, which the interface stores and joins, and the
//! GIF or the video it shows.

use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsStr,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    state::{Joining, Problem, State},
    store::Store,
};

/// The files of records read or written at a time, so that many of them never fill the memory.
const BATCH: usize = 8;
const LOOK: &str = ".look";
/// The pieces of animated pictures read or written at a time, because each has more than 1 MB.
const PIECES: usize = 4;
const MOTION: &str = ".motion";
/// The most that `animation_pieces` takes in one piece.
const LARGEST_PIECE: u32 = 12_000_000;
/// Milliseconds that a file no look shows stays there, since that look can arrive after it.
const REST: i64 = 24 * 60 * 60 * 1000;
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

/// One piece of the file of an animated picture. Its name tells when all of them are there and whole.
#[derive(Debug, PartialEq)]
struct Piece {
    id: String,
    piece: u32,
    count: u32,
    size: u32,
}

impl Piece {
    fn name(&self) -> String {
        let Self {
            id,
            piece,
            count,
            size,
        } = self;
        format!("{id}-{piece}-{count}-{size}{MOTION}")
    }

    /// The piece in a file, once all of it arrived.
    fn whole(entry: &Entry) -> Option<Self> {
        let mut parts = entry.name.strip_suffix(MOTION)?.split('-');
        let found = Self {
            id: parts.next().filter(|id| is_animation(id))?.to_owned(),
            piece: parts.next()?.parse().ok()?,
            count: parts.next()?.parse().ok()?,
            size: parts.next()?.parse().ok()?,
        };
        (found.size <= LARGEST_PIECE
            && u64::from(found.size) == entry.size
            && found.piece < found.count
            && found.name() == entry.name)
            .then_some(found)
    }

    fn accepts(&self, data: &str) -> bool {
        data.len() == self.size as usize
            && data.split_once(";base64,").is_some_and(|(kind, _)| {
                kind == "data:image/gif" || kind.starts_with("data:video/")
            })
    }
}

fn is_animation(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The animated pictures that a look shows.
fn animations_of(look: &Value) -> BTreeSet<String> {
    let parts = look["parts"]
        .as_object()
        .into_iter()
        .flat_map(|parts| parts.values());
    parts
        .filter_map(|part| part["value"]["animation"].as_str())
        .filter(|id| is_animation(id))
        .map(str::to_owned)
        .collect()
}

/// What happened to the files of the animated pictures in one look at the folder.
#[derive(Default)]
struct Motion {
    more: bool,
    waiting: usize,
    unreadable: bool,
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
    files: BTreeMap<String, String>,
    published: String,
    /// Whether the looks the user keeps go too.
    with_looks: bool,
    /// The look of this device, once it has one to send.
    look: Option<String>,
    look_sent: bool,
    /// The files of the other looks, and the animated pictures that each one shows.
    seen_looks: BTreeMap<String, (Entry, BTreeSet<String>)>,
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
    /// Files of records that did not arrive yet.
    missing: usize,
    /// Animated pictures in use here whose file did not arrive yet.
    waiting: usize,
    /// Whether the next look already has something to send or to store.
    more: bool,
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
                    let age = data.modified()?.duration_since(UNIX_EPOCH)?;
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
        let animations = self.own_animations(shared)?;
        let motion = self
            .exchange_motion(folder, shared, &entries, &animations)
            .await?;
        if motion.unreadable {
            half.push(Problem::Unreadable);
        }
        self.drop_motion(folder, &entries, &state, &animations)
            .await?;
        let mut joining = self.joining(state.clone());
        let more = self
            .send_files(folder, shared, &entries, &state, &joining.missing)
            .await?
            || motion.more;
        self.read_files(folder, &entries, &joining.missing).await;
        if !self.files.is_empty() {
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
            waiting: motion.waiting,
            more,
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

    /// Without them, this device sends none of its looks and takes none of the others.
    pub fn share_looks(&mut self, with_looks: bool) {
        if self.with_looks != with_looks {
            *self = Self {
                with_looks,
                ..Self::default()
            };
        }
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
        let joining = with_store(shared, |store| store.join(&others, &self.files))?;
        self.files.clear();
        Ok(joining.joined.into_iter().collect())
    }

    fn joining(&self, state: State) -> Joining {
        let others: Vec<_> = self
            .others
            .values()
            .filter_map(|(_, file)| file.as_ref().ok())
            .collect();
        Joining::new(state, &others, &self.files)
    }

    /// What this device has to tell the others.
    fn state(&self, shared: &Mutex<Option<Store>>) -> Result<State, String> {
        let mut state = with_store(shared, |store| store.state())?;
        if !self.with_looks {
            state.leave_looks();
        }
        Ok(state)
    }

    /// Writes the file of this device when it is missing or no longer says what is here.
    async fn publish(
        &mut self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
        entries: &[Entry],
    ) -> Result<State, String> {
        let mut state = self.state(shared)?;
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
                with_store(shared, |store| store.rename_device())?;
                state = self.state(shared)?;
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
            let mut file = match folder.read(&entry.name).await {
                Ok(contents) => State::parse(&contents),
                Err(_) => Err(Problem::Unreadable),
            };
            if let (Ok(state), false) = (&mut file, self.with_looks) {
                state.leave_looks();
            }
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
            if self.knows_look(entry) || !entry.name.ends_with(LOOK) || entry.name == own {
                continue;
            }
            let look = folder.read(&entry.name).await.unwrap_or_default();
            match serde_json::from_str(&look) {
                Ok(parsed) => {
                    let seen = (entry.clone(), animations_of(&parsed));
                    self.seen_looks.insert(entry.name.clone(), seen);
                    self.new_looks.insert(entry.name.clone(), look);
                }
                Err(_) => {
                    // The rest can arrive with the size and the time of the look before it.
                    self.seen_looks.remove(&entry.name);
                    problems.push(Problem::Unreadable);
                }
            }
        }
        problems
    }

    fn knows_look(&self, entry: &Entry) -> bool {
        self.seen_looks
            .get(&entry.name)
            .is_some_and(|(seen, _)| seen == entry)
    }

    /// The animated pictures in the look of this device and in the ones it keeps, which may have come
    /// from another one.
    fn own_animations(&self, shared: &Mutex<Option<Store>>) -> Result<BTreeSet<String>, String> {
        let look = self.look.as_deref().unwrap_or_default();
        let mut own = serde_json::from_str(look)
            .map_or_else(|_| BTreeSet::new(), |look| animations_of(&look));
        if self.with_looks {
            let saved = with_store(shared, |store| store.saved_animations())?;
            own.extend(saved.into_iter().filter(|id| is_animation(id)));
        }
        Ok(own)
    }

    /// Sends the files of the animated pictures in use here, and stores the ones that are missing.
    async fn exchange_motion(
        &self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
        entries: &[Entry],
        own: &BTreeSet<String>,
    ) -> Result<Motion, String> {
        let mut motion = Motion::default();
        let mut turns = PIECES;
        for id in own {
            let here = with_store(shared, |store| store.animation_pieces(id))?;
            let stored = |piece| here.iter().any(|(other, _)| *other == piece);
            if !stored(0) {
                let mut there: Vec<_> = entries
                    .iter()
                    .filter_map(Piece::whole)
                    .filter(|piece| piece.id == *id && !stored(piece.piece))
                    .collect();
                there.sort_by_key(|piece| std::cmp::Reverse(piece.piece));
                let all = there
                    .first()
                    .is_some_and(|piece| there.len() + here.len() == piece.count as usize);
                motion.waiting += 1;
                for piece in there {
                    // The first one says that the file is whole.
                    if piece.piece == 0 && !all {
                        break;
                    }
                    if turns == 0 {
                        motion.more = true;
                        break;
                    }
                    turns -= 1;
                    let data = folder.read(&piece.name()).await.unwrap_or_default();
                    if !piece.accepts(&data) {
                        motion.unreadable = true;
                        break;
                    }
                    with_store(shared, |store| store.save_animation(id, piece.piece, &data))?;
                    if piece.piece == 0 {
                        motion.waiting -= 1;
                    }
                }
                continue;
            }
            let count = u32::try_from(here.len()).map_err(|error| error.to_string())?;
            for (piece, size) in here {
                let name = Piece {
                    id: id.clone(),
                    piece,
                    count,
                    size,
                }
                .name();
                if entries
                    .iter()
                    .any(|entry| entry.name == name && entry.size == u64::from(size))
                {
                    continue;
                }
                if turns == 0 {
                    motion.more = true;
                    break;
                }
                turns -= 1;
                if let Some(data) = with_store(shared, |store| store.animation(id, piece))? {
                    folder.put(&name, &data).await?;
                }
            }
        }
        Ok(motion)
    }

    /// Takes out the files of the animated pictures that no device shows anymore.
    async fn drop_motion(
        &self,
        folder: &Folder,
        entries: &[Entry],
        state: &State,
        own: &BTreeSet<String>,
    ) -> Result<(), String> {
        let own_look = look_of(state);
        let looks = entries
            .iter()
            .filter(|entry| entry.name.ends_with(LOOK) && entry.name != own_look);
        // A look that could not be read may show any of them.
        if self.look.is_none() || looks.clone().any(|entry| !self.knows_look(entry)) {
            return Ok(());
        }
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?;
        let now = i64::try_from(now.as_millis()).map_err(|error| error.to_string())?;
        for entry in entries {
            let Some(id) = entry
                .name
                .strip_suffix(MOTION)
                .and_then(|name| name.split('-').next())
                .filter(|id| is_animation(id))
            else {
                continue;
            };
            let shown = own.contains(id)
                || looks
                    .clone()
                    .any(|look| self.seen_looks[&look.name].1.contains(id));
            if !shown && now - entry.modified > REST {
                folder.remove(&entry.name).await?;
            }
        }
        Ok(())
    }

    /// Puts the images and the looks that this device keeps in the folder and takes out the deleted
    /// ones, unless another device took the deletion back and they are `missing` here. Returns whether
    /// there is more to do.
    async fn send_files(
        &self,
        folder: &Folder,
        shared: &Mutex<Option<Store>>,
        entries: &[Entry],
        state: &State,
        missing: &[(String, u64)],
    ) -> Result<bool, String> {
        let here = |name: &String| entries.iter().any(|entry| entry.name == *name);
        let mut absent = state.files().filter(|name| !here(name));
        for name in absent.by_ref().take(BATCH) {
            if let Some(contents) = with_store(shared, |store| store.file(&name))? {
                folder.put(&name, &contents).await?;
            }
        }
        for entry in entries {
            let returns = missing.iter().any(|(name, _)| *name == entry.name);
            if state.deleted_file(&entry.name) && !returns {
                folder.remove(&entry.name).await?;
            }
        }
        Ok(absent.next().is_some())
    }

    /// Reads some of the files that are missing here, once they are whole. All of them start with an
    /// image.
    async fn read_files(&mut self, folder: &Folder, entries: &[Entry], missing: &[(String, u64)]) {
        if !self.files.is_empty() {
            return;
        }
        let whole = missing.iter().filter(|(name, size)| {
            entries
                .iter()
                .any(|entry| entry.name == *name && entry.size == *size)
        });
        for (name, _) in whole.take(BATCH) {
            if let Ok(contents) = folder.read(name).await
                && contents.starts_with("data:image/")
            {
                self.files.insert(name.clone(), contents);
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

    fn sharing() -> Exchange {
        let mut exchange = Exchange::default();
        exchange.share_looks(true);
        exchange
    }

    impl Device {
        fn new(home: &Path) -> Self {
            Self {
                shared: Mutex::new(Some(Store::in_memory())),
                exchange: sharing(),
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

        /// Looks at the folder until there is nothing more to send, to store or to take.
        fn follow(&mut self) -> Report {
            for _ in 0..20 {
                let report = self.look().unwrap();
                if !report.more && self.exchange.take_looks().is_empty() {
                    return report;
                }
            }
            panic!("never ends");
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
        a.exchange = sharing();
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

    const GIF: &str = "0123456789abcdef0123456789abcdef";

    fn showing(animation: &str) -> String {
        json!({ "parts": { "lago": { "value": { "animation": animation } }, "owner": { "value": "lago" } } })
            .to_string()
    }

    fn motion_files(home: &Path) -> Vec<PathBuf> {
        let mut files: Vec<_> = fs::read_dir(home.join("Sync"))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.extension() == Some(OsStr::new("motion")))
            .collect();
        files.sort();
        files
    }

    fn pieces(device: &Device) -> Vec<u32> {
        let found = with_store(&device.shared, |store| store.animation_pieces(GIF)).unwrap();
        found.into_iter().map(|(piece, _)| piece).collect()
    }

    #[test]
    fn animated_pictures_follow_the_look() {
        let home = folder("motion");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        let data = |piece| format!("data:image/gif;base64,AAA{piece}");
        // One that no look shows is not sent, and neither is the rest of the preferences.
        for piece in 0..10 {
            a.change(|store| store.save_animation(GIF, piece, &data(piece)));
        }
        a.follow();
        assert!(motion_files(&home).is_empty());
        a.exchange.show(showing(GIF));
        assert!(a.look().unwrap().more);
        a.follow();
        let files = motion_files(&home);
        assert_eq!(files.len(), 10);

        // It waits for the pieces still on their way, and the first one is the last to be stored.
        let (first, half) = (fs::read(&files[0]).unwrap(), fs::read(&files[5]).unwrap());
        fs::remove_file(&files[0]).unwrap();
        fs::write(&files[5], &half[..9]).unwrap();
        b.exchange.show(showing(GIF));
        let report = b.follow();
        assert_eq!((report.waiting, report.problems.len()), (1, 0));
        assert_eq!(pieces(&b), [1, 2, 3, 4, 6, 7, 8, 9]);
        fs::write(&files[0], &first).unwrap();
        assert_eq!(b.follow().waiting, 1);
        assert!(!pieces(&b).contains(&0));
        // The same size with something else inside is not a piece.
        fs::write(&files[5], vec![b'x'; half.len()]).unwrap();
        assert_eq!(b.look().unwrap().problems, [Problem::Unreadable]);
        fs::write(&files[5], &half).unwrap();
        b.exchange = sharing();
        b.exchange.show(showing(GIF));
        assert_eq!(b.follow().waiting, 0);
        for piece in 0..10 {
            let arrived = with_store(&b.shared, |store| store.animation(GIF, piece)).unwrap();
            assert_eq!(arrived, Some(data(piece)));
        }
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn unused_animated_pictures_leave_the_folder() {
        let home = folder("unused");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        a.change(|store| store.save_animation(GIF, 0, "data:video/mp4;base64,AAAA"));
        a.exchange.show(showing(GIF));
        b.exchange.show(showing(GIF));
        a.follow();
        b.follow();
        a.follow();
        let age = || {
            let file = fs::File::options()
                .write(true)
                .open(&motion_files(&home)[0])
                .unwrap();
            let past = SystemTime::now() - std::time::Duration::from_hours(25);
            file.set_modified(past).unwrap();
        };
        // It stays while another device shows it, and for a day after that.
        age();
        a.exchange.show(showing(""));
        a.follow();
        assert_eq!(motion_files(&home).len(), 1);
        fs::write(&motion_files(&home)[0], "data:video/mp4;base64,AAAA").unwrap();
        b.exchange.show(showing(""));
        b.follow();
        a.follow();
        assert_eq!(motion_files(&home).len(), 1);
        age();
        a.follow();
        assert!(motion_files(&home).is_empty());
        // Chosen again, it goes back.
        a.exchange.show(showing(GIF));
        a.follow();
        assert_eq!(motion_files(&home).len(), 1);
        fs::remove_dir_all(&home).unwrap();
    }

    fn save_look(device: &Device, id: &str, name: &str, settings: &str) {
        let look = json!({
            "id": id, "name": name, "saved": 1, "settings": settings,
            "thumbnail": format!("data:image/webp;base64,{id}"),
        });
        device.change(|store| store.save_look(&serde_json::from_value(look).unwrap()));
    }

    fn look_names(device: &Device) -> Vec<String> {
        let looks = with_store(&device.shared, |store| store.looks()).unwrap();
        let looks = serde_json::to_value(looks).unwrap();
        let names = looks.as_array().unwrap().iter();
        names
            .map(|look| look["name"].as_str().unwrap().into())
            .collect()
    }

    #[test]
    fn saved_looks_travel_with_their_names_and_deletions() {
        let home = folder("saved");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        let settings = r#"{"theme":"ink","palette":"Névoa"}"#;
        save_look(&a, "l1", "Noite", settings);
        save_look(&a, "l2", "Praia à tarde", "{}");
        write_memo(&a, "Um");
        a.meet();
        // The name can come before the rest, which is not shown until it is whole.
        let file = home.join("Sync/l1.saved");
        let whole = fs::read(&file).unwrap();
        fs::write(&file, &whole[..30]).unwrap();
        assert_eq!(b.meet().missing, 1);
        assert_eq!(look_names(&b), ["Praia à tarde"]);
        fs::write(&file, &whole).unwrap();
        assert_eq!(b.meet().missing, 0);
        assert_eq!(look_names(&b), ["Noite", "Praia à tarde"]);
        let arrived = with_store(&b.shared, |store| store.look_settings("l1")).unwrap();
        assert_eq!(arrived, settings);
        // It knows that they came from elsewhere, and so does the first one after they came back.
        let foreign = |device: &Device| {
            let looks = with_store(&device.shared, |store| store.looks()).unwrap();
            let looks = serde_json::to_value(looks).unwrap();
            let looks = looks.as_array().unwrap().iter();
            looks.filter(|look| look["device"].is_string()).count()
        };
        a.meet();
        assert_eq!((foreign(&a), foreign(&b)), (0, 2));

        b.change(|store| store.rename_look("l1", "Madrugada"));
        b.change(|store| store.delete_look("l2"));
        b.meet();
        a.meet();
        assert_eq!(look_names(&a), ["Madrugada"]);
        assert!(!home.join("Sync/l2.saved").exists());
        // Taking back the deletion makes it return to both.
        save_look(&b, "l2", "Praia à tarde", "{}");
        b.meet();
        a.meet();
        assert_eq!(look_names(&a), ["Madrugada", "Praia à tarde"]);
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn a_device_can_keep_its_looks_to_itself() {
        let home = folder("apart");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        b.exchange.share_looks(false);
        save_look(&a, "l1", "Noite", "{}");
        save_look(&b, "l2", "Praia", "{}");
        write_memo(&a, "Um");
        a.meet();
        assert_eq!(b.meet().missing, 0);
        a.meet();
        assert_eq!(b.records()["memos"][DAY], "Um");
        assert_eq!(
            (look_names(&a), look_names(&b)),
            (vec!["Noite".into()], vec!["Praia".into()])
        );
        assert!(!home.join("Sync/l2.saved").exists());

        b.exchange.share_looks(true);
        b.meet();
        a.meet();
        assert_eq!(look_names(&a), ["Noite", "Praia"]);
        assert_eq!(look_names(&b), look_names(&a));

        // Leaving them out again erases nothing.
        b.exchange.share_looks(false);
        b.meet();
        a.meet();
        assert_eq!(look_names(&a), ["Noite", "Praia"]);
        assert_eq!(look_names(&b), look_names(&a));
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn saved_looks_bring_their_animated_pictures() {
        let home = folder("saved-motion");
        let (mut a, mut b) = (Device::new(&home), Device::new(&home));
        let data = "data:video/mp4;base64,AAAA";
        a.change(|store| store.save_animation(GIF, 0, data));
        save_look(&a, "l1", "Mar", &json!({ "animation": GIF }).to_string());
        a.meet();
        assert_eq!(motion_files(&home).len(), 1);
        b.meet();
        assert_eq!(b.meet().waiting, 0);
        assert_eq!(pieces(&b), [0]);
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
