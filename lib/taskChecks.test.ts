import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { CategoryConfig } from "./types";

// Every category's task checks (J-09) must be usable by the sandbox runner:
// an id, a plain label and a pattern JavaScript can compile, no repeats.
test("task checks in every category are well formed", () => {
  const dir = path.join(process.cwd(), "categories");
  let total = 0;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const config = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8")) as CategoryConfig;
    for (const q of config.questions) {
      const ids = new Set<string>();
      for (const c of q.task_checks ?? []) {
        const where = `${file} ${q.id} ${c.id}`;
        assert.ok(/^[a-z0-9_]+$/.test(c.id), `${where}: id`);
        assert.ok(!ids.has(c.id), `${where}: repeated id`);
        ids.add(c.id);
        assert.ok(c.label && c.label.length < 80, `${where}: label`);
        assert.doesNotThrow(() => new RegExp(c.pattern, "i"), `${where}: pattern`);
        total++;
      }
    }
  }
  assert.ok(total > 0);
});
