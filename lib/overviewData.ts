import type { AgentTier } from "./agents";
import type { AuthSession } from "./auth/types";
import { getOverviewPageMetrics } from "./metrics";
import { getOverviewInsights } from "./overviewInsights";
import { getBrandOutcomeMetrics, getOverviewFixes, getPlatformActions, getVerticals, startOverviewStudy } from "./queries";

type Summary = Awaited<ReturnType<typeof getOverviewPageMetrics>>;
type Pending = Awaited<ReturnType<typeof calculate>>;
type Evidence = { [K in keyof Pending]: Awaited<Pending[K]> };

async function calculate(category: string, group: AgentTier, summary: Promise<Summary>) {
  const study = startOverviewStudy(category, group, summary);
  const insights = getOverviewInsights(category, group, study).catch(() => null);
  const platforms = getPlatformActions(category, group, 3, study).catch(() => []);
  const outcomes = getBrandOutcomeMetrics(category, group, study).catch(() => null);
  const [verticals, questions, entities] = await Promise.all([
    getVerticals(category), study.questions.catch(() => []), study.entities,
  ]);
  return { verticals, questions, entities, insights, platforms, outcomes };
}

// A small per-worker cache of completed report data, never sessions, request
// objects, pending promises, raw agent plans, HTML, or mutable fix status.
const MAX_AGE = 90_000;
const MAX_ENTRIES = 12;
const MAX_CHARS = 160_000;
const completed = new Map<string, { category: string; group: AgentTier; expires: number; revision: string; json: string }>();

function keyFor(viewer: AuthSession | null, category: string, group: AgentTier) {
  if (!viewer?.userId || (viewer.role === "client" && viewer.category !== category)) return null;
  return JSON.stringify([viewer.userId, viewer.role, viewer.viewingAs, viewer.clientId, viewer.allowedAgents, category, group]);
}

function remember(key: string, category: string, group: AgentTier, summary: Summary, details: Evidence, started: number) {
  const count = summary.overview?.n_sessions;
  if (!summary.revision || !count || details.insights?.sessions !== count || details.outcomes?.sessions !== count ||
      !details.questions.length || !details.platforms.length) return;
  const json = JSON.stringify(details);
  if (json.length > MAX_CHARS) return;
  completed.delete(key);
  if (completed.size >= MAX_ENTRIES) completed.delete(completed.keys().next().value!);
  completed.set(key, { category, group, revision: summary.revision, expires: started + MAX_AGE, json });
}

export async function loadOverview(category: string, group: AgentTier, viewer: Promise<AuthSession | null>) {
  const started = Date.now();
  for (const [key, entry] of completed) if (entry.expires <= started) completed.delete(key);
  // Always validate the current viewer and study, and read the live fix cards.
  // On a cold worker, overlap the evidence queries with these initial reads.
  const summary = getOverviewPageMetrics(category, group);
  const live = Promise.all([viewer, summary, getOverviewFixes(category)]);
  const candidate = Array.from(completed.values()).some(v => v.category === category && v.group === group);
  const pending = candidate ? null : calculate(category, group, summary);
  const [[session, metrics, allFixes], cold] = await Promise.all([live, pending]);
  const key = keyFor(session, category, group);
  const entry = key && completed.get(key);
  if (!cold && entry && entry.revision === metrics.revision && entry.expires > Date.now()) {
    const { insights, platforms, outcomes, ...details } = JSON.parse(entry.json) as Evidence;
    return {
      session, metrics, allFixes, ...details,
      insights: Promise.resolve(insights),
      platforms: Promise.resolve(platforms),
      outcomes: Promise.resolve(outcomes),
    };
  }
  const details = cold ?? await calculate(category, group, summary);
  // Leave the streamed sections independent of the initial page render.
  // Store plain data only when every section has completed successfully.
  if (key) {
    void Promise.all([details.insights, details.platforms, details.outcomes])
      .then(([insights, platforms, outcomes]) => {
        remember(key, category, group, metrics, { ...details, insights, platforms, outcomes }, started);
      })
      .catch(() => { /* Optional memoization must never break a report. */ });
  }
  return { session, metrics, allFixes, ...details };
}
