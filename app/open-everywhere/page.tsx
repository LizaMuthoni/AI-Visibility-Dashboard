import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import OpenEverywherePanel from "@/components/OpenEverywherePanel";
import { getCategory } from "@/lib/queries";

export default async function OpenEverywherePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = await getCategory(category);

  return (
    <div className="p-8">
      <PageHeader
        title="Open Everywhere"
        meta="Bring Agent Squared into your own Claude, ChatGPT, or Cursor - the reverse of Open Elsewhere."
      />

      {!categoryRow ? (
        <EmptyState title="No data yet" message="Ingest sessions for this category first." />
      ) : (
        <OpenEverywherePanel category={category} brand={categoryRow.brand} />
      )}
    </div>
  );
}
