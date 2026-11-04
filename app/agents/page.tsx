import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { DateFilter } from "@/components/DateFilter";
import { RealtimeMetricsListener } from "@/components/RealtimeMetricsListener";
import Collapsible from "@/components/Collapsible";
import InlineFixCard from "@/components/InlineFixCard";
import { getAgents, getOverview } from "@/lib/metrics";
import { getSessionsList, getMetricsComputedAt, getFixes } from "@/lib/queries";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { AGENT_REGISTRY, getAgentInfo } from "@/lib/agents";
import { truncate } from "@/lib/format";
import { getSession, resolveAllowedAgents } from "@/lib/auth/session";
import RequestAgentsButton from "@/components/RequestAgentsButton";

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; agent?: string; from?: string; to?: string }>;
}) {
  const { category = "cloudinary", agent, from: fromDate, to: toDate } = await searchParams;

  const session = await getSession();
  const allowedIds = new Set(session ? resolveAllowedAgents(session) : AGENT_REGISTRY.map((a) => a.id));
  const visibleAgents = AGENT_REGISTRY.filter((a) => allowedIds.has(a.id));

  const agentCounts = await getAgents(category);
  const countByAgent = new Map(agentCounts.map((a) => [a.agent, a.count]));

  if (visibleAgents.length === 0) {
    return (
      <div className="p-8">
        <PageHeader title="Agents" meta="No agents have been granted to this account yet." />
        <EmptyState
          title="No agent access yet"
          message="Ask your admin to grant access to one or more agents for your account."
        />
      </div>
    );
  }

  const selectedId = (agent && allowedIds.has(agent) ? agent : undefined) || agentCounts.find((a) => allowedIds.has(a.agent))?.agent || visibleAgents[0].id;
  const selected = getAgentInfo(selectedId);
  const selectedCount = countByAgent.get(selectedId) ?? 0;

  // Get sessions with date filtering
  const allSessions = selectedCount > 0 ? await getSessionsList(category, undefined, fromDate, toDate) : [];
  const sessions = allSessions.filter((s) => s.agent === selectedId);

  // Get the timestamp of the last computed metrics
  const lastComputed = await getMetricsComputedAt(category);
  const overview = await getOverview(category);
  const fixes = await getFixes(category);
  const relevantFixes = pickRelevantFixes(fixes, ["agent", "model", "mcp", "coding agent", "llm"]);

  return (
    <div className="p-8">
      <PageHeader
        title="Agents"
        meta={`${agentCounts.length} of ${visibleAgents.length} available tracked agents have sessions for this category.`}
        right={<RequestAgentsButton category={category} />}
      />

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="w-full shrink-0 lg:w-72">
          <div className="divide-y divide-border rounded-lg border border-border bg-surface">
            {visibleAgents.map((a) => {
              const count = countByAgent.get(a.id) ?? 0;
              const isActive = a.id === selectedId;
              return (
                <Link
                  key={a.id}
                  href={`/agents?category=${category}&agent=${a.id}`}
                  className={`flex items-center justify-between gap-2 px-4 py-3 text-sm transition-colors ${
                    isActive ? "bg-accent-soft" : "hover:bg-bg"
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`truncate font-medium ${isActive ? "text-accent" : "text-ink"}`}>{a.label}</div>
                    <div className="truncate text-xs text-muted">{a.vendor}</div>
                  </div>
                  {count > 0 ? (
                    <span className="shrink-0 rounded-full border border-positive/30 bg-positive/15 px-2 py-0.5 text-[11px] font-medium text-positive">
                      {count}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] text-muted">
                      no data
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-4 flex flex-col gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">{selected.label}</h2>
              <p className="text-xs text-muted">
                {selected.vendor} · {sessions.length} session{sessions.length === 1 ? "" : "s"}
              </p>
            </div>
            {lastComputed && (
              <RealtimeMetricsListener category={category} />
            )}
          </div>

          <div className="mb-6">
            <DateFilter />
          </div>

          {sessions.length === 0 ? (
            <EmptyState
              title={fromDate || toDate ? "No data in this date range" : "No data yet for this agent"}
              message={fromDate || toDate ? "Try adjusting your date filter or running the agent." : "This agent isn't wired up for this category yet - it'll populate here once real (or synthetic) sessions are ingested for it."}
            />
          ) : (
            <TableContainer>
              <THead>
                <TR>
                  <TH className="w-40">Session</TH>
                  <TH className="w-28">Vertical</TH>
                  <TH>Prompt</TH>
                  <TH className="w-32">Asked At</TH>
                  <TH className="w-36">Installed first</TH>
                  <TH className="w-20 text-right">Sources</TH>
                </TR>
              </THead>
              <TBody>
                {sessions.map((s) => (
                  <TR key={s.session_id}>
                    <TD>
                      <Link
                        href={`/sessions/${s.session_id}?category=${category}`}
                        className="font-mono text-xs font-medium text-accent hover:underline"
                      >
                        {s.session_id}
                      </Link>
                    </TD>
                    <TD className="text-xs text-muted">{s.vertical}</TD>
                    <TD className="text-xs">{truncate(s.prompt, 70)}</TD>
                    <TD className="text-xs text-muted">
                      {new Date(s.asked_at).toLocaleDateString()} {new Date(s.asked_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </TD>
                    <TD className="text-xs">{s.winner ?? "-"}</TD>
                    <TD className="text-right text-xs tabular-nums">{s.n_sources}</TD>
                  </TR>
                ))}
              </TBody>
            </TableContainer>
          )}

          {relevantFixes.length > 0 && (
            <div className="mt-6">
              <Collapsible
                title="Relevant fixes"
                meta={
                  <Link
                    href={`/fixes?category=${category}`}
                    className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    View fix list
                  </Link>
                }
              >
                <div className="space-y-2">
                  {relevantFixes.map((f) => (
                    <InlineFixCard key={f.id} fix={f} brand={overview?.brand_name ?? category} category={category} />
                  ))}
                </div>
              </Collapsible>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
