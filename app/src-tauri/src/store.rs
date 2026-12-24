use std::{collections::BTreeMap, error::Error, path::Path};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

const VERSION: i64 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Design {
    symbol: String,
    style: String,
    color: String,
    tone: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Habit {
    id: String,
    name: String,
    #[serde(flatten)]
    design: Design,
    unit: String,
    goal: i64,
    step: i64,
    start: String,
    /// Written only through `save_log`.
    #[serde(skip_deserializing)]
    logs: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Task {
    id: String,
    name: String,
    #[serde(flatten)]
    design: Design,
    day: String,
    time: String,
    done: bool,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Records {
    habits: Vec<Habit>,
    tasks: Vec<Task>,
    manual_days: Vec<String>,
}

pub struct Store {
    db: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, Box<dyn Error>> {
        Self::prepare(Connection::open(path)?)
    }

    fn prepare(mut db: Connection) -> Result<Self, Box<dyn Error>> {
        db.pragma_update(None, "foreign_keys", true)?;
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        match version {
            0 => {
                let change = db.transaction()?;
                change.execute_batch(include_str!("schema.sql"))?;
                change.commit()?;
            }
            VERSION => {}
            _ => return Err(format!("unsupported database version {version}").into()),
        }
        Ok(Self { db })
    }

    pub fn load(&self) -> rusqlite::Result<Records> {
        let mut habits = self
            .db
            .prepare(
                "SELECT id, name, symbol, style, color, tone, unit, goal, step, start
                 FROM habits ORDER BY position",
            )?
            .query_map([], |row| {
                Ok(Habit {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    design: Design {
                        symbol: row.get(2)?,
                        style: row.get(3)?,
                        color: row.get(4)?,
                        tone: row.get(5)?,
                    },
                    unit: row.get(6)?,
                    goal: row.get(7)?,
                    step: row.get(8)?,
                    start: row.get(9)?,
                    logs: BTreeMap::new(),
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut logs = self
            .db
            .prepare("SELECT day, value FROM logs WHERE habit_id = ?1")?;
        for habit in &mut habits {
            habit.logs = logs
                .query_map([&habit.id], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
        }
        let tasks = self
            .db
            .prepare(
                "SELECT id, name, symbol, style, color, tone, day, time, done
                 FROM tasks ORDER BY position",
            )?
            .query_map([], |row| {
                Ok(Task {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    design: Design {
                        symbol: row.get(2)?,
                        style: row.get(3)?,
                        color: row.get(4)?,
                        tone: row.get(5)?,
                    },
                    day: row.get(6)?,
                    time: row.get(7)?,
                    done: row.get(8)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let manual_days = self
            .db
            .prepare("SELECT day FROM manual_days ORDER BY day")?
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Records {
            habits,
            tasks,
            manual_days,
        })
    }

    /// Creates the habit at the end of the list or updates it in place.
    pub fn save_habit(&self, habit: &Habit) -> rusqlite::Result<()> {
        let design = &habit.design;
        self.db.execute(
            "INSERT INTO habits (id, name, symbol, style, color, tone, unit, goal, step, start, position)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                     (SELECT coalesce(max(position), -1) + 1 FROM habits))
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, symbol = excluded.symbol, style = excluded.style,
               color = excluded.color, tone = excluded.tone, unit = excluded.unit,
               goal = excluded.goal, step = excluded.step, start = excluded.start",
            params![
                habit.id,
                habit.name,
                design.symbol,
                design.style,
                design.color,
                design.tone,
                habit.unit,
                habit.goal,
                habit.step,
                habit.start
            ],
        )?;
        Ok(())
    }

    pub fn save_log(&self, habit_id: &str, day: &str, value: i64) -> rusqlite::Result<()> {
        self.db.execute(
            "INSERT INTO logs (habit_id, day, value) VALUES (?1, ?2, ?3)
             ON CONFLICT (habit_id, day) DO UPDATE SET value = excluded.value",
            params![habit_id, day, value],
        )?;
        Ok(())
    }

    /// Creates the task at the end of the list or updates it in place.
    pub fn save_task(&self, task: &Task) -> rusqlite::Result<()> {
        let design = &task.design;
        self.db.execute(
            "INSERT INTO tasks (id, name, symbol, style, color, tone, day, time, done, position)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
                     (SELECT coalesce(max(position), -1) + 1 FROM tasks))
             ON CONFLICT (id) DO UPDATE SET
               name = excluded.name, symbol = excluded.symbol, style = excluded.style,
               color = excluded.color, tone = excluded.tone, day = excluded.day,
               time = excluded.time, done = excluded.done",
            params![
                task.id,
                task.name,
                design.symbol,
                design.style,
                design.color,
                design.tone,
                task.day,
                task.time,
                task.done
            ],
        )?;
        Ok(())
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
        change.execute(
            "INSERT INTO manual_days (day) VALUES (?1) ON CONFLICT (day) DO NOTHING",
            [day],
        )?;
        change.commit()
    }

    pub fn order_by_time(&self, day: &str) -> rusqlite::Result<()> {
        self.db
            .execute("DELETE FROM manual_days WHERE day = ?1", [day])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::prepare(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn design() -> Design {
        Design {
            symbol: "drop".into(),
            style: "soft".into(),
            color: String::new(),
            tone: 1,
        }
    }

    fn habit(id: &str) -> Habit {
        Habit {
            id: id.into(),
            name: "Ler".into(),
            design: design(),
            unit: "pages".into(),
            goal: 20,
            step: 5,
            start: "2026-12-23".into(),
            logs: BTreeMap::new(),
        }
    }

    fn task(id: &str) -> Task {
        Task {
            id: id.into(),
            name: "Mercado".into(),
            design: design(),
            day: "2026-12-23".into(),
            time: "18:30".into(),
            done: false,
        }
    }

    #[test]
    fn records_survive_reopening() {
        let path = std::env::temp_dir().join(format!("mizu-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let first = Store::open(&path).unwrap();
        first.save_habit(&habit("a")).unwrap();
        first.save_log("a", "2026-12-23", 5).unwrap();
        first.save_log("a", "2026-12-23", 10).unwrap();
        first.save_task(&task("t")).unwrap();
        let before = first.load().unwrap();
        drop(first);

        let after = Store::open(&path).unwrap().load().unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!(after, before);
        assert_eq!(after.habits[0].logs["2026-12-23"], 10);
        assert_eq!(after.tasks, [task("t")]);
    }

    #[test]
    fn editing_keeps_logs_and_position() {
        let store = store();
        store.save_habit(&habit("a")).unwrap();
        store.save_habit(&habit("b")).unwrap();
        store.save_log("a", "2026-12-22", 5).unwrap();
        let mut renamed = habit("a");
        renamed.name = "Ler HQs".into();
        store.save_habit(&renamed).unwrap();

        let habits = store.load().unwrap().habits;
        assert_eq!(habits[0].name, "Ler HQs");
        assert_eq!(habits[0].logs["2026-12-22"], 5);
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
        let store = store();
        store.save_habit(&habit("a")).unwrap();
        assert!(store.save_log("a", "2026-02-30", 5).is_err());
        assert!(store.save_log("a", "2026-12-23", -1).is_err());
        assert!(store.save_log("missing", "2026-12-23", 5).is_err());
        let edits: [fn(&mut Task); 4] = [
            |task| task.name = "  ".into(),
            |task| task.time = "25:00".into(),
            |task| task.day = "now".into(),
            |task| task.design.color = "#12\"456".into(),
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
        db.pragma_update(None, "user_version", VERSION + 1).unwrap();
        assert!(Store::prepare(db).is_err());
    }
}
