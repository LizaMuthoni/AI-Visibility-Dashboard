# Outbound Actions, Approvals, and Rollback

## Defaults

Action requests are scoped to one category and use the current fix reference `(category, normalized fix title)` through `lib/fixReference.ts`; stable fix IDs can replace that helper later. The default policy requires a client user from that category to approve every customer-controlled action. Requesters cannot approve their own requests. Assistant-token requests always require human approval, including requests to internal systems.

Clients may opt in to delegated approvers. An admin must first enable a role in the category policy (`approver_roles`); the client then explicitly delegates to that role. Admin/team access alone does not grant approval authority. Admins can update the action types requiring approval, eligible roles, and self-approval policy; a policy update only changes the fields it includes.

An admin may also enable delegation on the client's behalf (`delegated_roles`), but only with a `reference` (ticket, email thread or agreement). The reference, the admin and the time are stored on the policy (`delegation`), a `delegation_enabled_by_admin` audit event is written, and every client login for the category is emailed. A later client change to delegation replaces the admin record.

Rejecting a request never changes an external system, so admins and team may always reject, and any client of the category may reject (including the requester withdrawing a request). Approval rules are unchanged.

Action requests retain the payload snapshot, requester, checks, decision and note, result, external references, idempotency key, rollback capability, and timestamps. The append-only `action_audit_events` table records request, checks, decision, execution, failure, and rollback events. Audit writes are best effort and do not block an action. Failed multi-step actions that created external resources retain those IDs and can be cleaned up through the rollback control.

## Action Inventory

| Action | Target | Default approval | Rollback |
| --- | --- | --- | --- |
| GitHub issue from a fix (client and admin routes) | AgentSq-owned GitHub repository | No; internal system. MCP requests still require approval. | Automatic: close the created issue. |
| Google Sheets report export, including Context Manager intent | Customer Google account | Yes | Automatic: delete the created spreadsheet via Drive API. |
| Airtable report export, including Context Manager intent | Customer Airtable base | Yes | Automatic: delete only the record IDs created by that request. |
| Slack visibility alert | Customer-selected Slack channel | Yes; system alerts wait in the approval queue | Manual: an authorized Slack user deletes the recorded message. |
| Help/rescue and request-more-agents emails | AgentSq team inbox; activation ticket is internal | No; logged | None for the email. Activation tickets retain their normal internal workflow. |
| Refresh workflow dispatch | AgentSq GitHub Actions | No; logged | None; a dispatched workflow cannot be recalled. |
| MCP `update_fix_status` | AgentSq fix tracking | Outside approval flow per T-02; audited, and labelled `by assistant` in the fix status history | Not applicable. |
| Draft generation | AgentSq draft response; no publishing | No action request | Not applicable. |

A failed pre-execution check blocks execution. Warnings are preserved and shown to the approver. Checks run before approval is offered and again immediately before execution. Idempotency blocks a matching request while an identical one is pending approval, approved or executing, so a duplicate never reaches the approval queue. For one-off actions (GitHub issue, Slack message, email) a succeeded request also blocks a repeat; report exports are repeatable, so a succeeded export does not block the next one. Rejected/failed requests remain in history and may be deliberately retried. A blocked export answers HTTP 422 with the failed checks.

## Credential Setup

Set `INTEGRATION_ENCRYPTION_KEY` as a Cloudflare secret and in local/server environments. Generate a high-entropy value, for example with `openssl rand -base64 32`, and keep the same key across deployments. AES-GCM uses Web Crypto and a versioned ciphertext prefix. When the key is configured, reads lazily encrypt legacy plaintext integration rows; new OAuth/API-key writes are encrypted. For the agreed staged rollout, legacy plaintext remains readable and new writes remain plaintext until the key is configured. Do not rotate this key without a planned re-encryption procedure. While the key is unset, the server logs a one-time warning (no values) on the first plaintext write.

Apply `db/supabase-migration.sql` before deploying the new application code. It creates approval/audit/token tables, adds Slack config metadata, hashes existing MCP/VS Code tokens into `issued_tokens`, and clears their old plaintext values. The hash migration is rerunnable. Newly issued tokens are hash-only, shown once, expire after one year, and can be individually revoked. The browser receives token metadata only, never hashes or provider secrets.

### Least-Privilege Provider Credentials

- **AgentSq GitHub token:** use a fine-grained token restricted to the AgentSq-owned repository configured by `GH_REPO`. Grant `Contents: write` for `repository_dispatch` and `Issues: write` for issue creation/closing. Do not use a classic PAT with broad `repo` scope. Keep the token in `GH_DISPATCH_TOKEN`; never pass it in action payloads. `GH_REPO` is required: there is no default repository, and issue payloads cannot name one.
- **Google Sheets:** the OAuth connection uses Sheets access plus `drive.file`, which is required to create and later delete the spreadsheet created by AgentSq.
- **Airtable:** use a Personal Access Token restricted to the intended base with `data.records:write`. The identity/scope preflight is best effort because Airtable may deny its identity endpoint for a records-only token; actual target authorization is checked by the write response.
- **Slack:** OAuth requests only `chat:write`. A connection without a saved channel shows a "reconnect to choose your channel" prompt, and alerts are blocked until a channel is saved. The customer saves a channel ID in Connect Tools. The token must be able to post to that channel; without `channels:read`, preflight reports that channel membership cannot be verified without posting.
- **Resend:** `RESEND_API_KEY` is used only for internal AgentSq team notifications and is checked before sending.

## Executor Registration

Executors live in `lib/actionExecutors.ts`. Every executor must declare its target system, whether it is customer-controlled, rollback capability (`automatic`, `manual`, or `none`), a payload-size limit, a target-specific payload validator, credential/scope preflight, a pre-change snapshot function, execution, and rollback behavior. The registry rejects an executor without a validator, snapshot function, and rollback declaration.

For create operations, record a create-operation snapshot before execution and persist all returned external IDs in `external_reference`; automatic rollback must act only on those IDs. For updates/publishing (including future P-04 or WordPress work), capture the exact prior values before execution and restore that snapshot during rollback. Manual rollback must return instructions and require a separate user confirmation before the request is marked `rolled_back`. Never add a future publisher that cannot declare and test its rollback capability.

Focused pure-logic and encryption tests run with `npm run test:actions`.

### MCP connector token in the URL

The legacy MCP connector still supports a token in the URL query for clients that cannot send an Authorization header. URLs can be retained in browser history or infrastructure access logs; prefer the bearer-header setup when the MCP client supports it, and revoke/rotate a token if its URL may have been exposed.
