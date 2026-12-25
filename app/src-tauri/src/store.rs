use std::{
    collections::BTreeMap,
    error::Error,
    ffi::OsStr,
    fs::File,
    io::{self, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::folder;

/// Each file takes the database from the previous version to its own.
const MIGRATIONS: [&str; 5] = [
    include_str!("schema/1.sql"),
    include_str!("schema/2.sql"),
    include_str!("schema/3.sql"),
    include_str!("schema/4.sql"),
    include_str!("schema/5.sql"),
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Icon {
    symbol: String,
    tone: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Plan {
    since: String,
    goal: i64,
    days: i64,
    active: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Habit {
    id: String,
    name: String,
    #[serde(flatten)]
    icon: Icon,
    unit: String,
    step: i64,
    plans: Vec<Plan>,
    /// Written only through `save_log`, except when a copy is restored.
    logs: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Task {
    id: String,
    name: String,
    #[serde(flatten)]
    icon: Icon,
    day: String,
    time: String,
    done: bool,
    series: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Series {
    id: String,
    name: String,
    #[serde(flatten)]
    icon: Icon,
    time: String,
    days: i64,
    month_day: i64,
    until: String,
    active: bool,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Records {
    habits: Vec<Habit>,
    tasks: Vec<Task>,
    series: Vec<Series>,
    manual_days: Vec<String>,
    memos: BTreeMap<String, String>,
}

/// Loaded one day at a time, because pictures weigh far more than the other records.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    id: String,
    day: String,
    image: String,
    task: Option<String>,
}

pub struct Store {
    db: Connection,
}

/// Creates the habit at the end of the list or updates it in place.
fn put_habit(db: &Connection, habit: &Habit) -> rusqlite::Result<()> {
    let icon = &habit.icon;
    db.execute(
        "INSERT INTO habits (id, name, symbol, tone, unit, step, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6,
                 (SELECT coalesce(max(position), -1) + 1 FROM habits))
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name, symbol = excluded.symbol, tone = excluded.tone, unit = excluded.unit,
           step = excluded.step",
        params![
            habit.id,
            habit.name,
            icon.symbol,
            icon.tone,
            habit.unit,
            habit.step
        ],
    )?;
    db.execute("DELETE FROM plans WHERE habit_id = ?1", [&habit.id])?;
    for plan in &habit.plans {
        db.execute(
            "INSERT INTO plans (habit_id, since, goal, days, active) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![habit.id, plan.since, plan.goal, plan.days, plan.active],
        )?;
    }
    Ok(())
}

fn put_log(db: &Connection, habit_id: &str, day: &str, value: i64) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO logs (habit_id, day, value) VALUES (?1, ?2, ?3)
         ON CONFLICT (habit_id, day) DO UPDATE SET value = excluded.value",
        params![habit_id, day, value],
    )?;
    Ok(())
}

/// Creates the task at the end of the list or updates it in place.
fn put_task(db: &Connection, task: &Task) -> rusqlite::Result<()> {
    let icon = &task.icon;
    db.execute(
        "INSERT INTO tasks (id, name, symbol, tone, day, time, done, series_id, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                 (SELECT coalesce(max(position), -1) + 1 FROM tasks))
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name, symbol = excluded.symbol, tone = excluded.tone, day = excluded.day,
           time = excluded.time, done = excluded.done, series_id = excluded.series_id",
        params![
            task.id,
            task.name,
            icon.symbol,
            icon.tone,
            task.day,
            task.time,
            task.done,
            task.series
        ],
    )?;
    Ok(())
}

fn put_series(db: &Connection, series: &Series) -> rusqlite::Result<()> {
    let icon = &series.icon;
    db.execute(
        "INSERT INTO series (id, name, symbol, tone, time, days, month_day, until, active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name, symbol = excluded.symbol, tone = excluded.tone, time = excluded.time,
           days = excluded.days, month_day = excluded.month_day, until = excluded.until,
           active = excluded.active",
        params![
            series.id,
            series.name,
            icon.symbol,
            icon.tone,
            series.time,
            series.days,
            series.month_day,
            series.until,
            series.active
        ],
    )?;
    Ok(())
}

fn put_manual_day(db: &Connection, day: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO manual_days (day) VALUES (?1) ON CONFLICT (day) DO NOTHING",
        [day],
    )?;
    Ok(())
}

fn put_memo(db: &Connection, day: &str, text: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO memos (day, text) VALUES (?1, ?2)
         ON CONFLICT (day) DO UPDATE SET text = excluded.text",
        [day, text],
    )?;
    Ok(())
}

fn put_picture(db: &Connection, picture: &Picture) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO pictures (id, day, image, task) VALUES (?1, ?2, ?3, ?4)",
        params![picture.id, picture.day, picture.image, picture.task],
    )?;
    Ok(())
}

