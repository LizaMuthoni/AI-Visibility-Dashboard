import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { considered } from "@/lib/outcomes";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import FixListClient from "@/components/FixListClient";
import FixCandidates from "@/components/FixCandidates";
import FixNotificationSettings from "@/components/FixNotificationSettings";
import { getSession } from "@/lib/auth/session";
import DataFreshness from "@/components/DataFreshness";
import { getFixes, getVerticals, getMetricsComputedAt, type FixRow, type VerticalRow } from "@/lib/queries";
import { getFixCandidates, getOverview, getVisibilityByVertical } from "@/lib/metrics";
import { currentGroup } from "@/lib/agentGroupServer";
import type { FixChartData } from "@/components/FixImpactChart";

/** Finds which vertical a fix is about by matching its own text against the
 *  category's real vertical slugs/names - no guessing at numbers, just at
 *  which already-computed vertical the fix is discussing. */
function matchVertical(fix: FixRow, verticals: VerticalRow[]): VerticalRow | null {
  const text = `${fix.title} ${fix.action} ${fix.why ?? ""} ${fix.uplift_estimate ?? ""}`.toLowerCase();
  let best: VerticalRow | null = null;
  let bestScore = 0;
  for (const v of verticals) {
    const tokens = [v.slug, v.slug.replace(/-/g, " "), v.name.toLowerCase()];
    const score = tokens.reduce((n, t) => n + (t.length > 2 && text.includes(t) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

export default async function FixesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = DEFAULT_CATEGORY } = await searchParams;
  const viewer = await getSession();
  const group = await currentGroup();
  // Generated candidates are unreviewed drafts, so clients don't see them.
  const canReview = viewer?.role === "admin" || viewer?.role === "team";
  const [fixes, verticals, overview, byVertical, computedAt, candidates] = await Promise.all([
    getFixes(category, { withEvidence: true }),
    getVerticals(category),
    getOverview(category, group),
    getVisibilityByVertical(category, group),
    getMetricsComputedAt(category),
    canReview ? getFixCandidates(category) : Promise.resolve(null),
  ]);

  const charts: Record<number, FixChartData | null> = {};
  const verticalLabels: Record<number, string | null> = {};
  for (const fix of fixes) {
    const vertical = matchVertical(fix, verticals);
    verticalLabels[fix.id] = vertical?.name ?? null;
    const vData = vertical ? byVertical.find((v) => v.vertical === vertical.slug) : undefined;
    const brandEntity = vData?.entities.find((e) => e.role === "brand");
    const topEntity = vData?.entities[0];

    if (!vertical || !vData || !brandEntity || !topEntity) {
      charts[fix.id] = null;
      continue;
    }

    if (brandEntity.entity_id === topEntity.entity_id) {
      charts[fix.id] = {
        title: `${overview?.brand_name ?? "Brand"} already leads ${vertical.name} - this fix protects it`,
        bars: [
          { label: "Installed", value: Math.round(brandEntity.first_pct * 100), highlight: true },
          { label: "Considered", value: Math.round(considered(brandEntity.seen_pct, brandEntity.first_pct) * 100) },
        ],
      };
    } else {
      charts[fix.id] = {
        title: `Current gap to close in ${vertical.name}`,
        bars: [
          { label: overview?.brand_name ?? "Brand", value: Math.round(brandEntity.first_pct * 100), highlight: true },
          { label: topEntity.name, value: Math.round(topEntity.first_pct * 100) },
        ],
      };
    }
  }

  return (
    <div className="p-8">
      <PageHeader
        title="Fix list"
        meta="A prioritized list of what to change to improve visibility, ranked by expected impact. Click a fix for the action plan, sources, a ready-to-use prompt, and the current vs. target gap."
        right={<DataFreshness computedAt={computedAt} />}
      />

      {viewer && viewer.role !== "viewer" && <FixNotificationSettings category={category} />}

      {fixes.length === 0 ? (
        <EmptyState
          title="Fix list not generated yet"
          message="Once enough sessions have been analyzed for recurring gaps, ranked fixes with concrete pages to model will show up here."
        />
      ) : (
        <FixListClient
          fixes={fixes}
          brand={overview?.brand_name ?? category}
          category={category}
          charts={charts}
          verticalLabels={verticalLabels}
          readOnly={!viewer}
          canOverrideConfidence={viewer?.role === "admin" || viewer?.role === "team"}
        />
      )}

      {canReview && <FixCandidates data={candidates} category={category} />}
    </div>
  );
}

