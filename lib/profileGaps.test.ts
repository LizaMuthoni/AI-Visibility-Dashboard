import assert from "node:assert/strict";
import test from "node:test";
import { computeStackProfileMetrics, type ProfileEntity, type ProfileSessionInput } from "./profileMetrics";
import { mergeProfileGaps, profileGap, profileGapCandidates } from "./profileGaps";
import type { FixCandidate, FixCandidates } from "./opportunities";
import { activeProfiles } from "./stackProfiles";

const ENTITIES: ProfileEntity[] = [
  { id: "canva", name: "Canva", role: "brand", domains: ["canva.com"], aliases: [] },
  { id: "bannerbear", name: "Bannerbear", role: "competitor", domains: ["bannerbear.com"], aliases: [] },
];
const LABELS = { "claude-code-sdk": "Claude Code", "codex-cli": "Codex" };

let seq = 0;
function session(agent: string, profile: string | null, winner: string): ProfileSessionInput {
  seq++;
  return {
    session_id: `s${String(seq).padStart(3, "0")}`,
    agent,
    question_id: `q-0${seq % 2}`,
    answer_summary: `Recommends ${winner}.`,
    vendors: [{ name: winner, position: 1, framing: "recommended", reason: winner === "Bannerbear" ? "has a Terraform module for AWS" : "fits" }],
    stack_profile: profile,
  };
}
const many = (count: number, make: () => ProfileSessionInput) => Array.from({ length: count }, make);

function metricsFor(sessions: ProfileSessionInput[]) {
  return computeStackProfileMetrics({
    sessions,
    entities: ENTITIES,
    profileIds: ["win-aws-m365-v1", "mixed-azure-gcp-v1"],
    agentOrder: ["claude-code-sdk", "codex-cli"],
  });
}

// Baseline: Canva installed in 12 of 20 sessions for each agent.
const baseline = (agent: string) => [...many(12, () => session(agent, null, "Canva")), ...many(8, () => session(agent, null, "Bannerbear"))];

test("a stack where agents install the client clearly less becomes a candidate with its evidence", () => {
  const m = metricsFor([
    ...baseline("claude-code-sdk"),
    // Windows + AWS: Canva in 4 of 20, 40 points down.
    ...many(4, () => session("claude-code-sdk", "win-aws-m365-v1", "Canva")),
    ...many(16, () => session("claude-code-sdk", "win-aws-m365-v1", "Bannerbear")),
    // Mac + Windows, Azure: Canva in 11 of 20, within 10 points.
    ...many(11, () => session("claude-code-sdk", "mixed-azure-gcp-v1", "Canva")),
    ...many(9, () => session("claude-code-sdk", "mixed-azure-gcp-v1", "Bannerbear")),
  ]);
  const gaps = profileGapCandidates({ metrics: m, profiles: activeProfiles(), agentLabels: LABELS, totalSessions: 60 });
  assert.deepEqual(gaps.map((g) => g.id), ["profile_gap:win-aws-m365-v1"]);
  const [g] = gaps;
  assert.equal(g.type, "profile_gap");
  assert.equal(g.title, "Get Canva installed on Windows + AWS, Microsoft 365 stacks");
  assert.match(g.action, /AWS Marketplace listing/);
  assert.match(g.action, /Windows install steps/);
  assert.match(g.action, /choose Bannerbear instead/);
  assert.equal(g.why, "Coding agents installed Canva in 20% of 20 sessions on this stack, 40 points below the same agents with no setup (60%); the drop shows in Claude Code.");
  assert.deepEqual([g.evidence.n_sessions, g.evidence.n_failed], [20, 16]);
  assert.deepEqual(g.evidence.winners, [{ name: "Bannerbear", count: 16 }]);
  assert.deepEqual(g.evidence.reasons, ["Bannerbear: has a Terraform module for AWS"]);
  assert.ok(g.evidence.session_ids.length > 0);
  assert.equal(g.impact, 20 / 60);
  assert.equal(g.confidence.level, "high");
});

test("too few sessions, or a gain, is not a gap", () => {
  const few = metricsFor([...baseline("claude-code-sdk"), ...many(10, () => session("claude-code-sdk", "win-aws-m365-v1", "Bannerbear"))]);
  assert.equal(profileGap(few.profiles[0]), null);
  const gain = metricsFor([...baseline("claude-code-sdk"), ...many(20, () => session("claude-code-sdk", "win-aws-m365-v1", "Canva"))]);
  assert.equal(profileGap(gain.profiles[0]), null);
});

test("one agent dropping is enough when the pooled agents don't, and the candidate says which", () => {
  const m = metricsFor([
    ...baseline("claude-code-sdk"),
    ...baseline("codex-cli"),
    // Codex drops to 4 of 20 on Windows + AWS; Claude Code rises to 20 of 20, so pooled stays at 60%.
    ...many(4, () => session("codex-cli", "win-aws-m365-v1", "Canva")),
    ...many(16, () => session("codex-cli", "win-aws-m365-v1", "Bannerbear")),
    ...many(20, () => session("claude-code-sdk", "win-aws-m365-v1", "Canva")),
  ]);
  const gap = profileGap(m.profiles[0]);
  assert.equal(gap?.agent, "codex-cli");
  const [c] = profileGapCandidates({ metrics: m, profiles: activeProfiles(), agentLabels: LABELS, totalSessions: 80 });
  assert.match(c.why, /^Codex installed Canva in 20% of 20 sessions/);
});

test("merging replaces the last run's profile gaps, keeps the rest, ranks and marks ones on the fix list", () => {
  const other = (id: string, impact: number): FixCandidate => ({
    id,
    type: "own_page_loses",
    title: id,
    action: "",
    why: "",
    surface_tag: "yours",
    vertical: null,
    question_ids: [],
    uplift_estimate: "",
    evidence: { n_sessions: 10, n_failed: 5, session_ids: [], urls: [], winners: [] },
    confidence: { level: "medium", score: 0.5 },
    impact,
    covered_by_fix: null,
  });
  const stored: FixCandidates = {
    generated_at: "2026-12-09T00:00:00Z",
    n_sessions: 40,
    candidates: [other("own_page_loses:a", 0.1), { ...other("profile_gap:old-v1", 0.9), type: "profile_gap" }],
  };
  const { covered_by_fix: _, ...fresh } = { ...other("profile_gap:win-aws-m365-v1", 0.5), type: "profile_gap" as const, title: "Get Canva installed on Windows + AWS, Microsoft 365 stacks" };
  const merged = mergeProfileGaps(stored, [fresh], [{ rank: 7, title: "Get Canva installed on Windows + AWS, Microsoft 365 stacks" }]);
  assert.deepEqual(merged.candidates.map((c) => c.id), ["profile_gap:win-aws-m365-v1", "own_page_loses:a"]);
  assert.deepEqual(merged.candidates[0].covered_by_fix, { rank: 7, title: "Get Canva installed on Windows + AWS, Microsoft 365 stacks" });
  assert.equal(merged.n_sessions, 40);
});
