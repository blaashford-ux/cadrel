-- The Studio's own Preflight checks: what its books should have beyond a store's rule pack (a link to the community in the back matter, an Also by
-- page) and what only a person can confirm (the preorder posts are scheduled). Cadrel ships a few (`shipped`); each can be changed, switched off
-- (`enabled`) or taken away (`archived_at`, kept so a shipped check is not put back). `rule` is JSON (docs: kernel/src/preflightChecks.ts).

CREATE TABLE preflight_check (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rule TEXT NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('error', 'warning', 'suggestion')),
  enabled INTEGER NOT NULL DEFAULT 1,
  shipped INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE (studio_id, key)
);
