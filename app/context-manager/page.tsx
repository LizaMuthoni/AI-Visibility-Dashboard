import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import ContextManagerChat from "@/components/ContextManagerChat";
import { getCategory } from "@/lib/queries";

export default async function ContextManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = getCategory(category);

  return (
    <div className="p-8">
      <PageHeader
        title="Context Manager"
        meta="Ask questions about this category's AI-agent recommendation data — answers are grounded in the actual sessions ingested below."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <ContextManagerChat category={category} brand={categoryRow.brand} />
      )}
    </div>
  );
}
