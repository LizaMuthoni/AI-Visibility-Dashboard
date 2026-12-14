-- Supabase SQL migration for AgentSq
-- Run this in the Supabase SQL editor to set up all remote tables.
-- Safe to re-run: every CREATE TABLE/INDEX uses IF NOT EXISTS, and every
-- policy is dropped first (Postgres has no "CREATE POLICY IF NOT EXISTS").

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- metrics_cache - precomputed dashboard metrics (unchanged)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS metrics_cache (
  category TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  computed_at TIMESTAMP NOT NULL,
  PRIMARY KEY (category, key)
);

CREATE INDEX IF NOT EXISTS idx_metrics_cache_category ON metrics_cache(category);

ALTER TABLE metrics_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for all users" ON metrics_cache;
CREATE POLICY "Enable read access for all users" ON metrics_cache
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Enable insert/update for service role" ON metrics_cache;
CREATE POLICY "Enable insert/update for service role" ON metrics_cache
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Enable update for service role" ON metrics_cache;
CREATE POLICY "Enable update for service role" ON metrics_cache
  FOR UPDATE
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Raw data mirror - categories/entities/sessions/mentions/sources, mirroring
-- the local SQLite schema (db/schema.sql) so every ingest also becomes the
-- system of record in Supabase, not just the precomputed metrics.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS categories (
  slug          TEXT PRIMARY KEY,
  brand         TEXT NOT NULL,
  brand_domain  TEXT NOT NULL,
  config_json   TEXT NOT NULL
);

