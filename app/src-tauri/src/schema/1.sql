CREATE TABLE habits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (trim(name) <> '' AND length(name) <= 70),
  symbol TEXT NOT NULL,
  style TEXT NOT NULL CHECK (style IN ('regular', 'fill', 'duotone', 'soft')),
  color TEXT NOT NULL CHECK (color = '' OR (length(color) = 7 AND color GLOB '#*' AND substr(color, 2) NOT GLOB '*[^0-9a-fA-F]*')),
  tone INTEGER NOT NULL CHECK (tone BETWEEN 0 AND 3),
  unit TEXT NOT NULL CHECK (unit IN ('once', 'minutes', 'pages', 'times')),
  goal INTEGER NOT NULL CHECK (goal BETWEEN 1 AND 999),
  step INTEGER NOT NULL CHECK (step BETWEEN 1 AND 999),
  start TEXT NOT NULL CHECK (start IS date(start)),
  position INTEGER NOT NULL
) STRICT;

CREATE TABLE logs (
  habit_id TEXT NOT NULL REFERENCES habits (id),
  day TEXT NOT NULL CHECK (day IS date(day)),
  value INTEGER NOT NULL CHECK (value BETWEEN 0 AND 9999),
  PRIMARY KEY (habit_id, day)
) STRICT;

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (trim(name) <> '' AND length(name) <= 70),
  symbol TEXT NOT NULL,
  style TEXT NOT NULL CHECK (style IN ('regular', 'fill', 'duotone', 'soft')),
  color TEXT NOT NULL CHECK (color = '' OR (length(color) = 7 AND color GLOB '#*' AND substr(color, 2) NOT GLOB '*[^0-9a-fA-F]*')),
  tone INTEGER NOT NULL CHECK (tone BETWEEN 0 AND 3),
  day TEXT NOT NULL CHECK (day IS date(day)),
  time TEXT NOT NULL CHECK (time = '' OR time IS strftime('%H:%M', time)),
  done INTEGER NOT NULL CHECK (done IN (0, 1)),
  position INTEGER NOT NULL
) STRICT;

-- Days whose tasks follow a manual order instead of the clock.
CREATE TABLE manual_days (
  day TEXT PRIMARY KEY CHECK (day IS date(day))
) STRICT;

PRAGMA user_version = 1;
