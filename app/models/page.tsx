import { redirect } from "next/navigation";
import AgentTierPage from "@/components/AgentTierPage";
import { getSession } from "@/lib/auth/session";
import { featuresFor } from "@/lib/clientFeaturesServer";

export default async function ModelsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; agent?: string; from?: string; to?: string }>;
}) {
  if (!(await featuresFor(await getSession())).ai_models) {
    const { category } = await searchParams;
    redirect(category ? `/coding-agents?category=${encodeURIComponent(category)}` : "/coding-agents");
  }
  return <AgentTierPage tier="model" searchParams={searchParams} />;
}
