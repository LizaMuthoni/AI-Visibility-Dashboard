import { redirect } from "next/navigation";
import { getAgentTier } from "@/lib/agents";

// Old /agents links: send each to whichever tier the agent id belongs to.
export default async function AgentsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const base = params.agent && getAgentTier(params.agent) === "model" ? "/models" : "/coding-agents";
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) qs.set(key, value);
  const query = qs.toString();
  redirect(query ? `${base}?${query}` : base);
}
