# T-29 audit: fix IDs, connectors and tracking

**Date:** 18 Nov 2026. **Code:** `staging` at e22cb74. **Status:** read-only audit, no code changed.

The workflow-link tasks connect a fix to its handoffs, drafts, implementation and retest. They are mostly Liza's: T-01 (stable fix ID), T-02 (separate fix states), T-03 (route records and duplicate protection), T-12 (plugin entry), T-13 (workflow metrics), P-05 (own-LLM export) and P-06 (activation requests). This audit records what the code does today, so those tasks start from facts. File references are `path:line` on the commit above.

## Summary

1. **A fix has no stable identity.**
   - `fixes.id` is regenerated on every ingest and sync.
   - Everything else keys on the free-text title: `(category, fix_title)`, or `category:lowercase(title)` in the action tables.
   - Editing a fix title silently cuts it off from its status, history, drafts, retests, activation tickets, issue link and action history. The fix reappears as "open".
2. **Connectors only write; nothing reads back.**
   - GitHub, email, Slack, Sheets and Airtable all send something out. None of them report what happened next: no issue state, no replies, no delivery status.
   - GitHub issues can be duplicated for the same fix.
   - Several routes are UI-only: own LLM, the sandbox, Claude/Codex and "run locally".
   - WordPress and a "company knowledge export" don't exist yet.
3. **Tracking is partial and mostly overwritten.**
   - Only status changes keep a history.
   - Route, change state, owner, issue URL, activation status and timestamps such as `implemented_at` are overwritten in place, usually with no actor.
   - Nothing records a fix being seen or opened, or an own-LLM handoff, so the "share of initiated fixes" metric (T-13) has no denominator.

**Recommended order:** stable fix ID first (T-01), because every other link depends on it. Then one fix event log, which T-02, T-03 and T-13 can all build on. Then connector read-back, starting with GitHub.

## 1. Fix identity

### How fixes are stored
- `data/fixes/<slug>.json` has `rank, title, surface_tag, action, why, model_urls, uplift_estimate`, with no ID field. All 9 files currently have unique titles with no stray whitespace.
- Ingest deletes and re-inserts a category's fixes (`scripts/ingest.ts:296-329`), and so does the Supabase sync (`lib/supabase.ts:331`, `:361-378`). Both issue new numeric IDs every time.
- Neither table has a unique constraint on `(category, title)`.

### What references a fix, and by what key
| Table | Key |
|---|---|
| `fix_status` (status, notes, route, change state, owner, `issue_url`) | `(category, fix_title)` primary key |
| `fix_status_history` | `(category, fix_title)` |
| `fix_drafts` | `(category, fix_title, version)` |
| `fix_retests` | `(category, fix_title)` |
| `fix_revisions` | `(category, fix_title)` |
| `activation_requests` | `(category, fix_title)` |
| `action_requests`, `action_audit_events` | `fix_ref` = `category:` + trimmed lowercase title (`lib/fixReference.ts:1-4`) |

The volatile `fixes.id` is used only for UI state (`components/FixListClient.tsx:37`, `:90`). Rank is never used as a key.

Lookups use the exact title throughout:
- `getFixes` joins status by title (`lib/queries.ts:783`).
- About 12 `/api/fixes/*` routes take the title from the request.
- The retest lookups do too (`lib/supabase.ts:1498-1504`, `scripts/retest-runner.ts:118-123`).
- So do the `?fix=` deep link (`FixListClient.tsx:46-61`) and the case study's hard-coded title (`app/case-study/cloudinary-video/page.tsx:14`).
- MCP matches titles case-insensitively for reads (`lib/mcpTools.ts:357`, `:390`), but writes status with the caller's exact text (`:420`).

### What breaks today
1. **Editing a title** orphans all of the fix's status, history, drafts, retests, activation tickets, issue URL and action history. It reappears as "open". `fix_revisions` records the old title as retired, with no link to the new one (`lib/supabase.ts:304-318`).
2. **Editing a title while a retest is pending** leaves the retest pending forever: the runner finds no fix and skips it. A new retest falls back to measuring the whole category.
3. **Deep links** (`?fix=`, plugin `returnTo`) and the case study stop working after a title edit.
4. **A change in letter case only** splits history. `fix_ref` lowercases but `fix_status` doesn't. And MCP `update_fix_status` called with different casing creates a duplicate status row that the dashboard never shows.
5. **Status can be set for a fix that doesn't exist.** `/api/fixes/status` and MCP `update_fix_status` don't check, so a typo creates a phantom row.
6. **Two fixes with the same title** in a category would share status and linkage. Nothing prevents it.
7. **Titles over 300 characters** are truncated by request-help (`app/api/fixes/request-help/route.ts:24`), so its activation ticket and `fix_ref` no longer match the fix.
8. **Revision history is incomplete.** Changes to `uplift_estimate`, `surface_tag` or `rank` aren't recorded in `fix_revisions` (`lib/supabase.ts:312`).

