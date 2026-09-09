// Singleton better-sqlite3 connection for Kordi.
//
// Opens data/kordi.db (creating it if needed) and applies db/schema.sql
// whenever the target tables don't already exist. Safe to import from
// scripts (tsx) and from Next.js server code (route handlers, server
// components) alike — the connection is cached on globalThis so a single
// process only ever opens the file once.

import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT_DB_PATH = path.join(process.cwd(), "data", "kordi.db");
const SCHEMA_PATH = path.join(process.cwd(), "db", "schema.sql");

type GlobalWithDb = typeof globalThis & { __kordiDb?: Database.Database };

/** True on Vercel (and most serverless hosts): project files are deployed
 *  read-only, so better-sqlite3 can't create/write its .db/-wal/-shm files
 *  next to the source. In that case we copy the shipped db into /tmp (the
 *  one writable location in the Lambda) and open it from there instead. */
function isReadOnlyDeployment(): boolean {
  return !!process.env.VERCEL || process.env.NODE_ENV === "production" && !!process.env.AWS_LAMBDA_FUNCTION_NAME;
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

const g = globalThis as GlobalWithDb;

export const db: Database.Database = g.__kordiDb ?? openDb();

if (!g.__kordiDb) {
  g.__kordiDb = db;
}

/** Re-applies db/schema.sql unconditionally (all statements use IF NOT EXISTS). */
export function ensureSchema() {
  const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
  db.exec(schema);
}

export default db;
