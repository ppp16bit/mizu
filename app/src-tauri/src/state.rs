//! The whole state of a device as the others read it, and how two of them become one. Joining the
//! same states in any order, any number of times, gives the same records.

use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::history::{
    self, BORN, DELETED, DROPPED, FROM_COPY, HABITS, LOOKS, MANUAL_DAYS, PICTURES, SERIES, TASKS,
    Table,
};

/// Raise it whenever an older app could not read the file or show what is in it.
pub const VERSION: u32 = 2;
const APP: &str = "mizu-sync";
const TABLES: [Table; 6] = [SERIES, HABITS, TASKS, PICTURES, MANUAL_DAYS, LOOKS];
/// The records with a part too large for the state, which goes in a file of its own, and how the name
/// of that file ends. The one of a look has the thumbnail in the first line and then the settings.
const FILES: [(Table, &str); 2] = [(PICTURES, ".picture"), (LOOKS, ".saved")];

/// What one device added to the total of a day, and when.
type Share = (i64, String);
/// The shares of each device in one day.
type Shares = BTreeMap<String, Share>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Item {
    born: String,
    /// The fields that changed after the creation.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    later: BTreeMap<String, String>,
    values: Map<String, Value>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    logs: BTreeMap<String, Shares>,
    /// What was written about a habit on each day.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    notes: BTreeMap<String, Memo>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Mark {
    moment: String,
    /// A task that was still to be done when it was deleted.
    pending: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Memo {
    text: String,
    versions: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Records<T> {
    series: BTreeMap<String, T>,
    habits: BTreeMap<String, T>,
    tasks: BTreeMap<String, T>,
    pictures: BTreeMap<String, T>,
    manual_days: BTreeMap<String, T>,
    /// Apps from before they travelled do not have them.
    #[serde(default = "BTreeMap::new")]
    looks: BTreeMap<String, T>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct State {
    app: String,
    version: u32,
    pub device: String,
    pub clock: i64,
    items: Records<Item>,
    deleted: Records<Mark>,
    memos: BTreeMap<String, Memo>,
}

/// Why the file of another device cannot be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Problem {
    Newer,
    Unreadable,
}

/// What joining the other devices would change here.
pub struct Joining {
    before: State,
    after: State,
    /// Days whose text was written on two devices at once.
    pub joined: BTreeSet<String>,
    /// The files that are not here yet, with their size.
    pub missing: Vec<(String, u64)>,
}

impl<T> Records<T> {
    fn new() -> Self {
        Self {
            series: BTreeMap::new(),
            habits: BTreeMap::new(),
            tasks: BTreeMap::new(),
            pictures: BTreeMap::new(),
            manual_days: BTreeMap::new(),
            looks: BTreeMap::new(),
        }
    }

    fn of(&self, table: &Table) -> &BTreeMap<String, T> {
        match table.name {
            "series" => &self.series,
            "habits" => &self.habits,
            "tasks" => &self.tasks,
            "pictures" => &self.pictures,
            "looks" => &self.looks,
            _ => &self.manual_days,
        }
    }

    fn of_mut(&mut self, table: &Table) -> &mut BTreeMap<String, T> {
        match table.name {
            "series" => &mut self.series,
            "habits" => &mut self.habits,
            "tasks" => &mut self.tasks,
            "pictures" => &mut self.pictures,
            "looks" => &mut self.looks,
            _ => &mut self.manual_days,
        }
    }
}

impl Item {
    fn moment(&self, field: &str) -> &str {
        self.later.get(field).unwrap_or(&self.born)
    }

    /// How long the file of the record is.
    fn size(&self) -> u64 {
        let size = self.values.get("size").and_then(Value::as_u64);
        size.unwrap_or_default()
    }

    /// The last time anything in the record changed.
    fn newest(&self) -> String {
        let logs = self.logs.values().flat_map(|shares| shares.values());
        let changes = self.later.values().chain(logs.map(|(_, moment)| moment));
        let newest = changes.fold(&self.born, |newest, moment| newest.max(moment));
        let notes = self.notes.values().map(Memo::newest);
        notes.fold(newest.clone(), String::max)
    }

    fn is_done(&self) -> bool {
        self.values.get("done").and_then(Value::as_i64) == Some(1)
    }

    /// Whether the record changed after it was deleted, or was already done elsewhere when it was
    /// deleted as something still to do.
    fn outlives(&self, mark: &Mark) -> bool {
        self.newest() >= mark.moment || (mark.pending && self.is_done())
    }

    /// The last change of each field wins. Without a difference in time, the greater value does,
    /// so both devices choose the same. The notes written apart add their days to `joined`.
    fn join(&mut self, other: &Self, joined: &mut BTreeSet<String>) {
        let born = self.born.clone().max(other.born.clone());
        let mut later = BTreeMap::new();
        for (field, theirs) in &other.values {
            let mine = self.values.get(field);
            let text = |value: Option<&Value>| value.map(Value::to_string);
            let (before, after) = (self.moment(field), other.moment(field));
            let wins = (after, text(Some(theirs))) > (before, text(mine));
            let moment = before.max(after).to_owned();
            if moment > born {
                later.insert(field.clone(), moment);
            }
            if wins {
                self.values.insert(field.clone(), theirs.clone());
            }
        }
        self.born = born;
        self.later = later;
        for (day, theirs) in &other.logs {
            let mine = self.logs.entry(day.clone()).or_default();
            join_shares(mine, theirs);
        }
        join_memos(&mut self.notes, &other.notes, joined);
        // A habit that was deleted and made again starts without its old logs and notes.
        for shares in self.logs.values_mut() {
            shares.retain(|_, (_, moment)| *moment >= self.born || self.born.is_empty());
        }
        self.logs.retain(|_, shares| !shares.is_empty());
        self.notes
            .retain(|_, note| self.born.is_empty() || note.newest() >= self.born);
    }

    /// The rule of a series only makes sense whole, so its last change wins as one. The end of what
    /// was created so far is not a change.
    fn join_series(&mut self, other: &Self) {
        let rule = |item: &Self| {
            let mut values = item.values.clone();
            let until = values.remove("until");
            (
                item.born.clone(),
                Value::Object(values).to_string(),
                until.map(|day| day.to_string()),
            )
        };
        if rule(other) > rule(self) {
            *self = other.clone();
        }
    }
}

/// Each device only changes its own share. The total that came from a copy already has what the
/// other device logged up to then, so it gives way to the shares themselves.
fn join_shares(mine: &mut Shares, theirs: &Shares) {
    let copied = [mine.contains_key(FROM_COPY), theirs.contains_key(FROM_COPY)];
    let outdated = copied[0] != copied[1] && !mine.is_empty() && !theirs.is_empty();
    for (device, (value, moment)) in theirs {
        let share = (*value, moment.clone());
        match mine.get_mut(device) {
            Some(current) if (moment, value) > (&current.1, &current.0) => *current = share,
            Some(_) => {}
            None => {
                mine.insert(device.clone(), share);
            }
        }
    }
    if outdated {
        mine.remove(FROM_COPY);
    }
}

/// Texts of the same day become one, and the days that were written apart go to `joined`.
fn join_memos(
    mine: &mut BTreeMap<String, Memo>,
    theirs: &BTreeMap<String, Memo>,
    joined: &mut BTreeSet<String>,
) {
    for (day, theirs) in theirs {
        match mine.get_mut(day) {
            Some(mine) => {
                if mine.join(theirs) {
                    joined.insert(day.clone());
                }
            }
            None => {
                mine.insert(day.clone(), theirs.clone());
            }
        }
    }
}

impl Memo {
    /// Reads the text and its versions, which follow the day.
    fn read(row: &rusqlite::Row) -> rusqlite::Result<Self> {
        let versions: Value = row.get(2)?;
        let versions = versions.as_object().into_iter().flatten();
        Ok(Self {
            text: row.get(1)?,
            versions: versions
                .filter_map(|(device, clock)| Some((device.clone(), clock.as_i64()?)))
                .collect(),
        })
    }

    /// The moment of its last change.
    fn newest(&self) -> String {
        self.versions
            .iter()
            .map(|(device, clock)| history::moment(*clock, device))
            .max()
            .unwrap_or_default()
    }

    fn includes(&self, other: &Self) -> bool {
        other
            .versions
            .iter()
            .all(|(device, clock)| self.versions.get(device).is_some_and(|mine| mine >= clock))
    }

    /// Keeps the text that was written knowing the other. Texts written apart stay both, and only
    /// then the answer is true.
    fn join(&mut self, other: &Self) -> bool {
        let mut apart = false;
        let (newer, older) = (other.includes(self), self.includes(other));
        if self.text != other.text && !(older && !newer) {
            // Two texts with the same versions already hold each other, unless they have no date.
            let same = newer && older && !self.versions.is_empty();
            if (newer && !older) || (same && other.text > self.text) {
                self.text.clone_from(&other.text);
            } else if !same {
                let last = |memo: &Self| memo.versions.values().max().copied();
                let mut texts = [(last(self), &self.text), (last(other), &other.text)];
                texts.sort();
                let text = both_texts(texts[0].1, texts[1].1);
                apart = text != self.text && text != other.text;
                self.text = text;
            }
        }
        for (device, clock) in &other.versions {
            let mine = self.versions.entry(device.clone()).or_default();
            *mine = (*mine).max(*clock);
        }
        apart
    }
}

/// All the lines of both texts, without repeating the ones they share at the beginning and the end.
fn both_texts(first: &str, second: &str) -> String {
    let [a, b]: [Vec<&str>; 2] = [first, second].map(|text| text.lines().collect());
    let holds = |long: &[&str], short: &[&str]| {
        let mut rest = long.iter();
        short.iter().all(|line| rest.any(|other| other == line))
    };
    if second.is_empty() || holds(&a, &b) {
        return first.to_owned();
    }
    if first.is_empty() || holds(&b, &a) {
        return second.to_owned();
    }
    let start = a.iter().zip(&b).take_while(|(a, b)| a == b).count();
    let (rest_a, rest_b) = (&a[start..], &b[start..]);
    let ends = rest_a.iter().rev().zip(rest_b.iter().rev());
    let end = ends.take_while(|(a, b)| a == b).count();
    [
        &a[..start],
        &rest_a[..rest_a.len() - end],
        &rest_b[..rest_b.len() - end],
        &rest_a[rest_a.len() - end..],
    ]
    .concat()
    .join("\n")
}

impl State {
    pub fn read(db: &Connection) -> rusqlite::Result<Self> {
        let mut moments: BTreeMap<(String, String), BTreeMap<String, String>> = BTreeMap::new();
        let mut rows = db.prepare("SELECT kind, id, field, moment FROM moments")?;
        let mut rows = rows.query([])?;
        while let Some(row) = rows.next()? {
            let record = moments.entry((row.get(0)?, row.get(1)?)).or_default();
            record.insert(row.get(2)?, row.get(3)?);
        }
        let mut items = Records::new();
        let mut deleted = Records::new();
        for table in &TABLES {
            let sql = format!(
                "SELECT {}, {} FROM {}",
                table.key,
                history::fields_of(table),
                table.name
            );
            let mut rows = db.prepare(&sql)?;
            let mut rows = rows.query([])?;
            while let Some(row) = rows.next()? {
                let id: String = row.get(0)?;
                let mut later = moments
                    .remove(&(table.name.to_owned(), id.clone()))
                    .unwrap_or_default();
                let born = later.remove(BORN).unwrap_or_default();
                later.retain(|_, moment| *moment > born);
                let item = Item {
                    born,
                    later,
                    values: match row.get(1)? {
                        Value::Object(values) => values,
                        _ => Map::new(),
                    },
                    logs: BTreeMap::new(),
                    notes: BTreeMap::new(),
                };
                items.of_mut(table).insert(id, item);
            }
        }
        // What is left has no record anymore.
        for ((kind, id), fields) in moments {
            let Some(table) = TABLES.iter().find(|table| table.name == kind) else {
                continue;
            };
            for (field, moment) in fields {
                let pending = field == DROPPED;
                let mark = Mark { moment, pending };
                deleted.of_mut(table).insert(id.clone(), mark);
            }
        }
        let mut rows = db.prepare("SELECT habit_id, day, device, value, moment FROM shares")?;
        let mut rows = rows.query([])?;
        while let Some(row) = rows.next()? {
            if let Some(habit) = items.habits.get_mut(&row.get::<_, String>(0)?) {
                let shares = habit.logs.entry(row.get(1)?).or_default();
                shares.insert(row.get(2)?, (row.get(3)?, row.get(4)?));
            }
        }
        let mut rows = db.prepare("SELECT day, text, versions, habit_id FROM notes")?;
        let mut rows = rows.query([])?;
        while let Some(row) = rows.next()? {
            if let Some(habit) = items.habits.get_mut(&row.get::<_, String>(3)?) {
                habit.notes.insert(row.get(0)?, Memo::read(row)?);
            }
        }
        let memos = db
            .prepare("SELECT day, text, versions FROM memos")?
            .query_map([], |row| Ok((row.get(0)?, Memo::read(row)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let (device, clock) = db.query_row("SELECT id, clock FROM device", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        Ok(Self {
            app: APP.into(),
            version: VERSION,
            device,
            clock,
            items,
            deleted,
            memos,
        })
    }

    /// Reads a file of the folder, which may be half written or come from a newer app.
    pub fn parse(contents: &str) -> Result<Self, Problem> {
        #[derive(Deserialize)]
        struct Header {
            app: String,
            version: u32,
        }
        let header: Header = serde_json::from_str(contents).map_err(|_| Problem::Unreadable)?;
        if header.app != APP {
            return Err(Problem::Unreadable);
        }
        if header.version > VERSION {
            return Err(Problem::Newer);
        }
        let state: Self = serde_json::from_str(contents).map_err(|_| Problem::Unreadable)?;
        // A clock beyond any date would leave no room for the next change.
        if !(0..i64::MAX / 2).contains(&state.clock) {
            return Err(Problem::Unreadable);
        }
        Ok(state)
    }

    fn join(&mut self, other: &Self, joined: &mut BTreeSet<String>) {
        self.clock = self.clock.max(other.clock);
        for table in &TABLES {
            for (id, theirs) in other.items.of(table) {
                let mark = self.deleted.of(table).get(id);
                if mark.is_some_and(|mark| !theirs.outlives(mark)) {
                    continue;
                }
                self.deleted.of_mut(table).remove(id);
                let items = self.items.of_mut(table);
                match items.get_mut(id) {
                    Some(mine) if table.name == SERIES.name => mine.join_series(theirs),
                    Some(mine) => mine.join(theirs, joined),
                    None => {
                        items.insert(id.clone(), theirs.clone());
                    }
                }
            }
            for (id, theirs) in other.deleted.of(table) {
                if let Some(item) = self.items.of(table).get(id) {
                    if item.outlives(theirs) {
                        continue;
                    }
                    self.items.of_mut(table).remove(id);
                }
                let marks = self.deleted.of_mut(table);
                if marks.get(id).is_none_or(|mine| mine.moment < theirs.moment) {
                    marks.insert(id.clone(), theirs.clone());
                }
            }
        }
        join_memos(&mut self.memos, &other.memos, joined);
    }

    /// Takes out what was still to be done under a rule that changed. Whoever changed it could not
    /// know the occurrences that another device had created or changed meanwhile.
    fn drop_replaced(&mut self) {
        let text = |item: &Item, field: &str| {
            let value = item.values.get(field).and_then(Value::as_str);
            value.unwrap_or_default().to_owned()
        };
        let mut replaced = Vec::new();
        for (id, task) in &self.items.tasks {
            let Some(series) = self.items.series.get(&text(task, "series_id")) else {
                continue;
            };
            let (day, moment) = (text(series, "cut_day"), text(series, "cut_moment"));
            if !task.is_done() && text(task, "day") >= day && task.newest() < moment {
                replaced.push((id.clone(), moment));
            }
        }
        for (id, moment) in replaced {
            self.items.tasks.remove(&id);
            let pending = true;
            self.deleted.tasks.insert(id, Mark { moment, pending });
        }
    }

    /// The files of what this device keeps.
    pub fn files(&self) -> impl Iterator<Item = String> {
        FILES.iter().flat_map(|(table, end)| {
            let ids = self.items.of(table).keys();
            ids.map(move |id| format!("{id}{end}"))
        })
    }

    pub fn deleted_file(&self, name: &str) -> bool {
        record_of(name).is_some_and(|(table, id)| self.deleted.of(table).contains_key(id))
    }

    /// Leaves out the saved looks, for a device that keeps its appearance to itself.
    pub fn leave_looks(&mut self) {
        self.items.looks.clear();
        self.deleted.looks.clear();
    }
}

impl Joining {
    /// Joins the other devices with this one, without storing anything. `files` are the ones already
    /// read for the records that are not here.
    pub fn new(before: State, others: &[&State], files: &BTreeMap<String, String>) -> Self {
        let mut after = before.clone();
        let mut joined = BTreeSet::new();
        for other in others {
            after.join(other, &mut joined);
        }
        after.drop_replaced();
        let mut missing = Vec::new();
        for (table, end) in &FILES {
            after.items.of_mut(table).retain(|id, item| {
                let name = format!("{id}{end}");
                let here = before.items.of(table).contains_key(id)
                    || files
                        .get(&name)
                        .is_some_and(|file| file.len() as u64 == item.size());
                if !here {
                    missing.push((name, item.size()));
                    if let Some(mark) = before.deleted.of(table).get(id) {
                        let marks = after.deleted.of_mut(table);
                        marks.insert(id.clone(), mark.clone());
                    }
                }
                here
            });
        }
        Self {
            before,
            after,
            joined,
            missing,
        }
    }

    pub fn changes_records(&self) -> bool {
        let (before, after) = (&self.before, &self.after);
        before.items != after.items
            || before.deleted != after.deleted
            || before.memos != after.memos
    }

    /// Stores what changes, inside the transaction of the caller.
    pub fn apply(&self, db: &Connection, files: &BTreeMap<String, String>) -> rusqlite::Result<()> {
        let (before, after) = (&self.before, &self.after);
        db.execute("UPDATE device SET clock = max(clock, ?1)", [after.clock])?;
        // What depends on another table goes before it.
        for table in TABLES.iter().rev() {
            for id in before.items.of(table).keys() {
                if !after.items.of(table).contains_key(id) {
                    erase(db, table, id)?;
                }
            }
            for (id, mark) in after.deleted.of(table) {
                if before.deleted.of(table).get(id) != Some(mark) {
                    history::forget(db, table, id)?;
                    let field = if mark.pending { DROPPED } else { DELETED };
                    history::touch(db, table, id, field, &mark.moment)?;
                }
            }
        }
        for table in &TABLES {
            for (id, item) in after.items.of(table) {
                let old = before.items.of(table).get(id);
                if old != Some(item) {
                    let end = FILES.iter().find(|(other, _)| other.name == table.name);
                    let file = end.and_then(|(_, end)| files.get(&format!("{id}{end}")));
                    write(db, table, id, item, file)?;
                }
            }
        }
        for (day, memo) in &after.memos {
            if before.memos.get(day) != Some(memo) {
                db.execute(
                    "INSERT INTO memos (day, text, versions) VALUES (?1, ?2, ?3)
                     ON CONFLICT (day) DO UPDATE SET
                       text = excluded.text, versions = excluded.versions",
                    params![day, memo.text, serde_json::json!(memo.versions)],
                )?;
            }
        }
        Ok(())
    }
}

fn erase(db: &Connection, table: &Table, id: &str) -> rusqlite::Result<()> {
    if table.name == HABITS.name {
        db.execute("DELETE FROM shares WHERE habit_id = ?1", [id])?;
        db.execute("DELETE FROM notes WHERE habit_id = ?1", [id])?;
        db.execute("DELETE FROM plans WHERE habit_id = ?1", [id])?;
    }
    let sql = format!("DELETE FROM {} WHERE {} = ?1", table.name, table.key);
    db.execute(&sql, [id])?;
    history::forget(db, table, id)
}

/// Stores a record as it is, with its dates. The tables check every value, so a bad file changes
/// nothing.
fn write(
    db: &Connection,
    table: &Table,
    id: &str,
    item: &Item,
    file: Option<&String>,
) -> rusqlite::Result<()> {
    let values = Value::Object(item.values.clone());
    let mut columns = vec![table.key];
    let mut sources = vec!["given.id".to_owned()];
    for column in table.columns {
        columns.push(column);
        sources.push(format!("given.item ->> '$.{column}'"));
    }
    // What the file holds never changes, so it is only read for a record that was not here.
    let held: &[(&str, &str)] = match table.name {
        "pictures" => &[("image", "given.file")],
        "looks" => &[
            (
                "thumbnail",
                "substr(given.file, 1, instr(given.file, char(10)) - 1)",
            ),
            (
                "settings",
                "substr(given.file, instr(given.file, char(10)) + 1)",
            ),
        ],
        _ => &[],
    };
    for (column, source) in held {
        columns.push(column);
        sources.push(format!(
            "coalesce({source}, (SELECT {column} FROM {} WHERE id = given.id))",
            table.name
        ));
    }
    let updates: Vec<_> = columns
        .iter()
        .map(|column| format!("{column} = excluded.{column}"))
        .collect();
    let sql = format!(
        "WITH given (id, item, file) AS (VALUES (?1, ?2, ?3))
         INSERT INTO {} ({}) SELECT {} FROM given WHERE true
         ON CONFLICT ({}) DO UPDATE SET {}",
        table.name,
        columns.join(", "),
        sources.join(", "),
        table.key,
        updates.join(", "),
    );
    db.prepare_cached(&sql)?
        .execute(params![id, values, file])?;
    if table.name == HABITS.name {
        db.execute("DELETE FROM plans WHERE habit_id = ?1", [id])?;
        db.execute(
            "INSERT INTO plans (habit_id, since, goal, days, active)
             SELECT ?1, value ->> 0, value ->> 1, value ->> 2, value ->> 3
             FROM json_each(?2, '$.plans')",
            params![id, values],
        )?;
        db.execute("DELETE FROM shares WHERE habit_id = ?1", [id])?;
        for (day, shares) in &item.logs {
            for (device, (value, moment)) in shares {
                db.prepare_cached("INSERT INTO shares VALUES (?1, ?2, ?3, ?4, ?5)")?
                    .execute(params![id, day, device, value, moment])?;
            }
        }
        db.execute("DELETE FROM notes WHERE habit_id = ?1", [id])?;
        for (day, note) in &item.notes {
            db.prepare_cached("INSERT INTO notes VALUES (?1, ?2, ?3, ?4)")?
                .execute(params![
                    id,
                    day,
                    note.text,
                    serde_json::json!(note.versions)
                ])?;
        }
    }
    history::forget(db, table, id)?;
    if !item.born.is_empty() {
        history::touch(db, table, id, BORN, &item.born)?;
    }
    for (field, moment) in &item.later {
        history::touch(db, table, id, field, moment)?;
    }
    Ok(())
}

/// Leaves the old name to another device, because someone else is writing under it. It happens when
/// the database was copied or went back to an earlier version.
pub fn rename_device(db: &Connection) -> rusqlite::Result<()> {
    db.execute("UPDATE device SET id = lower(hex(randomblob(4)))", [])?;
    Ok(())
}

/// The record that a file of the folder belongs to.
fn record_of(name: &str) -> Option<(&'static Table, &str)> {
    FILES
        .iter()
        .find_map(|(table, end)| Some((table, name.strip_suffix(end)?)))
}

/// What goes in the folder under that name.
pub fn file(db: &Connection, name: &str) -> rusqlite::Result<Option<String>> {
    let Some((table, id)) = record_of(name) else {
        return Ok(None);
    };
    let contents = if table.name == LOOKS.name {
        "thumbnail || char(10) || settings"
    } else {
        "image"
    };
    let sql = format!("SELECT {contents} FROM {} WHERE id = ?1", table.name);
    db.query_row(&sql, [id], |row| row.get(0)).optional()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::store::{Habit, Picture, Series, Store, Task};

    const DAY: &str = "2026-12-23";

    fn habit(id: &str, name: &str) -> Habit {
        serde_json::from_value(json!({
            "id": id, "name": name, "symbol": "drop", "tone": 1, "unit": "pages", "step": 5,
            "plans": [{ "since": "2026-12-01", "goal": 20, "days": 127, "active": true }],
            "logs": {}, "notes": {},
        }))
        .unwrap()
    }

    fn task(id: &str, fields: Value) -> Task {
        let mut task = json!({
            "id": id, "name": "Mercado", "symbol": "drop", "tone": 1, "day": DAY, "time": "",
            "done": false, "series": null,
        });
        let fields = fields.as_object().unwrap().clone();
        task.as_object_mut().unwrap().extend(fields);
        serde_json::from_value(task).unwrap()
    }

    fn series(fields: Value) -> Series {
        let mut series = json!({
            "id": "s", "name": "Mercado", "symbol": "drop", "tone": 1, "time": "", "days": 1,
            "monthDay": 0, "until": "2027-12-23", "active": true,
        });
        let fields = fields.as_object().unwrap().clone();
        series.as_object_mut().unwrap().extend(fields);
        serde_json::from_value(series).unwrap()
    }

    fn occurrence(id: &str, day: &str) -> Task {
        task(id, json!({ "series": "s", "day": day }))
    }

    fn picture(id: &str) -> Picture {
        serde_json::from_value(json!({
            "id": id, "day": DAY, "image": format!("data:image/webp;base64,{id}"), "task": null,
        }))
        .unwrap()
    }

    /// What a file holds after going through the folder.
    fn sent(store: &Store) -> State {
        State::parse(&serde_json::to_string(&store.state().unwrap()).unwrap()).unwrap()
    }

    fn receive(store: &mut Store, others: &[&State]) -> Joining {
        store.join(others, &BTreeMap::new()).unwrap()
    }

    /// Both devices read each other until neither has anything new.
    fn exchange(a: &mut Store, b: &mut Store) {
        let (from_a, from_b) = (sent(a), sent(b));
        receive(a, &[&from_b]);
        receive(b, &[&from_a]);
        assert_same(a, b);
    }

    fn records(store: &Store) -> Value {
        serde_json::to_value(store.load().unwrap()).unwrap()
    }

    fn assert_same(a: &mut Store, b: &mut Store) {
        assert_eq!(records(a), records(b));
        let (from_a, from_b) = (sent(a), sent(b));
        assert_eq!(from_a.items, from_b.items);
        assert!(!receive(a, &[&from_b]).changes_records());
        assert!(!receive(b, &[&from_a]).changes_records());
    }

    /// Two devices that already have the same records.
    fn pair(prepare: impl FnOnce(&mut Store)) -> (Store, Store) {
        let (mut a, mut b) = (Store::in_memory(), Store::in_memory());
        prepare(&mut a);
        exchange(&mut a, &mut b);
        (a, b)
    }

    fn names(store: &Store, list: &str) -> Vec<String> {
        let records = records(store);
        let list = records[list].as_array().unwrap().iter();
        list.map(|item| item["name"].as_str().unwrap().to_owned())
            .collect()
    }

    /// Puts the clock of a device years ahead.
    fn hurry(store: &mut Store) {
        let mut ahead = sent(store);
        ahead.clock += 1 << 57;
        receive(store, &[&ahead]);
    }

    #[test]
    fn records_reach_the_other_device() {
        let (mut a, mut b) = pair(|a| {
            a.save_habit(&habit("h", "Ler")).unwrap();
            a.save_log("h", DAY, 10).unwrap();
            a.save_task(&task("t", json!({}))).unwrap();
            a.save_note("h", DAY, "Capítulo 3").unwrap();
            a.save_memo(DAY, "Um dia calmo").unwrap();
            a.order_tasks(&["t".into()], DAY).unwrap();
        });
        assert_eq!(records(&b)["habits"][0]["logs"][DAY], 10);
        assert_eq!(records(&b)["habits"][0]["notes"][DAY], "Capítulo 3");
        assert_eq!(records(&b)["memos"][DAY], "Um dia calmo");

        b.delete_task("t").unwrap();
        b.save_memo(DAY, "").unwrap();
        b.save_note("h", DAY, "").unwrap();
        b.order_by_time(DAY).unwrap();
        a.save_habit(&habit("h", "Ler HQs")).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(names(&b, "habits"), ["Ler HQs"]);
        assert!(names(&a, "tasks").is_empty());
        assert_eq!(records(&a)["memos"], json!({}));
        assert_eq!(records(&a)["habits"][0]["notes"], json!({}));
        assert_eq!(records(&a)["manualDays"], json!([]));
    }

    #[test]
    fn different_fields_of_a_record_keep_both_changes() {
        let (mut a, mut b) = pair(|a| a.save_task(&task("t", json!({}))).unwrap());
        a.save_task(&task("t", json!({ "done": true }))).unwrap();
        b.save_task(&task("t", json!({ "name": "Feira", "time": "18:30" })))
            .unwrap();
        exchange(&mut a, &mut b);
        let found = records(&a)["tasks"][0].clone();
        assert_eq!(found["done"], true);
        assert_eq!(found["name"], "Feira");
    }

    #[test]
    fn a_change_that_knew_the_other_wins_whatever_the_clocks_say() {
        let (mut a, mut b) = pair(|a| a.save_task(&task("t", json!({}))).unwrap());
        hurry(&mut a);
        a.save_task(&task("t", json!({ "name": "Um" }))).unwrap();
        exchange(&mut a, &mut b);
        b.save_task(&task("t", json!({ "name": "Dois" }))).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(names(&a, "tasks"), ["Dois"]);
        b.delete_task("t").unwrap();
        exchange(&mut a, &mut b);
        assert!(names(&a, "tasks").is_empty());
    }

    #[test]
    fn logs_of_the_same_day_add_up() {
        let (mut a, mut b) = pair(|a| {
            a.save_habit(&habit("h", "Ler")).unwrap();
            let mut once = serde_json::to_value(habit("o", "Alongar")).unwrap();
            once["unit"] = "once".into();
            a.save_habit(&serde_json::from_value(once).unwrap())
                .unwrap();
            a.save_log("h", DAY, 5).unwrap();
        });
        let logged =
            |store: &Store, index: usize| records(store)["habits"][index]["logs"][DAY].clone();
        a.save_log("h", DAY, 15).unwrap();
        b.save_log("h", DAY, 10).unwrap();
        a.save_log("o", DAY, 1).unwrap();
        b.save_log("o", DAY, 1).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!((logged(&a, 0), logged(&a, 1)), (json!(20), json!(1)));

        // Correcting the total is one more change, not another sum.
        b.save_log("h", DAY, 12).unwrap();
        b.save_log("o", DAY, 0).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!((logged(&a, 0), logged(&a, 1)), (json!(12), json!(0)));

        // Clearing it on both never leaves a debt.
        a.save_log("h", DAY, 0).unwrap();
        b.save_log("h", DAY, 0).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(logged(&a, 0), 0);
        a.save_log("h", DAY, 3).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(logged(&b, 0), 3);
    }

    #[test]
    fn texts_written_apart_stay_both() {
        let (mut a, mut b) = pair(|a| a.save_memo(DAY, "Início\nFim").unwrap());
        a.save_memo(DAY, "Início\nNo celular\nFim").unwrap();
        b.save_memo(DAY, "Início\nNo computador\nFim").unwrap();
        let (from_a, from_b) = (sent(&a), sent(&b));
        assert!(receive(&mut a, &[&from_b]).joined.contains(DAY));
        receive(&mut b, &[&from_a]);
        assert_same(&mut a, &mut b);
        let memo = records(&a)["memos"][DAY].as_str().unwrap().to_owned();
        assert_eq!(memo, "Início\nNo celular\nNo computador\nFim");

        // A text that continues the other one replaces it, and erasing loses to writing.
        a.save_memo(DAY, "Só isto").unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&b)["memos"][DAY], "Só isto");
        a.save_memo(DAY, "").unwrap();
        b.save_memo(DAY, "Só isto\ne mais").unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&a)["memos"][DAY], "Só isto\ne mais");
    }

    #[test]
    fn notes_of_a_habit_join_like_the_text_of_the_day() {
        let (mut a, mut b) = pair(|a| a.save_habit(&habit("h", "Ler")).unwrap());
        let note = |store: &Store| records(store)["habits"][0]["notes"][DAY].clone();
        a.save_note("h", DAY, "No celular").unwrap();
        b.save_note("h", DAY, "No computador").unwrap();
        let (from_a, from_b) = (sent(&a), sent(&b));
        assert!(receive(&mut a, &[&from_b]).joined.contains(DAY));
        receive(&mut b, &[&from_a]);
        assert_same(&mut a, &mut b);
        assert_eq!(note(&a), "No celular\nNo computador");

        // Writing about a habit after it was deleted brings it back, with the text.
        a.delete_habit("h").unwrap();
        hurry(&mut b);
        b.save_note("h", DAY, "Depois").unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(note(&a), "Depois");

        // One that was deleted and made again starts without the old text.
        a.delete_habit("h").unwrap();
        exchange(&mut a, &mut b);
        a.save_habit(&habit("h", "Ler")).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(note(&b), Value::Null);
    }

    #[test]
    fn a_later_change_brings_back_what_was_deleted() {
        let (mut a, mut b) = pair(|a| {
            a.save_habit(&habit("h", "Ler")).unwrap();
            a.save_log("h", DAY, 10).unwrap();
            for id in ["t", "u"] {
                a.save_task(&task(id, json!({}))).unwrap();
            }
        });
        // The task was already done on the other device when it was deleted as still to do.
        b.save_task(&task("t", json!({ "done": true }))).unwrap();
        a.delete_task("t").unwrap();
        a.delete_task("u").unwrap();
        a.delete_habit("h").unwrap();
        hurry(&mut b);
        b.save_log("h", "2026-12-24", 5).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&a)["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(records(&a)["tasks"][0]["done"], true);
        let logs = &records(&a)["habits"][0]["logs"];
        assert_eq!(*logs, json!({ DAY: 10, "2026-12-24": 5 }));

        a.delete_habit("h").unwrap();
        a.delete_task("t").unwrap();
        exchange(&mut a, &mut b);
        assert!(names(&b, "habits").is_empty() && names(&b, "tasks").is_empty());
        // An undo stores the habit again, without the logs of before.
        a.save_habit(&habit("h", "Ler")).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&b)["habits"][0]["logs"], json!({}));
    }

    #[test]
    fn both_devices_extend_a_series_once() {
        let first = [occurrence("s1", "2027-12-20"), occurrence("s2", DAY)];
        let next = [
            occurrence("s3", "2027-12-27"),
            occurrence("s4", "2028-01-03"),
        ];
        let (mut a, mut b) = pair(|a| {
            a.save_series(&series(json!({})), &[], &first, Some(DAY))
                .unwrap();
        });
        a.extend_series(&series(json!({ "until": "2027-12-27" })), &next[..1])
            .unwrap();
        b.extend_series(&series(json!({ "until": "2028-01-03" })), &next)
            .unwrap();
        b.delete_task("s3").unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&a)["tasks"].as_array().unwrap().len(), 3);
        assert_eq!(records(&a)["series"][0]["until"], "2028-01-03");

        // Extending late never brings back what the other one deleted.
        a.extend_series(&series(json!({ "until": "2028-01-03" })), &next)
            .unwrap();
        assert_eq!(records(&a)["tasks"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn the_last_rule_of_a_series_replaces_the_other() {
        let (monday, tuesday, wednesday) = ("2026-12-28", "2026-12-29", "2026-12-30");
        let old = occurrence("s1", monday);
        let past = task(
            "s0",
            json!({ "series": "s", "day": "2026-12-21", "done": true }),
        );
        let (mut a, mut b) = pair(|a| {
            a.save_series(&series(json!({})), &[], &[past, old.clone()], Some(DAY))
                .unwrap();
        });
        let removed = ["s1".to_owned()];
        let rule = series(json!({ "days": 2 }));
        a.save_series(&rule, &removed, &[occurrence("s2", tuesday)], Some(DAY))
            .unwrap();
        hurry(&mut b);
        let rule = series(json!({ "days": 4 }));
        b.save_series(&rule, &removed, &[occurrence("s3", wednesday)], Some(DAY))
            .unwrap();
        exchange(&mut a, &mut b);
        let days = |store: &Store| -> Vec<Value> {
            let records = records(store);
            let tasks = records["tasks"].as_array().unwrap();
            tasks.iter().map(|task| task["day"].clone()).collect()
        };
        assert_eq!(days(&a), ["2026-12-21", wednesday]);
        assert_eq!(records(&a)["series"][0]["days"], 4);

        // Ending it also ends what the other device added without knowing.
        b.extend_series(
            &series(json!({ "days": 4, "until": "2028-01-05" })),
            &[occurrence("s9", "2028-01-05")],
        )
        .unwrap();
        a.save_series(
            &series(json!({ "days": 4, "active": false })),
            &["s3".into()],
            &[],
            Some(DAY),
        )
        .unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(days(&b), ["2026-12-21"]);
        // Undoing the end brings back its occurrences.
        a.save_series(
            &series(json!({ "days": 4 })),
            &[],
            &[occurrence("s3", wednesday)],
            None,
        )
        .unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(days(&b), ["2026-12-21", wednesday]);
    }

    #[test]
    fn a_kept_occurrence_survives_the_change_of_its_rule() {
        let kept = occurrence("s1", "2026-12-28");
        let (mut a, mut b) = pair(|a| {
            a.save_series(
                &series(json!({})),
                &[],
                std::slice::from_ref(&kept),
                Some(DAY),
            )
            .unwrap();
        });
        // Done on one device while the other one changes the rule without knowing.
        let mut done = serde_json::to_value(&kept).unwrap();
        done["done"] = true.into();
        b.save_task(&serde_json::from_value(done).unwrap()).unwrap();
        a.save_series(
            &series(json!({ "days": 3 })),
            &["s1".into()],
            &[kept],
            Some(DAY),
        )
        .unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(records(&a)["tasks"][0]["done"], true);
    }

    #[test]
    fn the_last_arrangement_wins_whole() {
        let ids = |list: [&str; 3]| list.map(String::from);
        let (mut a, mut b) = pair(|a| {
            for id in ["a", "b", "c"] {
                a.save_habit(&habit(id, id)).unwrap();
                a.save_task(&task(id, json!({ "name": id }))).unwrap();
            }
        });
        a.order_habits(&ids(["c", "b", "a"])).unwrap();
        hurry(&mut b);
        b.order_habits(&ids(["b", "a", "c"])).unwrap();
        a.order_tasks(&ids(["b", "c", "a"]), DAY).unwrap();
        a.save_task(&task("x", json!({ "name": "x" }))).unwrap();
        b.save_task(&task("y", json!({ "name": "y" }))).unwrap();
        exchange(&mut a, &mut b);
        assert_eq!(names(&a, "habits"), ["b", "a", "c"]);
        assert_eq!(names(&a, "tasks"), ["b", "c", "a", "x", "y"]);
    }

    #[test]
    fn pictures_wait_for_their_image() {
        let (mut a, mut b) = pair(|a| a.save_task(&task("t", json!({}))).unwrap());
        a.save_picture(&picture("p")).unwrap();
        a.link_picture("p", Some("t")).unwrap();
        let from_a = sent(&a);
        let joining = receive(&mut b, &[&from_a]);
        assert_eq!(joining.missing, [("p.picture".to_owned(), 24)]);
        assert!(!joining.changes_records());
        let image = a.file("p.picture").unwrap().unwrap();
        let half = BTreeMap::from([("p.picture".to_owned(), image[..9].to_owned())]);
        assert_eq!(b.join(&[&from_a], &half).unwrap().missing.len(), 1);
        let images = BTreeMap::from([("p.picture".to_owned(), image)]);
        assert!(b.join(&[&from_a], &images).unwrap().missing.is_empty());
        assert_eq!(
            b.load_pictures(None).unwrap(),
            a.load_pictures(None).unwrap()
        );

        b.delete_picture("p").unwrap();
        exchange(&mut a, &mut b);
        assert!(a.load_pictures(None).unwrap().is_empty());
        assert!(a.state().unwrap().deleted_file("p.picture"));
    }

    #[test]
    fn a_restored_copy_reaches_the_other_device() {
        let (mut a, mut b) = pair(|a| {
            a.save_habit(&habit("h", "Ler")).unwrap();
            a.save_log("h", DAY, 10).unwrap();
            a.save_task(&task("t", json!({}))).unwrap();
            a.save_memo(DAY, "Antes").unwrap();
        });
        let copy = a.load().unwrap();
        a.save_log("h", DAY, 30).unwrap();
        a.save_log("h", "2026-12-24", 5).unwrap();
        a.delete_task("t").unwrap();
        a.save_task(&task("new", json!({ "name": "Nova" })))
            .unwrap();
        a.save_memo(DAY, "Depois").unwrap();
        exchange(&mut a, &mut b);
        b.save_task(&task("unseen", json!({ "name": "Do celular" })))
            .unwrap();
        a.restore(&copy, &[]).unwrap();
        exchange(&mut a, &mut b);
        let found = records(&b);
        assert_eq!(
            found["habits"][0]["logs"],
            json!({ DAY: 10, "2026-12-24": 0 })
        );
        assert_eq!(found["memos"][DAY], "Antes");
        // What the other device had not sent yet still arrives.
        assert_eq!(names(&a, "tasks"), ["Mercado", "Do celular"]);
    }

    #[test]
    fn a_new_device_can_start_from_a_copy() {
        let mut a = Store::in_memory();
        a.save_habit(&habit("h", "Ler")).unwrap();
        a.save_log("h", DAY, 10).unwrap();
        a.save_memo(DAY, "Um").unwrap();
        let mut b = Store::in_memory();
        b.restore(&a.load().unwrap(), &[]).unwrap();
        b.save_log("h", "2026-12-24", 5).unwrap();
        a.save_log("h", DAY, 15).unwrap();
        a.save_memo(DAY, "Um\ndois").unwrap();
        a.save_habit(&habit("h", "Ler HQs")).unwrap();
        exchange(&mut a, &mut b);
        let found = &records(&b)["habits"][0];
        // The total of the copy is not added to the logs it came from.
        assert_eq!(found["logs"], json!({ DAY: 15, "2026-12-24": 5 }));
        assert_eq!(found["name"], "Ler HQs");
        assert_eq!(records(&b)["memos"][DAY], "Um\ndois");
    }

    #[test]
    fn records_from_before_synchronization_meet_without_duplicates() {
        let old = |goal: &str, text: &str| {
            Store::upgraded(&format!(
                "INSERT INTO habits VALUES ('h', 'Ler', 'drop', 1, 'pages', 5, 0);
                 INSERT INTO plans VALUES ('h', '2026-12-01', 20, 127, 1);
                 INSERT INTO logs VALUES ('h', '{DAY}', {goal});
                 INSERT INTO series VALUES ('s', 'Mercado', 'drop', 1, '', {text}, '2027-01-01', 1);
                 INSERT INTO memos VALUES ('{DAY}', 'Dia {goal}');
                 INSERT INTO pictures VALUES ('p{goal}', '{DAY}', 'data:image/a', NULL);"
            ))
        };
        let (mut a, mut b) = (old("10", "1, 0"), old("15", "0, 31"));
        assert_eq!(records(&a)["habits"][0]["logs"][DAY], 10);
        assert_eq!(a.load_pictures(None).unwrap().len(), 1);
        for id in ["p10", "p15"] {
            a.delete_picture(id).unwrap();
            b.delete_picture(id).unwrap();
        }
        exchange(&mut a, &mut b);
        assert_eq!(records(&a)["habits"][0]["logs"][DAY], 15);
        let memo = records(&a)["memos"][DAY].as_str().unwrap().to_owned();
        assert!(memo.contains("Dia 10") && memo.contains("Dia 15"));
    }

    #[test]
    fn files_that_cannot_be_read_say_why() {
        let store = Store::in_memory();
        let mut state = store.state().unwrap();
        let whole = serde_json::to_string(&state).unwrap();
        assert!(State::parse(&whole).is_ok());
        for bad in ["", "{}", "[]", &whole[..whole.len() - 1]] {
            assert_eq!(State::parse(bad), Err(Problem::Unreadable));
        }
        state.clock = i64::MAX;
        let endless = serde_json::to_string(&state).unwrap();
        assert_eq!(State::parse(&endless), Err(Problem::Unreadable));
        // A newer app can use a format that this one does not know.
        let newer = json!({ "app": APP, "version": VERSION + 1, "items": 5 });
        assert_eq!(State::parse(&newer.to_string()), Err(Problem::Newer));
    }

    #[test]
    fn invalid_records_change_nothing() {
        let (mut a, _) = pair(|a| a.save_task(&task("t", json!({}))).unwrap());
        let mut other = Store::in_memory();
        other.save_task(&task("good", json!({}))).unwrap();
        other.save_task(&task("bad", json!({}))).unwrap();
        let mut bad = sent(&other);
        let item = bad.items.tasks.get_mut("bad").unwrap();
        item.values.insert("day".into(), "2026-02-30".into());
        let before = sent(&a);
        assert!(a.join(&[&bad], &BTreeMap::new()).is_err());
        assert_eq!(sent(&a), before);
    }

    /// Random changes on three devices that read each other now and then, in any order, and also
    /// files that are out of date.
    fn settle_random_changes(seeds: impl Iterator<Item = u64>) {
        for seed in seeds {
            let mut random = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut pick = |limit: usize| {
                random ^= random << 13;
                random ^= random >> 7;
                random ^= random << 17;
                (random % limit as u64) as usize
            };
            let mut stores = [(); 3].map(|()| Store::in_memory());
            let mut sent_files = Vec::new();
            for step in 0..60 {
                let store = &mut stores[pick(3)];
                let id = ["a", "b", "c"][pick(3)];
                let day = ["2026-12-21", "2026-12-22"][pick(2)];
                let name = format!("{step}");
                match pick(17) {
                    0 | 1 => {
                        let fields = json!({ "name": name, "day": day, "done": pick(2) == 1 });
                        store.save_task(&task(id, fields)).unwrap();
                    }
                    2 => store.delete_task(id).unwrap(),
                    3 => store.save_habit(&habit(id, &name)).unwrap(),
                    4 => store.delete_habit(id).unwrap(),
                    5 | 6 => {
                        if names(store, "habits").len() == 3 {
                            store.save_log(id, day, pick(30) as i64).unwrap();
                        }
                    }
                    7 => store.save_memo(day, &name.repeat(pick(3))).unwrap(),
                    8 => {
                        let ids: Vec<String> = records(store)["tasks"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .rev()
                            .map(|task| task["id"].as_str().unwrap().into())
                            .collect();
                        store.order_tasks(&ids, day).unwrap();
                    }
                    9 => {
                        let rule = series(json!({ "name": name, "active": pick(3) > 0 }));
                        let removed = ["s0".into(), "s1".into()];
                        let tasks = [occurrence(&format!("s{}", pick(3)), day)];
                        store
                            .save_series(&rule, &removed, &tasks, Some(day))
                            .unwrap();
                    }
                    10 => {
                        let copy = store.load().unwrap();
                        stores[pick(3)].restore(&copy, &[]).unwrap();
                    }
                    11 => {
                        if !names(store, "series").is_empty() {
                            let until = ["2027-12-27", "2028-01-03"][pick(2)];
                            let next = [occurrence("s3", "2027-12-27"), occurrence("s2", day)];
                            let longer = series(json!({ "until": until }));
                            store.extend_series(&longer, &next).unwrap();
                        }
                    }
                    12 => sent_files.push(sent(store)),
                    13 | 14 => {
                        if names(store, "habits").len() == 3 {
                            store.save_note(id, day, &name.repeat(pick(3))).unwrap();
                        }
                    }
                    _ => {
                        if !sent_files.is_empty() {
                            let file = &sent_files[pick(sent_files.len())];
                            receive(store, &[file]);
                        }
                    }
                }
            }
            // Everyone reads everyone, as the folder does, until nothing is new.
            let mut rounds = 0;
            loop {
                let files = [0, 1, 2].map(|index| sent(&stores[index]));
                let mut changed = false;
                for store in &mut stores {
                    changed |= receive(store, &files.each_ref()).changes_records();
                }
                if !changed {
                    break;
                }
                rounds += 1;
                assert!(rounds < 10, "seed {seed} never settles");
            }
            let [a, b, c] = &stores;
            assert_eq!(records(a), records(b), "seed {seed}");
            assert_eq!(records(b), records(c), "seed {seed}");
        }
    }

    #[test]
    fn any_order_of_changes_ends_the_same() {
        std::thread::scope(|scope| {
            for first in 1..=4 {
                scope.spawn(move || settle_random_changes((first..=80).step_by(4)));
            }
        });
    }
}
