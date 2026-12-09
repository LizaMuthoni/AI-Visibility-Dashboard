// Server-side gate for a switchable page (ADM-05): a client whose switch is
// off for it is sent to their Overview, so the page isn't reachable by URL.
import { redirect } from "next/navigation";
import { getSession } from "./auth/session";
import { featuresFor } from "./clientFeaturesServer";
import type { FeatureId } from "./clientFeatures";

export async function requireFeature(feature: FeatureId, category?: string | null, fallback = "/overview"): Promise<void> {
  const features = await featuresFor(await getSession());
  if (!features[feature]) redirect(category ? `${fallback}?category=${encodeURIComponent(category)}` : fallback);
}
