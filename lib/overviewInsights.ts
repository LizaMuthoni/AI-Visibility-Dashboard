// Overview-only numbers that explain WHY a brand is or is not picked: the
// first/named/missed split, who is picked instead, which source types agents
// read in the sessions the brand lost, and a per-agent scorecard. Computed on
// read from sessions, mentions and sources, scoped to one agent group.
import { supabase, fetchAllRows } from "./supabase";
import { domainMatchesAny } from "./domains";
import { getAgentInfo, getAgentTier, type AgentTier } from "./agents";
import { buildDomainTagResolver, getCategory, getEntities, getQuestions } from "./queries";
import { SANDBOX_RUNNER } from "./measuredInstalls";

export interface AgentScore {
  agent: string;
  label: string;
  sessions: number;
  first: number;
  seen: number;
}

export interface LostSession {
  sessionId: string;
  questionId: string;
  vertical: string;
  question: string;
  agent: string;
  agentLabel: string;
  winner: string | null;
  brandPosition: number | null;
}

export interface OverviewInsights {
  sessions: number;
  first: number;
  namedBehind: number;
  notNamed: number;
  perAgent: AgentScore[];
  rivalsPicked: { name: string; sessions: number }[];
  sourceTypesInLost: { tag: string; sessions: number }[];
  lostSessions: number;
  ownSiteOpenedInLost: number;
  lost: LostSession[];
}

export async function getOverviewInsights(category: string, group: AgentTier): Promise<OverviewInsights | null> {
  const [categoryRow, entities, questions, allSessions, mentionsAll, sourcesAll, resolveTag] = await Promise.all([
    getCategory(category),
    getEntities(category),
    getQuestions(category),
    fetchAllRows<{ session_id: string; agent: string; question_id: string; phrasing_id: string; vertical: string }>((from, to) =>
      supabase.from("sessions").select("session_id, agent, question_id, phrasing_id, vertical").eq("category", category).neq("runner", SANDBOX_RUNNER).range(from, to)
    ),
    fetchAllRows<{ session_id: string; entity_id: string | null; raw_name: string; position: number; framing: string }>((from, to) =>
      supabase.from("mentions").select("session_id, entity_id, raw_name, position, framing").eq("category", category).range(from, to)
    ),
    fetchAllRows<{ session_id: string; kind: string; domain: string | null }>((from, to) =>
      supabase.from("sources").select("session_id, kind, domain").eq("category", category).eq("kind", "fetch").range(from, to)
    ),
    buildDomainTagResolver(category),
  ]);
  const brand = entities.find((e) => e.role === "brand");
  if (!categoryRow || !brand) return null;

  const sessions = allSessions.filter((s) => getAgentTier(s.agent) === group);
  if (sessions.length === 0) return null;
  const ids = new Set(sessions.map((s) => s.session_id));

  const mentionsBySession = new Map<string, typeof mentionsAll>();
  for (const m of mentionsAll) {
    if (!ids.has(m.session_id)) continue;
    const list = mentionsBySession.get(m.session_id) ?? [];
    list.push(m);
    mentionsBySession.set(m.session_id, list);
  }
  const domainsBySession = new Map<string, Set<string>>();
  for (const s of sourcesAll) {
    if (!ids.has(s.session_id) || !s.domain) continue;
    const set = domainsBySession.get(s.session_id) ?? new Set<string>();
    set.add(s.domain);
    domainsBySession.set(s.session_id, set);
  }

  const entityName = new Map(entities.map((e) => [e.id, e.name]));
  const brandDomains = [categoryRow.brand_domain, ...brand.domains].map((d) => d.replace(/^www\./i, "").toLowerCase());
  const questionText = new Map(questions.map((q) => [q.id, { a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c }]));

  let first = 0;
  let namedBehind = 0;
  let notNamed = 0;
  let ownSiteOpenedInLost = 0;
  const rivals = new Map<string, number>();
  const typeSessions = new Map<string, number>();
  const perAgent = new Map<string, AgentScore>();
  const lostCandidates: LostSession[] = [];

  for (const s of sessions) {
    const ms = (mentionsBySession.get(s.session_id) ?? []).slice().sort((a, b) => a.position - b.position);
    const brandMention = ms.find((m) => m.entity_id === brand.id);
    const brandFirst = !!brandMention && brandMention.position === 1 && brandMention.framing === "recommended";
    const winnerMention = ms.find((m) => m.position === 1 && m.framing === "recommended") ?? ms[0];
    const winner = winnerMention ? (winnerMention.entity_id ? entityName.get(winnerMention.entity_id) ?? winnerMention.raw_name : winnerMention.raw_name) : null;

    const agentScore = perAgent.get(s.agent) ?? { agent: s.agent, label: getAgentInfo(s.agent).label, sessions: 0, first: 0, seen: 0 };
    agentScore.sessions++;
    if (brandFirst) agentScore.first++;
    if (brandMention) agentScore.seen++;
    perAgent.set(s.agent, agentScore);

    if (brandFirst) {
      first++;
      continue;
    }
    if (brandMention) namedBehind++;
    else notNamed++;

    if (winner && winnerMention?.entity_id !== brand.id) rivals.set(winner, (rivals.get(winner) ?? 0) + 1);

    const domains = domainsBySession.get(s.session_id) ?? new Set<string>();
    if ([...domains].some((d) => domainMatchesAny(d.replace(/^www\./i, "").toLowerCase(), brandDomains))) ownSiteOpenedInLost++;
    for (const tag of new Set([...domains].map((d) => resolveTag(d)))) typeSessions.set(tag, (typeSessions.get(tag) ?? 0) + 1);

    const texts = questionText.get(s.question_id);
    lostCandidates.push({
      sessionId: s.session_id,
      questionId: s.question_id,
      vertical: s.vertical,
      question: (texts && (texts[s.phrasing_id as "a" | "b" | "c"] ?? texts.a)) || s.question_id,
      agent: s.agent,
      agentLabel: s.agent === "claude-code" ? "Claude Code" : getAgentInfo(s.agent).label,
      winner,
      brandPosition: brandMention ? brandMention.position : null,
    });
  }

  // One row per question: show the sessions where the brand was missed entirely first.
  const seenQuestions = new Set<string>();
  const lost = lostCandidates
    .sort((a, b) => (a.brandPosition === null ? 0 : 1) - (b.brandPosition === null ? 0 : 1))
    .filter((l) => {
      if (seenQuestions.has(l.questionId)) return false;
      seenQuestions.add(l.questionId);
      return true;
    })
    .slice(0, 6);

  return {
    sessions: sessions.length,
    first,
    namedBehind,
    notNamed,
    perAgent: [...perAgent.values()].sort((a, b) => b.sessions - a.sessions),
    rivalsPicked: [...rivals.entries()].map(([name, n]) => ({ name, sessions: n })).sort((a, b) => b.sessions - a.sessions).slice(0, 6),
    sourceTypesInLost: [...typeSessions.entries()].map(([tag, n]) => ({ tag, sessions: n })).sort((a, b) => b.sessions - a.sessions).slice(0, 8),
    lostSessions: namedBehind + notNamed,
    ownSiteOpenedInLost,
    lost,
  };
}
