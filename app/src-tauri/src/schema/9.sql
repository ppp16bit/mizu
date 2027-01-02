-- The animated pictures of Hoje, as they were chosen. The preferences hold a still of each one and
-- its id. Like the looks, they belong to this device: copies and the other devices do not have them.
CREATE TABLE animations (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL
    CHECK (data GLOB 'data:image/gif;base64,*' AND length(data) <= 12000000)
) STRICT;

PRAGMA user_version = 9;
