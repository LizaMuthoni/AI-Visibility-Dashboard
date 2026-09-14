import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import ContextManagerHarness from "@/components/ContextManagerHarness";
import { getCategory } from "@/lib/queries";
import { getSources, listCategories } from "@/lib/metrics";

export default async function ContextManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = getCategory(category);
  const projects = listCategories();
  const documents = getSources(category).map((s) => ({ domain: s.domain, tag: s.tag }));

  return (
    <div className="p-8">
      <PageHeader
        title="Context Manager"
        meta="Ask questions about this category's AI-agent recommendation data - answers are grounded in the actual sessions ingested below."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <ContextManagerHarness category={category} brand={categoryRow.brand} projects={projects} documents={documents} />
      )}
    </div>
  );
}
