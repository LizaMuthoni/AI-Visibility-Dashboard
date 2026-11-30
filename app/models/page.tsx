import { redirect } from "next/navigation";
import AgentTierPage from "@/components/AgentTierPage";
import { AI_MODELS_VISIBLE } from "@/lib/agentGroup";

export default async function ModelsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; agent?: string; from?: string; to?: string }>;
}) {
  if (!AI_MODELS_VISIBLE) {
    const { category } = await searchParams;
    redirect(category ? `/coding-agents?category=${encodeURIComponent(category)}` : "/coding-agents");
  }
  return <AgentTierPage tier="model" searchParams={searchParams} />;
}
