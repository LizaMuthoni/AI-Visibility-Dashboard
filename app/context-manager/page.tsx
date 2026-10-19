import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import ContextManagerHarness from "@/components/ContextManagerHarness";
import { getCategory } from "@/lib/queries";

export default async function ContextManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = await getCategory(category);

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
          <ContextManagerHarness category={category} brand={categoryRow.brand} />
        </div>
      )}
    </div>
  );
}
