import assert from "node:assert/strict";
import test from "node:test";
import { deriveFixId } from "./fixId";
import { callMcpTool } from "./mcpTools";

test("list_fixes returns stable IDs that get_fix_detail accepts without a title", async (t) => {
  const category = "appsflyer";
  const rows = [
    { id: 91, rank: 1, fix_id: "fx_7e3fb3fd20", title: "Update deep links", action: "Add an example" },
    { id: 73, rank: 2, fix_id: null, title: "Update SDK guide", action: "Show the SDK setup" },
  ];
  // Exercise both MCP handlers and the legacy ID fallback without a live database.
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  process.env.SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  t.after(() => {
    for (const [key, value] of Object.entries({ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const matches = url.pathname === "/rest/v1/fixes" && url.searchParams.get("category") === "eq." + category;
    return Response.json(matches ? rows : []);
  });

  const list = await callMcpTool(category, "list_fixes", { status: "open", limit: 2 });
  assert.ok(!list.isError);
  const fixes = JSON.parse(list.content[0].text);
  assert.deepEqual(fixes.map((f: { fix_id: string }) => f.fix_id), [rows[0].fix_id, deriveFixId(category, rows[1].title)]);
  for (const fix of fixes) {
    const result = await callMcpTool(category, "get_fix_detail", { fixId: fix.fix_id });
    assert.ok(!result.isError);
    const detail = JSON.parse(result.content[0].text);
    assert.equal(detail.fix_id, fix.fix_id);
    assert.equal(detail.title, fix.title);
    assert.equal(detail.action, fix.action);
    assert.ok(Array.isArray(detail.history) && Array.isArray(detail.drafts));
  }
  const missing = await callMcpTool(category, "get_fix_detail", { fixId: "fx_0000000000" });
  assert.equal(missing.isError, true);
});
