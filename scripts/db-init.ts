// npm run db:init
//
// Creates data/kordi.db and applies db/schema.sql. Safe to run repeatedly - // every statement in the schema is idempotent (CREATE TABLE/INDEX IF NOT EXISTS).

import { ensureSchema } from "../lib/db";

ensureSchema();
console.log("Kordi database ready at data/kordi.db");
