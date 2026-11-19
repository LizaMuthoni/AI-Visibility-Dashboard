import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import AgentSqPluginPanel from "@/components/AgentSqPluginPanel";
import { getCategory } from "@/lib/queries";

export default async function AgentSqPluginPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; returnTo?: string; fixTitle?: string; fixId?: string }>;
}) {
  const { category = "cloudinary", returnTo: rawReturnTo, fixTitle } = await searchParams;
  // Same-origin paths only, so the "back" link can't point off-site.
  const returnTo = rawReturnTo && /^\/(?![/\\])/.test(rawReturnTo) ? rawReturnTo : undefined;
  const categoryRow = await getCategory(category);

  return (
    <div className="p-8">
      <PageHeader
        title="Agent Squared Plugin"
        meta="Bring Agent Squared into your own ChatGPT or Claude."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <AgentSqPluginPanel category={category} brand={categoryRow.brand} returnTo={returnTo} fixTitle={fixTitle} />
      )}
    </div>
  );
}
