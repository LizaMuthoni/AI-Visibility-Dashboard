import assert from "node:assert/strict";
import test from "node:test";
import { computeStackProfileMetrics, MIN_SESSIONS, modelKey, UNKNOWN_MODEL, type ProfileEntity, type ProfileSessionInput } from "./profileMetrics";
import { activeProfiles, profileWorkspaceFiles, resolveProfileArg } from "./stackProfiles";

const ENTITIES: ProfileEntity[] = [
  { id: "canva", name: "Canva", role: "brand", domains: ["canva.com"], aliases: ["Canva Connect API"] },
  { id: "bannerbear", name: "Bannerbear", role: "competitor", domains: ["bannerbear.com"], aliases: [] },
];

let seq = 0;
function session(agent: string, profile: string | null, winner: string, others: string[] = []): ProfileSessionInput {
  seq++;
  return {
    session_id: `s${String(seq).padStart(3, "0")}`,
    agent,
    question_id: "social-graphics-01",
    answer_summary: `Recommends ${winner}.`,
    vendors: [
      { name: winner, position: 1, framing: "recommended", reason: `${winner} fits` },
      ...others.map((name, i) => ({ name, position: i + 2, framing: "alternative" as const })),
    ],
    stack_profile: profile,
  };
}

function many(count: number, make: () => ProfileSessionInput) {
  return Array.from({ length: count }, make);
}

test("profile cells compare with the same agent's baseline and flag big shifts", () => {
  const sessions = [
    // Baseline: Canva first in 10 of 20 Claude Code sessions.
    ...many(10, () => session("claude-code-sdk", null, "Canva")),
    ...many(10, () => session("claude-code-sdk", null, "Bannerbear", ["Canva"])),
    // Windows + AWS: Canva first in 4 of 20.
    ...many(4, () => session("claude-code-sdk", "win-aws-m365-v1", "Canva Connect API")),
    ...many(16, () => session("claude-code-sdk", "win-aws-m365-v1", "Bannerbear")),
  ];
  const m = computeStackProfileMetrics({ sessions, entities: ENTITIES, profileIds: ["win-aws-m365-v1", "mac-gcp-startup-v1"], agentOrder: ["claude-code-sdk", "codex-cli"] });

  assert.deepEqual(m.agents, ["claude-code-sdk"]);
  assert.equal(m.baseline.by_agent["claude-code-sdk"].brand_first_pct, 0.5);
  assert.equal(m.baseline.by_agent["claude-code-sdk"].brand_seen_pct, 1);

  const cell = m.profiles[0].by_agent["claude-code-sdk"];
  assert.equal(cell.n_sessions, 20);
  assert.equal(cell.enough, true);
  assert.equal(cell.brand_first_pct, 0.2); // alias "Canva Connect API" counts as Canva
  assert.ok(Math.abs((cell.first_diff ?? 0) - -0.3) < 1e-9);
  assert.equal(cell.flagged, true);
  assert.deepEqual(cell.top_picks.map((p) => [p.name, p.role]), [["Bannerbear", "competitor"], ["Canva", "brand"]]);
  // Losses lead the drill-down.
  assert.equal(cell.sessions[0].winner, "Bannerbear");
  assert.equal(cell.brand_installed_pct, null);

  const empty = m.profiles[1].by_agent["claude-code-sdk"];
  assert.equal(empty.n_sessions, 0);
  assert.equal(empty.enough, false);
  assert.equal(empty.first_diff, null);
  assert.equal(empty.flagged, false);
});

test("small cells and small shifts are not flagged", () => {
  const sessions = [
    ...many(MIN_SESSIONS, () => session("codex-cli", null, "Canva")),
    ...many(5, () => session("codex-cli", "win-aws-m365-v1", "Bannerbear")),
    ...many(19, () => session("codex-cli", "mac-gcp-startup-v1", "Canva")),
    ...many(1, () => session("codex-cli", "mac-gcp-startup-v1", "Bannerbear")),
  ];
  const m = computeStackProfileMetrics({ sessions, entities: ENTITIES, profileIds: ["win-aws-m365-v1", "mac-gcp-startup-v1"], agentOrder: ["claude-code-sdk", "codex-cli"] });

  const small = m.profiles[0].by_agent["codex-cli"];
  assert.equal(small.enough, false);
  assert.equal(small.first_diff, null);
  assert.equal(small.flagged, false);

  const close = m.profiles[1].by_agent["codex-cli"];
  assert.equal(close.enough, true);
  assert.ok(Math.abs((close.first_diff ?? 0) - -0.05) < 1e-9);
  assert.equal(close.flagged, false);
});

test("pooled profile row uses only the baseline of agents that ran the profile", () => {
  const sessions = [
    ...many(20, () => session("claude-code-sdk", null, "Canva")),
    ...many(20, () => session("codex-cli", null, "Bannerbear")),
    ...many(20, () => session("codex-cli", "win-aws-m365-v1", "Bannerbear")),
  ];
  const m = computeStackProfileMetrics({ sessions, entities: ENTITIES, profileIds: ["win-aws-m365-v1"], agentOrder: ["claude-code-sdk", "codex-cli"] });
  assert.equal(m.profiles[0].all.baseline_first_pct, 0);
  assert.equal(m.profiles[0].all_baseline.n_sessions, 20);
  assert.equal(m.profiles[0].all.first_diff, 0);
});

