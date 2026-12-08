import { supabase } from "./supabase";
import { makeFixReference } from "./fixReference";

export interface ActionActor {
  id: string | null;
  role: "admin" | "team" | "viewer" | "client" | "assistant" | "system";
  category: string | null;
  label: string | null;
}

export async function logActionAudit(input: {
  actionId?: string | null;
  category: string;
  fixTitle?: string | null;
  actionType: string;
  eventType: string;
  actor: ActionActor;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await supabase.from("action_audit_events").insert({
      action_id: input.actionId ?? null,
      category: input.category,
      fix_ref: makeFixReference(input.category, input.fixTitle),
      action_type: input.actionType,
      event_type: input.eventType,
      actor_id: input.actor.id,
      actor_role: input.actor.role,
      actor_label: input.actor.label,
      details: input.details ?? {},
    });
  } catch {
    // Audit writes are best effort and must never block the requested action.
  }
}
