/** Retain the verified address and custom senders. Normalise only our old display name. */
export function reportSender(configured?: string | null): string {
  const value = configured?.trim() || "AgentSq <notifications@app.agentsq.co>";
  return value.replace(/^"?Agent Squared"?\s*(?=<)/i, "AgentSq ");
}

export const REPORT_TABLE = "AgentSq Report";
// Existing bases and previously recorded rollback references still use this external identifier.
export const LEGACY_REPORT_TABLE = "Agent Squared Report";
export function rollbackTable(name: unknown) {
  if (name == null || name === LEGACY_REPORT_TABLE) return LEGACY_REPORT_TABLE;
  if (name === REPORT_TABLE) return REPORT_TABLE;
  throw new Error("Unrecognized report destination.");
}

/** Never retry a partial write or switch tables mid-export. */
export async function writeReportBatch(
  write: (table: string) => Promise<Response>,
  table: string,
  firstBatch: boolean
) {
  let response = await write(table);
  if (firstBatch && table === REPORT_TABLE && response.status === 404) {
    const body = await response.clone().json().catch(() => null) as { error?: {type?: string} | string } | null;
    const code = typeof body?.error === "string" ? body.error : body?.error?.type;
    if (code === "NOT_FOUND" || code === "TABLE_NOT_FOUND") {
      table = LEGACY_REPORT_TABLE;
      response = await write(table);
    }
  }
  return { response, table };
}