-- Differentiates seeded/demo categories from real, paying clients (added
-- after the first real client, Canva, came on board) - re-running this
-- file on an already-created table adds the column without data loss.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS entities (
  id            TEXT NOT NULL,
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL,
  domains_json  TEXT NOT NULL DEFAULT '[]',
  aliases_json  TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (category, id)
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id      TEXT NOT NULL,
  category        TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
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
  raw_json        TEXT NOT NULL,
  PRIMARY KEY (category, session_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_category ON sessions(category);

CREATE TABLE IF NOT EXISTS mentions (
  id                BIGSERIAL PRIMARY KEY,
  session_id        TEXT NOT NULL,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  entity_id         TEXT,
  raw_name          TEXT NOT NULL,
  position          INTEGER NOT NULL,
  framing           TEXT NOT NULL,
  reason            TEXT,
  install_snippet   TEXT
);

CREATE INDEX IF NOT EXISTS idx_mentions_session ON mentions(session_id);

CREATE TABLE IF NOT EXISTS sources (
  id                BIGSERIAL PRIMARY KEY,
  session_id        TEXT NOT NULL,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  seq               INTEGER NOT NULL,
  kind              TEXT NOT NULL,
  url               TEXT NOT NULL,
  domain            TEXT,
  path              TEXT,
  query             TEXT,
  title             TEXT,
  used_for          TEXT,
  cited_in_answer   BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_sources_session ON sources(session_id);

CREATE TABLE IF NOT EXISTS verticals (
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  slug              TEXT NOT NULL,
  name              TEXT NOT NULL,
  audience          TEXT,
  headline_question TEXT,
  PRIMARY KEY (category, slug)
);

CREATE TABLE IF NOT EXISTS questions (
  id          TEXT NOT NULL,
  category    TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  vertical    TEXT NOT NULL,
  intent      TEXT,
  phrasing_a  TEXT,
  phrasing_b  TEXT,
  phrasing_c  TEXT,
  PRIMARY KEY (category, id)
);

CREATE INDEX IF NOT EXISTS idx_questions_category ON questions(category);
CREATE INDEX IF NOT EXISTS idx_questions_vertical ON questions(category, vertical);

CREATE TABLE IF NOT EXISTS runs (
  run_id                    TEXT PRIMARY KEY,
  category                  TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  started_at                TIMESTAMPTZ NOT NULL,
  finished_at               TIMESTAMPTZ,
  runner                    TEXT NOT NULL,
  git_sha                   TEXT,
  category_hash             TEXT NOT NULL,
  config_hash               TEXT NOT NULL,
  config_json               TEXT NOT NULL,
  task_set                  TEXT,
  question_ids_json         TEXT NOT NULL DEFAULT '[]',
  control_set               TEXT,
  control_question_ids_json TEXT NOT NULL DEFAULT '[]',
  is_legacy                 BOOLEAN NOT NULL DEFAULT false,
  metrics_json              TEXT
);

CREATE INDEX IF NOT EXISTS idx_runs_category_started ON runs(category, started_at DESC);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS run_id TEXT REFERENCES runs(run_id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS repeat_index INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS config_hash TEXT;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS config_json TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_run ON sessions(run_id);

CREATE TABLE IF NOT EXISTS domain_tags (
  category    TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  domain      TEXT NOT NULL,
  tag         TEXT NOT NULL,
  label       TEXT,
  entity_id   TEXT,
  PRIMARY KEY (category, domain)
);

CREATE TABLE IF NOT EXISTS fixes (
  id                BIGSERIAL PRIMARY KEY,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  rank              INTEGER NOT NULL,
  title             TEXT NOT NULL,
  action            TEXT NOT NULL,
  why               TEXT,
  model_urls_json   TEXT NOT NULL DEFAULT '[]',
  uplift_estimate   TEXT,
  surface_tag       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fixes_category ON fixes(category);

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE mentions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE verticals ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE domain_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE fixes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read categories" ON categories;
CREATE POLICY "Public read categories" ON categories FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes categories" ON categories;
CREATE POLICY "Service role writes categories" ON categories FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read entities" ON entities;
CREATE POLICY "Public read entities" ON entities FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes entities" ON entities;
CREATE POLICY "Service role writes entities" ON entities FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read sessions" ON sessions;
CREATE POLICY "Public read sessions" ON sessions FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes sessions" ON sessions;
CREATE POLICY "Service role writes sessions" ON sessions FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read runs" ON runs;
CREATE POLICY "Public read runs" ON runs FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes runs" ON runs;
CREATE POLICY "Service role writes runs" ON runs FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read mentions" ON mentions;
CREATE POLICY "Public read mentions" ON mentions FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes mentions" ON mentions;
CREATE POLICY "Service role writes mentions" ON mentions FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read sources" ON sources;
CREATE POLICY "Public read sources" ON sources FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes sources" ON sources;
CREATE POLICY "Service role writes sources" ON sources FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read verticals" ON verticals;
CREATE POLICY "Public read verticals" ON verticals FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes verticals" ON verticals;
CREATE POLICY "Service role writes verticals" ON verticals FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read questions" ON questions;
CREATE POLICY "Public read questions" ON questions FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes questions" ON questions;
CREATE POLICY "Service role writes questions" ON questions FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read domain_tags" ON domain_tags;
CREATE POLICY "Public read domain_tags" ON domain_tags FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes domain_tags" ON domain_tags;
CREATE POLICY "Service role writes domain_tags" ON domain_tags FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read fixes" ON fixes;
CREATE POLICY "Public read fixes" ON fixes FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes fixes" ON fixes;
CREATE POLICY "Service role writes fixes" ON fixes FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Context Manager chat history - persists chatbox conversations per category
-- ---------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS chat_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL,
  title         TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_category ON chat_sessions(category, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id            BIGSERIAL PRIMARY KEY,
  session_id    UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role          TEXT NOT NULL,
  content       TEXT NOT NULL,
  sources_json  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at);

ALTER TABLE chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read chat_sessions" ON chat_sessions;
CREATE POLICY "Public read chat_sessions" ON chat_sessions FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes chat_sessions" ON chat_sessions;
CREATE POLICY "Service role writes chat_sessions" ON chat_sessions FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Public read chat_messages" ON chat_messages;
CREATE POLICY "Public read chat_messages" ON chat_messages FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes chat_messages" ON chat_messages;
CREATE POLICY "Service role writes chat_messages" ON chat_messages FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Context Manager projects - user-created per-category projects (the
-- harness's "Projects" section). Empty until someone explicitly creates one.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS projects (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL,
  name          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_category ON projects(category, created_at DESC);

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read projects" ON projects;
CREATE POLICY "Public read projects" ON projects FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes projects" ON projects;
CREATE POLICY "Service role writes projects" ON projects FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Connect tools - real OAuth connections (Slack, Google Drive, Notion,
-- Dropbox, Linear) per category. Tokens are only ever read/written by the
-- server (service role) - never exposed to the browser.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integrations (
  category        TEXT NOT NULL,
  provider        TEXT NOT NULL,
  account_label   TEXT,
  access_token    TEXT NOT NULL,
  refresh_token   TEXT,
  connected_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (category, provider)
);

ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS config_json TEXT;
-- Needed by the issued_tokens backfill below; also (re)declared further down
-- with the MCP usage columns. Must precede the backfill on an empty database.
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Service role only integrations" ON integrations;
CREATE POLICY "Service role only integrations" ON integrations FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Approvals and action audit. Writes execute only through the server-side
-- executor registry; these tables are service-role writable and category
-- records are readable by authenticated application routes.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS approval_policies (
  category      TEXT PRIMARY KEY REFERENCES categories(slug) ON DELETE CASCADE,
  policy_json   JSONB NOT NULL,
  updated_by    UUID,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS action_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category            TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_ref             TEXT,
  fix_title           TEXT,
  action_type         TEXT NOT NULL,
  target_system       TEXT NOT NULL,
  payload_snapshot    JSONB NOT NULL,
  requested_by        TEXT,
  requester_type      TEXT NOT NULL,
  requester_label     TEXT,
  state               TEXT NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'approved', 'rejected', 'executing', 'succeeded', 'failed', 'rolled_back')),
  approver_id         UUID,
  approver_role        TEXT,
  decision_note       TEXT,
  requested_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at         TIMESTAMPTZ,
  rejected_at         TIMESTAMPTZ,
  started_at          TIMESTAMPTZ,
  finished_at         TIMESTAMPTZ,
  rolled_back_at      TIMESTAMPTZ,
  pre_checks          JSONB NOT NULL DEFAULT '[]'::jsonb,
  execution_result    JSONB,
  external_reference  JSONB,
  rollback_capability TEXT NOT NULL DEFAULT 'none',
  rollback_snapshot   JSONB,
  idempotency_key     TEXT NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_action_requests_category_state ON action_requests(category, state, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_requests_fix ON action_requests(category, fix_ref, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_requests_idempotency ON action_requests(category, idempotency_key, state);
-- Report exports, help emails and Refresh data are repeatable: a succeeded
-- one must not block the next (a refresh while one runs is caught in
-- lib/refreshAlerts.ts instead). Recreated on every run so existing databases
-- pick up the change.
DROP INDEX IF EXISTS idx_action_requests_idempotency_active;
CREATE UNIQUE INDEX idx_action_requests_idempotency_active
  ON action_requests(category, idempotency_key)
  WHERE state IN ('approved', 'executing')
     OR (state = 'succeeded' AND action_type NOT IN ('google_sheets_export', 'airtable_export', 'help_email', 'refresh_dispatch'));

CREATE TABLE IF NOT EXISTS action_audit_events (
  id             BIGSERIAL PRIMARY KEY,
  action_id      UUID,
  category       TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_ref        TEXT,
  action_type    TEXT NOT NULL,
  event_type     TEXT NOT NULL,
  actor_id       TEXT,
  actor_role     TEXT,
  actor_label    TEXT,
  details        JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_action_audit_category ON action_audit_events(category, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_audit_action ON action_audit_events(action_id, occurred_at);

CREATE TABLE IF NOT EXISTS issued_tokens (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category       TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  provider       TEXT NOT NULL CHECK (provider IN ('mcp', 'vscode')),
  token_hash     TEXT NOT NULL UNIQUE,
  created_by     UUID,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  last_used_at   TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_issued_tokens_category ON issued_tokens(category, provider, created_at DESC);

-- Existing generated tokens are one-per-provider/category. Move their
-- hashes to issued_tokens before clearing plaintext; ON CONFLICT makes this
-- safe to rerun and keeps the original connections usable.
INSERT INTO issued_tokens (category, provider, token_hash, expires_at, last_used_at)
SELECT category, provider, encode(digest(access_token, 'sha256'), 'hex'), now() + interval '1 year', last_used_at
FROM integrations
WHERE provider IN ('mcp', 'vscode') AND access_token <> ''
ON CONFLICT (token_hash) DO NOTHING;

UPDATE integrations SET access_token = ''
WHERE provider IN ('mcp', 'vscode') AND access_token <> '';

ALTER TABLE approval_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE issued_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages approval policies" ON approval_policies;
CREATE POLICY "Service role manages approval policies" ON approval_policies FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
DROP POLICY IF EXISTS "Service role manages action requests" ON action_requests;
CREATE POLICY "Service role manages action requests" ON action_requests FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
DROP POLICY IF EXISTS "Service role manages action audit" ON action_audit_events;
CREATE POLICY "Service role manages action audit" ON action_audit_events FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
DROP POLICY IF EXISTS "Service role manages issued tokens" ON issued_tokens;
CREATE POLICY "Service role manages issued tokens" ON issued_tokens FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION prevent_action_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'action_audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS action_audit_events_append_only ON action_audit_events;
CREATE TRIGGER action_audit_events_append_only
  BEFORE UPDATE OR DELETE ON action_audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_action_audit_mutation();

-- ---------------------------------------------------------------------------
-- Metrics snapshots - one append-only row per aggregate run, so Overview/
-- Analytics can plot visibility over time instead of only ever showing the
-- latest metrics_cache value (which gets overwritten on every run).
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS metrics_snapshots (
  id                BIGSERIAL PRIMARY KEY,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  computed_at       TIMESTAMPTZ NOT NULL,
  n_sessions        INTEGER NOT NULL,
  brand_first_pct   DOUBLE PRECISION NOT NULL,
  brand_seen_pct    DOUBLE PRECISION NOT NULL,
  n_sites_read      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metrics_snapshots_category ON metrics_snapshots(category, computed_at);

ALTER TABLE metrics_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read metrics_snapshots" ON metrics_snapshots;
CREATE POLICY "Public read metrics_snapshots" ON metrics_snapshots FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes metrics_snapshots" ON metrics_snapshots;
CREATE POLICY "Service role writes metrics_snapshots" ON metrics_snapshots FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Fix status - a SEPARATE table from `fixes` on purpose: every ingest/sync
-- deletes and reinserts all rows in `fixes` (regenerating their BIGSERIAL
-- ids), so status can't be stored as a column there without being wiped on
-- the next sync. Keyed by (category, fix_title) instead, which stays stable
-- across re-syncs as long as the fix's title doesn't change.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_status (
  category            TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title            TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'open',
  status_changed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  issue_url            TEXT,
  PRIMARY KEY (category, fix_title)
);

ALTER TABLE fix_status ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read fix_status" ON fix_status;
CREATE POLICY "Public read fix_status" ON fix_status FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes fix_status" ON fix_status;
CREATE POLICY "Service role writes fix_status" ON fix_status FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Dashboard pins - saved views for the Analytics "Dashboards" section.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS dashboard_pins (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dashboard_pins_created ON dashboard_pins(created_at DESC);

ALTER TABLE dashboard_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read dashboard_pins" ON dashboard_pins;
CREATE POLICY "Public read dashboard_pins" ON dashboard_pins FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes dashboard_pins" ON dashboard_pins;
CREATE POLICY "Service role writes dashboard_pins" ON dashboard_pins FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Client accounts - bookkeeping for which category has a provisioned login
-- and which Supabase Auth user it maps to. The actual password/session is
-- all handled by Supabase Auth itself (auth.users); this table only exists
-- so the admin UI can list provisioning status without calling the Admin
-- API. Authorization decisions (role/category) are read from the signed-in
-- user's JWT app_metadata, not from this table, at request time.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS client_accounts (
  category      TEXT PRIMARY KEY REFERENCES categories(slug) ON DELETE CASCADE,
  client_id     TEXT NOT NULL UNIQUE,
  auth_user_id  UUID NOT NULL UNIQUE,
  allowed_agents TEXT[] NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Re-running this file after upgrading from an earlier version (before
-- allowed_agents existed) adds the column without losing existing rows.
ALTER TABLE client_accounts ADD COLUMN IF NOT EXISTS allowed_agents TEXT[] NOT NULL DEFAULT '{}';

-- Account standing, independent of whether a login is provisioned - a
-- suspended/canceled client is blocked at sign-in (see app/api/auth/login).
ALTER TABLE client_accounts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

ALTER TABLE client_accounts ENABLE ROW LEVEL SECURITY;
-- No policies: only the service-role key (used server-side by the admin
-- API routes) can read or write this table; it bypasses RLS entirely.

-- ---------------------------------------------------------------------------
-- Team members - internal roster of agency staff shown on the admin
-- "Management" page. Separate from client_accounts/auth.users on purpose:
-- this is a directory of people, not a login system - team members don't
-- sign in through this table, admins just track who's on the team.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS team_members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  role_title    TEXT NOT NULL DEFAULT 'Member',
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only, same reasoning as client_accounts above.

-- Team members originally had no login capability at all (pure directory).
-- auth_user_id links a roster row to its Supabase Auth user once an admin
-- provisions one (see lib/auth/team.ts) - null until then. auth_role picks
-- which app_metadata.role that login gets ("admin" or "team"), independent
-- of role_title (which is just a free-text display label like "Analyst").
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS auth_role TEXT NOT NULL DEFAULT 'team';

-- ---------------------------------------------------------------------------
-- Auth events - append-only sign-in/sign-out trail for the admin
-- "Monitoring" page. One row per event (not one row updated in place) so
-- a user who never signs out still leaves a clean, simple history.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS auth_events (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID,
  email         TEXT NOT NULL,
  role          TEXT NOT NULL,
  category      TEXT,
  event_type    TEXT NOT NULL,
  occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip            TEXT,
  user_agent    TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_events_occurred ON auth_events(occurred_at DESC);

ALTER TABLE auth_events ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only, same reasoning as client_accounts above.

-- ---------------------------------------------------------------------------
-- Client agents - "Build Agent" in Context Manager lets a client configure
-- custom chat personas (system prompt addition + model override) per
-- category. Multiple agents per category, each with its own chat history
-- (chat_sessions.agent_id below) - not just a single shared override.
-- ---------------------------------------------------------------------------

-- An earlier version of this migration created client_agents with
-- `category` as its primary key (one shared agent per category, no `id`
-- column at all). CREATE TABLE IF NOT EXISTS below is a no-op against that
-- old shape, so the new `id` column (needed by chat_sessions.agent_id's
-- foreign key further down) would silently never get created - drop and
-- recreate it in that case. Safe: no real client had multiple agents under
-- the old one-per-category design, so there's nothing meaningful to lose.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'client_agents')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'client_agents' AND column_name = 'id') THEN
    DROP TABLE client_agents CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS client_agents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  name          TEXT NOT NULL DEFAULT 'Custom agent',
  persona       TEXT NOT NULL DEFAULT '',
  model         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_agents_category ON client_agents(category, created_at DESC);

ALTER TABLE client_agents ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only, same reasoning as client_accounts above.

-- A chat session can belong to one of this category's custom agents (built
-- via "Build Agent") instead of the default assistant - lets each agent
-- keep its own resumable conversation history, shown in the workspace.
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES client_agents(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_chat_sessions_agent ON chat_sessions(agent_id, updated_at DESC);

-- A chat session can also be filed under a Context Manager "Project" -
-- lets a project page list every conversation that was had "inside" it,
-- and the chatbox scope answers/retrieval to that project when active.
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_chat_sessions_project ON chat_sessions(project_id, updated_at DESC);

-- ---------------------------------------------------------------------------
-- Sheet exports - append-only log of every "Export to Google Sheets" click,
-- so the Context Manager workspace's "Sheets" section (previously a total
-- stub) can show real, clickable links instead of "No sheets yet".
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sheet_exports (
  id            BIGSERIAL PRIMARY KEY,
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  url           TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sheet_exports_category ON sheet_exports(category, created_at DESC);

ALTER TABLE sheet_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read sheet_exports" ON sheet_exports;
CREATE POLICY "Public read sheet_exports" ON sheet_exports FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes sheet_exports" ON sheet_exports;
CREATE POLICY "Service role writes sheet_exports" ON sheet_exports FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Fix status notes - a client moving a fix from open -> in_progress or
-- in_progress -> done must leave a short note (see components/
-- FixDetailPanel.tsx) - stored alongside the existing status columns.
-- ---------------------------------------------------------------------------

ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS in_progress_note TEXT;
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS done_note TEXT;

-- ---------------------------------------------------------------------------
-- Category preferences - a small cross-session "memory" layer for Context
-- Manager (tone, which competitors matter most) that every chat answer in
-- this category takes into account, independent of which agent is active.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS category_preferences (
  category          TEXT PRIMARY KEY REFERENCES categories(slug) ON DELETE CASCADE,
  tone              TEXT,
  priority_competitors TEXT,
  notes             TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE category_preferences ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only, same reasoning as client_accounts above.

-- ---------------------------------------------------------------------------
-- Fix status history - an append-only audit trail of every status change on
-- a fix (who-adjacent info isn't tracked, just category/fix/status/note/when),
-- so "flawless" status gating means a note is not just required in the
-- moment but is permanently visible later (components/FixDetailPanel.tsx's
-- Track tab timeline) instead of only the single latest note being kept.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_status_history (
  id            BIGSERIAL PRIMARY KEY,
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title     TEXT NOT NULL,
  status        TEXT NOT NULL,
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fix_status_history_fix ON fix_status_history(category, fix_title, created_at DESC);
-- Who made each status change: 'user' (dashboard), 'assistant' (MCP token)
-- or 'system'. NULL for rows written before this column existed.
ALTER TABLE fix_status_history ADD COLUMN IF NOT EXISTS changed_by_type TEXT;
ALTER TABLE fix_status_history ADD COLUMN IF NOT EXISTS changed_by_label TEXT;

ALTER TABLE fix_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read fix_status_history" ON fix_status_history;
CREATE POLICY "Public read fix_status_history" ON fix_status_history FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes fix_status_history" ON fix_status_history;
CREATE POLICY "Service role writes fix_status_history" ON fix_status_history FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Integrations last-used tracking - "connected" for a token-based provider
-- (mcp, vscode) used to mean nothing more than "a token was generated".
-- last_used_at is bumped on the MCP server's first (and every) real
-- tools/call, so the AgentSq Plugin page can show an honest "waiting for
-- first connection" vs "connected, last used X ago" instead of a token
-- existing being mistaken for a live connection.
-- ---------------------------------------------------------------------------

ALTER TABLE integrations ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- MCP rate limiting - fixed-window counters (not a true sliding log - at
-- this call volume a reset-every-N-minutes counter is accurate enough and
-- needs no extra infra like Redis/KV). Two tiers: a loose per-minute cap
-- across all tools, and a tighter per-hour cap just for the tools that
-- cost real OpenRouter $ per call (ask_agent_squared, draft_fix_content).
-- See app/api/mcp/route.ts.
-- ---------------------------------------------------------------------------

ALTER TABLE integrations ADD COLUMN IF NOT EXISTS rl_minute_window_start TIMESTAMPTZ;
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS rl_minute_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS rl_hour_window_start TIMESTAMPTZ;
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS rl_hour_count INTEGER NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Job runs - append-only log of scheduled/background job executions (e.g.
-- the daily visibility-alerts cron), so the admin Monitoring page's Jobs
-- tab can show "last ran at X, succeeded/failed" instead of admins having
-- to guess whether the cron is actually firing.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS job_runs (
  id            BIGSERIAL PRIMARY KEY,
  job_name      TEXT NOT NULL,
  trigger       TEXT NOT NULL DEFAULT 'manual',
  status        TEXT NOT NULL,
  detail        TEXT,
  ran_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_job_runs_job_name ON job_runs(job_name, ran_at DESC);

ALTER TABLE job_runs ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only, same reasoning as client_accounts above.

-- ---------------------------------------------------------------------------
-- MCP usage log - a privacy-respecting middle ground between no visibility
-- and a full transcript: tool name + a truncated (~120 char) preview of
-- the question/argument, never the full LLM-generated answer. Shown on
-- BOTH the admin Monitoring page AND the client's own AgentSq Plugin page
-- ("Recent activity") - this is deliberately not a hidden admin-only log,
-- since a client reasonably assumes their own Claude conversations aren't
-- being secretly retained. Rows are pruned to a ~30 day rolling window by
-- logMcpUsage() itself (see lib/supabase.ts) rather than depending on a
-- separate pg_cron job.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS mcp_usage_log (
  id            BIGSERIAL PRIMARY KEY,
  category      TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  tool          TEXT NOT NULL,
  preview       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_usage_log_category ON mcp_usage_log(category, created_at DESC);

ALTER TABLE mcp_usage_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read mcp_usage_log" ON mcp_usage_log;
CREATE POLICY "Public read mcp_usage_log" ON mcp_usage_log FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes mcp_usage_log" ON mcp_usage_log;
CREATE POLICY "Service role writes mcp_usage_log" ON mcp_usage_log FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Fix execution route + change state - keyed onto fix_status (by category,
-- fix_title, the stable identity that survives fixes.id being regenerated
-- every ingest). execution_route records which of the three routes the
-- customer chose (agent draft / own-LLM handoff / activation team), kept
-- separate from `status` (open/in_progress/done/ignored) since "done"
-- alone can't tell a returned draft apart from a shipped, verified change.
-- ---------------------------------------------------------------------------

ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS execution_route TEXT;
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS change_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS draft_returned_at TIMESTAMPTZ;
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS implemented_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- Activation requests - a tracked ticket for the "AgentSq activation team"
-- route, replacing the email-only escalation with a real record: who owns
-- it, its status, and the deliverable, all addressable from the fix.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS activation_requests (
  id                BIGSERIAL PRIMARY KEY,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title         TEXT NOT NULL,
  requester_email   TEXT,
  urgency           TEXT NOT NULL DEFAULT 'medium',
  message           TEXT,
  status            TEXT NOT NULL DEFAULT 'open',
  owner_id          UUID REFERENCES team_members(id) ON DELETE SET NULL,
  deliverable_note  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_activation_requests_fix ON activation_requests(category, fix_title, created_at DESC);

ALTER TABLE activation_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read activation_requests" ON activation_requests;
CREATE POLICY "Public read activation_requests" ON activation_requests FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes activation_requests" ON activation_requests;
CREATE POLICY "Service role writes activation_requests" ON activation_requests FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Fix retests - links a fix to a before/after pair of visibility numbers,
-- pulled from metrics_snapshots rather than referencing a snapshot row by
-- id (simpler, and survives snapshots being pruned later). A retest starts
-- as a "baseline" (captured when work begins) and is completed by
-- "comparing" against the latest snapshot once a new aggregate run has
-- happened - manual for now; see lib/supabase.ts for the planned path to
-- triggering a real rerun of just this fix's sessions.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_retests (
  id                      BIGSERIAL PRIMARY KEY,
  category                TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title               TEXT NOT NULL,
  baseline_computed_at    TIMESTAMPTZ,
  baseline_brand_seen_pct DOUBLE PRECISION,
  retest_computed_at      TIMESTAMPTZ,
  retest_brand_seen_pct   DOUBLE PRECISION,
  result                  TEXT NOT NULL DEFAULT 'pending',
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fix_retests_fix ON fix_retests(category, fix_title, created_at DESC);

ALTER TABLE fix_retests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read fix_retests" ON fix_retests;
CREATE POLICY "Public read fix_retests" ON fix_retests FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes fix_retests" ON fix_retests;
CREATE POLICY "Service role writes fix_retests" ON fix_retests FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- Flags a retest as waiting on a real on-demand rerun (scripts/retest-
-- runner.ts) of just this fix's linked sessions, instead of only ever
-- comparing against whatever the next scheduled aggregate happens to
-- produce. Cleared once that script finishes and calls compareFixRetest().
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS rerun_requested_at TIMESTAMPTZ;

-- Per-fix retests (T-04): the questions the fix affects, when and where the
-- change went live, and a per-session snapshot of those questions measured
-- before it (baseline) and after it (retest). The baseline is stored here,
-- not re-read later, because every sync replaces a category's sessions.
-- comparison_json holds the before/after result from lib/fixRetest.ts.
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS question_ids_json TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS change_live_at TIMESTAMPTZ;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS change_reference TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS baseline_run_id TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS retest_run_id TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS baseline_json TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS retest_json TEXT;
ALTER TABLE fix_retests ADD COLUMN IF NOT EXISTS comparison_json TEXT;

-- ---------------------------------------------------------------------------
-- Fix session/question linkage - which sessions and buyer questions a fix's
-- cited sources actually came from, computed at sync time (see
-- lib/supabase.ts's syncCategoryDataToSupabase) by matching each fix's
-- model_urls against that category's sources table. Stored (not just
-- inferred from free-text URLs on the fly) so a rerun can target exactly
-- these questions via runner/run.ts's --questions flag, and so the fix
-- detail view can link back to its real supporting sessions.
-- ---------------------------------------------------------------------------

ALTER TABLE fixes ADD COLUMN IF NOT EXISTS linked_session_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE fixes ADD COLUMN IF NOT EXISTS linked_question_ids_json TEXT NOT NULL DEFAULT '[]';

-- ---------------------------------------------------------------------------
-- Fix owner - who on the team is responsible for this fix, independent of
-- which execution route was chosen (an agent-draft or own-LLM fix still
-- needs a human accountable for it, not just activation-team tickets).
-- ---------------------------------------------------------------------------

ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES team_members(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Fix revisions - preserves a fix's prior content the moment an ingest
-- changes its action/why/sources/uplift for an existing (category,
-- fix_title), or removes it outright. Every ingest/sync deletes and
-- reinserts all of `fixes`, so without this, an edited or retired fix's
-- original baseline would simply vanish with no trace.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_revisions (
  id                BIGSERIAL PRIMARY KEY,
  category          TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title         TEXT NOT NULL,
  action            TEXT NOT NULL,
  why               TEXT,
  model_urls_json   TEXT NOT NULL DEFAULT '[]',
  uplift_estimate   TEXT,
  surface_tag       TEXT,
  superseded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fix_revisions_fix ON fix_revisions(category, fix_title, superseded_at DESC);

ALTER TABLE fix_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read fix_revisions" ON fix_revisions;
CREATE POLICY "Public read fix_revisions" ON fix_revisions FOR SELECT USING (true);
DROP POLICY IF EXISTS "Service role writes fix_revisions" ON fix_revisions;
CREATE POLICY "Service role writes fix_revisions" ON fix_revisions FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');



-- ---------------------------------------------------------------------------
-- Fix drafts - every draft/revision a fix goes through, stored rather than
-- held in browser state, so the review loop survives closing the panel and
-- carries who approved it and what implementation it was applied as.
-- Service-role only (no policies): drafts are unpublished customer copy.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_drafts (
  id                 BIGSERIAL PRIMARY KEY,
  category           TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title          TEXT NOT NULL,
  version            INTEGER NOT NULL DEFAULT 1,
  body               TEXT NOT NULL,
  feedback           TEXT,
  route              TEXT,
  created_by         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at        TIMESTAMPTZ,
  approved_by        TEXT,
  applied_at         TIMESTAMPTZ,
  applied_reference  TEXT
);

CREATE INDEX IF NOT EXISTS idx_fix_drafts_fix ON fix_drafts(category, fix_title, version DESC);

ALTER TABLE fix_drafts ENABLE ROW LEVEL SECURITY;

-- Customer constraints on what may be published (legal review, claims that
-- must not be made, etc.) - injected into every draft prompt.
ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS publishing_constraints TEXT;

-- ---------------------------------------------------------------------------
-- Category study requests from the public website's /study form (T-14),
-- replacing the Base44 submitStudyRequest function. ip_hash is a SHA-256 of
-- the sender's IP, kept only to rate-limit repeat submissions; the raw IP is
-- never stored. Service-role only (no policies): these are prospects' details.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS study_requests (
  id            BIGSERIAL PRIMARY KEY,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL,
  company       TEXT NOT NULL,
  website       TEXT,
  category      TEXT NOT NULL,
  competitors   TEXT,
  questions     TEXT,
  origin        TEXT,
  ip_hash       TEXT,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'scoped', 'declined')),
  emailed_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_requests_ip ON study_requests(ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_study_requests_created ON study_requests(created_at DESC);

ALTER TABLE study_requests ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Access requests from the public website's Request access form (J-05).
-- Same handling as study_requests: ip_hash only for rate limiting, no raw IP,
-- service-role only. status tracks the team's answer; 'invited' is set once
-- an account is issued (the invite flow, J-07).
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS access_requests (
  id            BIGSERIAL PRIMARY KEY,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL,
  company       TEXT NOT NULL,
  website       TEXT,
  note          TEXT,
  origin        TEXT,
  ip_hash       TEXT,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'approved', 'invited', 'declined')),
  emailed_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_access_requests_ip ON access_requests(ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_requests_created ON access_requests(created_at DESC);

ALTER TABLE access_requests ENABLE ROW LEVEL SECURITY;

-- The invite flow (J-07): which category login a request was turned into,
-- and when the set-password email last went out.
ALTER TABLE access_requests ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE access_requests ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
-- The team's own note on a request (ADM-04), e.g. who is replying or why it
-- was declined. The app reads requests without it until this is applied.
ALTER TABLE access_requests ADD COLUMN IF NOT EXISTS team_note TEXT;

-- ---------------------------------------------------------------------------
-- Confidence override, draft approval mode and richer activation tickets.
-- The app degrades gracefully without these (calculated confidence only,
-- approval limited to the customer's own users, tickets without the extra
-- fields), so applying them turns the features on rather than fixing errors.
-- ---------------------------------------------------------------------------

-- A person's override of the calculated confidence score, kept on fix_status
-- so it survives ingests (which delete and reinsert `fixes`).
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS confidence_override INTEGER CHECK (confidence_override BETWEEN 0 AND 100);
ALTER TABLE fix_status ADD COLUMN IF NOT EXISTS confidence_override_note TEXT;

-- Who may approve a fix draft for publishing: the customer's own users, or
-- also the AgentSq team on their behalf.
ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS approval_mode TEXT NOT NULL DEFAULT 'customer'
  CHECK (approval_mode IN ('customer', 'agentsq_team'));

-- Activation tickets carry the evidence and prior attempts from the moment
-- they are raised; the team records blockers, next step and completion proof.
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS evidence TEXT;
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS prior_attempts TEXT;
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS blockers TEXT;
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS next_step TEXT;
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS completion_evidence TEXT;


-- ---------------------------------------------------------------------------
-- Stable fix ids, route attempt history and workflow states (T-01, T-02, T-04).
-- The app works without these (ids are derived from the title, attempts are
-- not recorded), so applying them turns the features on.
-- ---------------------------------------------------------------------------

-- A fix's stable id (pinned in data/fixes/<category>.json, written on ingest).
ALTER TABLE fixes ADD COLUMN IF NOT EXISTS fix_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fixes_category_fix_id ON fixes(category, fix_id) WHERE fix_id IS NOT NULL;

-- Activation tickets keep pointing at the right fix after it is retitled.
ALTER TABLE activation_requests ADD COLUMN IF NOT EXISTS fix_id TEXT;
UPDATE activation_requests a SET fix_id = f.fix_id
  FROM fixes f WHERE f.category = a.category AND f.title = a.fix_title AND a.fix_id IS NULL AND f.fix_id IS NOT NULL;

-- Every execution-route attempt on a fix. Switching route closes the previous
-- attempt as 'superseded' instead of overwriting it. output_json holds what the
-- attempt produced: draft id, issue URL, ticket id, implementation reference.
CREATE TABLE IF NOT EXISTS fix_route_attempts (
  id                 BIGSERIAL PRIMARY KEY,
  category           TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title          TEXT NOT NULL,
  fix_id             TEXT,
  route              TEXT NOT NULL CHECK (route IN ('agent', 'own_llm', 'activation')),
  owner_id           UUID REFERENCES team_members(id) ON DELETE SET NULL,
  status             TEXT NOT NULL DEFAULT 'started'
                       CHECK (status IN ('started', 'handoff_sent', 'draft_returned', 'implemented', 'superseded', 'abandoned')),
  output_json        TEXT NOT NULL DEFAULT '{}',
  started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  handoff_sent_at    TIMESTAMPTZ,
  draft_returned_at  TIMESTAMPTZ,
  implemented_at     TIMESTAMPTZ,
  ended_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fix_route_attempts_fix ON fix_route_attempts(category, fix_title, started_at DESC);
ALTER TABLE fix_route_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only.

-- ---------------------------------------------------------------------------
-- Client prompt edits (JA-09): edits a client makes on the Prompts page, laid
-- over categories/<slug>.json by runs, ingest and the page. kind "edit"
-- changes a prompt from the file (null phrasing = keep the file's); "add" is a
-- prompt the client wrote. disabled = turned off: runs skip it, its past
-- sessions still count.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS prompt_overrides (
  category     TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  question_id  TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('edit', 'add')),
  vertical     TEXT,
  intent       TEXT,
  phrasing_a   TEXT,
  phrasing_b   TEXT,
  phrasing_c   TEXT,
  disabled     BOOLEAN NOT NULL DEFAULT false,
  updated_by   TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (category, question_id)
);

ALTER TABLE prompt_overrides ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Admin audit log (ADM-12): every admin change across clients - invites,
-- resends, declines, logins, role changes, deactivations, access grants,
-- approval-policy switches - with who, when, and before and after.
-- Append-only, like action_audit_events: a trigger refuses updates and
-- deletes. Passwords and tokens are never written here.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS admin_audit_events (
  id           BIGSERIAL PRIMARY KEY,
  actor_id     TEXT,
  actor_email  TEXT,
  action       TEXT NOT NULL,
  target_type  TEXT NOT NULL,
  target       TEXT NOT NULL,
  category     TEXT,
  before       JSONB,
  after        JSONB,
  note         TEXT,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_occurred ON admin_audit_events(occurred_at DESC);

ALTER TABLE admin_audit_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION prevent_admin_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS admin_audit_events_append_only ON admin_audit_events;
CREATE TRIGGER admin_audit_events_append_only
  BEFORE UPDATE OR DELETE ON admin_audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_admin_audit_mutation();

-- ---------------------------------------------------------------------------
-- Data quality issues (ADM-10): rejected session files, retests that
-- compare the data with itself, drops to zero and runs with no sessions.
-- One row per (category, kind, ref); resolved_at is set when it's no longer
-- detected, dismissed_at when the team decides it isn't a problem.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS data_quality_issues (
  id             BIGSERIAL PRIMARY KEY,
  category       TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('ingest_rejected', 'odd_retest', 'drop_to_zero', 'empty_run')),
  ref            TEXT NOT NULL,
  subject        TEXT NOT NULL,
  reason         TEXT NOT NULL,
  first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at    TIMESTAMPTZ,
  dismissed_at   TIMESTAMPTZ,
  dismissed_by   TEXT,
  UNIQUE (category, kind, ref)
);

CREATE INDEX IF NOT EXISTS idx_data_quality_open ON data_quality_issues(first_seen_at DESC) WHERE resolved_at IS NULL AND dismissed_at IS NULL;

ALTER TABLE data_quality_issues ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Connection checks (ADM-08): the latest daily check of each client's
-- connected tools (Slack, Google Sheets, Airtable, own LLM key, AgentSq
-- Plugin and VS Code tokens) and of AgentSq's own GitHub token, stored under
-- the category '__agentsq'. One row per connection, replaced each run.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS connection_checks (
  category    TEXT NOT NULL,
  provider    TEXT NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('connected', 'expired', 'failing', 'not_set_up')),
  message     TEXT NOT NULL DEFAULT '',
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (category, provider)
);

ALTER TABLE connection_checks ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Fix notifications (IMP-08): one row per fix event the client is told about
-- (a fix waiting for their approval, a draft back, a retest result). The
-- unique event key keeps it to one message per event; sent_at stays null
-- while an event waits for the daily digest. Settings live on
-- category_preferences, since a category has one client login.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fix_notifications (
  id          BIGSERIAL PRIMARY KEY,
  category    TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE,
  fix_title   TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('approval_needed', 'draft_returned', 'retest_finished')),
  event_key   TEXT NOT NULL,
  summary     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ,
  delivery    TEXT,
  UNIQUE (category, event_key)
);

CREATE INDEX IF NOT EXISTS idx_fix_notifications_unsent ON fix_notifications(category, created_at) WHERE sent_at IS NULL;

ALTER TABLE fix_notifications ENABLE ROW LEVEL SECURITY;

ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS notify_mode TEXT NOT NULL DEFAULT 'immediate';
ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS notify_emails TEXT;
ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS notify_slack BOOLEAN NOT NULL DEFAULT TRUE;

-- Per-client feature switches (ADM-05): { "ai_models": true, "approvals": false, ... }
-- set on the Clients page. Missing keys fall back to the defaults in
-- lib/clientFeatures.ts.
ALTER TABLE category_preferences ADD COLUMN IF NOT EXISTS features JSONB;

-- ---------------------------------------------------------------------------
-- Lock down reads (T-07). Earlier versions of this file let anyone holding the
-- project's public (anon) key read every customer's rows through the Supabase
-- API: fixes, statuses, sessions, chat messages, MCP usage previews, retests.
-- The app only ever reads with the service-role key on the server, so none of
-- these tables need a public policy. With RLS enabled and no policy, the anon
-- key sees nothing. Placed last so it also overrides the CREATE POLICY
-- statements above when this file is re-run.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Enable read access for all users" ON metrics_cache;
DROP POLICY IF EXISTS "Public read categories" ON categories;
DROP POLICY IF EXISTS "Public read entities" ON entities;
DROP POLICY IF EXISTS "Public read sessions" ON sessions;
DROP POLICY IF EXISTS "Public read runs" ON runs;
DROP POLICY IF EXISTS "Public read mentions" ON mentions;
DROP POLICY IF EXISTS "Public read sources" ON sources;
DROP POLICY IF EXISTS "Public read verticals" ON verticals;
DROP POLICY IF EXISTS "Public read questions" ON questions;
DROP POLICY IF EXISTS "Public read domain_tags" ON domain_tags;
DROP POLICY IF EXISTS "Public read fixes" ON fixes;
DROP POLICY IF EXISTS "Public read chat_sessions" ON chat_sessions;
DROP POLICY IF EXISTS "Public read chat_messages" ON chat_messages;
DROP POLICY IF EXISTS "Public read projects" ON projects;
DROP POLICY IF EXISTS "Public read metrics_snapshots" ON metrics_snapshots;
DROP POLICY IF EXISTS "Public read fix_status" ON fix_status;
DROP POLICY IF EXISTS "Public read dashboard_pins" ON dashboard_pins;
DROP POLICY IF EXISTS "Public read sheet_exports" ON sheet_exports;
DROP POLICY IF EXISTS "Public read fix_status_history" ON fix_status_history;
DROP POLICY IF EXISTS "Public read mcp_usage_log" ON mcp_usage_log;
DROP POLICY IF EXISTS "Public read activation_requests" ON activation_requests;
DROP POLICY IF EXISTS "Public read fix_retests" ON fix_retests;
DROP POLICY IF EXISTS "Public read fix_revisions" ON fix_revisions;

-- ---------------------------------------------------------------------------
-- Page views (IMP-12): which pages signed-in people open, for the admin usage view. One row
-- per page open: the Supabase Auth user id (no email, no name), the role, the category being
-- viewed and the path without its query string. Rows older than 90 days are pruned by the
-- /api/usage route. Service-role only (no policies).
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS page_views (
  id          BIGSERIAL PRIMARY KEY,
  user_id     TEXT NOT NULL,
  role        TEXT NOT NULL,
  category    TEXT,
  path        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_category ON page_views(category, created_at DESC);

ALTER TABLE page_views ENABLE ROW LEVEL SECURITY;
