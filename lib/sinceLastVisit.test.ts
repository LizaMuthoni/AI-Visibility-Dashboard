import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { changesSince, describeDelta, visitWindow, type Snapshot } from "./sinceLastVisit";

const snap = (at: string, sessions: number, first: number, sites = 10): Snapshot => ({
  computed_at: at,
  n_sessions: sessions,
  brand_first_pct: first,
  brand_seen_pct: 0.8,
  n_sites_read: sites,
});

describe("visitWindow", () => {
  it("first visit has no previous time", () => {
    const w = visitWindow({ previous: null, lastSeen: null }, new Date("2026-12-11T10:00:00Z"));
    assert.equal(w.previous, null);
    assert.equal(w.lastSeen, "2026-12-11T10:00:00.000Z");
  });
  it("a reload within 30 minutes keeps the earlier previous visit", () => {
    const w = visitWindow({ previous: "2026-12-09T09:00:00.000Z", lastSeen: "2026-12-11T10:00:00.000Z" }, new Date("2026-12-11T10:10:00Z"));
    assert.equal(w.previous, "2026-12-09T09:00:00.000Z");
  });
  it("a visit after a long gap makes the last seen time the previous visit", () => {
    const w = visitWindow({ previous: null, lastSeen: "2026-12-09T09:00:00.000Z" }, new Date("2026-12-11T10:00:00Z"));
    assert.equal(w.previous, "2026-12-09T09:00:00.000Z");
  });
});

describe("changesSince", () => {
  const snaps = [snap("2026-12-01T00:00:00Z", 100, 0.5, 30), snap("2026-12-08T00:00:00Z", 140, 0.55, 45)];
  it("reports installed, sessions and sites since the visit", () => {
    const c = changesSince(snaps, "2026-12-05T00:00:00Z");
    assert.ok(c);
    assert.equal(c.installedFrom, 50);
    assert.equal(c.installedTo, 55);
    assert.equal(c.installedDelta, 5);
    assert.equal(c.sessionsAdded, 40);
    assert.equal(c.sitesAdded, 15);
  });
  it("is null when no study has run since the visit", () => {
    assert.equal(changesSince(snaps, "2026-12-09T00:00:00Z"), null);
  });
  it("is null with no baseline before the visit", () => {
    assert.equal(changesSince(snaps, "2026-11-01T00:00:00Z"), null);
  });
  it("is null on a first visit or too little history", () => {
    assert.equal(changesSince(snaps, null), null);
    assert.equal(changesSince([snaps[0]], "2026-12-05T00:00:00Z"), null);
  });
  it("is null when nothing moved", () => {
    const same = [snap("2026-12-01T00:00:00Z", 100, 0.5), snap("2026-12-08T00:00:00Z", 100, 0.5)];
    assert.equal(changesSince(same, "2026-12-05T00:00:00Z"), null);
  });
});

describe("describeDelta", () => {
  it("words the change", () => {
    assert.equal(describeDelta(3), "+3 points");
    assert.equal(describeDelta(-1), "-1 point");
    assert.equal(describeDelta(0), "no change");
  });
});
