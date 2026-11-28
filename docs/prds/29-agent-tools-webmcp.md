# PRD 29: Agent tools over WebMCP and MCP, hosted by the backend

## Goal

The user asked us to "implement webmcp with a dynamic setup so the backend can host this". AI
agents increasingly act inside websites. WebMCP (a W3C Web Machine Learning Community Group
draft, in a Chromium origin trial) lets a page register tools that a browser agent can call
directly instead of scraping the DOM. A starter that ships agent-ready tools, defined once on
the server and exposed both in the page (WebMCP) and to remote agents (an MCP endpoint), lets
every business built on it be operable by agents from day one.

## Locked decisions

- **One registry, on the server.** Modules contribute tools in code, in a new
  `apps/server/src/modules/agent-tools`. Each tool has:
  - a name (`snake_case`), a title and a description;
  - a zod input schema, served as JSON Schema with `z.toJSONSchema`;
  - an audience: `public`, `user` or `admin`;
  - annotations (`readOnlyHint`, `destructiveHint`);
  - a handler that receives the request's session and the parsed input.
  The handler calls the module's existing service, so authorization and business rules stay
  where they already are. DTOs live in `packages/contracts/src/agent-tools.ts`.
- **Dynamic.** Admins control which tools are exposed, in a settings table: enabled, and an
  optional description override. Tools that write are disabled until an admin enables them.
  Changes take effect on the next tool listing, with no deploy.
- **Server-side authorization, always.** Each call checks:
  - the tool is enabled;
  - the caller's audience, from the Better Auth session (admin means the `role` column);
  - the input, against the schema.
  A browser agent can't reach anything the signed-in user couldn't reach through the API.
  Authentication stays with Better Auth; don't add a second token system.
- **Endpoints.**
  - `GET /api/agent/tools` lists the tools this caller may use.
  - `POST /api/agent/tools/{name}` calls one. It returns `{ ok, result }`, or `{ ok: false,
    error }` with the right status.
  - `POST /api/mcp` is a stateless MCP Streamable HTTP endpoint (JSON-RPC: `initialize`,
    `tools/list`, `tools/call`, `ping`) over the same registry, authenticated by the same
    session. Rate-limit both call paths per user and IP.
- **Every call is logged** in a table: tool, user, audience, success, duration, error code,
  time. The input is not logged, because it may hold personal data. Old rows are pruned after
  30 days.
- **In the browser.** `apps/web/src/features/agent-tools`:
  - a provider at the app root feature-detects `document.modelContext` first and
    `navigator.modelContext` (the older entry point) second;
  - it fetches the tool list with TanStack Query, keyed by the session, and registers each tool
    with `registerTool`;
  - `execute` posts to the call endpoint; an `AbortController` per tool unregisters it;
  - it re-registers when the session or the list changes.
  `registerTool` returns a promise that can reject (duplicate name, invalid schema): catch it
  and log, never crash the page. A few client-only tools run in the page itself, such as
  `navigate` (to a site page or app route) and `get_current_page`. No polyfill dependency; the
  feature is a no-op where the API is absent.
- **Starting tools** (read-only unless marked):
  - public: `list_site_pages`, `get_pricing`, `get_affiliate_terms`;
  - user: `get_my_account`, `get_my_subscription`, `get_my_affiliate_summary`;
  - admin: `get_admin_overview`, `get_experiments_dashboard`, `get_experiment_results`,
    `list_affiliate_applications`, `decide_affiliate_application` (writes, off by default),
    `set_experiment_status` (writes, off by default).
  The handbook tools (`list_handbook_pages`, `read_handbook_page`) are added when PRD 28 and
  this PRD are both merged.
- **Admin UI.** Admin → Agents (`/admin/agents`) lists each tool with its audience, a write
  badge, an enabled switch, an editable description and 30-day call counts. It also has:
  - a "Try it" runner that calls the tool as the admin;
  - the recent call log;
  - a connection panel with the MCP endpoint URL, whether this browser exposes WebMCP, and the
    tools registered in it right now.

## Acceptance criteria

- WHEN a browser with WebMCP loads any page THE SYSTEM SHALL register the tools the visitor may
  use, and SHALL re-register them when the visitor signs in, signs out or an admin changes the
  set.
- WHEN a browser has no WebMCP THE SYSTEM SHALL register nothing and log no errors.
- WHEN an agent calls a tool THE SYSTEM SHALL check audience, enablement and input on the
  server. It SHALL return the result or a typed error, and log the call without its input.
- WHEN a signed-out caller calls a `user` or `admin` tool THE SYSTEM SHALL refuse with 401; a
  non-admin calling an `admin` tool gets 403. A disabled tool is 404, and is never listed.
- WHEN a remote MCP client posts `initialize`, `tools/list` and `tools/call` to `/api/mcp` THE
  SYSTEM SHALL answer per the MCP Streamable HTTP transport, scoped to the caller's session.
- WHEN an admin disables a tool or edits its description THE SYSTEM SHALL reflect it in the next
  listing on every path.
- THE admin page SHALL show each tool's calls in the last 30 days and the most recent calls, and
  SHALL let the admin run a tool and see its result.
- Admin routes SHALL return 401 signed out and 403 for a non-admin.

## Tasks

1. Contracts: tool descriptor, call result and error, settings, log row, admin DTOs.
2. DB: `agent_tool_settings` and `agent_tool_calls`; the migration number is reserved in the
   claim.
3. Server: the registry, the starting tools, the list and call routes, the MCP endpoint, rate
   limits, the admin routes (list, update setting, call log, stats).
4. Web: the WebMCP provider and its client-only tools, and the Admin → Agents page with its nav
   item.
