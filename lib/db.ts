// Singleton better-sqlite3 connection for Kordi.
//
// Opens data/kordi.db (creating it if needed) and applies db/schema.sql
// whenever the target tables don't already exist. Safe to import from
// scripts (tsx) and from Next.js server code (route handlers, server
// components) alike - the connection is cached on globalThis so a single
// process only ever opens the file once.

import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT_DB_PATH = path.join(process.cwd(), "data", "kordi.db");
const SCHEMA_PATH = path.join(process.cwd(), "db", "schema.sql");

type GlobalWithDb = typeof globalThis & { __kordiDb?: Database.Database };

/** True only when actually executing inside a deployed serverless function
 *  (Vercel Functions run on Lambda), never during the Vercel *build* step.
 *  `VERCEL` is set at both build and runtime, so it can't be used alone - *  that bug previously made the build step write the freshly-populated db
 *  to /tmp instead of data/kordi.db, so it never shipped with the deploy.
 *  `VERCEL_REGION`/`AWS_LAMBDA_FUNCTION_NAME` are runtime-only. In this
 *  read-only case, project files are deployed read-only, so better-sqlite3
 *  can't create/write its .db/-wal/-shm files next to the source - copy the
 *  shipped db into /tmp (the one writable location in the Lambda) instead. */
function isReadOnlyDeployment(): boolean {
  return !!process.env.VERCEL_REGION || !!process.env.AWS_LAMBDA_FUNCTION_NAME;
}

function resolveDbPath(): string {
  if (!isReadOnlyDeployment()) return PROJECT_DB_PATH;

  const tmpDbPath = path.join(os.tmpdir(), "kordi.db");
  if (!fs.existsSync(tmpDbPath)) {
    if (fs.existsSync(PROJECT_DB_PATH)) {
      fs.copyFileSync(PROJECT_DB_PATH, tmpDbPath);
    }
  }
  return tmpDbPath;
}

function openDb(): Database.Database {
  const dbPath = resolveDbPath();
  const dataDir = path.dirname(dbPath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  applySchemaIfMissing(db);
  applyAdditiveMigrations(db);

  return db;
}

function applySchemaIfMissing(db: Database.Database) {
  const row = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'"
    )
    .get();

  if (!row) {
    const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
    db.exec(schema);
  }
}

function applyAdditiveMigrations(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    runner TEXT NOT NULL,
    git_sha TEXT,
    category_hash TEXT NOT NULL,
    config_hash TEXT NOT NULL,
    config_json TEXT NOT NULL,
    task_set TEXT,
    question_ids_json TEXT NOT NULL DEFAULT '[]',
    control_set TEXT,
    control_question_ids_json TEXT NOT NULL DEFAULT '[]',
    is_legacy INTEGER NOT NULL DEFAULT 0,
    metrics_json TEXT
  )`);
  const columns = new Set(
    (db.pragma("table_info(sessions)") as { name: string }[]).map((column) => column.name)
  );
  if (!columns.has("run_id")) db.exec("ALTER TABLE sessions ADD COLUMN run_id TEXT REFERENCES runs(run_id)");
  if (!columns.has("repeat_index")) db.exec("ALTER TABLE sessions ADD COLUMN repeat_index INTEGER NOT NULL DEFAULT 1");
  if (!columns.has("config_hash")) db.exec("ALTER TABLE sessions ADD COLUMN config_hash TEXT");
  if (!columns.has("config_json")) db.exec("ALTER TABLE sessions ADD COLUMN config_json TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_run ON sessions(run_id)");
}

const g = globalThis as GlobalWithDb;

export const db: Database.Database = g.__kordiDb ?? openDb();

if (!g.__kordiDb) {
  g.__kordiDb = db;
}

/** Re-applies db/schema.sql unconditionally (all statements use IF NOT EXISTS). */
export function ensureSchema() {
  const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
  db.exec(schema);
  applyAdditiveMigrations(db);
}

export default db;
