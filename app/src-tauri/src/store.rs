use std::{
    collections::{BTreeMap, HashSet},
    error::Error,
    ffi::OsStr,
    fs::File,
    io::{self, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::{
    folder,
    history::{self, FROM_COPY, HABITS, LOOKS, MANUAL_DAYS, PICTURES, SERIES, TASKS, Table},
    state::{self, Joining, State},
};

/// Each file takes the database from the previous version to its own.
const MIGRATIONS: [&str; 11] = [
    include_str!("schema/1.sql"),
    include_str!("schema/2.sql"),
    include_str!("schema/3.sql"),
    include_str!("schema/4.sql"),
    include_str!("schema/5.sql"),
    include_str!("schema/6.sql"),
    include_str!("schema/7.sql"),
    include_str!("schema/8.sql"),
    include_str!("schema/9.sql"),
    include_str!("schema/10.sql"),
    include_str!("schema/11.sql"),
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
    /// What was written about each day, only through `save_note`, with the same exception.
    notes: BTreeMap<String, String>,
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

/// A look the user keeps. The settings weigh as much as their picture, so a list has none of them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Look {
    id: String,
    name: String,
    saved: i64,
    thumbnail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    settings: Option<String>,
    /// Where it was saved, unless it was here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    device: Option<String>,
}

pub struct Store {
    db: Connection,
}

/// Creates the habit at the end of the list or updates it in place. As in every function below, `now`
/// dates what changes.
fn put_habit(db: &Connection, now: &str, habit: &Habit) -> rusqlite::Result<()> {
    let icon = &habit.icon;
    history::track(db, &HABITS, &habit.id, now, || {
        db.execute(
            "INSERT INTO habits (id, name, symbol, tone, unit, step, position)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6,
                     (SELECT coalesce(max(position), -1) + 1 FROM habits))
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, symbol = excluded.symbol, tone = excluded.tone,
               unit = excluded.unit, step = excluded.step",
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
    })
}

/// Makes the total of the day be `value`, by changing only what this device added to it.
fn put_log(
    db: &Connection,
    now: &str,
    habit_id: &str,
    day: &str,
    value: i64,
) -> rusqlite::Result<()> {
    if !(0..=9999).contains(&value) {
        return Err(rusqlite::Error::IntegralValueOutOfRange(2, value));
    }
    let total: Option<i64> = db
        .query_row(
            "SELECT value FROM logs WHERE habit_id = ?1 AND day = ?2",
            [habit_id, day],
            |row| row.get(0),
        )
        .optional()?;
    if total == Some(value) {
        return Ok(());
    }
    db.execute(
        "INSERT INTO shares (habit_id, day, device, value, moment)
         SELECT ?1, ?2, id, ?3 - (SELECT coalesce(sum(value), 0) FROM shares
                                  WHERE habit_id = ?1 AND day = ?2 AND device <> device.id), ?4
         FROM device WHERE true
         ON CONFLICT (habit_id, day, device) DO UPDATE SET
           value = excluded.value, moment = excluded.moment",
        params![habit_id, day, value, now],
    )?;
    Ok(())
}

/// Creates the task at the end of the list or updates it in place.
fn put_task(db: &Connection, now: &str, task: &Task) -> rusqlite::Result<()> {
    let icon = &task.icon;
    history::track(db, &TASKS, &task.id, now, || {
        db.execute(
            "INSERT INTO tasks (id, name, symbol, tone, day, time, done, series_id, position)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                     (SELECT coalesce(max(position), -1) + 1 FROM tasks))
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, symbol = excluded.symbol, tone = excluded.tone,
               day = excluded.day, time = excluded.time, done = excluded.done,
               series_id = excluded.series_id",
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
    })
}

/// With `cut`, the rule changed and replaced what was still to be done from that day on.
fn put_series(
    db: &Connection,
    now: &str,
    series: &Series,
    cut: Option<&str>,
) -> rusqlite::Result<()> {
    let icon = &series.icon;
    history::track(db, &SERIES, &series.id, now, || {
        db.execute(
            "INSERT INTO series (id, name, symbol, tone, time, days, month_day, until, active)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, symbol = excluded.symbol, tone = excluded.tone,
               time = excluded.time, days = excluded.days, month_day = excluded.month_day,
               until = excluded.until, active = excluded.active",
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
        if let Some(day) = cut {
            db.execute(
                "UPDATE series SET cut_day = ?2, cut_moment = ?3 WHERE id = ?1",
                [&series.id, day, now],
            )?;
        }
        Ok(())
    })
}

fn put_manual_day(db: &Connection, now: &str, day: &str) -> rusqlite::Result<()> {
    history::track(db, &MANUAL_DAYS, day, now, || {
        db.execute(
            "INSERT INTO manual_days (day) VALUES (?1) ON CONFLICT (day) DO NOTHING",
            [day],
        )?;
        Ok(())
    })
}

/// Stores the text of the day. A blank one stays as an empty text, which marks that it was erased.
fn put_memo(db: &Connection, day: &str, text: &str) -> rusqlite::Result<()> {
    let text = if text.trim().is_empty() { "" } else { text };
    let before: Option<String> = db
        .query_row("SELECT text FROM memos WHERE day = ?1", [day], |row| {
            row.get(0)
        })
        .optional()?;
    if before.as_deref().unwrap_or_default() == text {
        return Ok(());
    }
    db.execute(
        "INSERT INTO memos (day, text, versions) SELECT ?1, ?2, json_object(id, clock) FROM device
         WHERE true
         ON CONFLICT (day) DO UPDATE SET
           text = excluded.text, versions = json_patch(versions, excluded.versions)",
        [day, text],
    )?;
    Ok(())
}

/// Stores the text of a habit on a day, like the one of the day itself.
fn put_note(db: &Connection, habit_id: &str, day: &str, text: &str) -> rusqlite::Result<()> {
    let text = if text.trim().is_empty() { "" } else { text };
    let before: Option<String> = db
        .query_row(
            "SELECT text FROM notes WHERE habit_id = ?1 AND day = ?2",
            [habit_id, day],
            |row| row.get(0),
        )
        .optional()?;
    if before.as_deref().unwrap_or_default() == text {
        return Ok(());
    }
    db.execute(
        "INSERT INTO notes (habit_id, day, text, versions)
         SELECT ?1, ?2, ?3, json_object(id, clock) FROM device WHERE true
         ON CONFLICT (habit_id, day) DO UPDATE SET
           text = excluded.text, versions = json_patch(versions, excluded.versions)",
        [habit_id, day, text],
    )?;
    Ok(())
}

fn put_picture(db: &Connection, now: &str, picture: &Picture) -> rusqlite::Result<()> {
    history::track(db, &PICTURES, &picture.id, now, || {
        // An image never changes, only what it is about.
        db.execute(
            "INSERT INTO pictures (id, day, image, task, position)
             VALUES (?1, ?2, ?3, ?4, (SELECT coalesce(max(position), -1) + 1 FROM pictures))
             ON CONFLICT (id) DO UPDATE SET day = excluded.day, task = excluded.task",
            params![picture.id, picture.day, picture.image, picture.task],
        )?;
        Ok(())
    })
}

/// Deletes the record and, with a habit, its whole history.
fn remove(db: &Connection, now: &str, table: &Table, id: &str) -> rusqlite::Result<()> {
    history::track(db, table, id, now, || {
        if table.name == HABITS.name {
            db.execute("DELETE FROM shares WHERE habit_id = ?1", [id])?;
            db.execute("DELETE FROM notes WHERE habit_id = ?1", [id])?;
            db.execute("DELETE FROM plans WHERE habit_id = ?1", [id])?;
        }
        db.execute(
            &format!("DELETE FROM {} WHERE {} = ?1", table.name, table.key),
            [id],
        )?;
        Ok(())
    })
}

/// Puts the records in the order of `ids`, in the places they already have among the others.
fn arrange(db: &Connection, now: &str, table: &Table, ids: &[&str]) -> rusqlite::Result<()> {
    let mut read = db.prepare(&format!(
        "SELECT position FROM {} WHERE id = ?1",
        table.name
    ))?;
    let mut places = Vec::new();
    for id in ids {
        places.push(read.query_row([id], |row| row.get::<_, i64>(0))?);
    }
    places.sort_unstable();
    let mut next = i64::MIN;
    for (id, place) in ids.iter().zip(places) {
        // Records created apart can share a place.
        let position = place.max(next);
        next = position + 1;
        db.execute(
            &format!("UPDATE {} SET position = ?2 WHERE id = ?1", table.name),
            params![id, position],
        )?;
        // The last arrangement counts as a whole, even for what stayed in place.
        history::touch(db, table, id, "position", now)?;
    }
    Ok(())
}

/// Arranges the whole list only when it has another order.
fn arrange_as(db: &Connection, now: &str, table: &Table, ids: &[&str]) -> rusqlite::Result<()> {
    let current: Vec<String> = db
        .prepare(&format!(
            "SELECT id FROM {} ORDER BY position, id",
            table.name
        ))?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    if current == ids {
        return Ok(());
    }
    arrange(db, now, table, ids)
}

fn ids(db: &Connection, table: &Table) -> rusqlite::Result<Vec<String>> {
    db.prepare(&format!("SELECT {} FROM {}", table.key, table.name))?
        .query_map([], |row| row.get(0))?
        .collect()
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
            .prepare("SELECT * FROM habits ORDER BY position, id")?
            .query_map([], |row| {
                Ok(Habit {
                    id: row.get("id")?,
                    name: row.get("name")?,
                    icon: icon(row)?,
                    unit: row.get("unit")?,
                    step: row.get("step")?,
                    plans: Vec::new(),
                    logs: BTreeMap::new(),
                    notes: BTreeMap::new(),
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut plans = self.db.prepare(
            "SELECT since, goal, days, active FROM plans WHERE habit_id = ?1 ORDER BY since",
        )?;
        let mut logs = self
            .db
            .prepare("SELECT day, value FROM logs WHERE habit_id = ?1")?;
        let mut notes = self
            .db
            .prepare("SELECT day, text FROM notes WHERE habit_id = ?1 AND text <> ''")?;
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
            habit.notes = notes
                .query_map([&habit.id], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
        }
        let tasks = self
            .db
            .prepare("SELECT * FROM tasks ORDER BY position, id")?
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
            // An ended series is only of use to the tasks it left.
            .prepare(
                "SELECT * FROM series
                 WHERE active OR id IN (SELECT series_id FROM tasks) ORDER BY id",
            )?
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
            .prepare("SELECT day, text FROM memos WHERE text <> ''")?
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
                "SELECT id, day, image, task FROM pictures WHERE ?1 IS NULL OR day = ?1
                 ORDER BY position, id",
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

    /// Runs one change, all of it or nothing, with the moment that dates it.
    fn change(
        &mut self,
        apply: impl FnOnce(&Transaction, &str) -> rusqlite::Result<()>,
    ) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        let now = history::next_moment(&change)?;
        apply(&change, &now)?;
        change.commit()
    }

    pub fn save_picture(&mut self, picture: &Picture) -> rusqlite::Result<()> {
        self.change(|db, now| put_picture(db, now, picture))
    }

    pub fn link_picture(&mut self, id: &str, task: Option<&str>) -> rusqlite::Result<()> {
        self.change(|db, now| {
            history::track(db, &PICTURES, id, now, || {
                db.execute(
                    "UPDATE pictures SET task = ?2 WHERE id = ?1",
                    params![id, task],
                )?;
                Ok(())
            })
        })
    }

    pub fn delete_picture(&mut self, id: &str) -> rusqlite::Result<()> {
        self.change(|db, now| remove(db, now, &PICTURES, id))
    }

    /// The looks the user keeps, the last one first, without their settings.
    pub fn looks(&self) -> rusqlite::Result<Vec<Look>> {
        self.db
            .prepare(
                "SELECT id, name, saved, thumbnail, nullif(device, (SELECT id FROM device))
                 FROM looks ORDER BY saved DESC, id",
            )?
            .query_map([], |row| {
                Ok(Look {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    saved: row.get(2)?,
                    thumbnail: row.get(3)?,
                    settings: None,
                    device: row.get(4)?,
                })
            })?
            .collect()
    }

    pub fn look_settings(&self, id: &str) -> rusqlite::Result<String> {
        self.db
            .query_row("SELECT settings FROM looks WHERE id = ?1", [id], |row| {
                row.get(0)
            })
    }

    pub fn save_look(&mut self, look: &Look) -> rusqlite::Result<()> {
        self.change(|db, now| {
            history::track(db, &LOOKS, &look.id, now, || {
                db.execute(
                    "INSERT INTO looks (id, name, saved, thumbnail, settings, device)
                     VALUES (?1, ?2, ?3, ?4, ?5, coalesce(?6, (SELECT id FROM device)))",
                    params![
                        look.id,
                        look.name,
                        look.saved,
                        look.thumbnail,
                        look.settings,
                        look.device
                    ],
                )?;
                Ok(())
            })
        })
    }

    pub fn rename_look(&mut self, id: &str, name: &str) -> rusqlite::Result<()> {
        self.change(|db, now| {
            history::track(db, &LOOKS, id, now, || {
                db.execute("UPDATE looks SET name = ?2 WHERE id = ?1", [id, name])?;
                Ok(())
            })
        })
    }

    pub fn delete_look(&mut self, id: &str) -> rusqlite::Result<()> {
        self.change(|db, now| remove(db, now, &LOOKS, id))
    }

    /// The animated pictures of the looks the user keeps.
    pub fn saved_animations(&self) -> rusqlite::Result<Vec<String>> {
        self.db
            .prepare(
                "SELECT DISTINCT settings ->> '$.animation' FROM looks
                 WHERE json_type(settings, '$.animation') = 'text'",
            )?
            .query_map([], |row| row.get(0))?
            .collect()
    }

    /// Keeps one piece of the file of an animated picture, as a data address. One from another device
    /// arrives from the last piece to the first, so the file is whole once it has the first.
    pub fn save_animation(&self, id: &str, piece: u32, data: &str) -> rusqlite::Result<()> {
        self.db.execute(
            "INSERT INTO animation_pieces (id, piece, data) VALUES (?1, ?2, ?3)",
            params![id, piece, data],
        )?;
        Ok(())
    }

    /// One piece of the file, or nothing after the last one.
    pub fn animation(&self, id: &str, piece: u32) -> rusqlite::Result<Option<String>> {
        self.db
            .query_row(
                "SELECT data FROM animation_pieces WHERE id = ?1 AND piece = ?2",
                params![id, piece],
                |row| row.get(0),
            )
            .optional()
    }

    /// The pieces that are here, in order, and the size of each.
    pub fn animation_pieces(&self, id: &str) -> rusqlite::Result<Vec<(u32, u32)>> {
        self.db
            .prepare(
                "SELECT piece, length(data) FROM animation_pieces WHERE id = ?1 ORDER BY piece",
            )?
            .query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect()
    }

    /// Deletes the animated pictures that neither the appearance in use nor a saved look shows.
    pub fn keep_animations(&self, used: &[String]) -> rusqlite::Result<()> {
        self.db.execute(
            "DELETE FROM animation_pieces
             WHERE id NOT IN (SELECT value FROM json_each(?1))
               AND NOT EXISTS (SELECT 1 FROM looks
                               WHERE json_extract(settings, '$.animation') = animation_pieces.id)",
            [serde_json::json!(used)],
        )?;
        Ok(())
    }

    pub fn save_memo(&mut self, day: &str, text: &str) -> rusqlite::Result<()> {
        self.change(|db, _| put_memo(db, day, text))
    }

    pub fn save_habit(&mut self, habit: &Habit) -> rusqlite::Result<()> {
        self.change(|db, now| put_habit(db, now, habit))
    }

    pub fn delete_habit(&mut self, id: &str) -> rusqlite::Result<()> {
        self.change(|db, now| remove(db, now, &HABITS, id))
    }

    pub fn save_log(&mut self, habit_id: &str, day: &str, value: i64) -> rusqlite::Result<()> {
        self.change(|db, now| put_log(db, now, habit_id, day, value))
    }

    pub fn save_note(&mut self, habit_id: &str, day: &str, text: &str) -> rusqlite::Result<()> {
        self.change(|db, _| put_note(db, habit_id, day, text))
    }

    pub fn save_task(&mut self, task: &Task) -> rusqlite::Result<()> {
        self.change(|db, now| put_task(db, now, task))
    }

    pub fn delete_task(&mut self, id: &str) -> rusqlite::Result<()> {
        self.change(|db, now| remove(db, now, &TASKS, id))
    }

    /// Saves the series and replaces the `removed` occurrences with `tasks`. When its rule changed,
    /// `cut` is the day from which nothing of the old one is left to be done.
    pub fn save_series(
        &mut self,
        series: &Series,
        removed: &[String],
        tasks: &[Task],
        cut: Option<&str>,
    ) -> rusqlite::Result<()> {
        self.change(|db, now| {
            put_series(db, now, series, cut)?;
            for id in removed {
                if !tasks.iter().any(|task| task.id == *id) {
                    remove(db, now, &TASKS, id)?;
                }
            }
            for task in tasks {
                put_task(db, now, task)?;
                if cut.is_some() {
                    // The new rule keeps this one, even if nothing in it changed.
                    history::touch(db, &TASKS, &task.id, "series_id", now)?;
                }
            }
            Ok(())
        })
    }

    /// Adds the next occurrences of the series. They are part of its rule and not a new change, so
    /// they take its date and never bring back one that was deleted.
    pub fn extend_series(&mut self, series: &Series, tasks: &[Task]) -> rusqlite::Result<()> {
        let change = self.db.transaction()?;
        change.execute(
            "UPDATE series SET until = ?2 WHERE id = ?1",
            [&series.id, &series.until],
        )?;
        let born: Option<String> = change
            .query_row(
                "SELECT moment FROM moments WHERE kind = 'series' AND id = ?1 AND field = ''",
                [&series.id],
                |row| row.get(0),
            )
            .optional()?;
        for task in tasks {
            if !history::is_known(&change, &TASKS, &task.id)? {
                put_task(&change, born.as_deref().unwrap_or_default(), task)?;
            }
        }
        change.commit()
    }

    /// Makes the records be the ones of a copy, or changes nothing if any is invalid. What differs
    /// counts as changed now, and what was never on this device has no date, so a newer version of
    /// it on another device wins.
    pub fn restore(&mut self, records: &Records, pictures: &[Picture]) -> rusqlite::Result<()> {
        let before = self.load()?;
        self.change(|db, now| {
            let habits: HashSet<_> = records.habits.iter().map(|item| &item.id).collect();
            let tasks: HashSet<_> = records.tasks.iter().map(|item| &item.id).collect();
            let days: HashSet<_> = records.manual_days.iter().collect();
            let kept: HashSet<_> = pictures.iter().map(|item| &item.id).collect();
            for (table, kept) in [
                (&HABITS, habits),
                (&TASKS, tasks),
                (&MANUAL_DAYS, days),
                (&PICTURES, kept),
            ] {
                for id in ids(db, table)? {
                    if !kept.contains(&id) {
                        remove(db, now, table, &id)?;
                    }
                }
            }
            for series in &before.series {
                if !records.series.iter().any(|item| item.id == series.id) {
                    let ended = Series {
                        active: false,
                        ..series.clone()
                    };
                    put_series(db, now, &ended, None)?;
                }
            }
            let undated = |table: &Table, id: &str, put: &dyn Fn() -> rusqlite::Result<()>| {
                let known = history::is_known(db, table, id)?;
                put()?;
                if !known {
                    history::forget(db, table, id)?;
                }
                Ok::<_, rusqlite::Error>(known)
            };
            for habit in &records.habits {
                let known = undated(&HABITS, &habit.id, &|| put_habit(db, now, habit))?;
                for (day, value) in &habit.logs {
                    put_log(db, now, &habit.id, day, *value)?;
                }
                for (day, text) in &habit.notes {
                    put_note(db, &habit.id, day, text)?;
                }
                if !known {
                    db.execute(
                        "UPDATE notes SET versions = '{}' WHERE habit_id = ?1",
                        [&habit.id],
                    )?;
                    db.execute(
                        "UPDATE shares SET device = ?2, moment = '' WHERE habit_id = ?1",
                        [&habit.id, FROM_COPY],
                    )?;
                    continue;
                }
                let logged = before.habits.iter().find(|item| item.id == habit.id);
                for day in logged.iter().flat_map(|item| item.logs.keys()) {
                    if !habit.logs.contains_key(day) {
                        put_log(db, now, &habit.id, day, 0)?;
                    }
                }
                for day in logged.iter().flat_map(|item| item.notes.keys()) {
                    if !habit.notes.contains_key(day) {
                        put_note(db, &habit.id, day, "")?;
                    }
                }
            }
            for series in &records.series {
                undated(&SERIES, &series.id, &|| put_series(db, now, series, None))?;
            }
            for task in &records.tasks {
                undated(&TASKS, &task.id, &|| put_task(db, now, task))?;
            }
            for day in &records.manual_days {
                undated(&MANUAL_DAYS, day, &|| put_manual_day(db, now, day))?;
            }
            for picture in pictures {
                undated(&PICTURES, &picture.id, &|| put_picture(db, now, picture))?;
            }
            for day in before.memos.keys() {
                if !records.memos.contains_key(day) {
                    put_memo(db, day, "")?;
                }
            }
            for (day, text) in &records.memos {
                let known = db
                    .prepare_cached("SELECT 1 FROM memos WHERE day = ?1")?
                    .exists([day])?;
                put_memo(db, day, text)?;
                if !known {
                    db.execute("UPDATE memos SET versions = '{}' WHERE day = ?1", [day])?;
                }
            }
            let order: Vec<_> = records.habits.iter().map(|item| item.id.as_str()).collect();
            arrange_as(db, now, &HABITS, &order)?;
            let order: Vec<_> = records.tasks.iter().map(|item| item.id.as_str()).collect();
            arrange_as(db, now, &TASKS, &order)
        })
    }

    pub fn order_habits(&mut self, ids: &[String]) -> rusqlite::Result<()> {
        let ids: Vec<_> = ids.iter().map(String::as_str).collect();
        self.change(|db, now| arrange(db, now, &HABITS, &ids))
    }

    /// Takes the order of the whole task list, stores the one of `day` and keeps that day out of
    /// clock order.
    pub fn order_tasks(&mut self, ids: &[String], day: &str) -> rusqlite::Result<()> {
        self.change(|db, now| {
            let mut on_day = db.prepare("SELECT 1 FROM tasks WHERE id = ?1 AND day = ?2")?;
            let mut list = Vec::new();
            for id in ids {
                if on_day.exists([id, day])? {
                    list.push(id.as_str());
                }
            }
            arrange(db, now, &TASKS, &list)?;
            put_manual_day(db, now, day)
        })
    }

    pub fn order_by_time(&mut self, day: &str) -> rusqlite::Result<()> {
        self.change(|db, now| remove(db, now, &MANUAL_DAYS, day))
    }

    /// Everything the other devices need to know.
    pub fn state(&self) -> rusqlite::Result<State> {
        State::read(&self.db)
    }

    /// Joins the records of other devices with the ones here, all of them or nothing.
    pub fn join(
        &mut self,
        others: &[&State],
        files: &BTreeMap<String, String>,
    ) -> rusqlite::Result<Joining> {
        let change = self.db.transaction()?;
        let joining = Joining::new(State::read(&change)?, others, files);
        joining.apply(&change, files)?;
        change.commit()?;
        Ok(joining)
    }

    pub fn file(&self, name: &str) -> rusqlite::Result<Option<String>> {
        state::file(&self.db, name)
    }

    pub fn rename_device(&self) -> rusqlite::Result<()> {
        state::rename_device(&self.db)
    }

    /// Grows with every change, from the interface or from another device.
    pub fn changes(&self) -> u64 {
        self.db.total_changes()
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self::prepare(Connection::open_in_memory().unwrap()).unwrap()
    }

    /// Makes this database look like a copy of the one of another device.
    #[cfg(test)]
    pub fn take_name(&mut self, device: &str) -> rusqlite::Result<()> {
        self.db.execute("UPDATE device SET id = ?1", [device])?;
        Ok(())
    }

    /// Records written by the last version without synchronization.
    #[cfg(test)]
    pub fn upgraded(records: &str) -> Self {
        let db = Connection::open_in_memory().unwrap();
        for migration in &MIGRATIONS[..5] {
            db.execute_batch(migration).unwrap();
        }
        db.execute_batch(records).unwrap();
        Self::prepare(db).unwrap()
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
        Store::in_memory()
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
            notes: BTreeMap::new(),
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
        first.save_note("a", "2026-12-23", "Capítulo 3").unwrap();
        first.save_task(&task("t")).unwrap();
        let before = first.load().unwrap();
        drop(first);

        let after = Store::open(&path).unwrap().load().unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!(after, before);
        assert_eq!(after.habits[0].logs["2026-12-23"], 10);
        assert_eq!(after.habits[0].notes["2026-12-23"], "Capítulo 3");
        assert_eq!(after.tasks, [task("t")]);
    }

    #[test]
    fn editing_keeps_logs_and_position() {
        let mut store = store();
        store.save_habit(&habit("a")).unwrap();
        store.save_habit(&habit("b")).unwrap();
        store.save_log("a", "2026-12-22", 5).unwrap();
        store.save_note("a", "2026-12-22", "Capítulo 3").unwrap();
        let mut renamed = habit("a");
        renamed.name = "Ler HQs".into();
        renamed.plans.push(plan("2026-12-24", 30));
        store.save_habit(&renamed).unwrap();

        let habits = store.load().unwrap().habits;
        assert_eq!(habits[0].name, "Ler HQs");
        assert_eq!(habits[0].logs["2026-12-22"], 5);
        assert_eq!(habits[0].notes["2026-12-22"], "Capítulo 3");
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
        assert!(store.save_note("a", "2026-02-30", "x").is_err());
        assert!(store.save_note("missing", "2026-12-23", "x").is_err());
        for (goal, valid) in [(0, false), (1440, true), (1441, false)] {
            let mut item = habit("b");
            item.plans = vec![plan("2026-12-23", goal)];
            assert_eq!(store.save_habit(&item).is_ok(), valid, "{goal}");
        }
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
            store.save_note(id, "2026-12-23", id).unwrap();
            store.save_note(id, "2026-12-24", "x").unwrap();
            store.save_note(id, "2026-12-24", " ").unwrap();
        }
        store.delete_habit("a").unwrap();
        let habits = store.load().unwrap().habits;
        assert_eq!(habits.len(), 1);
        assert_eq!(habits[0].id, "b");
        assert_eq!(habits[0].logs["2026-12-23"], 5);
        let notes = BTreeMap::from([("2026-12-23".to_owned(), "b".to_owned())]);
        assert_eq!(habits[0].notes, notes);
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
            .save_series(&series("s"), &[], &[occurrence("a"), occurrence("b")], None)
            .unwrap();
        store.save_task(&task("single")).unwrap();

        let mut invalid = occurrence("c");
        invalid.day = "2026-02-30".into();
        let removed = ["a", "b"].map(String::from);
        assert!(
            store
                .save_series(&series("s"), &removed, &[invalid], None)
                .is_err()
        );
        assert_eq!(store.load().unwrap().tasks.len(), 3);

        let mut ended = series("s");
        ended.active = false;
        store.save_series(&ended, &removed[1..], &[], None).unwrap();
        store.delete_task("single").unwrap();
        let records = store.load().unwrap();
        assert_eq!(records.tasks, [occurrence("a")]);
        assert_eq!(records.series, [ended]);
    }

    #[test]
    fn animations_stay_while_something_shows_them() {
        let mut store = Store::in_memory();
        let data = "data:video/mp4;base64,AAAA";
        for id in ["used", "saved", "left"] {
            store.save_animation(id, 0, data).unwrap();
            store.save_animation(id, 1, data).unwrap();
        }
        assert!(store.save_animation("used", 1, data).is_err());
        assert!(store.save_animation("used", 2, "AAAA").is_err());
        assert_eq!(store.animation("used", 2).unwrap(), None);
        let look = |id: &str, settings: &str| Look {
            id: id.into(),
            name: "Noite".into(),
            saved: 1,
            thumbnail: "data:image/webp;base64,AA==".into(),
            settings: Some(settings.into()),
            device: None,
        };
        store
            .save_look(&look("a", r#"{"animation":"saved"}"#))
            .unwrap();
        store.save_look(&look("b", r#"{"theme":"ink"}"#)).unwrap();

        store.keep_animations(&["used".into()]).unwrap();
        for id in ["used", "saved"] {
            assert_eq!(store.animation(id, 1).unwrap().as_deref(), Some(data));
        }
        assert_eq!(store.animation("left", 0).unwrap(), None);

        store.delete_look("a").unwrap();
        store.keep_animations(&[]).unwrap();
        for id in ["used", "saved"] {
            assert_eq!(store.animation(id, 0).unwrap(), None);
        }
    }

    #[test]
    fn animations_stored_whole_are_still_found() {
        let db = Connection::open_in_memory().unwrap();
        for migration in &MIGRATIONS[..9] {
            db.execute_batch(migration).unwrap();
        }
        let data = "data:image/gif;base64,R0lGODlh";
        db.execute("INSERT INTO animations VALUES ('old', ?1)", [data])
            .unwrap();
        let store = Store::prepare(db).unwrap();
        assert_eq!(store.animation("old", 0).unwrap().as_deref(), Some(data));
        assert_eq!(store.animation("old", 1).unwrap(), None);
    }

    #[test]
    fn looks_from_before_they_travelled_belong_to_this_device() {
        let db = Connection::open_in_memory().unwrap();
        for migration in &MIGRATIONS[..10] {
            db.execute_batch(migration).unwrap();
        }
        db.execute_batch(
            "INSERT INTO looks VALUES ('old', 'Noite', 1, 'data:image/webp;base64,AA==', '{}')",
        )
        .unwrap();
        let store = Store::prepare(db).unwrap();
        assert_eq!(store.looks().unwrap()[0].device, None);
        let file = store.file("old.saved").unwrap();
        assert_eq!(file.as_deref(), Some("data:image/webp;base64,AA==\n{}"));
    }

    #[test]
    fn looks_are_kept_apart_from_the_records() {
        let mut store = store();
        let look = |id: &str, saved| Look {
            id: id.into(),
            name: format!("Visual {id}"),
            saved,
            thumbnail: "data:image/webp;base64,AA==".into(),
            settings: Some(format!(r#"{{"theme":"{id}"}}"#)),
            device: None,
        };
        let listed = |look: Look| Look {
            settings: None,
            ..look
        };
        store.save_look(&look("a", 1)).unwrap();
        store.save_look(&look("b", 2)).unwrap();
        assert_eq!(
            store.looks().unwrap(),
            [listed(look("b", 2)), listed(look("a", 1))]
        );
        assert_eq!(store.look_settings("a").unwrap(), r#"{"theme":"a"}"#);

        store.rename_look("a", "Noite").unwrap();
        assert!(store.rename_look("a", "  ").is_err());
        let records = store.load().unwrap();
        store.restore(&records, &[]).unwrap();
        assert_eq!(store.looks().unwrap()[1].name, "Noite");

        store.delete_look("b").unwrap();
        assert!(store.look_settings("b").is_err());
        assert_eq!(store.looks().unwrap().len(), 1);

        let broken = |settings: Option<&str>| Look {
            settings: settings.map(Into::into),
            ..look("c", 3)
        };
        for settings in [None, Some("[]"), Some("{")] {
            assert!(store.save_look(&broken(settings)).is_err());
        }
    }

    #[test]
    fn a_day_keeps_its_text_and_pictures() {
        let mut store = store();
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
        assert!(store.save_memo("2026-12-23", &"x".repeat(200_001)).is_err());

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
        first.save_note("a", "2026-12-23", "Capítulo 3").unwrap();
        let mut occurrence = task("t");
        occurrence.series = Some("s".into());
        first
            .save_series(&series("s"), &[], &[occurrence], None)
            .unwrap();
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

        // What the copy does not have leaves, and the rest comes back.
        second.save_note("a", "2026-12-23", "Capítulo 4").unwrap();
        second.save_note("b", "2026-12-23", "Depois").unwrap();
        second.restore(&records, &pictures).unwrap();
        assert_eq!(second.load().unwrap(), records);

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
