import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import AnalyticsView from "@/components/AnalyticsView";
import DataFreshness from "@/components/DataFreshness";
import { getCategory, getMetricsComputedAt } from "@/lib/queries";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = DEFAULT_CATEGORY } = await searchParams;
  const [categoryRow, computedAt] = await Promise.all([getCategory(category), getMetricsComputedAt(category)]);

  return (
    <div className="p-8">
      <PageHeader
        title="Analytics"
        meta={categoryRow ? `${categoryRow.brand} · answer engine insights` : undefined}
        right={<DataFreshness computedAt={computedAt} />}
      />
      <div className="mt-6">
        <AnalyticsView category={category} />
      </div>
    </div>
  );
}

