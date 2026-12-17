// Groups the Context Manager's stack profiles by what they share: the main
// cloud, the devices the team works on, its office suite, main language,
// company size, CRM or framework (SC-12). Answers "is the product installed for teams on AWS?
// on Windows? on Microsoft 365? in Python?" with one row each, instead of one
// row per named profile.
//
// Pools the per-profile cells already stored in the stack_profiles metric
// (lib/profileMetrics.ts), so it needs no new aggregate run.

import { considered } from "./outcomes";
import { modelKey, type ProfileCell, type StackProfileMetrics } from "./profileMetrics";
import type { CompanySize, ProfileCloud, ProfileFramework, ProfileLanguage, ProfileOs } from "./stackProfiles";

export type GroupBy = "cloud" | "devices" | "suite" | "language" | "size" | "crm" | "framework";

export interface GroupableProfile {
  id: string;
  os: ProfileOs[];
  cloud: ProfileCloud[];
  /** Tool keys (lib/stackProfiles.ts TOOL_CATALOG); needed for "suite" and "crm". */
  tools?: string[];
  language?: ProfileLanguage;
  size?: CompanySize;
  framework?: ProfileFramework;
}

export interface GroupRates {
  /** Share of sessions where the agent chose the brand as the product to install. */
  installed_pct: number;
  /** Share of sessions where the brand is named in the answer but not installed. */
  considered_pct: number;
}

export interface PooledCell extends GroupRates {
  n_sessions: number;
  /** n_sessions >= the metric's min_sessions. */
  enough: boolean;
}

export interface GroupRow {
  id: string;
  label: string;
  profile_ids: string[];
  /** By agent id, modelKey(agent, model) and "__all" for every agent pooled. */
  cells: Record<string, PooledCell>;
  /** Baseline for the same agent mix as each cell; null when a baseline it needs has too few sessions. */
  baselines: Record<string, GroupRates | null>;
}

const GROUPS: Record<GroupBy, { id: string; label: string }[]> = {
  cloud: [
    { id: "aws", label: "AWS" },
    { id: "azure", label: "Azure" },
    { id: "gcp", label: "Google Cloud" },
    { id: "multi", label: "More than one cloud" },
  ],
  devices: [
    { id: "windows", label: "Windows" },
    { id: "macos", label: "Mac" },
    { id: "linux", label: "Linux" },
    { id: "mixed", label: "Mixed devices" },
  ],
  suite: [
    { id: "microsoft-365", label: "Microsoft 365" },
    { id: "google-workspace", label: "Google Workspace" },
    { id: "other", label: "Neither suite" },
  ],
  language: [
    { id: "dotnet", label: ".NET" },
    { id: "node", label: "Node.js" },
    { id: "python", label: "Python" },
    { id: "go", label: "Go" },
    { id: "php", label: "PHP" },
    { id: "dart", label: "Dart" },
    { id: "swift", label: "Swift" },
    { id: "kotlin", label: "Kotlin" },
  ],
  size: [
    { id: "startup", label: "Startup" },
    { id: "smb", label: "Small business" },
    { id: "mid-market", label: "Mid-market" },
    { id: "enterprise", label: "Enterprise" },
  ],
  crm: [
    { id: "salesforce", label: "Salesforce" },
    { id: "hubspot", label: "HubSpot" },
    { id: "dynamics", label: "Dynamics 365" },
    { id: "none", label: "No CRM" },
  ],
  framework: [
    { id: "react-native", label: "React Native" },
    { id: "flutter", label: "Flutter" },
    { id: "ios-native", label: "Native iOS (Swift)" },
    { id: "android-native", label: "Native Android (Kotlin)" },
    { id: "unity", label: "Unity" },
    { id: "nextjs-react", label: "React / Next.js" },
    { id: "vue", label: "Vue" },
    { id: "plain-html", label: "Plain HTML and JavaScript" },
    { id: "langchain", label: "LangChain" },
    { id: "llamaindex", label: "LlamaIndex" },
    { id: "crewai", label: "CrewAI" },
    { id: "plain-llm-sdk", label: "Plain LLM SDK" },
  ],
};

/** What each comparison is called in the Compare switch and the table heading. */
export const GROUP_LABELS: Record<GroupBy, { option: string; column: string }> = {
  cloud: { option: "By cloud", column: "Cloud" },
  devices: { option: "By devices", column: "Devices" },
  suite: { option: "By office suite", column: "Office suite" },
  language: { option: "By main language", column: "Main language" },
  size: { option: "By company size", column: "Company size" },
  crm: { option: "By CRM", column: "CRM in use" },
  framework: { option: "By framework", column: "Framework" },
};

