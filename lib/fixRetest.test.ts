import assert from "node:assert/strict";
import test from "node:test";
import { compareMeasurements, pickMeasurementSessions, samplingMargin, type RetestMeasurement, type SessionOutcome } from "./fixRetest";

const LIVE = "2026-11-10T12:00:00Z";

function session(id: string, question: string, runId: string | null, askedAt: string) {
  return { session_id: id, question_id: question, vertical: "v", repeat_index: 1, run_id: runId, asked_at: askedAt };
}

function outcomes(question: string, seen: boolean[], repeat = 1, prefix = question): SessionOutcome[] {
  return seen.map((s, i) => ({
    session_id: `${prefix}-r${repeat}-${i}`,
    question_id: question,
    vertical: "v",
    repeat_index: repeat,
    asked_at: "2026-11-09T00:00:00Z",
    seen: s,
    first: s,
  }));
}

function measurement(rows: SessionOutcome[], overrides: Partial<RetestMeasurement> = {}): RetestMeasurement {
  return {
    run_id: "run-a",
    is_legacy: false,
    config: { model: "m" },
    measured_from: "2026-11-09T00:00:00Z",
    measured_to: "2026-11-09T00:00:00Z",
    control: null,
    outcomes: rows,
    ...overrides,
  };
}

test("measurements split on when the change went live and use the latest run on each side", () => {
  const sessions = [
    session("old", "q1", "run-1", "2026-11-01T00:00:00Z"),
    session("before", "q1", "run-2", "2026-11-09T00:00:00Z"),
    session("other-question", "q9", "run-2", "2026-11-09T00:00:00Z"),
    session("after", "q1", "run-3", "2026-11-11T00:00:00Z"),
    session("no-run", "q1", null, "2026-11-11T00:00:00Z"),
  ];
  const before = pickMeasurementSessions(sessions, ["q1"], LIVE, "before");
  assert.equal(before?.run_id, "run-2");
  assert.deepEqual(before?.sessions.map((s) => s.session_id), ["before"]);
  const after = pickMeasurementSessions(sessions, ["q1"], LIVE, "after");
  assert.equal(after?.run_id, "run-3");
  assert.equal(pickMeasurementSessions(sessions, ["q2"], LIVE, "before"), null);
  // No linked questions means the whole category is the scope.
  assert.equal(pickMeasurementSessions(sessions, [], LIVE, "before")?.sessions.length, 2);
});

test("a legacy run spanning the go-live date contributes sessions to both sides", () => {
  const sessions = [
    session("l1", "q1", "legacy-x", "2026-11-01T00:00:00Z"),
    session("l2", "q1", "legacy-x", "2026-11-12T00:00:00Z"),
  ];
  assert.deepEqual(pickMeasurementSessions(sessions, ["q1"], LIVE, "before")?.sessions.map((s) => s.session_id), ["l1"]);
  assert.deepEqual(pickMeasurementSessions(sessions, ["q1"], LIVE, "after")?.sessions.map((s) => s.session_id), ["l2"]);
});

test("a clear rise across enough sessions is reported as improved", () => {
  const before = measurement(outcomes("q1", [false, false, false, false, false, false, false, false, true, false]));
  const after = measurement(outcomes("q1", [true, true, true, true, true, true, false, true, true, true], 1, "a"));
  const result = compareMeasurements(before, after);
  assert.equal(result.result, "improved");
  assert.ok(Math.abs(result.brand_seen_delta - 0.8) < 1e-9);
  assert.deepEqual(result.conditions_changed, []);
  assert.match(result.reason, /from 10\.0% to 90\.0%/);
});

test("one session flipping out of three is not a material change", () => {
  const before = measurement(outcomes("q1", [false, false, true]));
  const after = measurement(outcomes("q1", [false, true, true], 1, "a"));
  const result = compareMeasurements(before, after);
  assert.equal(result.result, "no_change");
  assert.ok(result.threshold >= 1 / 3);
});

