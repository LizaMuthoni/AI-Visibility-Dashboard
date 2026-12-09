import assert from "node:assert/strict";
import test from "node:test";
import { attemptCleanupAction, draftCanBeDeleted } from "./fixCleanup";

test("only an unapproved, unapplied draft can be deleted", () => {
  assert.equal(draftCanBeDeleted({ approved_at: null, applied_at: null }), true);
  assert.equal(draftCanBeDeleted({ approved_at: "2026-12-01", applied_at: null }), false);
  assert.equal(draftCanBeDeleted({ approved_at: "2026-12-01", applied_at: "2026-12-02" }), false);
});

test("route attempts: withdraw while in flight, delete once over, keep what produced something", () => {
  assert.equal(attemptCleanupAction("started"), "withdraw");
  assert.equal(attemptCleanupAction("handoff_sent"), "withdraw");
  assert.equal(attemptCleanupAction("superseded"), "delete");
  assert.equal(attemptCleanupAction("abandoned"), "delete");
  assert.equal(attemptCleanupAction("draft_returned"), null);
  assert.equal(attemptCleanupAction("implemented"), null);
});