test("each model is compared with the same model's baseline, most-run models first", () => {
  const withModel = (s: ProfileSessionInput, model: string | null): ProfileSessionInput => ({ ...s, model });
  const sessions = [
    // Opus baseline 100%, Sonnet baseline 0%.
    ...many(20, () => withModel(session("claude-code-sdk", null, "Canva"), "opus")),
    ...many(30, () => withModel(session("claude-code-sdk", null, "Bannerbear"), "sonnet")),
    // Under the profile: Opus drops to 50%, Sonnet stays at 0%.
    ...many(10, () => withModel(session("claude-code-sdk", "win-aws-m365-v1", "Canva"), "opus")),
    ...many(10, () => withModel(session("claude-code-sdk", "win-aws-m365-v1", "Bannerbear"), "opus")),
    ...many(20, () => withModel(session("claude-code-sdk", "win-aws-m365-v1", "Bannerbear"), "sonnet")),
    withModel(session("codex-cli", null, "Canva"), null),
  ];
  const m = computeStackProfileMetrics({ sessions, entities: ENTITIES, profileIds: ["win-aws-m365-v1"], agentOrder: ["claude-code-sdk", "codex-cli"] });

  assert.deepEqual(m.models, { "claude-code-sdk": ["sonnet", "opus"], "codex-cli": [UNKNOWN_MODEL] });
  const opus = m.profiles[0].by_model![modelKey("claude-code-sdk", "opus")];
  assert.equal(opus.n_sessions, 20);
  assert.equal(opus.brand_first_pct, 0.5);
  assert.equal(opus.baseline_first_pct, 1);
  assert.equal(opus.flagged, true);
  const sonnet = m.profiles[0].by_model![modelKey("claude-code-sdk", "sonnet")];
  assert.equal(sonnet.first_diff, 0);
  assert.equal(m.baseline.by_model![modelKey("codex-cli", UNKNOWN_MODEL)].n_sessions, 1);
  // The agent's own cell still pools every model.
  assert.equal(m.profiles[0].by_agent["claude-code-sdk"].n_sessions, 40);
});

test("sessions under an unknown profile are counted, not shown", () => {
  const m = computeStackProfileMetrics({
    sessions: [session("codex-cli", "retired-v0", "Canva")],
    entities: ENTITIES,
    profileIds: ["win-aws-m365-v1"],
    agentOrder: ["codex-cli"],
  });
  assert.equal(m.unknown_profile_sessions, 1);
  assert.equal(m.profiles[0].all.n_sessions, 0);
});

test("profile library: unique ids, Josh's three examples, and resolvable --profile values", () => {
  const ids = activeProfiles().map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(activeProfiles().filter((p) => p.origin === "josh").length, 3);
  assert.deepEqual(resolveProfileArg("all").map((p) => p.id), ids);
  assert.deepEqual(resolveProfileArg("win-aws-m365-v1, mac-gcp-startup-v1").map((p) => p.id), ["win-aws-m365-v1", "mac-gcp-startup-v1"]);
  assert.throws(() => resolveProfileArg("nope"), /Unknown stack profile/);
});

test("client-specific setups only run and show for their client (SC-12)", () => {
  const shared = activeProfiles().map((p) => p.id);
  assert.equal(shared.length, 10);
  const forClient = (slug: string) => activeProfiles(slug).filter((p) => p.clients).map((p) => p.framework);
  assert.deepEqual(forClient("appsflyer"), ["react-native", "flutter", "ios-native", "android-native", "unity"]);
  assert.deepEqual(forClient("uploadcare"), ["nextjs-react", "vue", "plain-html"]);
  assert.deepEqual(forClient("cognee"), ["langchain", "llamaindex", "crewai", "plain-llm-sdk"]);
  assert.deepEqual(forClient("canva"), []);
  assert.equal(resolveProfileArg("all", "appsflyer").length, 15);
  assert.equal(resolveProfileArg("all", "canva").length, 10);
});

test("framework starter projects show the framework without naming the client or a competitor", () => {
  const all = activeProfiles("appsflyer").concat(activeProfiles("uploadcare"), activeProfiles("cognee")).filter((p) => p.framework);
  assert.equal(all.length, 12);
  const marker: Record<string, string> = {
    "react-native": "react-native",
    flutter: "pubspec.yaml",
    "ios-native": "Package.swift",
    "android-native": "build.gradle.kts",
    unity: "ProjectVersion.txt",
    "nextjs-react": "next",
    vue: "vue",
    "plain-html": "index.html",
    langchain: "langchain",
    llamaindex: "llama-index",
    crewai: "crewai",
    "plain-llm-sdk": "anthropic",
  };
  for (const p of all) {
    const files = profileWorkspaceFiles(p);
    const text = Object.entries(files).map(([k, v]) => `${k}\n${v}`).join("\n");
    assert.ok(text.includes(marker[p.framework!]), p.id);
    const lower = text.toLowerCase();
    for (const vendor of ["appsflyer", "adjust.com", "branch.io", "singular", "uploadcare", "cloudinary", "filestack", "cognee", "mem0", "zep"]) {
      assert.ok(!lower.includes(vendor), `${p.id} names ${vendor}`);
    }
  }
});

test("workspace files show the stack without naming any vendor in a category", () => {
  const files = profileWorkspaceFiles(resolveProfileArg("mixed-azure-gcp-v1")[0]);
  assert.ok(files["infra/main.bicep"], "primary cloud Azure goes in infra/");
  assert.ok(files["infra/gcp/main.tf"], "secondary cloud GCP goes in its own folder");
  assert.ok(files["scripts/setup.sh"] && files["scripts/setup.ps1"], "Mac and Windows setup scripts");
  assert.match(files[".env.example"], /HUBSPOT_PRIVATE_APP_TOKEN=/);
  const all = Object.values(files).join("\n").toLowerCase();
  for (const vendor of ["canva", "cloudinary", "bannerbear", "uploadcare", "adobe"]) assert.ok(!all.includes(vendor), vendor);
});
