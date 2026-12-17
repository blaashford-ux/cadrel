-- The replay record is written once per signed request, so it is kept as small as it can be: one row per request instead of a row and an index entry.
-- It only ever holds the last ten minutes, so starting it empty loses nothing (a request older than that is refused as stale before it is looked up).

DROP TABLE request_nonce;
CREATE TABLE request_nonce (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;
