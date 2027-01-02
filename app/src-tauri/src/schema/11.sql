-- The looks the user keeps also go to the other devices, dated in `moments` like the records. Each one
-- tells where it was saved, because the framing of its picture only suits that screen.
ALTER TABLE looks ADD COLUMN device TEXT NOT NULL DEFAULT '';
UPDATE looks SET device = (SELECT id FROM device);

PRAGMA user_version = 11;
