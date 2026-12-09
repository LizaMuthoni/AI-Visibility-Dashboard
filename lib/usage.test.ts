import assert from "node:assert/strict";
import test from "node:test";
import { buildUsage, normalisePath } from "./usage";

const now = new Date("2026-12-09T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000).toISOString();

test("paths lose their query string and ids", () => {
  assert.equal(normalisePath("/sessions/3f9a1c2b77?x=1"), "/sessions/:id");
  assert.equal(normalisePath("/fixes"), "/fixes");
  assert.equal(normalisePath(""), "/");
});

test("usage counts client opens per client and keeps staff apart", () => {
  const usage = buildUsage(
    [
      { user_id: "u1", role: "client", category: "acme", path: "/overview", created_at: daysAgo(1) },
      { user_id: "u1", role: "client", category: "acme", path: "/overview", created_at: daysAgo(2) },
      { user_id: "u2", role: "client", category: "acme", path: "/fixes", created_at: daysAgo(20) },
      { user_id: "u3", role: "team", category: "acme", path: "/overview", created_at: daysAgo(1) },
      { user_id: "u4", role: "client", category: "other", path: "/overview", created_at: daysAgo(1) },
    ],
    [
      { slug: "acme", brand: "Acme" },
      { slug: "quiet", brand: "Quiet" },
    ],
    now
  );
  const acme = usage.rows.find((r) => r.category === "acme")!;
  assert.equal(acme.views7d, 2);
  assert.equal(acme.views30d, 3);
  assert.equal(acme.activeUsers7d, 1);
  assert.equal(acme.activeUsers30d, 2);
  assert.equal(acme.topPages[0].path, "/overview");
  assert.equal(usage.staffViews7d, 1);
  const quiet = usage.rows.find((r) => r.category === "quiet")!;
  assert.equal(quiet.views30d, 0);
  assert.equal(quiet.lastSeenAt, null);
  assert.equal(usage.rows[0].category, "acme");
});