/** The group a profile belongs to: its one cloud (or OS), or multi/mixed when it uses several;
 *  its office suite, main language, company size, CRM or framework. A profile without a
 *  framework is in no framework group. */
export function groupOf(profile: GroupableProfile, by: GroupBy): string {
  if (by === "suite") {
    const tools = profile.tools ?? [];
    return tools.includes("microsoft-365") ? "microsoft-365" : tools.includes("google-workspace") ? "google-workspace" : "other";
  }
  if (by === "language") return profile.language ?? "";
  if (by === "size") return profile.size ?? "";
  if (by === "framework") return profile.framework ?? "";
  if (by === "crm") return ["salesforce", "hubspot", "dynamics"].find((t) => profile.tools?.includes(t)) ?? "none";
  const values = by === "cloud" ? profile.cloud : profile.os;
  if (values.length > 1) return by === "cloud" ? "multi" : "mixed";
  return values[0];
}

function pool(cells: ProfileCell[], minSessions: number): PooledCell {
  const n = cells.reduce((sum, c) => sum + c.n_sessions, 0);
  const weighted = (pick: (c: ProfileCell) => number) => (n > 0 ? cells.reduce((sum, c) => sum + pick(c) * c.n_sessions, 0) / n : 0);
  return {
    n_sessions: n,
    enough: n >= minSessions,
    installed_pct: weighted((c) => c.brand_first_pct),
    considered_pct: weighted((c) => considered(c.brand_seen_pct, c.brand_first_pct)),
  };
}

function baselineRates(cell: ProfileCell | undefined): GroupRates | null {
  if (!cell || !cell.enough) return null;
  return { installed_pct: cell.brand_first_pct, considered_pct: considered(cell.brand_seen_pct, cell.brand_first_pct) };
}

/** Each agent's baseline weighted by how many of the group's sessions that
 *  agent ran, so a group run mostly on Codex is compared with a mostly-Codex
 *  baseline. Null if any agent in the mix lacks a usable baseline. */
function mixedBaseline(weights: [string, number][], metrics: StackProfileMetrics): GroupRates | null {
  const total = weights.reduce((sum, [, n]) => sum + n, 0);
  if (total === 0) return null;
  let installed = 0;
  let considered = 0;
  for (const [agent, n] of weights) {
    const base = baselineRates(metrics.baseline.by_agent[agent]);
    if (!base) return null;
    installed += base.installed_pct * n;
    considered += base.considered_pct * n;
  }
  return { installed_pct: installed / total, considered_pct: considered / total };
}

export function groupProfiles(metrics: StackProfileMetrics, profiles: GroupableProfile[], by: GroupBy): GroupRow[] {
  const rowById = new Map(metrics.profiles.map((r) => [r.profile_id, r]));
  return GROUPS[by]
    .map(({ id, label }) => {
      const members = profiles.filter((p) => groupOf(p, by) === id && rowById.has(p.id));
      const rows = members.map((p) => rowById.get(p.id)!);
      const cells: Record<string, PooledCell> = {};
      const baselines: Record<string, GroupRates | null> = {};
      const weights: [string, number][] = [];
      for (const agent of metrics.agents) {
        const cell = pool(rows.map((r) => r.by_agent[agent]).filter(Boolean), metrics.min_sessions);
        cells[agent] = cell;
        baselines[agent] = baselineRates(metrics.baseline.by_agent[agent]);
        if (cell.n_sessions > 0) weights.push([agent, cell.n_sessions]);
      }
      // One agent's model: pooled over the group, against the same model's baseline.
      for (const agent of metrics.agents) {
        for (const model of metrics.models?.[agent] ?? []) {
          const key = modelKey(agent, model);
          cells[key] = pool(rows.map((r) => r.by_model?.[key]).filter((c): c is ProfileCell => Boolean(c)), metrics.min_sessions);
          baselines[key] = baselineRates(metrics.baseline.by_model?.[key]);
        }
      }
      cells.__all = pool(rows.map((r) => r.all), metrics.min_sessions);
      baselines.__all = mixedBaseline(weights, metrics);
      return { id, label, profile_ids: members.map((p) => p.id), cells, baselines };
    })
    .filter((g) => g.profile_ids.length > 0);
}
