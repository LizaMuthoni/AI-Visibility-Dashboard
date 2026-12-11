// Observed evidence, originating study and confidence for fixes, derived from
// the sessions each fix is linked to (fixes.linked_session_ids_json). Computed
// on read rather than stored, so it can't go stale when a new study arrives.
// Observed facts stay apart from the fix's `why` (explanation) and
// `uplift_estimate` (expected benefit), which are authored text.
import { supabase, fetchAllRows } from "./supabase";
import { getBrandEntityId } from "./queries";

export interface FixEvidence {
  sessions: number;
  questions: number;
  agents: string[];
  /** Linked sessions where the brand was recommended first / named but not first / not named. */
  brand_first: number;
  brand_named_not_first: number;
  brand_absent: number;
  /** Who was recommended first when the brand wasn't. */
  top_winners: { name: string; count: number }[];
  /** Pages the fix cites, and in how many linked sessions an agent actually read each. */
  sources: { url: string; sessions_read: number }[];
  study: {
    run_ids: string[];
    runs: { run_id: string; started_at: string | null; runner: string | null }[];
    first_session_at: string | null;
    last_session_at: string | null;
  };
}

export interface FixConfidence {
  score: number;
  calculated: number;
  source: "calculated" | "manual";
  basis: string[];
  override_note: string | null;
}

export interface FixEvidenceResult {
  evidence: FixEvidence;
  confidence: FixConfidence;
}

interface FixInput {
  title: string;
  model_urls: { url: string }[];
  linked_session_ids: string[];
}

const CHUNK = 100;

async function inChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await load(ids.slice(i, i + CHUNK))));
  return out;
}

function normUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase().replace(/\/$/, "");
  }
}

