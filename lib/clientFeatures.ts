/** Per-client feature switches (ADM-05): which optional parts of the app each
 *  client sees, set on the Clients page and stored with the category, so
 *  turning one on needs no redeploy. Admin, team and read-only staff always
 *  see every feature.
 *
 *  A client with nothing stored gets the defaults: AI models off (SC-13: the
 *  17 Dec decision to test on coding agents only), the Sandbox on, and
 *  Approvals and Experiments off, since Josh wants them as the admin's
 *  (JA-05). AI models stay off for everyone, staff included, unless
 *  NEXT_PUBLIC_SHOW_AI_MODELS is "1"; then an admin can switch them on per client.
 *
 *  Pure functions only - lib/clientFeaturesServer.ts loads and saves them. */

import type { AuthSession } from "./auth/types";

export const FEATURES = [
  { id: "ai_models", label: "AI models", href: "/models" },
  { id: "sandbox", label: "AgentSq Sandbox", href: "/agentsq-sandbox" },
  { id: "approvals", label: "Approvals", href: "/approvals" },
  { id: "experiments", label: "Experiments", href: "/experiments" },
] as const;

export type FeatureId = (typeof FEATURES)[number]["id"];
export type FeatureSet = Record<FeatureId, boolean>;

export const ALL_FEATURES_ON: FeatureSet = { ai_models: true, sandbox: true, approvals: true, experiments: true };

export function defaultFeatures(): FeatureSet {
  return { ai_models: false, sandbox: true, approvals: false, experiments: false };
}

/** Stored switches over the defaults; anything unknown or not a boolean is ignored.
 *  aiModelsAllowed false (NEXT_PUBLIC_SHOW_AI_MODELS "0") keeps AI models off whatever is stored. */
export function resolveFeatures(stored: unknown, aiModelsAllowed: boolean): FeatureSet {
  const out = defaultFeatures();
  if (stored && typeof stored === "object") {
    for (const f of FEATURES) {
      const v = (stored as Record<string, unknown>)[f.id];
      if (typeof v === "boolean") out[f.id] = v;
    }
  }
  if (!aiModelsAllowed) out.ai_models = false;
  return out;
}

/** What one viewer sees: everything for staff (AI models only while they are shown
 *  at all), their category's switches for a client. */
export function featuresForSession(session: Pick<AuthSession, "role"> | null, stored: unknown, aiModelsAllowed: boolean): FeatureSet {
  if (session && session.role !== "client") return { ...ALL_FEATURES_ON, ai_models: aiModelsAllowed };
  return resolveFeatures(stored, aiModelsAllowed);
}

/** The feature a page or menu item belongs to, if it's switchable. */
export function featureForHref(href: string): FeatureId | null {
  return FEATURES.find((f) => href === f.href || href.startsWith(`${f.href}?`) || href.startsWith(`${f.href}/`))?.id ?? null;
}

/** A switch update from the Clients page: only known features, only booleans. */
export function parseFeatureUpdate(input: unknown): Partial<FeatureSet> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Partial<FeatureSet> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!FEATURES.some((f) => f.id === k) || typeof v !== "boolean") return null;
    out[k as FeatureId] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}