### What a stable ID (T-01) has to cover
- **Where the ID lives:** in `data/fixes/*.json`, assigned once, so it survives title edits and re-ingest. Ingest and sync then upsert by that ID instead of deleting and re-inserting.
- **Migration:** backfill the ID into the seven `fix_*` and activation tables and the two action tables, resolving the case difference between `fix_ref` and `fix_title`.
- **Lookups:** move every lookup to the ID: the API routes, `getFixes`, the retest code, deep links and the case study. MCP can keep a title-to-ID resolver for assistants.
- **Uniqueness:** add a unique `(category, fix_id)` constraint, and decide how renamed, retired and re-added fixes relate to their history.
- **Action de-duplication:** the action idempotency key hashes `fix_ref` (`lib/actionService.ts:146`). Changing the key must not let in-flight requests run twice.

## 2. Connectors and execution routes

| Route | Status | Writes | Reads back | Linked to the fix | Approval pipeline | Repeat clicks |
|---|---|---|---|---|---|---|
| GitHub issue | Works | Creates an issue in one global repo; rollback closes it | Nothing: no state, comments or webhook | `fix_status.issue_url` | Yes, no approval by default | Can duplicate (see below) |
| Activation email (Resend) | Works | Emails the team; creates or merges an activation ticket | Tickets only; no message ID or delivery status | Ticket by title; route set to `activation` | Yes | A new email every click; ticket de-duplicated |
| Agent draft | Works | New `fix_drafts` version; approve/apply with a typed reference | n/a | Yes, by title | No (internal) | New version and LLM cost every click |
| Own LLM (OpenRouter key) | Partial | Stores the key; drafts use it | n/a | Recorded as `agent`, never `own_llm`, from the dashboard | No | n/a |
| MCP / AgentSq plugin | Works (inbound) | 9 tools: reads, drafts, status updates, outbound requests (always need approval) | n/a | Status by caller's exact title | Outbound only | n/a |
| VS Code | Token only | Issues a token for context-manager calls | n/a | Not fix-linked | No | n/a |
| Slack | Partial | `chat.postMessage` (visibility alerts only) | Nothing | No fix-level use | Yes | n/a |
| Google Sheets | Works (report level) | New spreadsheet of the whole report | Nothing | Not fix-linked | Approval required | A new sheet every time |
| Airtable | Works (report level) | Records in a report table | Nothing | Not fix-linked | Approval required | Records duplicated every time |
| Claude / Codex | Badge only | Shows "connected" when the platform key is set | n/a | n/a | n/a | n/a |
| Run locally / Sandbox | Clipboard only | Copies a prompt or opens an external LLM | n/a | Nothing recorded | No | n/a |
| WordPress | Doesn't exist | | | | | |
| Company knowledge export | Doesn't exist | (closest: CSV/PDF report and MCP reads) | | | | |

### Main connector issues
1. **Duplicate GitHub issues.** The de-duplication key hashes the whole payload (`lib/actionService.ts:146`). A different approved draft body, or the admin GitHub route with its own title and labels (`app/api/admin/github-issues/route.ts:70-75`), therefore creates a second issue for the same fix. An exact repeat fails with a 500 instead of returning the existing issue.
2. **No read-back anywhere.**
   - A GitHub issue closing doesn't mark the fix implemented.
   - Slack replies, email delivery and Sheets/Airtable edits never come back.
3. **GitHub isn't a tracked route.** `ExecutionRoute` is only `agent | own_llm | activation` (`lib/supabase.ts:1115`). Pushing an issue doesn't record the route or where the draft went (`applied_reference`).
4. **The own-LLM route is mislabelled.** The dashboard always records `agent`. MCP `draft_fix_content` also records `agent` and requires the platform key even when the client has its own.
5. **Secrets can be stored in plain text.** Integration secrets are encrypted only if `INTEGRATION_ENCRYPTION_KEY` is set (`lib/secretCrypto.ts:21-22`); otherwise they're stored as is. The MCP token is also accepted in the URL query string (`app/api/mcp/route.ts:26`), where it can end up in logs. **Check production has the encryption key set.**
6. **Slack has no channel picker.** The channel ID must be typed in, although the UI says "Reconnect to choose your channel" (`components/ConnectToolsPanel.tsx:292-295`). Nothing sends a specific fix to Slack.
7. **"Pending approval" shows as an error.** The help-email, request-agents and admin-issue routes return a 500 for it, which matters as soon as a policy requires approval for them.
8. **Credentials are global.** GitHub uses one PAT (`GH_DISPATCH_TOKEN`) for one repo, and email goes to one team address. Neither is per client.

