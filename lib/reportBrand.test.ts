import test from "node:test";
import assert from "node:assert/strict";
import { REPORT_TABLE, LEGACY_REPORT_TABLE, reportSender, rollbackTable, writeReportBatch } from "./reportBrand";

test("the invitation sender keeps the verified address and honours custom names",()=>{
  assert.equal(reportSender("Agent Squared <mail@example.org>"),"AgentSq <mail@example.org>");
  assert.equal(reportSender("Other <mail@example.org>"),"Other <mail@example.org>");
  assert.match(reportSender(),/^AgentSq </);
});
test("new Airtable exports and existing references use their own destinations",async()=>{
  const writes: string[] = [];
  const missing = () => Response.json({error:{type:"TABLE_NOT_FOUND"}},{status:404});
  const r = await writeReportBatch(async t=>{writes.push(t);return t===REPORT_TABLE?missing():new Response();},REPORT_TABLE,true);
  assert.deepEqual(writes,[REPORT_TABLE,LEGACY_REPORT_TABLE]);
  assert.equal(rollbackTable(r.table),LEGACY_REPORT_TABLE);
  assert.equal(rollbackTable(undefined),LEGACY_REPORT_TABLE);
  assert.equal(rollbackTable(REPORT_TABLE),REPORT_TABLE);
  assert.throws(()=>rollbackTable("Other table"));
});
test("server errors, timeouts, and late batches never duplicate an export",async()=>{
  for (const [first,status] of [[false,404],[true,403],[true,500],[true,429]] as const) {
    let calls=0;
    await writeReportBatch(async()=>{calls++;return Response.json({error:"NOT_FOUND"},{status});},REPORT_TABLE,first);
    assert.equal(calls,1);
  }
});
