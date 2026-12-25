-- What the user writes about a day. Links are part of the text.
CREATE TABLE memos (
  day TEXT PRIMARY KEY CHECK (day IS date(day)),
  text TEXT NOT NULL CHECK (trim(text) <> '' AND length(text) <= 20000)
) STRICT;

-- Pictures of a day, already reduced by the interface and kept as data addresses.
CREATE TABLE pictures (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL CHECK (day IS date(day)),
  image TEXT NOT NULL CHECK (image GLOB 'data:image/*' AND length(image) <= 4000000)
) STRICT;

CREATE INDEX pictures_by_day ON pictures (day);

PRAGMA user_version = 4;
