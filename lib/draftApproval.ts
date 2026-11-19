// Who may approve a fix draft for publishing. The customer decides (see the
// approval_mode preference): by default only their own users can; they can
// also let the AgentSq team approve on their behalf. Demo categories have no
// customer login, so the team can approve there.
import { supabase, getCategoryPreferences, type ApprovalMode } from "./supabase";
import type { AuthSession } from "./auth/types";

export interface DraftApprovalPolicy {
  canApprove: boolean;
  mode: ApprovalMode;
  /** Why not, when canApprove is false. */
  reason: string | null;
}

export async function getDraftApprovalPolicy(session: AuthSession, category: string): Promise<DraftApprovalPolicy> {
  const prefs = await getCategoryPreferences(category).catch(() => null);
  const mode: ApprovalMode = prefs?.approval_mode ?? "customer";
  if (session.role === "client") return { canApprove: true, mode, reason: null };

  if (mode === "agentsq_team") return { canApprove: true, mode, reason: null };
  const { data } = await supabase.from("categories").select("is_demo").eq("slug", category).maybeSingle();
  if (data?.is_demo === true) return { canApprove: true, mode, reason: null };
  return {
    canApprove: false,
    mode,
    reason: "This customer reviews their own drafts. Only their users can approve, unless they allow the Agent Squared team to.",
  };
}
