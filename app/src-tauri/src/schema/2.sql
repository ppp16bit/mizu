-- What a habit asks for from a given day on. Earlier days keep the plan they had.
CREATE TABLE plans (
  habit_id TEXT NOT NULL REFERENCES habits (id),
  since TEXT NOT NULL CHECK (since IS date(since)),
  goal INTEGER NOT NULL CHECK (goal BETWEEN 1 AND 999),
  -- One bit per weekday, from Monday to Sunday.
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 127),
  -- Archiving starts a plan that is not active.
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  PRIMARY KEY (habit_id, since)
) STRICT;

INSERT INTO plans (habit_id, since, goal, days, active)
  SELECT id, start, goal, 127, 1 FROM habits;

ALTER TABLE habits DROP COLUMN goal;
ALTER TABLE habits DROP COLUMN start;

-- A repeating task. Its occurrences are ordinary tasks, created up to `until`.
CREATE TABLE series (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (trim(name) <> '' AND length(name) <= 70),
  symbol TEXT NOT NULL,
  style TEXT NOT NULL CHECK (style IN ('regular', 'fill', 'duotone', 'soft')),
  color TEXT NOT NULL CHECK (color = '' OR (length(color) = 7 AND color GLOB '#*' AND substr(color, 2) NOT GLOB '*[^0-9a-fA-F]*')),
  tone INTEGER NOT NULL CHECK (tone BETWEEN 0 AND 3),
  time TEXT NOT NULL CHECK (time = '' OR time IS strftime('%H:%M', time)),
  -- Weekdays as in `plans`, or zero for a day of the month.
  days INTEGER NOT NULL CHECK (days BETWEEN 0 AND 127),
  month_day INTEGER NOT NULL CHECK (month_day BETWEEN 0 AND 31),
  until TEXT NOT NULL CHECK (until IS date(until)),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  CHECK ((days = 0) <> (month_day = 0))
) STRICT;

ALTER TABLE tasks ADD COLUMN series_id TEXT REFERENCES series (id);

PRAGMA user_version = 2;
