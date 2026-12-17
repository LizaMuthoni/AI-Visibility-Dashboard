import assert from "node:assert/strict";
import test from "node:test";
import { computeStackProfileMetrics, modelKey, type ProfileEntity, type ProfileSessionInput } from "./profileMetrics";
import { groupOf, groupProfiles, type GroupableProfile } from "./profileGroups";
import { activeProfiles } from "./stackProfiles";

const ENTITIES: ProfileEntity[] = [
  { id: "canva", name: "Canva", role: "brand", domains: ["canva.com"], aliases: [] },
  { id: "bannerbear", name: "Bannerbear", role: "competitor", domains: ["bannerbear.com"], aliases: [] },
];

const PROFILES: GroupableProfile[] = [
  { id: "win-aws", os: ["windows"], cloud: ["aws"] },
  { id: "mac-aws", os: ["macos"], cloud: ["aws"] },
  { id: "mixed-multi", os: ["macos", "windows"], cloud: ["azure", "gcp"] },
];

let seq = 0;
function session(agent: string, profile: string | null, winner: string, named: string[] = []): ProfileSessionInput {
  seq++;
  return {
    session_id: `g${String(seq).padStart(3, "0")}`,
    agent,
    question_id: "q1",
    answer_summary: "",
    vendors: [
      { name: winner, position: 1, framing: "recommended" },
      ...named.map((name, i) => ({ name, position: i + 2, framing: "alternative" as const })),
    ],
    stack_profile: profile,
  };
}

function many(count: number, make: () => ProfileSessionInput) {
  return Array.from({ length: count }, make);
}

function metricsFor(sessions: ProfileSessionInput[]) {
  return computeStackProfileMetrics({
    sessions,
    entities: ENTITIES,
    profileIds: PROFILES.map((p) => p.id),
    agentOrder: ["claude-code-sdk", "codex-cli"],
  });
}

test("a profile with several clouds or devices goes in the multi or mixed group", () => {
  assert.equal(groupOf(PROFILES[0], "cloud"), "aws");
  assert.equal(groupOf(PROFILES[2], "cloud"), "multi");
  assert.equal(groupOf(PROFILES[1], "devices"), "macos");
  assert.equal(groupOf(PROFILES[2], "devices"), "mixed");
  // Every profile in the library lands in a group.
  for (const p of activeProfiles()) {
    assert.ok(["aws", "azure", "gcp", "multi"].includes(groupOf(p, "cloud")), p.id);
    assert.ok(["windows", "macos", "linux", "mixed"].includes(groupOf(p, "devices")), p.id);
  }
});

test("cloud groups pool their profiles' sessions and skip groups with no profiles", () => {
  const m = metricsFor([
    ...many(20, () => session("claude-code-sdk", null, "Canva")), // baseline: installed 100%
    ...many(5, () => session("claude-code-sdk", "win-aws", "Canva")),
    ...many(15, () => session("claude-code-sdk", "win-aws", "Bannerbear")),
    ...many(10, () => session("claude-code-sdk", "mac-aws", "Bannerbear", ["Canva"])),
  ]);
  const groups = groupProfiles(m, PROFILES, "cloud");
  assert.deepEqual(groups.map((g) => g.id), ["aws", "multi"]);

  const aws = groups[0];
  assert.deepEqual(aws.profile_ids, ["win-aws", "mac-aws"]);
  const all = aws.cells.__all;
  assert.equal(all.n_sessions, 30);
  assert.equal(all.enough, true);
  assert.ok(Math.abs(all.installed_pct - 5 / 30) < 1e-9);
  // Considered leaves out installed answers: 15 named, 5 of them installed.
  assert.ok(Math.abs(all.considered_pct - 10 / 30) < 1e-9);
  assert.deepEqual(aws.baselines.__all, { installed_pct: 1, considered_pct: 0 });

  const multi = groups[1];
  assert.equal(multi.cells.__all.n_sessions, 0);
  assert.equal(multi.baselines.__all, null);
});

test("the pooled baseline follows the group's agent mix and needs every agent's baseline", () => {
  const sessions = [
    ...many(20, () => session("claude-code-sdk", null, "Canva")), // Claude baseline 100%
    ...many(20, () => session("codex-cli", null, "Bannerbear")), // Codex baseline 0%
    ...many(10, () => session("claude-code-sdk", "win-aws", "Canva")),
    ...many(30, () => session("codex-cli", "win-aws", "Bannerbear")),
  ];
  const aws = groupProfiles(metricsFor(sessions), PROFILES, "cloud")[0];
  // 10 Claude sessions at 100% and 30 Codex sessions at 0%.
  assert.ok(Math.abs(aws.baselines.__all!.installed_pct - 0.25) < 1e-9);
  assert.equal(aws.baselines["codex-cli"]!.installed_pct, 0);

  // Too few Codex baseline sessions: the pooled comparison isn't shown.
  const thin = [...sessions.filter((s) => !(s.agent === "codex-cli" && s.stack_profile === null)), ...many(5, () => session("codex-cli", null, "Canva"))];
  const awsThin = groupProfiles(metricsFor(thin), PROFILES, "cloud")[0];
  assert.equal(awsThin.baselines.__all, null);
  assert.equal(awsThin.baselines["codex-cli"], null);
  assert.ok(awsThin.baselines["claude-code-sdk"]);
});

test("groups pool each model against the same model's baseline", () => {
  const sessions = [
    ...many(20, () => ({ ...session("codex-cli", null, "Canva"), model: "gpt-5" })),
    ...many(20, () => ({ ...session("codex-cli", "win-aws", "Bannerbear"), model: "gpt-5" })),
    ...many(20, () => ({ ...session("codex-cli", "mac-aws", "Canva"), model: "gpt-5" })),
  ];
  const aws = groupProfiles(metricsFor(sessions), PROFILES, "cloud")[0];
  const key = modelKey("codex-cli", "gpt-5");
  assert.equal(aws.cells[key].n_sessions, 40);
  assert.ok(Math.abs(aws.cells[key].installed_pct - 0.5) < 1e-9);
  assert.equal(aws.baselines[key]!.installed_pct, 1);
});

test("profiles group by office suite, main language and company size (SC-12)", () => {
  const p = { id: "x", os: ["windows"], cloud: ["aws"], tools: ["microsoft-365", "slack"], language: "dotnet", size: "enterprise" } as GroupableProfile;
  assert.equal(groupOf(p, "suite"), "microsoft-365");
  assert.equal(groupOf({ ...p, tools: ["google-workspace"] }, "suite"), "google-workspace");
  assert.equal(groupOf({ ...p, tools: ["slack"] }, "suite"), "other");
  assert.equal(groupOf(p, "language"), "dotnet");
  assert.equal(groupOf(p, "size"), "enterprise");
});

test("CRM and framework groups (SC-12)", () => {
  assert.equal(groupOf({ id: "a", os: ["macos"], cloud: ["aws"], tools: ["slack", "hubspot"] }, "crm"), "hubspot");
  assert.equal(groupOf({ id: "b", os: ["macos"], cloud: ["aws"], tools: ["slack"] }, "crm"), "none");
  assert.equal(groupOf({ id: "c", os: ["macos"], cloud: ["aws"], framework: "flutter" }, "framework"), "flutter");
  // A shared profile has no framework, so it sits in no framework group.
  assert.equal(groupOf({ id: "d", os: ["macos"], cloud: ["aws"] }, "framework"), "");
  const crm = new Set(activeProfiles("clay").map((p) => groupOf(p, "crm")));
  assert.deepEqual([...crm].sort(), ["dynamics", "hubspot", "none", "salesforce"]);
});
