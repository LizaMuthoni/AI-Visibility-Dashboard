import { cookies } from "next/headers";
import { getSession } from "./auth/session";
import { GROUP_COOKIE, pickGroup } from "./agentGroup";
import { featuresFor } from "./clientFeaturesServer";
import type { AgentTier } from "./agents";

/** The agent group the signed-in user has selected (cookie set by the sidebar switch). */
export async function currentGroup(): Promise<AgentTier> {
  const [store, session] = await Promise.all([cookies(), getSession()]);
  return pickGroup(store.get(GROUP_COOKIE)?.value, session, (await featuresFor(session)).ai_models);
}
