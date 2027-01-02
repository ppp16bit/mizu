-- A video is too large to travel in one message, so the files of the animated pictures are kept in
-- pieces. A GIF stored before this is a single one.
CREATE TABLE animation_pieces (
  id TEXT NOT NULL,
  piece INTEGER NOT NULL CHECK (piece >= 0),
  data TEXT NOT NULL CHECK (data GLOB 'data:*;base64,*' AND length(data) <= 12000000),
  PRIMARY KEY (id, piece)
) STRICT;

INSERT INTO animation_pieces (id, piece, data) SELECT id, 0, data FROM animations;
DROP TABLE animations;

PRAGMA user_version = 10;