## 3. Tracking at each workflow step

| Step | Recorded? | Where | Timestamp | Actor | History |
|---|---|---|---|---|---|
| Fix seen / opened | No | n/a | | | |
| Route chosen | Partly, as a side effect | `fix_status.execution_route` | No | No | Overwritten |
| Handoff: GitHub | Yes | `action_requests` + `action_audit_events`; `fix_status.issue_url` | Yes (request); no (URL) | Yes (request) | Request log yes; URL overwritten |
| Handoff: activation | Yes | `action_requests`, `activation_requests` | Yes | Requester email; admin updates have no actor | Ticket overwritten |
| Handoff: own LLM / sandbox | No | Clipboard only (`mcp_usage_log` has no fix or user) | | | |
| Draft returned | Yes | `fix_drafts` (per version); `fix_status.change_state`, `draft_returned_at` | Yes | Yes (draft); no (state) | Drafts kept; state overwritten |
| Draft approved | Yes | `fix_drafts.approved_at`, `approved_by` | Yes | Yes | Per version, not in the audit log |
| Change implemented | Yes | `fix_drafts.applied_at`/`applied_reference`; `fix_status.implemented_at` | Yes | No | Overwritten on every re-set |
| Retest started | Yes | `fix_retests` row | Yes | No | Per retest |
| Retest outcome | Yes | `fix_retests.result`, `comparison_json` | Yes (measurement time) | No | Per retest |
| Done / ignored | Yes | `fix_status` + `fix_status_history` | Yes | Email/label only, no user ID or role | Yes (append-only) |

### Tracking issues
1. **There's no single event stream.** `action_audit_events` covers only outbound actions and one MCP mutation. It misses drafts, approvals, change state, route, owner, retests and activation updates.
2. **Timestamps get overwritten.** Setting "implemented" again replaces `implemented_at`, and setting the state back to "none" leaves the old timestamps in place.
3. **Actors are missing or weak.** Change state, route, owner, activation status and retests record no actor. Status history stores an email label, not a user ID or role.
4. **Nothing records a fix being seen or opened, or a handoff by copy-and-paste,** so funnel metrics have no starting point. There's no product analytics in the app at all.
5. **`fix_status` has no created or first-touch time.**

### Metrics possible today vs. missing (for T-13)
**Possible today:**
- current counts by status, route and change state;
- the retest outcome mix;
- time between status changes (from `fix_status_history`);
- draft → approval → applied times;
- implemented → retest → result times;
- GitHub/email request latency and success;
- activation time to resolve;
- `stalledInProgress` (already in `/api/fixes/summary`).

**Missing:**
- the "initiated" denominator;
- own-LLM handoffs;
- route-choice timing;
- per-step actors;
- reliable implemented times, because they're overwritten;
- anything that depends on a stable fix ID.

## 4. Recommendations

| # | Recommendation | Board task | Size |
|---|---|---|---|
| 1 | Stable fix ID in `data/fixes/*.json`; upsert instead of delete-and-reinsert; backfill and move all lookups (section 1) | T-01 | Large |
| 2 | One append-only `fix_events` table (fix ID, event type, actor ID and role, timestamp, details) written by every step in section 3, including views and copy-to-clipboard handoffs | T-02, T-13 | Medium |
| 3 | Add `github` (and later `wordpress`) to `ExecutionRoute`; record the route and `applied_reference` when an issue is pushed | T-03 | Small |
| 4 | De-duplicate handoffs per fix and route: return the existing GitHub issue instead of creating a second one or failing; throttle repeat help emails | T-03 | Small |
| 5 | Read back GitHub issue state (webhook or polling) and offer "implemented" when the issue closes | T-03 | Medium |
| 6 | Record the own-LLM route correctly from the dashboard and MCP, and let MCP drafts use the client's own key | P-05 | Small |
| 7 | Keep the first `implemented_at` and `draft_returned_at` (or log each change as an event) | T-02 | Small |
| 8 | Reject status updates for fixes that don't exist; add a unique fix constraint per category | T-01 | Small |
| 9 | Make sure `INTEGRATION_ENCRYPTION_KEY` is set in production; stop accepting the MCP token in the query string once clients use the header | Security | Small |
| 10 | Return "pending approval" as a normal response, not a 500, on the help-email, request-agents and admin-issue routes | T-03 | Small |

Items 3, 4, 6, 7, 8 and 10 are small. They're independent of the stable ID and could be done before T-01. Items 2 and 5 work best after T-01, so they can use the new ID from the start.
