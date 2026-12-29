-- What the user writes about a habit on a day, with the same rules as the text of the day in `memos`.
CREATE TABLE notes (
  habit_id TEXT NOT NULL REFERENCES habits (id),
  day TEXT NOT NULL CHECK (day IS date(day)),
  text TEXT NOT NULL CHECK (length(text) <= 200000),
  versions TEXT NOT NULL CHECK (json_type(versions) = 'object'),
  PRIMARY KEY (habit_id, day)
) STRICT;

-- A goal in minutes can take the whole day.
ALTER TABLE plans RENAME TO old_plans;
CREATE TABLE plans (
  habit_id TEXT NOT NULL REFERENCES habits (id),
  since TEXT NOT NULL CHECK (since IS date(since)),
  goal INTEGER NOT NULL CHECK (goal BETWEEN 1 AND 1440),
  -- One bit per weekday, from Monday to Sunday.
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 127),
  -- Archiving starts a plan that is not active.
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  PRIMARY KEY (habit_id, since)
) STRICT;
INSERT INTO plans SELECT habit_id, since, goal, days, active FROM old_plans;
DROP TABLE old_plans;

PRAGMA user_version = 7;
