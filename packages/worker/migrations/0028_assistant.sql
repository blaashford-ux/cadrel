-- The assistant as a team member (docs/OVERHAUL-PLAN.md section 6, step 6). A task given to the assistant becomes a job in the assistant queue:
-- the skill to run, the Series or Book it works on, the files it reads and may write, and (once a computer with the files has added them) their
-- text, so a runner with no access to that computer can do the work. A runner claims a job, writes to its log, and submits a proposal; nothing it
-- proposes is applied until the person who gave it the task accepts it.

CREATE TABLE assistant_job (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES task(id),
  project_id TEXT NOT NULL,
  skill TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  reads TEXT NOT NULL DEFAULT '[]',
  writes TEXT NOT NULL DEFAULT '[]',
  inputs TEXT,
  runner TEXT,
  claimed_by TEXT,
  claimed_at TEXT,
  log TEXT NOT NULL DEFAULT '[]',
  result TEXT,
  submitted_at TEXT,
  closed_at TEXT,
  closed_by TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX assistant_job_status ON assistant_job (studio_id, status);
CREATE INDEX assistant_job_task ON assistant_job (task_id);

-- A person's tokens for the remote assistant connector (Claude Duet and other remote MCP clients). Only a hash is kept; the token is shown once.
CREATE TABLE assistant_token (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  label TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX assistant_token_person ON assistant_token (studio_id, person_id);