export async function computeFixEvidence(category: string, fixes: FixInput[]): Promise<Record<string, FixEvidenceResult>> {
  const allIds = [...new Set(fixes.flatMap((f) => f.linked_session_ids))];

  type SessionRow = { session_id: string; agent: string; question_id: string; asked_at: string | null; run_id?: string | null };
  type MentionRow = { session_id: string; entity_id: string | null; raw_name: string; position: number; framing: string | null };
  type SourceRow = { session_id: string; url: string };

  let sessions: SessionRow[] = [];
  let mentions: MentionRow[] = [];
  let sources: SourceRow[] = [];
  let brandId: string | null = null;
  const runInfo = new Map<string, { run_id: string; started_at: string | null; runner: string | null }>();

  if (allIds.length > 0) {
    brandId = await getBrandEntityId(category);
    try {
      sessions = await inChunks(allIds, async (chunk) => {
        const { data, error } = await supabase
          .from("sessions")
          .select("session_id, agent, question_id, asked_at, run_id")
          .eq("category", category)
          .in("session_id", chunk);
        if (error) throw error;
        return (data ?? []) as SessionRow[];
      });
    } catch {
      // run_id isn't migrated yet - evidence still works, without the study link.
      sessions = await inChunks(allIds, async (chunk) => {
        const { data } = await supabase
          .from("sessions")
          .select("session_id, agent, question_id, asked_at")
          .eq("category", category)
          .in("session_id", chunk);
        return (data ?? []) as SessionRow[];
      });
    }
    mentions = await inChunks(allIds, async (chunk) => {
      const { data } = await supabase
        .from("mentions")
        .select("session_id, entity_id, raw_name, position, framing")
        .eq("category", category)
        .in("session_id", chunk);
      return (data ?? []) as MentionRow[];
    });
    sources = await inChunks(allIds, async (chunk) => {
      const { data } = await supabase
        .from("sources")
        .select("session_id, url")
        .eq("category", category)
        .eq("kind", "fetch")
        .in("session_id", chunk);
      return (data ?? []) as SourceRow[];
    });

    const runIds = [...new Set(sessions.map((s) => s.run_id).filter((r): r is string => !!r))];
    if (runIds.length > 0) {
      try {
        const { data } = await supabase.from("runs").select("run_id, started_at, runner").in("run_id", runIds);
        for (const r of data ?? []) runInfo.set(r.run_id as string, r as { run_id: string; started_at: string | null; runner: string | null });
      } catch {
        // runs table not migrated yet.
      }
    }
  }

  const overrides = new Map<string, { score: number; note: string | null }>();
  try {
    const { data } = await supabase
      .from("fix_status")
      .select("fix_title, confidence_override, confidence_override_note")
      .eq("category", category)
      .not("confidence_override", "is", null);
    for (const r of data ?? []) {
      overrides.set(r.fix_title as string, { score: r.confidence_override as number, note: (r.confidence_override_note as string) ?? null });
    }
  } catch {
    // confidence_override columns not migrated yet.
  }

  const sessionById = new Map(sessions.map((s) => [s.session_id, s]));
  const mentionsBySession = new Map<string, MentionRow[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }
  const sourceUrlsBySession = new Map<string, Set<string>>();
  for (const s of sources) {
    if (!sourceUrlsBySession.has(s.session_id)) sourceUrlsBySession.set(s.session_id, new Set());
    sourceUrlsBySession.get(s.session_id)!.add(normUrl(s.url));
  }

  const out: Record<string, FixEvidenceResult> = {};
  for (const fix of fixes) {
    const linked = fix.linked_session_ids.map((id) => sessionById.get(id)).filter((s): s is SessionRow => !!s);
    const agents = [...new Set(linked.map((s) => s.agent))].sort();
    const questions = new Set(linked.map((s) => s.question_id));

    let brandFirst = 0;
    let brandNamed = 0;
    let brandAbsent = 0;
    const winners = new Map<string, number>();
    for (const s of linked) {
      const ms = mentionsBySession.get(s.session_id) ?? [];
      const brandMention = brandId ? ms.find((m) => m.entity_id === brandId) : undefined;
      if (brandMention && brandMention.position === 1 && brandMention.framing === "recommended") brandFirst++;
      else {
        if (brandMention) brandNamed++;
        else brandAbsent++;
        const winner = ms.find((m) => m.position === 1);
        if (winner && winner.entity_id !== brandId) winners.set(winner.raw_name, (winners.get(winner.raw_name) ?? 0) + 1);
      }
    }

    const sourceEvidence = fix.model_urls.map((u) => {
      const key = normUrl(u.url);
      const sessionsRead = linked.filter((s) => sourceUrlsBySession.get(s.session_id)?.has(key)).length;
      return { url: u.url, sessions_read: sessionsRead };
    });

    const runIds = [...new Set(linked.map((s) => s.run_id).filter((r): r is string => !!r))];
    const askedAt = linked.map((s) => s.asked_at).filter((a): a is string => !!a).sort();

    const evidence: FixEvidence = {
      sessions: linked.length,
      questions: questions.size,
      agents,
      brand_first: brandFirst,
      brand_named_not_first: brandNamed,
      brand_absent: brandAbsent,
      top_winners: [...winners.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count })),
      sources: sourceEvidence,
      study: {
        run_ids: runIds,
        runs: runIds.map((id) => runInfo.get(id) ?? { run_id: id, started_at: null, runner: null }),
        first_session_at: askedAt[0] ?? null,
        last_session_at: askedAt[askedAt.length - 1] ?? null,
      },
    };

    const urlsRead = sourceEvidence.filter((s) => s.sessions_read > 0).length;
    const parts = [
      { label: `${evidence.sessions} linked session${evidence.sessions === 1 ? "" : "s"} (full marks at 12)`, points: Math.min(1, evidence.sessions / 12) * 40 },
      { label: `${agents.length} agent${agents.length === 1 ? "" : "s"} (full marks at 3)`, points: Math.min(1, agents.length / 3) * 20 },
      { label: `${evidence.questions} developer prompt${evidence.questions === 1 ? "" : "s"} (full marks at 4)`, points: Math.min(1, evidence.questions / 4) * 15 },
      {
        label: `${urlsRead} of ${fix.model_urls.length} cited page${fix.model_urls.length === 1 ? "" : "s"} actually read in those sessions`,
        points: fix.model_urls.length > 0 ? (urlsRead / fix.model_urls.length) * 25 : 0,
      },
    ];
    const calculated = Math.round(parts.reduce((sum, p) => sum + p.points, 0));
    const override = overrides.get(fix.title);
    out[fix.title] = {
      evidence,
      confidence: {
        score: override ? override.score : calculated,
        calculated,
        source: override ? "manual" : "calculated",
        basis: parts.map((p) => `${p.label}: ${Math.round(p.points)} pts`),
        override_note: override?.note ?? null,
      },
    };
  }
  return out;
}
