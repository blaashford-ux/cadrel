-- The production template (docs/OVERHAUL-PLAN.md section 5): the tasks a Series and each Book are planned from, with their phases, dates
-- relative to the release, dependencies and the rule that says when each is done. The shipped default lives in the app; a Studio keeps the
-- versions it has edited here, every version kept, so a plan always names the exact version it came from.

CREATE TABLE production_template (
  studio_id TEXT NOT NULL,
  key TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (studio_id, key, version)
);

-- Which template version a Series or Book was planned from, and (for a Book) its target release date.
CREATE TABLE project_plan (
  studio_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  level TEXT NOT NULL,
  template_key TEXT NOT NULL,
  template_version INTEGER NOT NULL,
  target_date TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (studio_id, project_id)
);

-- A planned task remembers which template task it came from, the rule that completes it (copied, so editing the template later changes
-- no plan already made), and, once the rule closed it, why.
ALTER TABLE task ADD COLUMN template_key TEXT;
ALTER TABLE task ADD COLUMN rule TEXT;
ALTER TABLE task ADD COLUMN done_reason TEXT;
CREATE INDEX task_template ON task (studio_id, project_id, template_key);
