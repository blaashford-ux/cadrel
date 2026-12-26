-- Deleting art (docs/UX-PLAN.md step 19): an asset is only marked, so it can be restored with its versions, approvals and uses.
ALTER TABLE asset ADD COLUMN deleted_at TEXT;

ALTER TABLE asset ADD COLUMN deleted_by TEXT;

-- The dictionary that belongs to the work (step 24): words for a book, a series or the whole Studio. A scope_id of '' means the Studio.
CREATE TABLE studio_word (
  studio_id TEXT NOT NULL,
  scope_id TEXT NOT NULL DEFAULT '',
  word TEXT NOT NULL,
  added_at TEXT NOT NULL,
  added_by TEXT NOT NULL,
  PRIMARY KEY (studio_id, scope_id, word)
);
