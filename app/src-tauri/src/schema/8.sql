-- The looks the user keeps to come back to. They belong to this device and are not records: copies
-- and the other devices do not have them. The interface checks the settings before it uses them.
CREATE TABLE looks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  -- Milliseconds, which only put the last one first.
  saved INTEGER NOT NULL,
  thumbnail TEXT NOT NULL CHECK (length(thumbnail) <= 300000),
  settings TEXT NOT NULL CHECK (json_type(settings) = 'object' AND length(settings) <= 3000000)
) STRICT;

PRAGMA user_version = 8;
