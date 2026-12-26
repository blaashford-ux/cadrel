-- Renames, moves and deletes (docs/UX-PLAN.md step 3). A move changes a file's path and keeps its id, so its history and everything that
-- refers to it follow. A delete only marks the file: it keeps its versions and can be restored. A deleted file's path is set aside so the
-- name is free again, and the path it had is kept here.

ALTER TABLE vault_file ADD COLUMN deleted_at TEXT;

ALTER TABLE vault_file ADD COLUMN deleted_by TEXT;

ALTER TABLE vault_file ADD COLUMN deleted_path TEXT;
