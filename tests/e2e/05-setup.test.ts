// Loads the existing committed sessions for the two test categories into
// the e2e Supabase project (from a branch worktree, so the main checkout's
// data/ is never touched) and seeds the four test users.
//
//   E2E_ENV_FILE=.env.e2e-local node --import tsx --test tests/e2e/05-setup.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { assertStaging, env, ROOT } from "./lib/env";
import { headSha, tsx, worktree } from "./lib/tools";
import { stagingAdmin } from "./lib/supabaseAdmin";

test("staging guard", () => assertStaging());

test("ingest + aggregate both categories into the e2e Supabase project", () => {
  const dir = worktree("branch-runs", headSha());
  for (const category of [env("E2E_CATEGORY"), env("E2E_OTHER_CATEGORY")]) {
    tsx(dir, "scripts/ingest.ts", ["--category", category], { label: `ingest ${category}` });
    tsx(dir, "scripts/aggregate.ts", ["--category", category], { label: `aggregate ${category}` });
  }
});

test("both categories and their fixes exist in Supabase", async () => {
  const supabase = stagingAdmin();
  const { data } = await supabase.from("categories").select("slug").in("slug", [env("E2E_CATEGORY"), env("E2E_OTHER_CATEGORY")]);
  assert.equal(data?.length, 2);
});

test("seed test users", () => {
  tsx(ROOT, path.join("tests", "e2e", "seed-users.ts"), [], { label: "seed-users" });
});
