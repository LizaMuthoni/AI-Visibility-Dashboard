-- Kordi database schema
-- SQLite, applied by lib/db.ts on first open.

CREATE TABLE IF NOT EXISTS categories (
  slug          TEXT PRIMARY KEY,
  brand         TEXT NOT NULL,
  brand_domain  TEXT NOT NULL,
  config_json   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entities (
  id            TEXT NOT NULL,
  category      TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL,        -- 'brand' | 'competitor'
  domains_json  TEXT NOT NULL DEFAULT '[]',
  aliases_json  TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (category, id)          -- ids (slugified names) can collide across categories
);

CREATE INDEX IF NOT EXISTS idx_entities_category ON entities(category);

CREATE TABLE IF NOT EXISTS verticals (
  category          TEXT NOT NULL,
  slug              TEXT NOT NULL,
  name              TEXT NOT NULL,
  audience          TEXT,
  headline_question TEXT,
  PRIMARY KEY (category, slug)
);

CREATE TABLE IF NOT EXISTS questions (
  id          TEXT NOT NULL,
  category    TEXT NOT NULL,
  vertical    TEXT NOT NULL,
  intent      TEXT,
  phrasing_a  TEXT,
  phrasing_b  TEXT,
  phrasing_c  TEXT,
  PRIMARY KEY (category, id)  -- ids can collide across categories
);

CREATE INDEX IF NOT EXISTS idx_questions_category ON questions(category);
CREATE INDEX IF NOT EXISTS idx_questions_vertical ON questions(category, vertical);

CREATE TABLE IF NOT EXISTS runs (
  run_id                 TEXT PRIMARY KEY,
  category               TEXT NOT NULL,
  started_at             TEXT NOT NULL,
  finished_at            TEXT,
  runner                 TEXT NOT NULL,
  git_sha                TEXT,
  category_hash          TEXT NOT NULL,
  config_hash            TEXT NOT NULL,
  config_json            TEXT NOT NULL,
  task_set               TEXT,
  question_ids_json      TEXT NOT NULL DEFAULT '[]',
  control_set            TEXT,
  control_question_ids_json TEXT NOT NULL DEFAULT '[]',
  is_legacy              INTEGER NOT NULL DEFAULT 0,
  metrics_json           TEXT
);

CREATE INDEX IF NOT EXISTS idx_runs_category_started ON runs(category, started_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  session_id      TEXT NOT NULL,
  category        TEXT NOT NULL,
  vertical        TEXT NOT NULL,
  question_id     TEXT NOT NULL,
  phrasing_id     TEXT NOT NULL,
  agent           TEXT NOT NULL,
  model           TEXT NOT NULL,
  prompt          TEXT NOT NULL,
  asked_at        TEXT NOT NULL,
  answer_summary  TEXT,
  plan_text       TEXT,
  runner          TEXT NOT NULL,
  run_id          TEXT REFERENCES runs(run_id),
  repeat_index    INTEGER NOT NULL DEFAULT 1,
  config_hash     TEXT,
  config_json     TEXT,
  raw_json        TEXT NOT NULL,
  PRIMARY KEY (category, session_id)  -- ids can collide across categories
);

CREATE INDEX IF NOT EXISTS idx_sessions_category ON sessions(category);
CREATE INDEX IF NOT EXISTS idx_sessions_vertical ON sessions(category, vertical);
CREATE INDEX IF NOT EXISTS idx_sessions_question ON sessions(question_id);

CREATE TABLE IF NOT EXISTS mentions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id        TEXT NOT NULL,
  entity_id         TEXT,
  raw_name          TEXT NOT NULL,
  position          INTEGER NOT NULL,
  framing           TEXT NOT NULL,
  reason            TEXT,
  install_snippet   TEXT
);

CREATE INDEX IF NOT EXISTS idx_mentions_session ON mentions(session_id);
CREATE INDEX IF NOT EXISTS idx_mentions_entity ON mentions(entity_id);

CREATE TABLE IF NOT EXISTS sources (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id        TEXT NOT NULL,
  seq               INTEGER NOT NULL,
  kind              TEXT NOT NULL,   -- 'search' | 'fetch'
  url               TEXT NOT NULL,
  domain            TEXT,            -- null/'search' for kind=search
  path              TEXT,
  query             TEXT,
  title             TEXT,
  used_for          TEXT,
  cited_in_answer   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sources_session ON sources(session_id);
CREATE INDEX IF NOT EXISTS idx_sources_domain ON sources(domain);

CREATE TABLE IF NOT EXISTS domain_tags (
  category    TEXT NOT NULL,
  domain      TEXT NOT NULL,
  tag         TEXT NOT NULL,   -- 'yours' | 'rival' | 'unclassified' | ...
  label       TEXT,
  entity_id   TEXT,
  PRIMARY KEY (category, domain)
);

CREATE TABLE IF NOT EXISTS fixes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  category          TEXT NOT NULL,
  rank              INTEGER NOT NULL,
  title             TEXT NOT NULL,
  action            TEXT NOT NULL,
  why               TEXT,
  model_urls_json   TEXT NOT NULL DEFAULT '[]',
  uplift_estimate   TEXT,
  surface_tag       TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_fixes_category ON fixes(category);

CREATE TABLE IF NOT EXISTS metrics_cache (
  category      TEXT NOT NULL,
  key           TEXT NOT NULL,
  value_json    TEXT NOT NULL,
  computed_at   TEXT NOT NULL,
  PRIMARY KEY (category, key)
);
