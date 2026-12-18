import assert from "node:assert/strict";
import test from "node:test";
import { approvalFor, measuredResult, salesQuote, type RetestRow } from "./salesResults";

const base: RetestRow = {
  id:1, category:"example", fix_title:"Improve setup guide", result:"improved", baseline_brand_seen_pct:0,
  retest_brand_seen_pct:0.786, baseline_computed_at:"2024-01-01T00:00Z", retest_computed_at:"2024-02-01T00:00Z",
  baseline_run_id:"before", retest_run_id:"after", change_live_at:"2024-01-10T00:00Z",
};
const one = measuredResult(base,"Example")!;
const grant = {action:"sales.approved", after:{approvedBy:"Example client",approvedOn:"2024-02-02",revision:one.revision}};

test("the exact client-approved measurement exports a short dated quote",()=>{
  assert.equal(salesQuote(one),null);
  assert.equal(salesQuote(measuredResult(base,"Example",grant)!), "Agents named Example in 0% of builds on 2024-01-01 and 79% on 2024-02-01.");
});
test("revocation, client changes and updated results invalidate consent",()=>{
  assert.equal(measuredResult(base,"Example",{...grant,action:"sales.revoked"})?.approval,null);
  for(const update of [{category:"other"},{id:2},{retest_brand_seen_pct:0.9},{fix_title:"New fix"}])
    assert.equal(salesQuote(measuredResult({...base,...update},"Example",grant)!),null);
});
test("missing, future or pre-measurement consent is rejected",()=>{
  for(const change of [{approvedBy:" "},{approvedOn:"2034-02-30"},{approvedOn:"2099-01-01"},{approvedOn:"2024-01-01"}])
    assert.equal(approvalFor({...grant.after,...change},one.to,new Date("2025-01-01")),null);
});
test("pending and incomplete measurements are excluded and reused or early data stays private",()=>{
  assert.equal(measuredResult({...base,result:"pending"},"Example"),null);
  assert.equal(measuredResult({...base,retest_brand_seen_pct:null},"Example"),null);
  const snapshot = JSON.stringify({outcomes:[{session_id:"same"}]});
  for(const update of [{retest_run_id:"before"},{retest_computed_at:"2024-01-10T02:00Z"},
    {retest_json:snapshot,baseline_json:snapshot},{retest_json:"invalid"},{baseline_brand_seen_pct:-1}]) {
    const x = measuredResult({...base,...update},"Example");
    assert.ok(!x || x.blocked);
  }
});