5. Tests:
   - unit: the JSON Schema output, audience checks and JSON-RPC framing;
   - integration: every path and its auth, enable/disable, logging without input;
   - e2e: the admin page with the API stubbed, plus a fake `document.modelContext` that checks
     the tools are registered and that executing one calls the API.

## References

- WebMCP draft and changelog: https://ucp.new/learn/webmcp-spec-changelog
- API reference: https://webmcp-checker.com/blog/navigator-modelcontext-api-reference
- Agent-readiness spec: https://specification.website/spec/agent-readiness/webmcp/
- MCP Streamable HTTP transport: the MCP specification, "Transports".

## Implementation Notes

Built on `claude/agent-tools-57bccf`, alongside PRD 27 (affiliate growth, migration 0007).

### Contracts, data and server
- `packages/contracts/src/agent-tools.ts` holds the descriptor, call result and typed error
  codes, the setting update, the log row, the admin DTOs and the limits (30 days, 1,000-character
  description override, 100 log rows a page).
- Migration `0008_agent-tools`: `agent_tool_settings` (keyed by tool name: enabled, description
  override, who changed it) and `agent_tool_calls` (tool, user, audience, `api` or `mcp`, ok,
  duration, error code, time; indexed by time and by tool and time). No input column exists.
  Its snapshot was generated against 0006, as was PRD 27's 0007; regenerate the 0008 snapshot
  after both are merged so the chain is 0006 → 0007 → 0008.
- `apps/server/src/modules/agent-tools`:
  - `registry.ts`: `defineTool`, the audience ranking, and `z.toJSONSchema` (draft 2020-12, input
    side). The registry refuses names that aren't `snake_case`, duplicates and non-object inputs.
  - `tools.ts`: the twelve starting tools (fifteen with the handbook tools added after merge), each calling the existing service (pages, billing,
    affiliates, experiments, admin). `get_my_subscription` relies on billing's own membership
    check. The handbook tools wait for PRD 28.
  - `service.ts`: list and call, the settings, the call log, stats and pruning. A call checks,
    in order: the rate limits (60 a minute per user, 120 per address, in memory), that the tool
    exists and is enabled (404, as if it didn't), the audience (401/403) and the input (400 with
    the first issue's path). Service `HTTPException`s map to typed codes; server errors become
    `TOOL_ERROR` with a fixed message so internals never reach an agent. Rows older than 30 days
    are pruned at most hourly, after a call is recorded.
  - `mcp.ts`: the Streamable HTTP endpoint without a dependency. It answers JSON only (no SSE,
    no sessions): GET and DELETE are 405, notifications and client responses 202, batches 400.
    It speaks both the stateless 2026-07-28 revision (`server/discover`, the
    `MCP-Protocol-Version`/`Mcp-Method`/`Mcp-Name` header checks against `_meta`, `resultType`,
    `ttlMs: 0` and `cacheScope` on listings, 404 for an unknown method) and the
    `initialize`-based 2025-11-25, 2025-06-18 and 2025-03-26 revisions most clients still use.
    Tool errors come back as `isError` results with the typed error in `structuredContent`; an
    unknown or disabled tool is JSON-RPC `-32602`.
  - `routes.ts`: list and call, `/api/mcp` and the admin routes (list, PATCH a setting, call log,
    stats) behind `requireAdmin`. List, call and MCP also sit behind the address rate limit
    (240 a minute). POSTs with an `Origin` other than `APP_ORIGIN` are refused, which also guards
    MCP against DNS rebinding. The session is looked up only when a cookie is sent.
- Mounted in `apps/server/src/routes/index.ts` next to the other modules (`app.ts` now only creates the handbook first and passes it in).

### Web
- `features/agent-tools/model-context.ts` finds `document.modelContext`, then
  `navigator.modelContext`; `registerTool` never throws, and unregisters on abort through the
  draft's signal, a returned handle or the older `unregisterTool(name)`.
- `registrar.ts` diffs the wanted tools against what's registered, so only changed tools are
  re-registered, and a replacement waits for the old registration to settle (an older build's
  `unregisterTool(name)` could otherwise remove the new one).
- `provider.tsx` (`<AgentTools />` in the root route) fetches the list keyed by the user, every
  60 seconds and on focus, and registers each tool with `execute` posting to the call endpoint.
  WebMCP's annotations have no `destructiveHint`, so a tool that writes is marked
  `consequentialHint`. The client-only `navigate` (same-origin paths only) and
  `get_current_page` take precedence on a name clash. With no WebMCP nothing is fetched.
- Admin → Agents: metrics with daily sparklines, the connection panel, the tools table with
  enable switches, the recent calls, and an inspector with the description override and a
  "Run as you" runner seeded from the input schema.

### Tests
- Unit: JSON Schema output, registry refusals, audiences, the window counter and JSON-RPC framing
  for both protocol revisions.
- Integration: every path and its auth, enable/disable and description overrides on REST and
  MCP, logging without input, the call log and stats, rate limits per user and address, pruning,
  and server errors hidden from agents.
- E2E: the admin page with the API stubbed, and a fake `document.modelContext` checking the tools
  register, re-register when an admin enables one, and that executing one calls the API.

### After merge (lead session, 2026-11-28)
- Rebased onto PRD 27; `0008_agent-tools` was regenerated after `0007_affiliates-growth` (the
  SQL is unchanged).
- Added the admin, read-only handbook tools `list_handbook_pages`, `read_handbook_page` and
  `search_handbook`. They answer `TOOL_ERROR` (503) on a server without the handbook. The
  generated handbook reference lists every tool, and `docs/handbook/32-agent-tools.md`
  explains the feature.
- Checked against the dev server: signed out, three public tools, and admin tools refuse with
  401. Signed in as an admin, 13 tools, with the two writers hidden until enabled. The handbook
  tools answer over REST and MCP.
