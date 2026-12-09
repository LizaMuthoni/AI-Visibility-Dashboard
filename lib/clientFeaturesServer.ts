// Loads and saves per-client feature switches (ADM-05) from
// category_preferences.features. featuresFor() is what the layout, menu,
// pages and group switch use; it runs once per request.
import { cache } from "react";
import { supabase } from "./supabase";
import { AI_MODELS_VISIBLE } from "./agentGroup";
import { featuresForSession, resolveFeatures, type FeatureSet } from "./clientFeatures";
import type { AuthSession } from "./auth/types";

async function loadStored(category: string): Promise<unknown> {
  const { data, error } = await supabase.from("category_preferences").select("features").eq("category", category).maybeSingle();
  return error ? null : (data?.features ?? null);
}

/** A client's switches with the defaults filled in. */
export async function getClientFeatures(category: string): Promise<FeatureSet> {
  return resolveFeatures(await loadStored(category), AI_MODELS_VISIBLE);
}

/** Every category's switches, for the Clients page. */
export async function listClientFeatures(): Promise<Map<string, FeatureSet>> {
  const { data } = await supabase.from("category_preferences").select("category, features");
  return new Map((data ?? []).map((r) => [r.category as string, resolveFeatures(r.features, AI_MODELS_VISIBLE)]));
}

export async function saveClientFeatures(category: string, features: FeatureSet): Promise<void> {
  const { error } = await supabase
    .from("category_preferences")
    .upsert({ category, features, updated_at: new Date().toISOString() }, { onConflict: "category" });
  if (error) {
    throw new Error(/features/.test(error.message) ? "Feature switches need the latest database migration to be applied." : error.message);
  }
}

/** What this viewer sees: everything for staff, their own switches for a client. */
export const featuresFor = cache(async (session: AuthSession | null): Promise<FeatureSet> => {
  const stored = session?.role === "client" && session.category ? await loadStored(session.category) : null;
  return featuresForSession(session, stored, AI_MODELS_VISIBLE);
});
