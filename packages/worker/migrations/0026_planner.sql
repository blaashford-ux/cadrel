-- The Planner (docs/OVERHAUL-PLAN.md section 7): a task's status in more steps than open and done, its priority, dates, phase and track, one
-- level of subtasks, who reported it and who reviews it, labels, a checklist, comments, watchers, and the notifications people get about it.
-- `state` stays as the open/done/cancelled view of `status`, so everything that reads `state` keeps working; a task made before this has no
-- status and reads as To do, Done or Cancelled from its state.

ALTER TABLE task ADD COLUMN status TEXT;
ALTER TABLE task ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE task ADD COLUMN start TEXT;
ALTER TABLE task ADD COLUMN estimate_days REAL;
ALTER TABLE task ADD COLUMN phase TEXT;
ALTER TABLE task ADD COLUMN track TEXT;
ALTER TABLE task ADD COLUMN parent_id TEXT;
ALTER TABLE task ADD COLUMN reporter_id TEXT;
ALTER TABLE task ADD COLUMN reviewer_id TEXT;
ALTER TABLE task ADD COLUMN position REAL;
CREATE INDEX task_parent ON task (parent_id);
CREATE INDEX task_reviewer ON task (studio_id, reviewer_id, status);

CREATE TABLE task_label (
  task_id TEXT NOT NULL REFERENCES task(id),
  label TEXT NOT NULL,
  PRIMARY KEY (task_id, label)
);
CREATE INDEX task_label_label ON task_label (label);

CREATE TABLE task_check (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES task(id),
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL
);
CREATE INDEX task_check_task ON task_check (task_id, position);

-- Comments are threaded one level: a reply names the comment it answers. `mentions` is the JSON list of people named with @ in it.
-- A removed comment keeps its row (so its replies keep their place) with its text cleared.
CREATE TABLE task_comment (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES task(id),
  parent_id TEXT REFERENCES task_comment(id),
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  mentions TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT
);
CREATE INDEX task_comment_task ON task_comment (task_id, created_at);

CREATE TABLE task_watcher (
  task_id TEXT NOT NULL REFERENCES task(id),
  person_id TEXT NOT NULL,
  PRIMARY KEY (task_id, person_id)
);
CREATE INDEX task_watcher_person ON task_watcher (person_id);

-- One row per person per thing they should know about. Never for what the person did themselves.
CREATE TABLE notification (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  task_id TEXT,
  actor TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX notification_person ON notification (studio_id, person_id, read_at, created_at);
