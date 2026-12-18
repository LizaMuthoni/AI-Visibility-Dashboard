import { createHash } from "node:crypto";
import { pct } from "./format";
import { checkRetest, type RetestCheckInput } from "./retestSafeguards";

export type RetestRow = RetestCheckInput & {
  id: number;
  category: string;
  fix_title: string;
  result: string;
  baseline_brand_seen_pct: number | null;
  retest_brand_seen_pct: number | null;
  baseline_json?: string | null;
  retest_json?: string | null;
};
export type SalesApproval = { approvedBy: string; approvedOn: string };
export type SharingEvent = { action: string; after: unknown };
export type SalesResult = {
  id: number; category: string; brand: string; title: string; before: number; after: number;
  from: string; to: string; revision: string; blocked: string | null; approval: SalesApproval | null;
};

function measurement(raw?: string | null) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value.outcomes) || !value.outcomes.length) return null;
    const ids = value.outcomes.map((o: {session_id: string}) => o.session_id) as string[];
    return ids.every(id => typeof id === "string" && id.length > 0) ? { ids, start: value.measured_from } : null;
  } catch { return null; }
}
const fraction = (x: number | null): x is number => x !== null && Number.isFinite(x) && x >= 0 && x <= 1;
const day = (date: string) => new Date(date).toISOString().slice(0, 10);

export function approvalFor(input: unknown, after: string, now = new Date()): SalesApproval | null {
  const a = input as Partial<SalesApproval> | null;
  if (typeof a?.approvedBy !== "string" || typeof a.approvedOn !== "string") return null;
  const name = a.approvedBy.trim();
  const d = a.approvedOn;
  if (!name || name.length > 100 || /[\r\n]/.test(name) || !/^\d{4}-\d\d-\d\d$/.test(d)) return null;
  if (!Number.isFinite(Date.parse(d)) || day(d) !== d || d < day(after) || d > day(now.toISOString())) return null;
  return { approvedBy: name, approvedOn: d };
}

export function measuredResult(row: RetestRow, brand: string, latest?: SharingEvent): SalesResult | null {
  const {baseline_brand_seen_pct: before, retest_brand_seen_pct: after, baseline_computed_at: from, retest_computed_at: to} = row;
  if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) ||
      !fraction(before) || !fraction(after) || !["improved", "no_change", "regressed"].includes(row.result)) return null;
  const b = measurement(row.baseline_json), r = measurement(row.retest_json);
  const check = checkRetest({...row, baseline_session_ids:b?.ids, retest_session_ids:r?.ids, retest_measured_from:r?.start});
  const live = row.change_live_at ? Date.parse(row.change_live_at) : null;
  let blocked = check.problems[0] ?? check.warnings[0] ?? null;
  if (Date.parse(from) >= Date.parse(to) || (live !== null && !(Date.parse(from) < live && live <= Date.parse(r?.start ?? to)))) {
    blocked = "Check the measurement dates against the release.";
  }
  if ((row.baseline_json && !b) || (row.retest_json && !r)) blocked = "Retest evidence is incomplete.";
  const core = { id:row.id, category:row.category, brand, title:row.fix_title, before, after, from, to };
  const revision = createHash("sha256").update(JSON.stringify({core, result:row.result, change:row.change_live_at, baseline:row.baseline_run_id, retest:row.retest_run_id, beforeIds:b?.ids, afterIds:r?.ids})).digest("hex");
  const grant = latest?.after as {revision?:string} | undefined;
  const approval = !blocked && latest?.action === "sales.approved" && grant?.revision === revision
    ? approvalFor(grant, to) : null;
  return { ...core, revision, blocked, approval };
}

export function salesQuote(result: SalesResult) {
  if (!result.approval || result.blocked) return null;
  return `Agents named ${result.brand} in ${pct(result.before)} of builds on ${day(result.from)} and ${pct(result.after)} on ${day(result.to)}.`;
}
