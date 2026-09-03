// Singleton better-sqlite3 connection for Kordi.
//
// Opens data/kordi.db (creating it if needed) and applies db/schema.sql
// whenever the target tables don't already exist. Safe to import from
// scripts (tsx) and from Next.js server code (route handlers, server
// components) alike — the connection is cached on globalThis so a single
// process only ever opens the file once.

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const DB_PATH = path.join(process.cwd(), "data", "kordi.db");
const SCHEMA_PATH = path.join(process.cwd(), "db", "schema.sql");

type GlobalWithDb = typeof globalThis & { __kordiDb?: Database.Database };

function openDb(): Database.Database {
  const dataDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const db = new Database(DB_PATH);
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
