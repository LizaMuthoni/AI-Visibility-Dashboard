import { supabase, fetchAllRows } from "./supabase";
import { listCategories } from "./metrics";
import { measuredResult, type RetestRow, type SharingEvent, type SalesResult } from "./salesResults";

const fields = "id,category,fix_title,result,baseline_brand_seen_pct,retest_brand_seen_pct,baseline_computed_at,retest_computed_at,change_live_at,baseline_run_id,retest_run_id,baseline_json,retest_json";

export async function salesResults(id?: number) {
  const [categories, retests, events] = await Promise.all([
    listCategories(),
    fetchAllRows<RetestRow>((from,to) => {
      let query = supabase.from("fix_retests").select(fields).not("retest_computed_at","is",null);
      if (id) query = query.eq("id",id);
      return query.order("id",{ascending:false}).range(from,to);
    }),
    fetchAllRows<SharingEvent & {target:string;category:string}>((from,to) => {
      let query = supabase.from("admin_audit_events").select("target,category,action,after").eq("target_type","sales_retest");
      if (id) query = query.eq("target",String(id));
      return query.order("id",{ascending:false}).range(from,to);
    }),
  ]);
  const names = new Map(categories.map(c=>[c.slug,c.brand]));
  const latest = new Map<string, SharingEvent>();
  for (const event of events) {
    const key = event.category + "/" + event.target;
    if (!latest.has(key)) latest.set(key,event);
  }
  const rows: SalesResult[] = [];
  for (const retest of retests) {
    const brand = names.get(retest.category);
    if (!brand) continue;
    const result = measuredResult(retest,brand,latest.get(retest.category + "/" + retest.id));
    if (result) rows.push(result);
  }
  return rows;
}
