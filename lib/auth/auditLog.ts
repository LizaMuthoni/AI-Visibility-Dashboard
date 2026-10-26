// Append-only sign-in/sign-out trail for the admin "Monitoring" page (see
// db/supabase-migration.sql's auth_events table). Logging failures must
// never break login/logout, so every call here is best-effort.
import { supabase } from "../supabase";
import type { AuthSession } from "./types";

export interface AuthEvent {
  id: number;
  userId: string | null;
  email: string;
  role: string;
  category: string | null;
  eventType: "login" | "logout";
  occurredAt: string;
  ip: string | null;
  userAgent: string | null;
}

export async function logAuthEvent(
  eventType: "login" | "logout",
  session: Pick<AuthSession, "userId" | "email" | "role" | "category">,
  request?: { ip?: string | null; userAgent?: string | null }
): Promise<void> {
  try {
    await supabase.from("auth_events").insert({
      user_id: session.userId,
      email: session.email,
      role: session.role,
      category: session.category,
      event_type: eventType,
      ip: request?.ip ?? null,
      user_agent: request?.userAgent ?? null,
    });
  } catch {
    // Best-effort - never let audit logging break the actual sign-in/out.
  }
}

export async function listAuthEvents(limit = 200): Promise<AuthEvent[]> {
  const { data, error } = await supabase
    .from("auth_events")
    .select("id, user_id, email, role, category, event_type, occurred_at, ip, user_agent")
    .order("occurred_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id as number,
    userId: r.user_id as string | null,
    email: r.email as string,
    role: r.role as string,
    category: r.category as string | null,
    eventType: r.event_type as "login" | "logout",
    occurredAt: r.occurred_at as string,
    ip: r.ip as string | null,
    userAgent: r.user_agent as string | null,
  }));
}
