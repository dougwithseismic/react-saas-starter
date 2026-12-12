# PRD 174 — Customer & Organisation MCP Server (`POST /api/v1/mcp`) + Rich Customer Tool Suite

## Problem
Currently, `POST /api/mcp` only accepts browser cookies or personal `sst_` tokens, rejects `org_live_`/`org_test_` API keys, and only exposes 3 customer tools (`get_my_account`, `get_my_subscription`, `get_my_affiliate_summary`). Customers cannot safely connect Claude Code, Cursor, or their own AI agents to inspect their workspace, spend credits, check feature flags, browse catalog items, manage webhooks, or vote on the roadmap via MCP.

## Goals
1. Expose a dedicated, strictly isolated **Customer MCP Server** at `POST /api/v1/mcp` speaking Streamable HTTP JSON-RPC 2.0 (matching `2026-07-28` and `2025-11-25` MCP protocol versions).
2. Authenticate customer MCP callers via `Authorization: Bearer org_live_...` / `org_test_...` (requiring `mcp:invoke` or `read` for read-only tools) with tenant-pinned `organizationId`, IP allowlist check, per-key rate limits, and `apiCalls` usage metering.
3. Guarantee **zero admin tool leakage** by maintaining a completely separate `customerMcpTools` registry on `/api/v1/mcp` — admin tools are never registered or callable there.
4. Provide a rich suite of ~16 built-in customer/organisation MCP tools covering Workspace, Members, Billing, Credits, Feature Flags, Roadmap, Catalog (Products, Courses, Events, Bookings), and Webhooks.
5. Add a self-serve **Connect AI Agent (MCP)** card to `/organisation/api` with one-click copyable Claude Code, Cursor, and Streamable HTTP configs plus a live tool & scope catalog.

## Customer MCP Tool Suite (`apps/server/src/modules/customer-api/mcp-tools.ts`)
1. `get_workspace_overview` (`org:read`, readOnly) — org profile, plan, active seats, key scopes
2. `list_workspace_members` (`members:read`, readOnly) — members & roles in this org
3. `get_billing_status` (`billing:read`, readOnly) — subscription state, plan limits, entitlements, metered usage
4. `get_credit_balance` (`credits:read`, readOnly) — current balance, monthly allowance, period usage
5. `list_credit_ledger` (`credits:read`, readOnly) — recent credit ledger entries
6. `spend_credits` (`credits:write`, write, idempotent via `idempotencyKey`) — spend credits atomically
7. `evaluate_feature_flags` (`flags:read`, readOnly) — all flags evaluated for this org
8. `check_feature_flag` (`flags:read`, readOnly) — single flag check with reason
9. `list_roadmap_items` (`roadmap:read`, readOnly) — public roadmap items & vote counts
10. `submit_roadmap_item` (`roadmap:write`, write) — submit a new feature request attributed to this org
11. `vote_roadmap_item` (`roadmap:write`, write) — toggle/cast vote on a roadmap item
12. `list_store_products` (`catalog:read`, readOnly) — published store products & prices
13. `list_courses` (`catalog:read`, readOnly) — published courses
14. `list_upcoming_events` (`catalog:read`, readOnly) — published upcoming events
15. `list_booking_types` (`catalog:read`, readOnly) — active booking types
16. `list_webhooks` (`webhooks:read`, readOnly) — configured org webhook endpoints (secrets redacted!)
17. `create_webhook` (`webhooks:write`, write) — create SSRF-validated org webhook endpoint
18. `list_webhook_deliveries` (`webhooks:read`, readOnly) — recent delivery attempts for an endpoint

## Security Guarantees
- Separate registry: `POST /api/v1/mcp` NEVER loads `agentTools` (admin tools).
- Scope-filtered discovery: `tools/list` returns ONLY tools whose required scope is granted by the caller's `org_live_`/`org_test_` key.
- Strict tenant isolation: Every handler receives the authenticated `organizationId`; no tool accepts an `organizationId` override.
- Secret redaction: `list_webhooks` never returns signing secrets; `create_webhook` enforces the same SSRF guard (`assertSafeWebhookUrl`) as the REST API.
- DNS rebinding protection: Refuses cross-origin browser `Origin` headers (matching `/api/mcp`).
- Clean JSON-RPC errors (`-32029` rate limited, `-32600` invalid request, `isError: true` with `INSUFFICIENT_SCOPE` / `NOT_FOUND`).

## UI (`/organisation/api`)
- **MCP Agent Access** card alongside API Keys & Webhooks:
  - Endpoint URL (`https://<origin>/api/v1/mcp`) with copy button
  - Tabs for **Claude Code** (`claude mcp add --transport http ...`), **Cursor** (`mcp.json`), and **Raw HTTP**
  - Clean `DataTable` / list of available Customer MCP tools showing tool name, description, read/write badge, and required scope.

## Acceptance Criteria
- [ ] `POST /api/v1/mcp` handles `initialize`, `tools/list`, `tools/call`, and `server/discover` over Streamable HTTP JSON-RPC 2.0.
- [ ] Only keys with valid `org_live_`/`org_test_` tokens and `apiAccess` entitlement can call `/api/v1/mcp`; invalid/revoked/expired/wrong-IP keys get `401`/`403`.
- [ ] `tools/list` filters dynamically by the key's granted scopes; out-of-scope `tools/call` fails cleanly.
- [ ] Zero admin tools are discoverable or callable via `/api/v1/mcp`.
- [ ] `/organisation/api` renders the MCP Connect card cleanly (no raw `<select>` or legacy `<Table>`).
- [ ] Integration tests cover handshake, scope filtering, cross-tenant isolation, `spend_credits` idempotency, and SSRF protection on `create_webhook`.
