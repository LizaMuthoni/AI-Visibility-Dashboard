// The outcome words used across the app: Installed, Considered, Not considered.
// An answer that installs a vendor also mentions it, so Considered (mentioned,
// but not installed) is the mentioned-at-all value minus the installed value.
// Works for shares (0-1 or 0-100) and for session counts alike.
export function considered(mentioned: number, installed: number): number {
  return Math.max(0, mentioned - installed);
}

/** Visibility is sorted by first choices, with mentions breaking ties.
 * The overview reports first choices alone, so include every tied rival. */
export function leadingRival(
  rows: readonly { entity_id: string; name: string; first_pct: number }[],
  brandId: string | null
) {
  const rivals = rows.filter((row) => row.entity_id !== brandId && row.first_pct > 0);
  if (!rivals.length) return null;
  const share = rivals[0].first_pct;
  const names = rivals.filter((row) => row.first_pct === share).map((row) => row.name);
  return {
    name: new Intl.ListFormat("en").format(names),
    first_pct: share,
    tied: names.length > 1,
  };
}

export type RivalResult = { name: string; first_pct: number; tied?: boolean };

export function rivalSummary(rival: RivalResult) {
  const share = Math.round(rival.first_pct * 100) + "%";
  return rival.tied
    ? { label: rival.name + " tied at", value: share + " each" }
    : { label: rival.name + " installed most often:", value: share };
}
