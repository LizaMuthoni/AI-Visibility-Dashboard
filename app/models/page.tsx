import AgentTierPage from "@/components/AgentTierPage";

export default function ModelsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; agent?: string; from?: string; to?: string }>;
}) {
  return <AgentTierPage tier="model" searchParams={searchParams} />;
}
