-- The task that a picture is about. It may be gone or come back with an undo, so nothing enforces it.
ALTER TABLE pictures ADD COLUMN task TEXT;

PRAGMA user_version = 5;