test("a small rise over a few dozen sessions stays within the sampling margin", () => {
  // 20 of 27 seen before, 16 of 20 after: +5.9 points, well within chance.
  const before = measurement(outcomes("q1", Array(27).fill(false).map((_, i) => i < 20)));
  const after = measurement(outcomes("q1", Array(20).fill(false).map((_, i) => i < 16), 1, "a"));
  const result = compareMeasurements(before, after);
  assert.equal(result.result, "no_change");
  assert.ok(result.threshold > 0.2);
});

test("the sampling margin shrinks as the sample grows and never drops below one session", () => {
  assert.ok(samplingMargin(50, 100, 60, 100) < samplingMargin(5, 10, 6, 10));
  assert.equal(samplingMargin(0, 4, 0, 4), 0.25);
});

test("a wide repeat spread raises the bar for calling a change", () => {
  const rows = (prefix: string, repeats: boolean[][]) => repeats.flatMap((seen, i) => outcomes("q1", seen, i + 1, prefix));
  // Before: repeats at 0% and 60%; after: 50% and 70%. The 30-point spread
  // swallows the 30-point rise.
  const before = measurement(rows("b", [[false, false, false, false, false, false, false, false, false, false], [true, true, true, true, true, true, false, false, false, false]]));
  const after = measurement(rows("a", [[true, true, true, true, true, false, false, false, false, false], [true, true, true, true, true, true, true, false, false, false]]));
  const result = compareMeasurements(before, after);
  assert.ok(Math.abs(result.brand_seen_delta - 0.3) < 1e-9);
  assert.equal(result.result, "no_change");
});

test("movement on the control questions is taken out of the fix's effect", () => {
  const control = { set_name: "control", question_ids: ["c1"], brand_seen_mean: 0.2 };
  const before = measurement(outcomes("q1", Array(10).fill(false).map((_, i) => i < 2)), { control });
  const after = measurement(outcomes("q1", Array(10).fill(false).map((_, i) => i < 6), 1, "a"), {
    control: { ...control, brand_seen_mean: 0.6 },
  });
  const result = compareMeasurements(before, after);
  assert.ok(Math.abs(result.brand_seen_delta - 0.4) < 1e-9);
  assert.ok(Math.abs((result.control_delta ?? 0) - 0.4) < 1e-9);
  assert.equal(result.result, "no_change");
  assert.match(result.reason, /control questions moved/);
});

test("changed settings, legacy data and dropped questions are reported as changed conditions", () => {
  const before = measurement([...outcomes("q1", [true, false]), ...outcomes("q2", [true])], { is_legacy: true });
  const after = measurement(outcomes("q1", [true, true], 1, "a"), { config: { model: "other" } });
  const result = compareMeasurements(before, after);
  assert.deepEqual(result.question_ids, ["q1"]);
  assert.deepEqual(result.baseline_only_question_ids, ["q2"]);
  assert.ok(result.conditions_changed.some((c) => c.includes("legacy")));
  assert.ok(result.conditions_changed.some((c) => c.includes("weren't retested")));
  // Settings differences are only meaningful between two recorded runs.
  assert.deepEqual(result.config_differences, []);

  const recorded = compareMeasurements(measurement(outcomes("q1", [true])), measurement(outcomes("q1", [true], 1, "a"), { config: { model: "other" } }));
  assert.deepEqual(recorded.config_differences, [{ key: "model", baseline: "m", compared: "other" }]);
  assert.ok(recorded.conditions_changed.some((c) => c.includes("model")));
});

test("a drop beyond the noise is reported as regressed", () => {
  const before = measurement(outcomes("q1", Array(10).fill(true)));
  const after = measurement(outcomes("q1", Array(10).fill(false).map((_, i) => i < 3), 1, "a"));
  assert.equal(compareMeasurements(before, after).result, "regressed");
});

test("comparing with no questions in common fails instead of inventing a result", () => {
  assert.throws(() => compareMeasurements(measurement(outcomes("q1", [true])), measurement(outcomes("q2", [true]))), /nothing to compare/);
});
