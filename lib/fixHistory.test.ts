import assert from "node:assert/strict";
import test from "node:test";
import { buildFixHistory, whoFromLabel, type HistorySources, type WhoContext } from "./fixHistory";

const TEAM = new Set(["liza@agentsq.co"]);
const client: WhoContext = { audience: "client", teamEmails: TEAM };
const staff: WhoContext = { audience: "staff", teamEmails: TEAM };

const empty: HistorySources = { statusChanges: [], drafts: [], routeAttempts: [], helpRequests: [], retests: [], audit: [] };

const sources: HistorySources = {
  ...empty,
  statusChanges: [
    { status: "in_progress", note: "Rewriting the quick start", created_at: "2026-12-01T10:00:00Z", changed_by_type: "user", changed_by_label: "liza@agentsq.co" },
    { status: "done", note: null, created_at: "2026-12-05T10:00:00Z", changed_by_type: "user", changed_by_label: "dev@client.com" },
  ],
  drafts: [
    {
      version: 2,
      route: "own_llm",
      created_by: "connected assistant",
      created_at: "2026-12-02T10:00:00Z",
      approved_at: "2026-12-03T10:00:00Z",
      approved_by: "dev@client.com",
      applied_at: "2026-12-04T10:00:00Z",
      applied_reference: "https://github.com/client/docs/pull/7",
    },
  ],
  helpRequests: [
    {
      requester_email: "dev@client.com",
      message: "Can you publish this?",
      status: "resolved",
      deliverable_note: "Published",
      completion_evidence: "https://client.com/quickstart",
      blockers: "Waiting on client CMS access",
      created_at: "2026-12-02T12:00:00Z",
      resolved_at: "2026-12-04T12:00:00Z",
    },
  ],
  retests: [
    {
      created_at: "2026-12-06T10:00:00Z",
      result: "no_change",
      change_live_at: null,
      baseline_computed_at: "2026-12-06T10:00:00Z",
      retest_computed_at: "2026-12-06T10:02:00Z",
      baseline_run_id: null,
      retest_run_id: null,
    },
  ],
  audit: [
    { action_type: "github_issue", event_type: "approved", actor_role: "client", actor_label: "dev@client.com", details: { note: "Looks good" }, occurred_at: "2026-12-03T11:00:00Z" },
    { action_type: "github_issue", event_type: "checks_completed", actor_role: "system", actor_label: "policy", details: { checks: [] }, occurred_at: "2026-12-03T11:01:00Z" },
    { action_type: "github_issue", event_type: "execution_failed", actor_role: "team", actor_label: "liza@agentsq.co", details: { error: "token expired" }, occurred_at: "2026-12-03T12:00:00Z" },
    { action_type: "mcp_update_fix_status", event_type: "internal_status_mutation", actor_role: "assistant", actor_label: "MCP assistant token", details: {}, occurred_at: "2026-12-03T13:00:00Z" },
  ],
};

test("events from every source come back newest first", () => {
  const history = buildFixHistory(sources, client);
  const times = history.map((e) => Date.parse(e.at));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.equal(history[0].what, "Retest compared, but not a result");
  assert.ok(history.some((e) => e.what === "Draft version 2 published" && e.link === "https://github.com/client/docs/pull/7"));
  assert.ok(history.some((e) => e.what === "Team delivered the change" && e.link === "https://client.com/quickstart"));
});

test("clients see their own people, the team as AgentSq team, and no internal detail", () => {
  const history = buildFixHistory(sources, client);
  const text = JSON.stringify(history);
  assert.ok(!text.includes("liza@agentsq.co"));
  assert.ok(!text.includes("token expired"));
  assert.ok(!text.includes("Waiting on client CMS access"));
  assert.ok(!history.some((e) => e.what.includes("checks completed") || e.what.includes("internal")));

  const started = history.find((e) => e.what === "Status set to In progress")!;
  assert.deepEqual(started.who, { kind: "team", label: "AgentSq team" });
  assert.equal(started.detail, "Rewriting the quick start");
  assert.deepEqual(history.find((e) => e.what === "Draft version 2 approved")!.who, { kind: "client", label: "dev@client.com" });
  assert.deepEqual(history.find((e) => e.what === "Draft version 2 written")!.who, { kind: "assistant", label: "Your assistant" });
  assert.equal(history.find((e) => e.what === "GitHub issue approved")!.detail, "Looks good");
  assert.equal(history.find((e) => e.what === "GitHub issue failed")!.detail, null);
});

test("staff see names, errors, blockers and check events, but not the duplicate internal events", () => {
  const history = buildFixHistory(sources, staff);
  assert.deepEqual(history.find((e) => e.what === "Status set to In progress")!.who, { kind: "team", label: "liza@agentsq.co" });
  assert.equal(history.find((e) => e.what === "GitHub issue failed")!.detail, "token expired");
  assert.ok(history.some((e) => e.what === "Blockers noted"));
  assert.ok(history.some((e) => e.what === "GitHub issue checks completed"));
  assert.ok(!history.some((e) => e.what.includes("internal")));
});

test("a reportable retest shows its result", () => {
  const history = buildFixHistory(
    {
      ...empty,
      retests: [
        {
          created_at: "2026-12-01T10:00:00Z",
          result: "improved",
          change_live_at: "2026-11-20T10:00:00Z",
          baseline_computed_at: "2026-11-18T10:00:00Z",
          retest_computed_at: "2026-12-01T10:00:00Z",
          baseline_run_id: "a",
          retest_run_id: "b",
        },
      ],
    },
    client
  );
  assert.ok(history.some((e) => e.what === "Retest result: Improved"));
});

test("who: assistants, unknown and system labels", () => {
  assert.deepEqual(whoFromLabel("MCP assistant token", null, staff), { kind: "assistant", label: "MCP assistant token" });
  assert.deepEqual(whoFromLabel(null, null, client), { kind: "system", label: "AgentSq" });
  assert.deepEqual(whoFromLabel("sample approver", "system", client), { kind: "system", label: "AgentSq" });
});

test("a notification shows once, as sent", () => {
  const steps = ["requested", "approved_automatically", "execution_started", "execution_succeeded"].map((event_type, i) => ({
    action_type: "client_notification",
    event_type,
    actor_role: "system",
    actor_label: "fix notification",
    details: {},
    occurred_at: `2026-12-09T10:0${i}:00Z`,
  }));
  const history = buildFixHistory({ ...empty, audit: steps }, client);
  assert.deepEqual(history.map((e) => e.what), ["Notification email sent"]);
});
