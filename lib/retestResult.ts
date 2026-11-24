// Retest result from two brand_seen_pct values. Snapshots store 0-1 fractions;
// the noise floor is in percentage points.
export type RetestOutcome = "improved" | "no_change" | "regressed";

export const RETEST_NOISE_FLOOR_POINTS = 1;

export function classifyRetest(baselineFraction: number, currentFraction: number): RetestOutcome {
  // Rounded so float error (0.51 - 0.5 = 0.0100000000000000009) can't cross the floor.
  const deltaPoints = Math.round((currentFraction - baselineFraction) * 100 * 1e6) / 1e6;
  if (deltaPoints > RETEST_NOISE_FLOOR_POINTS) return "improved";
  if (deltaPoints < -RETEST_NOISE_FLOOR_POINTS) return "regressed";
  return "no_change";
}
