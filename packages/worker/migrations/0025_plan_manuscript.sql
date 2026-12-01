-- A release plan is for one manuscript: the vault file it was made for, and the path it had then (for a label when the file cannot be read).
-- Plans made before this have neither, and stay plans of their project.

ALTER TABLE release_plan ADD COLUMN manuscript_file_id TEXT;
ALTER TABLE release_plan ADD COLUMN manuscript_path TEXT;
CREATE INDEX release_plan_manuscript ON release_plan (studio_id, manuscript_file_id);