fn icon(row: &rusqlite::Row) -> rusqlite::Result<Icon> {
    Ok(Icon {
        symbol: row.get("symbol")?,
        tone: row.get("tone")?,
    })
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, Box<dyn Error>> {
        let db = Connection::open(path)?;
        let version = Self::version(&db)?;
        // Keep the records as they were before the first change of format.
        let before = path.with_extension(format!("v{version}.db"));
        if (1..MIGRATIONS.len()).contains(&version) && !before.exists() {
            db.execute("VACUUM INTO ?1", [before.to_string_lossy()])?;
        }
        Self::prepare(db)
    }

    fn version(db: &Connection) -> rusqlite::Result<usize> {
        db.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .map(|version| version as usize)
    }

    fn prepare(mut db: Connection) -> Result<Self, Box<dyn Error>> {
        db.pragma_update(None, "foreign_keys", true)?;
        let version = Self::version(&db)?;
        let pending = MIGRATIONS
            .get(version..)
            .ok_or_else(|| format!("unsupported database version {version}"))?;
        let change = db.transaction()?;
        for migration in pending {
            change.execute_batch(migration)?;
        }
        change.commit()?;
        Ok(Self { db })
    }

    pub fn load(&self) -> rusqlite::Result<Records> {
        let mut habits = self
            .db
            .prepare("SELECT * FROM habits ORDER BY position")?
            .query_map([], |row| {
                Ok(Habit {
                    id: row.get("id")?,
                    name: row.get("name")?,
                    icon: icon(row)?,
                    unit: row.get("unit")?,
                    step: row.get("step")?,
                    plans: Vec::new(),
                    logs: BTreeMap::new(),
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut plans = self.db.prepare(
            "SELECT since, goal, days, active FROM plans WHERE habit_id = ?1 ORDER BY since",
        )?;
        let mut logs = self
            .db
            .prepare("SELECT day, value FROM logs WHERE habit_id = ?1")?;
        for habit in &mut habits {
            habit.plans = plans
                .query_map([&habit.id], |row| {
                    Ok(Plan {
                        since: row.get(0)?,
                        goal: row.get(1)?,
                        days: row.get(2)?,
                        active: row.get(3)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;
            habit.logs = logs
                .query_map([&habit.id], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
        }
        let tasks = self
            .db
            .prepare("SELECT * FROM tasks ORDER BY position")?
            .query_map([], |row| {
                Ok(Task {
                    id: row.get("id")?,
                    name: row.get("name")?,
                    icon: icon(row)?,
                    day: row.get("day")?,
                    time: row.get("time")?,
                    done: row.get("done")?,
                    series: row.get("series_id")?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let series = self
            .db
            .prepare("SELECT * FROM series ORDER BY id")?
            .query_map([], |row| {
                Ok(Series {
                    id: row.get("id")?,
                    name: row.get("name")?,
                    icon: icon(row)?,
                    time: row.get("time")?,
                    days: row.get("days")?,
                    month_day: row.get("month_day")?,
                    until: row.get("until")?,
                    active: row.get("active")?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let manual_days = self
            .db
            .prepare("SELECT day FROM manual_days ORDER BY day")?
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let memos = self
            .db
            .prepare("SELECT day, text FROM memos")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Records {
            habits,
            tasks,
            series,
            manual_days,
            memos,
        })
    }

    /// The pictures of one day, or all of them, in the order they were added.
    pub fn load_pictures(&self, day: Option<&str>) -> rusqlite::Result<Vec<Picture>> {
        self.db
            .prepare(
                "SELECT id, day, image, task FROM pictures WHERE ?1 IS NULL OR day = ?1 ORDER BY rowid",
            )?
            .query_map([day], |row| {
                Ok(Picture {
                    id: row.get(0)?,
                    day: row.get(1)?,
                    image: row.get(2)?,
                    task: row.get(3)?,
                })
            })?
            .collect()
    }

    pub fn picture_days(&self) -> rusqlite::Result<Vec<String>> {
        self.db
            .prepare("SELECT DISTINCT day FROM pictures ORDER BY day")?
            .query_map([], |row| row.get(0))?
            .collect()
    }

    pub fn save_picture(&self, picture: &Picture) -> rusqlite::Result<()> {
        put_picture(&self.db, picture)
    }

    pub fn link_picture(&self, id: &str, task: Option<&str>) -> rusqlite::Result<()> {
        self.db.execute(
            "UPDATE pictures SET task = ?2 WHERE id = ?1",
            params![id, task],
        )?;
        Ok(())
    }

    pub fn delete_picture(&self, id: &str) -> rusqlite::Result<()> {
        self.db
            .execute("DELETE FROM pictures WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Stores the text of the day. A blank one leaves nothing behind.
    pub fn save_memo(&self, day: &str, text: &str) -> rusqlite::Result<()> {
        if text.trim().is_empty() {
            self.db.execute("DELETE FROM memos WHERE day = ?1", [day])?;
            return Ok(());
        }
        put_memo(&self.db, day, text)
    }

    pub fn save_habit(&mut self, habit: &Habit) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        put_habit(&change, habit)?;
        change.commit()
    }

    /// Deletes the habit and its whole history.
    pub fn delete_habit(&mut self, id: &str) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        change.execute("DELETE FROM logs WHERE habit_id = ?1", [id])?;
        change.execute("DELETE FROM plans WHERE habit_id = ?1", [id])?;
        change.execute("DELETE FROM habits WHERE id = ?1", [id])?;
        change.commit()
    }

    pub fn save_log(&self, habit_id: &str, day: &str, value: i64) -> rusqlite::Result<()> {
        put_log(&self.db, habit_id, day, value)
    }

    pub fn save_task(&self, task: &Task) -> rusqlite::Result<()> {
        put_task(&self.db, task)
    }

    pub fn delete_task(&self, id: &str) -> rusqlite::Result<()> {
        self.db.execute("DELETE FROM tasks WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Saves the series and replaces the `removed` occurrences with `tasks`.
    pub fn save_series(
        &mut self,
        series: &Series,
        removed: &[String],
        tasks: &[Task],
    ) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        put_series(&change, series)?;
        for id in removed {
            change.execute("DELETE FROM tasks WHERE id = ?1", [id])?;
        }
        for task in tasks {
            put_task(&change, task)?;
        }
        change.commit()
    }

    /// Replaces every record with the ones of a copy, or changes nothing if any is invalid.
    pub fn restore(&mut self, records: &Records, pictures: &[Picture]) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        for table in [
            "logs",
            "plans",
            "habits",
            "tasks",
            "series",
            "manual_days",
            "memos",
            "pictures",
        ] {
            change.execute(&format!("DELETE FROM {table}"), [])?;
        }
        for habit in &records.habits {
            put_habit(&change, habit)?;
            for (day, value) in &habit.logs {
                put_log(&change, &habit.id, day, *value)?;
            }
        }
        for series in &records.series {
            put_series(&change, series)?;
        }
        for task in &records.tasks {
            put_task(&change, task)?;
        }
        for day in &records.manual_days {
            put_manual_day(&change, day)?;
        }
        for (day, text) in &records.memos {
            put_memo(&change, day, text)?;
        }
        for picture in pictures {
            put_picture(&change, picture)?;
        }
        change.commit()
    }

    pub fn order_habits(&mut self, ids: &[String]) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        for (position, id) in ids.iter().enumerate() {
            change.execute(
                "UPDATE habits SET position = ?2 WHERE id = ?1",
                params![id, position as i64],
            )?;
        }
        change.commit()
    }

    /// Stores the order of the whole task list and keeps `day` out of clock order.
    pub fn order_tasks(&mut self, ids: &[String], day: &str) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        for (position, id) in ids.iter().enumerate() {
            change.execute(
                "UPDATE tasks SET position = ?2 WHERE id = ?1",
                params![id, position as i64],
            )?;
        }
        put_manual_day(&change, day)?;
        change.commit()
    }

    pub fn order_by_time(&self, day: &str) -> rusqlite::Result<()> {
        self.db
            .execute("DELETE FROM manual_days WHERE day = ?1", [day])?;
        Ok(())
    }
}

/// Writes a new file and never replaces an earlier copy of the same day.
pub fn write_copy(folder: &Path, day: &str, contents: &str) -> io::Result<PathBuf> {
    std::fs::create_dir_all(folder)?;
    let mut number = 1;
    loop {
        let suffix = if number == 1 {
            String::new()
        } else {
            format!("-{number}")
        };
        let path = folder.join(format!("mizu-{day}{suffix}.json"));
        match File::create_new(&path) {
            Ok(mut file) => {
                file.write_all(contents.as_bytes())?;
                file.sync_all()?;
                return Ok(path);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => number += 1,
            Err(error) => return Err(error),
        }
    }
}

/// Automatic copies kept in the folder. The other ones are never removed.
const DAILY_COPIES: usize = 14;

fn is_daily(name: &str) -> bool {
    name.strip_prefix("mizu-auto-")
        .and_then(|name| name.strip_suffix(".json"))
        .is_some_and(folder::is_day)
}

/// Writes the automatic copy of a day and then removes the oldest automatic ones.
pub fn write_daily_copy(folder: &Path, day: &str, contents: &str) -> io::Result<()> {
    if !folder::is_day(day) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "invalid day"));
    }
    std::fs::create_dir_all(folder)?;
    // Only a finished file gets the name, so a failure never leaves half a copy.
    let path = folder.join(format!("mizu-auto-{day}.json"));
    let draft = path.with_extension("tmp");
    let mut file = File::create(&draft)?;
    file.write_all(contents.as_bytes())?;
    file.sync_all()?;
    std::fs::rename(draft, path)?;
    let mut names = Vec::new();
    for entry in std::fs::read_dir(folder)? {
        if let Ok(name) = entry?.file_name().into_string()
            && is_daily(&name)
        {
            names.push(name);
        }
    }
    // The names end with the day, so their order is the one of the days.
    names.sort();
    for name in names.iter().rev().skip(DAILY_COPIES) {
        std::fs::remove_file(folder.join(name))?;
    }
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct SavedCopy {
    name: String,
    /// Milliseconds since 1970, as the interface counts them.
    saved: u64,
}

/// The copies in the folder, from the newest to the oldest.
pub fn list_copies(folder: &Path) -> Result<Vec<SavedCopy>, Box<dyn Error>> {
    let entries = match std::fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut copies = Vec::new();
    for entry in entries {
        let entry = entry?;
        if let Ok(name) = entry.file_name().into_string()
            && name.ends_with(".json")
        {
            let age = entry.metadata()?.modified()?.duration_since(UNIX_EPOCH)?;
            let saved = u64::try_from(age.as_millis())?;
            copies.push(SavedCopy { name, saved });
        }
    }
    copies.sort_by(|a, b| (b.saved, &b.name).cmp(&(a.saved, &a.name)));
    Ok(copies)
}

/// Reads one of the listed copies and nothing outside their folder.
pub fn read_copy(folder: &Path, name: &str) -> io::Result<String> {
    if !name.ends_with(".json") || Path::new(name).file_name() != Some(OsStr::new(name)) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "invalid name"));
    }
    std::fs::read_to_string(folder.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::prepare(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn icon() -> Icon {
        Icon {
            symbol: "drop".into(),
            tone: 1,
        }
    }

    fn plan(since: &str, goal: i64) -> Plan {
        Plan {
            since: since.into(),
            goal,
            days: 127,
            active: true,
        }
    }

    fn habit(id: &str) -> Habit {
        Habit {
            id: id.into(),
            name: "Ler".into(),
            icon: icon(),
            unit: "pages".into(),
            step: 5,
            plans: vec![plan("2026-12-23", 20)],
            logs: BTreeMap::new(),
        }
    }

    fn task(id: &str) -> Task {
        Task {
            id: id.into(),
            name: "Mercado".into(),
            icon: icon(),
            day: "2026-12-23".into(),
            time: "18:30".into(),
            done: false,
            series: None,
        }
    }

    fn series(id: &str) -> Series {
        Series {
            id: id.into(),
            name: "Mercado".into(),
            icon: icon(),
            time: String::new(),
            days: 1,
            month_day: 0,
            until: "2027-12-23".into(),
            active: true,
        }
    }

    fn picture(id: &str, day: &str) -> Picture {
        Picture {
            id: id.into(),
            day: day.into(),
            image: "data:image/webp;base64,AAAA".into(),
            task: None,
        }
    }

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mizu-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn records_survive_reopening() {
        let folder = folder("reopen");
        let path = folder.join("mizu.db");
        let mut first = Store::open(&path).unwrap();
        first.save_habit(&habit("a")).unwrap();
        first.save_log("a", "2026-12-23", 5).unwrap();
        first.save_log("a", "2026-12-23", 10).unwrap();
        first.save_task(&task("t")).unwrap();
        let before = first.load().unwrap();
        drop(first);

        let after = Store::open(&path).unwrap().load().unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!(after, before);
        assert_eq!(after.habits[0].logs["2026-12-23"], 10);
        assert_eq!(after.tasks, [task("t")]);
    }

    #[test]
    fn editing_keeps_logs_and_position() {
        let mut store = store();
        store.save_habit(&habit("a")).unwrap();
        store.save_habit(&habit("b")).unwrap();
        store.save_log("a", "2026-12-22", 5).unwrap();
        let mut renamed = habit("a");
        renamed.name = "Ler HQs".into();
        renamed.plans.push(plan("2026-12-24", 30));
        store.save_habit(&renamed).unwrap();

        let habits = store.load().unwrap().habits;
        assert_eq!(habits[0].name, "Ler HQs");
        assert_eq!(habits[0].logs["2026-12-22"], 5);
        assert_eq!(habits[0].plans, renamed.plans);
        assert_eq!(habits[1].id, "b");
    }

    #[test]
    fn manual_order_is_kept_until_reset() {
        let mut store = store();
        for id in ["a", "b", "c"] {
            store.save_habit(&habit(id)).unwrap();
            store.save_task(&task(id)).unwrap();
        }
        let ids = ["c", "a", "b"].map(String::from);
        store.order_habits(&ids).unwrap();
        store.order_tasks(&ids, "2026-12-23").unwrap();
        let records = store.load().unwrap();
        assert!(records.habits.iter().map(|item| &item.id).eq(&ids));
        assert!(records.tasks.iter().map(|item| &item.id).eq(&ids));
        assert_eq!(records.manual_days, ["2026-12-23"]);

        store.order_by_time("2026-12-23").unwrap();
        assert!(store.load().unwrap().manual_days.is_empty());
    }

    #[test]
    fn invalid_values_are_rejected() {
        let mut store = store();
        store.save_habit(&habit("a")).unwrap();
        assert!(store.save_log("a", "2026-02-30", 5).is_err());
        assert!(store.save_log("a", "2026-12-23", -1).is_err());
        assert!(store.save_log("missing", "2026-12-23", 5).is_err());
        let edits: [fn(&mut Task); 4] = [
            |task| task.name = "  ".into(),
            |task| task.time = "25:00".into(),
            |task| task.day = "now".into(),
            |task| task.icon.tone = 4,
        ];
        for edit in edits {
            let mut invalid = task("t");
            edit(&mut invalid);
            assert!(store.save_task(&invalid).is_err(), "{invalid:?}");
        }
        assert!(store.load().unwrap().tasks.is_empty());
    }

    #[test]
    fn newer_databases_are_left_alone() {
        let db = Connection::open_in_memory().unwrap();
        db.pragma_update(None, "user_version", MIGRATIONS.len() as i64 + 1)
            .unwrap();
        assert!(Store::prepare(db).is_err());
    }

    #[test]
    fn first_format_is_upgraded_with_a_copy() {
        let folder = folder("upgrade");
        let path = folder.join("mizu.db");
        let old = Connection::open(&path).unwrap();
        old.execute_batch(MIGRATIONS[0]).unwrap();
        old.execute_batch(
            "INSERT INTO habits VALUES
               ('a', 'Ler', 'drop', 'fill', '#112233', 1, 'pages', 20, 5, '2026-12-01', 0);
             INSERT INTO logs VALUES ('a', '2026-12-02', 10);
             INSERT INTO tasks VALUES
               ('t', 'Mercado', 'drop', 'soft', '', 1, '2026-12-23', '18:30', 0, 0);",
        )
        .unwrap();
        drop(old);

        let records = Store::open(&path).unwrap().load().unwrap();
        assert_eq!(records.habits[0].plans, [plan("2026-12-01", 20)]);
        assert_eq!(records.habits[0].logs["2026-12-02"], 10);
        assert_eq!(records.tasks, [task("t")]);
        let copy = Connection::open(folder.join("mizu.v1.db")).unwrap();
        assert_eq!(Store::version(&copy).unwrap(), 1);
        let goal: i64 = copy
            .query_row("SELECT goal FROM habits", [], |row| row.get(0))
            .unwrap();
        assert_eq!(goal, 20);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn deleting_a_habit_takes_only_its_history() {
        let mut store = store();
        for id in ["a", "b"] {
            store.save_habit(&habit(id)).unwrap();
            store.save_log(id, "2026-12-23", 5).unwrap();
        }
        store.delete_habit("a").unwrap();
        let habits = store.load().unwrap().habits;
        assert_eq!(habits.len(), 1);
        assert_eq!(habits[0].id, "b");
        assert_eq!(habits[0].logs["2026-12-23"], 5);
    }

    #[test]
    fn a_series_replaces_its_occurrences_at_once() {
        let mut store = store();
        let occurrence = |id: &str| Task {
            series: Some("s".into()),
            ..task(id)
        };
        assert!(store.save_task(&occurrence("orphan")).is_err());
        store
            .save_series(&series("s"), &[], &[occurrence("a"), occurrence("b")])
            .unwrap();
        store.save_task(&task("single")).unwrap();

        let mut invalid = occurrence("c");
        invalid.day = "2026-02-30".into();
        let removed = ["a", "b"].map(String::from);
        assert!(
            store
                .save_series(&series("s"), &removed, &[invalid])
                .is_err()
        );
        assert_eq!(store.load().unwrap().tasks.len(), 3);

        let mut ended = series("s");
        ended.active = false;
        store.save_series(&ended, &removed[1..], &[]).unwrap();
        store.delete_task("single").unwrap();
        let records = store.load().unwrap();
        assert_eq!(records.tasks, [occurrence("a")]);
        assert_eq!(records.series, [ended]);
    }

    #[test]
    fn a_day_keeps_its_text_and_pictures() {
        let store = store();
        store.save_memo("2026-12-23", "Um").unwrap();
        store
            .save_memo("2026-12-23", "Dois\nhttps://a.com")
            .unwrap();
        store.save_memo("2026-12-24", "Outro").unwrap();
        store.save_memo("2026-12-24", " \n").unwrap();
        let memos = store.load().unwrap().memos;
        assert_eq!(memos.len(), 1);
        assert_eq!(memos["2026-12-23"], "Dois\nhttps://a.com");
        assert!(store.save_memo("2026-02-30", "x").is_err());
        assert!(store.save_memo("2026-12-23", &"x".repeat(20_001)).is_err());

        let [b, a, c] = [("b", 23), ("a", 23), ("c", 25)]
            .map(|(id, day)| picture(id, &format!("2026-12-{day}")));
        for item in [&b, &a, &c] {
            store.save_picture(item).unwrap();
        }
        let days = ["2026-12-23", "2026-12-25"];
        assert_eq!(store.picture_days().unwrap(), days);
        assert_eq!(store.load_pictures(Some(days[0])).unwrap(), [b, a.clone()]);
        store.delete_picture("b").unwrap();
        store.link_picture("c", Some("t")).unwrap();
        let linked = Picture {
            task: Some("t".into()),
            ..c.clone()
        };
        assert_eq!(store.load_pictures(None).unwrap(), [a.clone(), linked]);
        store.link_picture("c", None).unwrap();
        assert_eq!(store.load_pictures(None).unwrap(), [a, c]);
    }

    #[test]
    fn a_copy_restores_everything_or_nothing() {
        let mut first = store();
        first.save_habit(&habit("b")).unwrap();
        first.save_habit(&habit("a")).unwrap();
        first.save_log("a", "2026-12-23", 5).unwrap();
        let mut occurrence = task("t");
        occurrence.series = Some("s".into());
        first.save_series(&series("s"), &[], &[occurrence]).unwrap();
        first.order_tasks(&["t".into()], "2026-12-23").unwrap();
        first.save_memo("2026-12-23", "Um dia calmo").unwrap();
        let mut pictures = [picture("p", "2026-12-23")];
        pictures[0].task = Some("t".into());
        let mut records = first.load().unwrap();

        let mut second = store();
        second.save_task(&task("other")).unwrap();
        second.save_picture(&picture("old", "2026-12-20")).unwrap();
        second.restore(&records, &pictures).unwrap();
        assert_eq!(second.load().unwrap(), records);
        assert_eq!(second.load_pictures(None).unwrap(), pictures);

        let mut invalid = picture("q", "2026-12-23");
        invalid.image = "https://example.com/a.png".into();
        assert!(second.restore(&records, &[invalid]).is_err());
        assert_eq!(second.load_pictures(None).unwrap(), pictures);
        records.tasks[0].name = String::new();
        assert!(first.restore(&records, &[]).is_err());
        assert_eq!(first.load().unwrap(), second.load().unwrap());
    }

    #[test]
    fn copies_are_listed_and_read() {
        let folder = folder("listed");
        assert!(list_copies(&folder.join("missing")).unwrap().is_empty());
        for (name, seconds) in [("old.json", 10), ("new.json", 20), ("notes.md", 30)] {
            let file = File::create(folder.join(name)).unwrap();
            let time = UNIX_EPOCH + std::time::Duration::from_secs(seconds);
            file.set_modified(time).unwrap();
        }
        let copies = list_copies(&folder).unwrap();
        let names: Vec<_> = copies.iter().map(|copy| copy.name.as_str()).collect();
        assert_eq!(names, ["new.json", "old.json"]);
        assert_eq!(copies[0].saved, 20_000);
        assert_eq!(read_copy(&folder, "new.json").unwrap(), "");
        for outside in ["../new.json", "/etc/new.json", "notes.md", ""] {
            assert!(read_copy(&folder, outside).is_err());
        }
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn only_old_automatic_copies_are_removed() {
        let folder = folder("daily");
        let others = ["mizu-2026-01-01.json", "mizu-auto-mine.json", "notes.md"];
        for name in others {
            std::fs::write(folder.join(name), "mine").unwrap();
        }
        for day in 1..=16 {
            write_daily_copy(&folder, &format!("2026-12-{day:02}"), "daily").unwrap();
        }
        assert!(write_daily_copy(&folder, "../secret", "").is_err());
        let exists = |name: &str| folder.join(name).exists();
        assert!(others.into_iter().all(exists));
        assert!(!exists("mizu-auto-2026-12-02.json"));
        assert!(exists("mizu-auto-2026-12-03.json"));
        assert!(exists("mizu-auto-2026-12-16.json"));
        assert_eq!(
            std::fs::read_dir(&folder).unwrap().count(),
            14 + others.len()
        );
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn copies_never_replace_each_other() {
        let folder = folder("copies");
        let first = write_copy(&folder, "2026-12-23", "one").unwrap();
        let second = write_copy(&folder, "2026-12-23", "two").unwrap();
        assert_eq!(first, folder.join("mizu-2026-12-23.json"));
        assert_eq!(second, folder.join("mizu-2026-12-23-2.json"));
        assert_eq!(std::fs::read_to_string(first).unwrap(), "one");
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
