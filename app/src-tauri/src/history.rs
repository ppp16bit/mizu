//! Notes when and on which device each record last changed, so that two devices can join them.

use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value};

/// Records that are compared field by field. `state.rs` joins them in this order, because habits
/// and tasks refer to the tables before them.
pub struct Table {
    pub name: &'static str,
    pub key: &'static str,
    pub columns: &'static [&'static str],
}

pub const SERIES: Table = Table {
    name: "series",
    key: "id",
    columns: &[
        "name",
        "symbol",
        "tone",
        "time",
        "days",
        "month_day",
        "until",
        "active",
        "cut_day",
        "cut_moment",
    ],
};
pub const HABITS: Table = Table {
    name: "habits",
    key: "id",
    columns: &["name", "symbol", "tone", "unit", "step", "position"],
};
pub const TASKS: Table = Table {
    name: "tasks",
    key: "id",
    columns: &[
        "name",
        "symbol",
        "tone",
        "day",
        "time",
        "done",
        "series_id",
        "position",
    ],
};
pub const PICTURES: Table = Table {
    name: "pictures",
    key: "id",
    columns: &["day", "task", "position"],
};
/// The looks the user keeps, which are not in the copies of the records.
pub const LOOKS: Table = Table {
    name: "looks",
    key: "id",
    columns: &["name", "saved", "device"],
};
pub const MANUAL_DAYS: Table = Table {
    name: "manual_days",
    key: "day",
    columns: &[],
};

/// The field of a creation, which dates every field without a later change.
pub const BORN: &str = "";
pub const DELETED: &str = "deleted";
/// Deleted while it was still to be done.
pub const DROPPED: &str = "dropped";
/// The device in `shares` of what came from a copy. See `State::join`.
pub const FROM_COPY: &str = "copy";

type Fields = Map<String, Value>;

/// The expression that gathers the fields of a record.
pub fn fields_of(table: &Table) -> String {
    let mut pairs: Vec<_> = table
        .columns
        .iter()
        .map(|column| format!("'{column}', {column}"))
        .collect();
    if table.name == HABITS.name {
        pairs.push(
            "'plans', json((SELECT json_group_array(json_array(since, goal, days, active) ORDER BY since)
                            FROM plans WHERE habit_id = habits.id))"
                .into(),
        );
    }
    if table.name == PICTURES.name {
        // Tells a whole image from one that is still arriving.
        pairs.push("'size', length(image)".into());
    }
    if table.name == LOOKS.name {
        pairs.push("'size', octet_length(thumbnail) + 1 + octet_length(settings)".into());
    }
    format!("json_object({})", pairs.join(", "))
}

fn fields(db: &Connection, table: &Table, id: &str) -> rusqlite::Result<Option<Fields>> {
    let sql = format!(
        "SELECT {} FROM {} WHERE {} = ?1",
        fields_of(table),
        table.name,
        table.key
    );
    let found: Option<Value> = db
        .prepare_cached(&sql)?
        .query_row([id], |row| row.get(0))
        .optional()?;
    Ok(found.and_then(|value| match value {
        Value::Object(fields) => Some(fields),
        _ => None,
    }))
}

/// The moment of a change made now. It follows every moment this device has seen, so a change made
/// after another one always counts as later, whatever the clocks say.
pub fn next_moment(db: &Connection) -> rusqlite::Result<String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |age| age.as_millis() as i64);
    db.query_row(
        "UPDATE device SET clock = max(clock + 1, ?1) RETURNING clock, id",
        [now << 16],
        |row| Ok(moment(row.get(0)?, &row.get::<_, String>(1)?)),
    )
}

/// Sorts by time as a text. The device settles a tie.
pub fn moment(clock: i64, device: &str) -> String {
    format!("{clock:016x}{device}")
}

/// Dates one field, even if its value is the same.
pub fn touch(
    db: &Connection,
    table: &Table,
    id: &str,
    field: &str,
    moment: &str,
) -> rusqlite::Result<()> {
    db.prepare_cached(
        "INSERT INTO moments (kind, id, field, moment) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (kind, id, field) DO UPDATE SET moment = excluded.moment",
    )?
    .execute(params![table.name, id, field, moment])?;
    Ok(())
}

/// Leaves the record without a date, older than any change.
pub fn forget(db: &Connection, table: &Table, id: &str) -> rusqlite::Result<()> {
    db.prepare_cached("DELETE FROM moments WHERE kind = ?1 AND id = ?2")?
        .execute([table.name, id])?;
    Ok(())
}

/// Whether the record is or was here.
pub fn is_known(db: &Connection, table: &Table, id: &str) -> rusqlite::Result<bool> {
    Ok(fields(db, table, id)?.is_some()
        || db
            .prepare_cached("SELECT 1 FROM moments WHERE kind = ?1 AND id = ?2")?
            .exists([table.name, id])?)
}

/// Runs a change of one record and dates what it really changed.
pub fn track(
    db: &Connection,
    table: &Table,
    id: &str,
    moment: &str,
    change: impl FnOnce() -> rusqlite::Result<()>,
) -> rusqlite::Result<()> {
    let before = fields(db, table, id)?;
    change()?;
    match (before, fields(db, table, id)?) {
        (None, None) => Ok(()),
        (None, Some(_)) => {
            forget(db, table, id)?;
            touch(db, table, id, BORN, moment)
        }
        (Some(before), None) => {
            let pending = before.get("done").and_then(Value::as_i64) == Some(0);
            forget(db, table, id)?;
            touch(
                db,
                table,
                id,
                if pending { DROPPED } else { DELETED },
                moment,
            )
        }
        (Some(before), Some(after)) => {
            for (field, value) in &after {
                if before.get(field) != Some(value) {
                    // The rule of a series only makes sense whole.
                    let whole = table.name == SERIES.name;
                    touch(db, table, id, if whole { BORN } else { field }, moment)?;
                }
            }
            Ok(())
        }
    }
}
