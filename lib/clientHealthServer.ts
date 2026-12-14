// Loads the rows for Monitoring's Health tab (IMP-11) from Supabase and
// builds them with lib/clientHealth.ts.
import { buildHealthRows, type HealthCount, type HealthFailedAction, type HealthRefresh, type HealthRow, type HealthRun } from "./clientHealth";

export async function loadClientHealth(staleDays: number): Promise<HealthRow[]> {
  const { supabase, fetchAllRows } = await import("./supabase");
  const { listCategories } = await import("./metrics");
  const read = async <T>(label: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw new Error(`Failed to load ${label}: ${error.message}`);
    return (data ?? []) as T[];
  };

  const [categories, refreshes, runs, failedDispatches, alerts, approvals, activations] = await Promise.all([
    listCategories(),
    read<HealthRefresh>("refreshes", supabase.from("metrics_cache").select("category, computed_at")),
    fetchAllRows<HealthRun>((from, to) => supabase.from("runs").select("run_id, category, started_at, finished_at").range(from, to)),
    read<HealthFailedAction>(
      "failed refreshes",
      supabase
        .from("action_requests")
        .select("category, action_type, requested_at, execution_result, payload_snapshot, pre_checks")
        .eq("action_type", "refresh_dispatch")
        .eq("state", "failed")
    ),
    read<HealthFailedAction>(
      "refresh alerts",
      supabase
        .from("action_requests")
        .select("category, action_type, requested_at, execution_result, payload_snapshot")
        .eq("action_type", "help_email")
        .eq("payload_snapshot->>kind", "refresh_failed")
    ),
    read<HealthCount>("approvals", supabase.from("action_requests").select("category").eq("state", "requested")),
    read<HealthCount>("activation requests", supabase.from("activation_requests").select("category, status")),
  ]);

  return buildHealthRows({
    categories,
    // metrics_cache.computed_at is a timestamp without a zone, written in UTC.
    refreshes: refreshes.map((r) => ({ ...r, computed_at: /[zZ]|[+-]\d\d:?\d\d$/.test(r.computed_at) ? r.computed_at : `${r.computed_at}Z` })),
    runs,
    failedActions: [...failedDispatches, ...alerts],
    approvals,
    activations,
    now: new Date(),
    staleDays,
  });
}
