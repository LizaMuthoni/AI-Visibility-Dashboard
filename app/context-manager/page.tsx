import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import ContextManagerHarness from "@/components/ContextManagerHarness";
import { getCategory } from "@/lib/queries";
import { getSession, resolveAllowedAgents } from "@/lib/auth/session";

export default async function ContextManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; ask?: string }>;
}) {
  const { category = "cloudinary", ask } = await searchParams;
  const [categoryRow, session] = await Promise.all([getCategory(category), getSession()]);
  const allowedAgentIds = session ? resolveAllowedAgents(session) : [];

  return (
    <div className="flex h-full min-h-0 flex-col p-8">
      <PageHeader
        compact
        title="Context Manager"
        meta="Ask questions about this category's AI-agent recommendation data - answers are grounded in the actual sessions ingested below."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <div className="min-h-0 flex-1">
          <ContextManagerHarness category={category} brand={categoryRow.brand} allowedAgentIds={allowedAgentIds} initialPrompt={ask?.slice(0, 500)} />
        </div>
      )}
    </div>
  );
}
