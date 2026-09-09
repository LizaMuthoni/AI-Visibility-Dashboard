// Supabase client for syncing metrics_cache to remote database
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment"
  );
}

export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

/**
 * Syncs a metrics_cache entry to Supabase.
 * Creates or updates the row in the metrics_cache table.
 */
export async function syncMetricToSupabase(
  category: string,
  key: string,
  value: unknown
): Promise<void> {
  const { error } = await supabase.from("metrics_cache").upsert(
    {
      category,
      key,
      value_json: JSON.stringify(value),
      computed_at: new Date().toISOString(),
    },
    { onConflict: "category,key" }
  );

  if (error) {
    throw new Error(
      `Failed to sync metric ${key} for ${category}: ${error.message}`
    );
  }
}

/**
 * Syncs all metrics for a category to Supabase at once.
 */
export async function syncAllMetricsToSupabase(
  category: string,
  metrics: Record<string, unknown>
): Promise<void> {
  const rows = Object.entries(metrics).map(([key, value]) => ({
    category,
    key,
    value_json: JSON.stringify(value),
    computed_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from("metrics_cache")
    .upsert(rows, { onConflict: "category,key" });

  if (error) {
    throw new Error(
      `Failed to sync metrics for ${category}: ${error.message}`
    );
  }
}
