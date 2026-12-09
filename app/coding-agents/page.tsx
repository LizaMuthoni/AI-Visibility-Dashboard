import AgentTierPage from "@/components/AgentTierPage";

export default function CodingAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; agent?: string; model?: string; from?: string; to?: string }>;
}) {
  return <AgentTierPage tier="coding-agent" searchParams={searchParams} />;
}
