// Writes and reads the admin audit log (ADM-12). Logging is best effort and
// never blocks the change it records; secrets are dropped before writing
// (lib/adminAudit.ts's redact). The table is append-only.
import { supabase } from "./supabase";
import { redact, type AdminAction, type AdminAuditEvent, type AuditFilters } from "./adminAudit";
import type { AuthSession } from "./auth/types";

export async function logAdminChange(
  actor: Pick<AuthSession, "userId" | "email"> | null,
  change: {
    action: AdminAction;
    targetType: string;
    target: string;
    category?: string | null;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    note?: string | null;
  }
): Promise<void> {
  try {
    await supabase.from("admin_audit_events").insert({
      actor_id: actor?.userId ?? null,
      actor_email: actor?.email ?? null,
      action: change.action,
      target_type: change.targetType,
      target: change.target,
      category: change.category ?? null,
      before: redact(change.before),
      after: redact(change.after),
      note: change.note ?? null,
    });
  } catch {
    // Best effort: the change itself has already happened.
  }
}

export async function listAdminAudit(filters: AuditFilters = {}, limit = 300): Promise<AdminAuditEvent[]> {
  let query = supabase.from("admin_audit_events").select("*").order("occurred_at", { ascending: false }).limit(limit);
  if (filters.actor) query = query.eq("actor_email", filters.actor);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.type) query = filters.type.includes(".") ? query.eq("action", filters.type) : query.like("action", `${filters.type}.%`);
  const { data, error } = await query;
  if (error) throw new Error(/admin_audit_events/.test(error.message) ? "The audit log needs the latest database migration to be applied." : error.message);
  return (data ?? []) as AdminAuditEvent[];
}

/** Everyone who appears as an actor, for the filter. */
export async function listAuditActors(): Promise<string[]> {
  const { data } = await supabase.from("admin_audit_events").select("actor_email").not("actor_email", "is", null).limit(2000);
  return [...new Set((data ?? []).map((r) => r.actor_email as string))].sort();
}
