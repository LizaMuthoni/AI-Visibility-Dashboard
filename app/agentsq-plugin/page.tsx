import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import AgentSqPluginPanel from "@/components/AgentSqPluginPanel";
import { getCategory } from "@/lib/queries";

export default async function AgentSqPluginPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; returnTo?: string; fixTitle?: string }>;
}) {
  const { category = "cloudinary", returnTo, fixTitle } = await searchParams;
  const categoryRow = await getCategory(category);

  return (
    <div className="p-8">
      <PageHeader
        title="AgentSq Plugin"
        meta="Bring Agent Squared into your own Claude, ChatGPT, or Cursor."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <AgentSqPluginPanel category={category} brand={categoryRow.brand} returnTo={returnTo} fixTitle={fixTitle} />
      )}
    </div>
  );
}
