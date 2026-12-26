-- Who this device is among the ones that share the records, and its last moment. A moment is the
-- time in milliseconds followed by 16 bits that count changes, so it always grows.
CREATE TABLE device (
  id TEXT NOT NULL,
  clock INTEGER NOT NULL
) STRICT;

INSERT INTO device VALUES (lower(hex(randomblob(4))), 1);

-- When and where each record last changed: the moment in hexadecimal and then the device. The empty
-- field is the creation, and only later changes of a field have their own row. A record that is gone
-- has a single row, `deleted`, or `dropped` for a task that was still to be done. Records without a
-- row are older than this table.
CREATE TABLE moments (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  field TEXT NOT NULL,
  moment TEXT NOT NULL,
  PRIMARY KEY (kind, id, field)
) STRICT, WITHOUT ROWID;

-- What each device added to the total of a day, so that logs made apart add up. The device without
-- a name holds what is older than this table.
CREATE TABLE shares (
  habit_id TEXT NOT NULL REFERENCES habits (id),
  day TEXT NOT NULL CHECK (day IS date(day)),
  device TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (abs(value) <= 1000000),
  moment TEXT NOT NULL,
  PRIMARY KEY (habit_id, day, device)
) STRICT;

INSERT INTO shares SELECT habit_id, day, '', value, '' FROM logs;
DROP TABLE logs;

CREATE VIEW logs AS
  SELECT habit_id, day,
    max(0, min(sum(value), CASE unit WHEN 'once' THEN 1 ELSE 9999 END)) AS value
  FROM shares JOIN habits ON habits.id = habit_id
  GROUP BY habit_id, day;

-- An empty text is one that was erased. `versions` holds, for each device, the clock of its last
-- change that this text includes. Joined texts can be longer than the interface lets one write.
ALTER TABLE memos RENAME TO old_memos;
CREATE TABLE memos (
  day TEXT PRIMARY KEY CHECK (day IS date(day)),
  text TEXT NOT NULL CHECK (length(text) <= 200000),
  versions TEXT NOT NULL CHECK (json_type(versions) = 'object')
) STRICT;
INSERT INTO memos SELECT day, text, json_object(id, 1) FROM old_memos, device;
DROP TABLE old_memos;

ALTER TABLE pictures ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
UPDATE pictures SET position = rowid;

-- From which day on the last change of the rule replaced the occurrences still to be done, and when.
ALTER TABLE series ADD COLUMN cut_day TEXT NOT NULL DEFAULT '';
ALTER TABLE series ADD COLUMN cut_moment TEXT NOT NULL DEFAULT '';

PRAGMA user_version = 6;
