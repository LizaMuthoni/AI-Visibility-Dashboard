// The outcome words used across the app: Installed, Considered, Not considered.
// An answer that installs a vendor also mentions it, so Considered (mentioned,
// but not installed) is the mentioned-at-all value minus the installed value.
// Works for shares (0-1 or 0-100) and for session counts alike.
export function considered(mentioned: number, installed: number): number {
  return Math.max(0, mentioned - installed);
}
