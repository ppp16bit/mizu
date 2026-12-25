-- Every activity shares one icon style and one color, kept with the appearance of the app. Each one
-- still has its own symbol and the tint that tells it apart when the color is automatic.
ALTER TABLE habits DROP COLUMN style;
ALTER TABLE habits DROP COLUMN color;
ALTER TABLE tasks DROP COLUMN style;
ALTER TABLE tasks DROP COLUMN color;
ALTER TABLE series DROP COLUMN style;
ALTER TABLE series DROP COLUMN color;

PRAGMA user_version = 3;
