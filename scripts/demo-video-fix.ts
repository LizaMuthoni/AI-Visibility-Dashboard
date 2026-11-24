// Sample walkthrough: one fix followed end to end through the real workflow
// functions, so the dashboard shows real step states (route attempts, draft,
// implementation reference, linked retest) instead of mock-ups.
//
// IMPORTANT: this is SAMPLE work. No change is made to cloudinary.com; the
// implementation reference says so, every route attempt is tagged
// { sample: true }, and the retest is only a comparison against the latest
// study snapshot (no new sessions were run), so it honestly reports "no
// change". Nothing here fabricates an improvement.
//
// Requires the batch-2 migration (fix_route_attempts). Run with:
//   npx tsx --env-file=.env.local scripts/demo-video-fix.ts --confirm
import {
  supabase,
  listOwnLlmConnectedCategories,
  setFixExecutionRoute,
  setFixStatus,
  advanceFixChangeState,
  tagCurrentAttempt,
  listRouteAttempts,
  listFixDrafts,
  saveFixDraft,
  approveFixDraft,
  recordDraftApplication,
  startFixRetest,
  compareFixRetest,
  listFixRetests,
} from "../lib/supabase";
import { deriveFixId } from "../lib/fixId";

const CATEGORY = "cloudinary";
const FIX_TITLE = "Give the video product pages something to win on";
const SAMPLE_APPROVER = "Sample walkthrough (scenario script)";
const SAMPLE_REFERENCE = "SAMPLE - no change was made to cloudinary.com";

function step(n: number, text: string) {
  console.log(`\n[${n}] ${text}`);
}

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.error("This records sample workflow steps on the live cloudinary fix. Re-run with --confirm.");
    process.exit(1);
  }

  const probe = await supabase.from("fix_route_attempts").select("id").limit(1);
  if (probe.error) throw new Error(`fix_route_attempts is missing - run db/supabase-migration.sql first (${probe.error.message})`);

  const { data: fix } = await supabase.from("fixes").select("title").eq("category", CATEGORY).eq("title", FIX_TITLE).maybeSingle();
  if (!fix) throw new Error(`Fix not found: ${FIX_TITLE}`);
  console.log(`Fix ${deriveFixId(CATEGORY, FIX_TITLE)}: ${FIX_TITLE}`);

  const existing = await listRouteAttempts(CATEGORY, FIX_TITLE);
  if (existing.some((a) => a.output_json.includes('"sample":true'))) {
    console.log("Sample walkthrough already recorded; nothing to do.");
    return;
  }

  step(1, "Route chosen: Agent Squared optimization agent (draft generated)");
  await setFixExecutionRoute(CATEGORY, FIX_TITLE, "agent");
  await tagCurrentAttempt(CATEGORY, FIX_TITLE, { sample: true });
  let drafts = await listFixDrafts(CATEGORY, FIX_TITLE);
  if (drafts.length === 0) {
    await saveFixDraft(CATEGORY, FIX_TITLE, "SAMPLE draft - generate a real one from the fix panel.", { route: "agent", createdBy: SAMPLE_APPROVER });
    drafts = await listFixDrafts(CATEGORY, FIX_TITLE);
  }
  const draft = drafts[0];
  await advanceFixChangeState(CATEGORY, FIX_TITLE, "draft_returned", { draft_id: draft.id, draft_version: draft.version, sample: true });
  console.log(`    draft v${draft.version} returned (id ${draft.id})`);

  step(2, "Route switch: customer moves to their own LLM; the agent attempt is kept as superseded");
  const connected = (await listOwnLlmConnectedCategories()).has(CATEGORY);
  console.log(`    own LLM connection for ${CATEGORY}: ${connected ? "connected" : "NOT set up (the panel shows setup instead of a handoff)"}`);
  await setFixExecutionRoute(CATEGORY, FIX_TITLE, "own_llm");
  await tagCurrentAttempt(CATEGORY, FIX_TITLE, { sample: true });
  await advanceFixChangeState(CATEGORY, FIX_TITLE, "handoff_sent", { handoff: "copied", sample: true });

  step(3, "Draft approved and implemented (sample reference)");
  await setFixStatus(CATEGORY, FIX_TITLE, "in_progress", "SAMPLE walkthrough: work started.", { type: "system", label: SAMPLE_APPROVER });
  const approved = draft.approved_at ? draft : await approveFixDraft(draft.id, SAMPLE_APPROVER);
  await recordDraftApplication(approved.id, SAMPLE_REFERENCE);
  await tagCurrentAttempt(CATEGORY, FIX_TITLE, { sample: true });
  await setFixStatus(CATEGORY, FIX_TITLE, "done", "SAMPLE walkthrough: marked done. Done does not mean visibility improved; see the retest.", {
    type: "system",
    label: SAMPLE_APPROVER,
  });

  step(4, "Linked retest against the latest study snapshot");
  const pending = (await listFixRetests(CATEGORY, FIX_TITLE)).find((r) => r.result === "pending" && !r.retest_computed_at);
  const started = pending ?? (await startFixRetest(CATEGORY, FIX_TITLE));
  const retest = await compareFixRetest(started.id, CATEGORY);
  await supabase
    .from("fix_retests")
    .update({ notes: "SAMPLE walkthrough: compared against the latest study snapshot. No new sessions were run after the sample change, so this is not evidence the fix works." })
    .eq("id", retest.id);
  console.log(`    result: ${retest.result} (baseline ${retest.baseline_brand_seen_pct}, now ${retest.retest_brand_seen_pct})`);

  step(5, "Final step states");
  for (const a of await listRouteAttempts(CATEGORY, FIX_TITLE)) {
    console.log(`    attempt #${a.id}: route=${a.route} status=${a.status} started=${a.started_at} ended=${a.ended_at ?? "-"}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
