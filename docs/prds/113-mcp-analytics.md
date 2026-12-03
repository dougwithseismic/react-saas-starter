# PRD 113: MCP analytics — what agents do with your MCP server

## Goal

The user, 2026-12-02: "new prd btw". They sent PostHog's MCP Analytics announcement (out of beta
from 1 December). Its pitch: "If you have an MCP, you should know what agents are actually doing
when they call your server."

The announcement lists five things to know:
- each tool call: who's calling, how long it took, and the harness behind it;
- tool quality: error rates and latency;
- session intent: what the end user was trying to do;
- missing capabilities: what agents wish they could do;
- opinionated dashboards, plus the option to ask an agent "summarize the agent intents behind my
  top 5 tools".

Every site built on the starter ships an MCP server (PRD 32's agent tools, served over MCP and
WebMCP; PRD 105C1 adds the buyer's own tools). Today an admin can see how many calls each tool got,
how many failed, and a 30-day call log (Admin → Agents). They can't see which agents call, how
slow each tool is, what the agents were trying to do, or what they went looking for and couldn't
find.

This PRD answers all of that **inside the product, with no third party**. When the site has PostHog
set up, the same events also go to PostHog's MCP Analytics in its own format, so its dashboards and
AI work too. That matches how analytics already works here: built in first, PostHog optional
(`docs/handbook/13-analytics.md`).

## What's out there (December 2026)

- **PostHog MCP Analytics** (`@posthog/mcp` with `posthog-node`). It wraps an MCP server and
  captures:
  - `$mcp_tool_call` with tool, duration, error type and message, client name and version, harness,
    protocol version and session;
  - lists, resource reads and initialize;
  - an injected `context` argument for intent;
  - a virtual `get_more_tools` tool for missing capabilities and `send_feedback` for feedback;
  - parameters and responses, with automatic redaction.

  It's a hosted analytics product: the data lives in PostHog, and the server needs its key.
- **Generic APM** (Datadog, Sentry, OpenTelemetry) sees HTTP requests to `/mcp`. It doesn't see
  tools, harnesses or intent.
- **Framer, Webflow and Shopify** don't give site owners an MCP server with analytics at all.

**Our edge:**
- it works with nothing to sign up for;
- the numbers sit beside the rest of the admin;
- the agent that uses the tools can ask for its own summary over MCP;
- PostHog is one setting away for teams that live there.

## Locked decisions

### Capture: the call log grows, it isn't replaced

- `agent_tool_calls` stays the single record of tool calls, written in the same place as today
  (`modules/agent-tools/service.ts`). It gains these columns:
  - `client_name`, `client_version` and `harness`;
  - `protocol_version`;
  - `error_type` and a redacted `error_message` (at most 500 characters);
  - `session_key` (below);
  - `intent` and `intent_source` (part B).

  A migration adds them, nullable, so old rows stay valid.
- **The caller is read, never guessed.**
  - The client name and version come from the request's MCP metadata where the revision carries
    it. A legacy client gives them in the `initialize` handshake. The server is stateless, so it
    keeps nothing between requests: for legacy calls the name comes from the `User-Agent`.
  - **Harness** is a known name (Claude Code, Claude Desktop, Cursor, VS Code, Windsurf, ChatGPT,
    Codex, Gemini CLI, Goose, Zed and so on). It's matched from the client name first, then the
    user agent. A small table in `packages/contracts` does the matching, with tests.
  - Anything unrecognised is stored as "Other (`<client name>`)". If there's nothing to read at
    all, it's "Unknown".
  - WebMCP calls from the browser record their harness as "Browser (WebMCP)".
- **Sessions without server sessions.** The server keeps no MCP sessions, so an agent session is
  derived:
  - Calls with the same caller and harness, less than 30 minutes apart, share a `session_key`.
  - The caller is the signed-in user, or for public tools a hashed network key (the same hashing
    as analytics; never the raw IP).
  - When a client sends `Mcp-Session-Id` or a conversation id in its metadata, that's used instead.
- **The buyer's own tools are covered.** Tools defined in code (`defineApp({ tools })`, PRD 105C1)
  join the same registry and call path, so they're captured like built-in tools, with nothing to
  add per tool. A tool that runs past its time limit (504, `OUTCOME_UNKNOWN`) is logged with
  `error_type = "timeout"` and its full duration. An approved proposal counts as a call by the
  person who asked, matching the audit log.
- **Lists and misses count too.** `tools/list` and `server/discover` are counted per harness per
  day. Calls to an unknown tool, or to a tool the caller's audience can't use, are logged as
  `error_type = "unknown_tool"` or `"forbidden"` (part A). Today these are silent.
- Arguments and responses are **not stored by default**. Only the argument key names are kept, so
  "which parameters do agents use" can be answered. Full capture is an admin setting (off), which
  stores them truncated to 2 KB with tokens, passwords, emails and phone numbers redacted, and is
  never on for admin-audience tools.
- Retention follows the call log's 30-day prune. Daily rollups (calls, errors, p50 and p95 per tool
  and harness) are kept for 13 months, so trends survive the prune.

### Intent and missing capabilities (part B)

- **Intent.**
  - Every tool's input schema gains an optional `context` string (at most 300 characters). Its
    description asks the agent for a 15–25 word summary of what the person is trying to do, the
    same convention PostHog uses, so agents already know it.
  - The tool never sees `context`: it's taken off before the handler runs, so no tool changes.
  - Stored as `intent` with `intent_source = "context_parameter"`.
  - With no `context`, nothing is inferred and nothing is invented. Intent stays empty.
  - An admin setting turns the `context` argument off.
- **Missing capabilities.**
  - A built-in `request_capability` tool (public audience, rate-limited) takes "what you were
    trying to do" and "what tool or data would have helped". It answers with the closest existing
    tools, matched by name and description, so the agent may still finish.
  - The request is stored in a new `agent_capability_requests` table and grouped by similar wording.
  - Unknown-tool calls from part A join the same feed.
  - When PostHog is on, this tool is named `get_more_tools`, so PostHog's missing-capability view
    fills.
- **Feedback.** The same tool takes an optional rating and note about the server.

### Admin → Agents → Analytics

A new Analytics tab beside the call log, on desktop and at 390px. It has a range picker (24 hours,
7 days, 30 days, 90 days from rollups), kept in the URL with its filters.
- **Overview:** calls, error rate, p95 latency, active agent sessions and distinct callers, each
  against the previous period. Real numbers only: an empty state explains how to connect an agent
  (the existing setup snippet).
- **Tools:** a sortable table of each tool's calls, error rate, p50, p95, last error and top
  harness, with a sparkline. A row opens a drawer with the tool's errors grouped by type, its
  slowest calls, the harnesses and parameters used, and (part B) its top intents.
- **Clients:** calls, errors and latency by harness and client version, so "Cursor 2.3 fails on
  `create_page`" is visible.
- **Sessions:** recent agent sessions as a timeline of calls with durations and errors, and its
  intent in part B. A session opens from any call in the log.
- **Intents** (part B): intents clustered by shared wording, each with its count, top tools and
  example sessions.
- **Missing** (part B): requested capabilities and unknown tools, grouped and counted. Each can be
  marked "planned", "built" (with the tool it became) or "won't do".
- Admin-only, checked on the server. Every setting change is audited.

### Agents can ask too

- An admin-audience MCP tool, `get_mcp_usage`, returns the Analytics numbers for a range: tools,
  harnesses, errors, latency, and (part B) intents and missing capabilities. So "summarize the
  agent intents behind my top 5 tools" works from Claude, Cursor or any MCP client, with no model
  on our server.

### PostHog, when it's set up

- With `POSTHOG_PROJECT_KEY` set and "Send MCP events to PostHog" on (Settings → Analytics,
  default on when the key exists), each call is also sent to PostHog in its MCP Analytics format:
  - `$mcp_tool_call`, `$mcp_tools_list`, `$mcp_missing_capability`, `$mcp_feedback`;
  - `$mcp_tool_name`, `$mcp_duration_ms`, `$mcp_is_error`, `$mcp_error_type`, `$mcp_client_name`,
    `$mcp_client_version`, `$mcp_vendor_client`, `$mcp_protocol_version`, `$session_id`, and
    `$mcp_intent` with `$mcp_intent_source`.

  PostHog's dashboards light up without its wizard.
- Sending uses `@posthog/mcp`'s custom-server hooks (`prepareToolCall`, `captureToolCall`) if the
  builder confirms they fit the stateless JSON server. Otherwise it uses the `posthog-node` client
  the server already has, with the same event names. Either way:
  - the built-in log is written first, and PostHog failures never fail a call;
  - the same redaction applies (parameters and responses go only if full capture is on);
  - one `beforeSend` hook in `defineApp` (PRD 105) lets the buyer's code drop or scrub events.
- The distinct id is the user id for signed-in callers, or the hashed caller key, so it's never an
  email.
- Without a key, nothing leaves the server. The setting explains what turning it on sends.

## Acceptance criteria

- WHEN an agent calls a tool over MCP THEN the call log SHALL record its client, harness, protocol
  version, duration, outcome, error type and agent session, AND SHALL NOT store arguments or
  responses unless full capture is on.
- WHEN a legacy client calls without metadata THEN the harness SHALL come from the user agent, AND
  SHALL be "Unknown" when there's nothing to read.
- WHEN an agent calls an unknown tool, or one its audience can't use THEN it SHALL be logged with
  `unknown_tool` or `forbidden`.
- WHEN an admin opens Agents → Analytics on desktop or a 390px phone THEN they SHALL see calls,
  error rate, p95 and sessions for the range, with tools, clients and sessions, all in the URL,
  AND a non-admin SHALL get 403 from the server.
- WHEN calls are older than 30 days THEN they SHALL be pruned, AND the daily rollups SHALL keep
  the trend for 13 months.
- WHEN an agent fills the `context` argument THEN the tool SHALL run unchanged, AND the intent
  SHALL show on the call, its session, the tool's drawer and the Intents view (part B).
- WHEN an agent calls `request_capability` THEN the request SHALL appear in Missing, grouped with
  similar ones, AND the agent SHALL get the closest existing tools back (part B).
- WHEN an admin asks their agent for MCP usage THEN `get_mcp_usage` SHALL return the same numbers
  as the Analytics tab.
- WHEN PostHog is configured and sending is on THEN each call SHALL reach PostHog as
  `$mcp_tool_call` with PostHog's property names, AND a PostHog outage SHALL NOT fail or slow a
  call. Tests use a fake client.
- WHEN PostHog isn't configured THEN no MCP data SHALL leave the server.

## Parts

- **Part A: capture, analytics and PostHog.** After PRD 105C1 (#134) merges, since it changes how
  MCP tools are registered and served. #134 doesn't move where calls are logged, but it rewrites the
  call path in `service.ts`, so the build starts from main after it merges.
  - The log columns, migration and rollups.
  - Client and harness detection with its table and tests.
  - Derived agent sessions.
  - Unknown and forbidden calls logged.
  - Agents → Analytics: Overview, Tools, Clients, Sessions.
  - `get_mcp_usage`.
  - Sending to PostHog with `beforeSend`.
  - Handbook pages 32 and 13.
  - Its catalogue entry, feature page and clip recipe (PRD 104's definition of done).
  - The changelog.
- **Part B: intent and missing capabilities.**
  - The `context` argument and its setting.
  - `request_capability` (`get_more_tools` under PostHog) with feedback.
  - The capability-requests table.
  - The Intents and Missing views.
  - Intents in drawers, sessions and `get_mcp_usage`.
  - Its clip.

## Implementation Notes

### Part A (2026-12-02)

**PostHog: `posthog-node`, not `@posthog/mcp`.** We send with the `posthog-node` client the server
already depends on (`^5.54.1`), so there's no new dependency. The event and property names are
`@posthog/mcp` 1.10.0's own constants, so PostHog's dashboards read our events as theirs. We
didn't use the wrapper, for four reasons:

- It instruments an MCP SDK server object. Ours is a stateless JSON-RPC handler written without
  an SDK (`agent-tools/mcp.ts`), so there's nothing for the wrapper to hold.
- Its sessions live in the process. Ours are derived in Postgres from the call log, so they hold
  across replicas and restarts.
- The PRD's `beforeSend` contract has to run on our side: async, with a 50 ms limit, dropping the
  event (never sending the original) when it throws or runs late. That's simplest where we own
  the queue.
- A narrow `PostHogClient` type lets every test use a fake client, so tests never reach PostHog.

**What's sent.**

- `$mcp_tool_call`, plus `$mcp_unknown_tool` for a missing tool, as `@posthog/mcp` does, so
  misses aren't counted as tool calls.
- `$mcp_tools_list`, and `$mcp_initialize` for `initialize` and `server/discover`, as counts:
  each write of the listing counts sends an event per client and method written, with `count`
  and `day`, about no one (`mcp-server:<name>`, no person profile, no `$session_id`), so a
  caller listing in a loop, signed in or not, costs PostHog an event every few seconds, not one
  each. PostHog's dashboards sum `count`; ours read the database.
- The `$mcp_*` properties and `$session_id`, a UUIDv7 of our session key: PostHog keys sessions
  by a UUIDv7 whose time is at or before the session's first event, and the raw `c:`/`d:` key
  isn't one. Its time is the session's start (a `d:` key carries its 30-minute window's start; a
  `c:` session takes the start of the event's UTC day). A `d:` key comes from the call log
  alone (the earliest derived call in the last 30 minutes, else a hash of the caller, harness
  and window), so every server and every restart give the same id, and a session longer than a
  day takes a new one each day.
- GeoIP is off. A call's distinct id is the user id, or the hashed caller key (`n:<hmac>`). The user
  agent and `x-anthropic-client` are redacted first.
- Sent 50 at a time. A synchronous `beforeSend` is timed with `performance.now()` and dropped past
  50 ms too, though it has blocked the server while it ran; the hooks docs say so.

**The settings live in the Analytics tab, not Settings → Analytics.** There is no Settings →
Analytics page, so "Keep arguments and responses" and "Send MCP events to PostHog" sit under
the Overview.

- Each change is audited (`mcp_analytics.settings_updated`). Viewers see the switches but can't
  change them.
- The PostHog switch is on by default but does nothing without `POSTHOG_PROJECT_KEY`. Without
  the key it's disabled and says that no MCP data leaves the server.

**The `service.ts` seam.**

- `record()` now hands each call to `analytics.record` (`modules/mcp-analytics/index.ts`), which
  writes the row.
- The prune moved out of `service.ts` into the server's hourly upkeep
  (`agent-tools/prune.ts`, claimed in `job_runs`), which calls `analytics.prune`: it rolls days up
  first, then deletes in batches. No request rolls up or prunes.
- A missing tool goes through the same `finish` as every other call, so it is logged.
- An approved proposal's run is logged with the caller's `client` set to `admin`.
- Everything else (client detection, sessions, redaction, rollups, reports, routes, the tool and
  PostHog) is in new files under `modules/mcp-analytics/`.
- `mcp.ts` passes each request's client info to the handlers and reports listings through an
  optional `listed`.

**Decisions made while building.**

- **Switched-off tools:** a tool that's switched off answers as if it didn't exist, so its calls
  are logged as `unknown_tool`, not `forbidden`. `forbidden` is the audience check.
- **Approved proposals:** logged under the "Admin panel" harness, as the person the tool ran as.
  For a starter tool that's the approving admin; for the buyer's tool it's the person who asked.
  Both match the audit log.
- **The admin runner and WebMCP:** both send `X-Agent-Client` (`admin`, `webmcp`). Only the
  REST call route reads it, into the caller's `client`; `/api/mcp` never does. It only names the
  harness.
- **Legacy clients:** a legacy client's later calls name it from the user agent's first product
  (for example `Cursor/2.3.1`). The server is stateless, so it keeps nothing from `initialize`.
- **Client conversation ids:** stored as `c:` plus a hash of the id. Derived sessions are `d:`
  plus their 30-minute window and a hash of the caller, harness and window, found again through
  the call log (indexed on caller, harness and time).
- **90-day percentiles:** these come from rollup histograms (`histogram.ts`), so they're within
  about a tenth. A tool's drawer and the sessions reach back 30 days. The tab says so.
- **Demo data:** the demo seed (`scripts/demos-stage-biz.ts`) added three weeks of calls from
  four clients, with rollups, for the clip. Part A2 replaced them: the stage takes the sample
  activity through `applySampleData` in `scripts/demos-stage.ts` (below).
- **Migration:** `0093_mcp-analytics.sql`. It starts with
  `SET LOCAL lock_timeout = '5s'` (the migrator runs pending migrations in one transaction), so
  the `ALTER`s and index builds on `agent_tool_calls` fail rather than queue every tool call
  behind a long query; run it again when that's done. No earlier migration sets one: do the same
  when a migration locks a busy table.
- **Site patch:** template point 42 adds the `features/mcp-analytics` page, and refreshes `/`,
  `/features`, `/demos` and `/pricing`, which list or count the features.

**After review.**

- **Redaction is bounded:** each string is cut before any pattern runs, and every pattern is
  bounded (a megabyte takes about a millisecond). It now also takes out cards (Luhn), IP
  addresses, `pass`/`pw`/`pwd` keys, one-time codes, AWS keys, Basic auth and short URL secrets.
  The settings copy lists exactly what's removed, and what isn't.
- **Callers' text is untrusted:** a name no tool has is kept only if it looks like one, else
  `(invalid name)`; client names stop at 64 characters without control characters, redacted
  before they're cut; echoed key names follow the same rule; past a day's busiest 100 names,
  the rest are `(other)`. Listing counts hold up to 1,000 clients a server a day, at most 5 of
  them new from any one address (an IPv6 /64), and the upkeep keeps the busiest 100 of each
  finished day. So one caller can't take the day's slots; many addresses sending made-up names
  early still can, on that server, until the upkeep folds them.
  `get_mcp_usage` marks caller text as `{ callerSupplied }`.
- **Rollups hold counts, not identities:** `mcp_callers_daily` has how many callers and sessions,
  so no id outlives the 30-day log. Over 90 days callers are the average a day. Deleting an
  account nulls its caller key and captured text in the log (`forget.ts`).
- **Comparisons:** the period before is the same length, ending where the range starts, counted
  the same way; 30d and 90d compare whole days, today left out, both from daily totals.
- **Rollups re-roll the last two finished days** every run, so late calls are counted.
- **Listings** are per UTC day, so the 24h Clients table says "since <day>".
- **`listed()`** isn't waited for, and `X-Agent-Client: admin` is believed only from an admin.

### In production (2026-12-03)

- **Merged** as 4134f405 (#158). Server and web deployed at 01:29Z. Migration 0093 applied: production holds 94 migrations, and the four new tables exist.
- **Site patch, point 42**, applied by the other lead after a dry run:
  - it added `/features/mcp-analytics`;
  - it replaced `/`, `/features`, `/demos` and `/pricing`, all unedited;
  - it left `/store/product` alone, since that page has unpublished changes;
  - a second dry run was clean.

  For about 40 seconds after the apply, the HTML route answered 404 while `/api/pages` already had the page: the web's cache of known paths was catching up.
- **Read-only checks:**
  - `/features/mcp-analytics` serves the page, and its clip plays with captions.
  - `/api/admin/mcp-analytics/overview` answers 401 when signed out.
  - Admin → Agents → Analytics as the demo viewer shows 6 calls in 7 days. They are production's existing rows, logged before the migration, so the harness reads Unknown, with 0 sessions and 0 callers.
  - The error rate reads 33.3%: two calls to `write_variants`, marked "Not a tool".
  - Both settings switches are disabled for the viewer, and the PostHog switch says no key is set.
- **Clip:** `mcp-analytics`, 19.7 s, published 2026-12-03.
- **Open:**
  - The demo account sees only production's own calls, so its board is nearly empty. 113A2 adds sample agent activity for the demo account, kept out of real admins' numbers.
  - The 7-day chart drops toward zero at its right edge, because today isn't over. Draw the current day as in progress (113A2).
  - Caller emails in Sessions and in a tool's drawer, plus any arguments kept, would reach the read-only demo viewer once real admins call the server. Production has no callers yet. PRD 114A masks them when it rebases onto this.


### Part A2: sample agent activity and today so far (2026-12-03)

The two open points above, fixed. See [Agent tools](../handbook/32-agent-tools.md) ("Sample
activity", "Today so far") and [Admin panel](../handbook/22-admin-panel.md) (the demo's sample
data).

**Sample agent activity** (`apps/server/src/modules/mcp-analytics/samples.ts`).

- **One generator** for the site patch, `demo:sample-data` and the stage (`demos-stage.ts`,
  through `applySampleData`; `demos-stage-biz.ts` lost its own). Each UTC day's calls are seeded
  by the day alone, so they're the same whenever they're made, with ids
  `sample_mcp_v1_<YYYYMMDD>_<n>` (`v1` the generator's version, so a changed generator's calls
  never meet the old ones' ids): about 2,000 calls over 30 days, busier on
  weekdays, between 01:00 and 22:30 UTC so no session crosses midnight, about 5% failing (a
  timeout, bad input, a missing record, Cursor asking for a `create_page` there isn't).
- **Sample people, never real users.** Callers are Northwind's three teammates
  (`sample_user_priya`, `_marcus`, `_lena`) in Claude Code, Cursor and VS Code, sometimes signed
  out, and a visitor in ChatGPT. `user_id` is null on every row; the sessions list and the call
  log name the sample person from the caller key.
- **Whole for the read-only demo (PRD 114).** Calls are `sample_mcp_…`, sessions `c:sample_…`
  and `d:sample_…`, and the audit entries the script and the site patch write `sample_audit_mcp_…`,
  so the demo viewer reads every sample session, person, version and call in full, while a real
  admin's calls beside them read masked (initials, a masked email, `Other (M. L.)`, the version
  hidden). No mask was changed. Totals still mask what they always do: the last error's message,
  and the sample `create_page`, which no tool has, as "Unknown tool". ChatGPT stands in for the
  stage's old made-up client: every sample harness is one the table knows, so the privacy
  allow-list names no sample client.
- **Kept fresh** by the hourly upkeep: `pruneAgentTools` tops the samples up to now
  (`topUpSampleActivity`) under the `mcp-sample-activity` job row's lock after it rolls up and
  prunes, so the 7-day board never runs dry and a failed top-up can't hold up the prune. The
  prune ages them out after 30 days like any call, and the top-up deletes the rest of the day
  that has left the 30, so the samples start on a whole day. The row's time is how far they reach; inserts are `ON CONFLICT DO NOTHING`, so two
  servers, or a re-run, add each call once.
- **Rollups stay consistent** by leaving samples out (`realCalls` in `rollups.ts`); the report
  adds them from the log for days it read from rollups. A sample is counted once, and removing
  them changes no rollup. Samples are the `sample_mcp_` id prefix alone (`sampleCalls`) and
  real calls everything else, so the two split every call; deleting an account and Setup's
  "Connect an agent" read only real calls. A partial index on just the samples
  (`agent_tool_calls_sample_idx`, migration `0101_sample-calls.sql`, with a 5 s lock timeout
  as in 0093) keeps reading them, and removing them, off a scan of the call log.
- **Like for like.** Samples reach only as far as the last hourly top-up, so at 24h and 7d the
  period before counts its samples only as far back from its end (one read of the job row).
- **Counted wherever calls count**, as sample orders are: the board, `get_mcp_usage`, the
  Agents call log and its stats. Never sent to PostHog: they're inserted directly, never
  through `record`. Real admins see them as they see sample orders, with a note above every view
  saying how many of the range's calls are samples (`sampleCalls` on the usage DTO).
- **Removal.** `DELETE /api/admin/mcp-analytics/samples` (admin; a viewer gets 403), from "Remove
  sample activity" on the board, asked first. It deletes the marker and every sample call in one
  transaction, writes a `mcp-sample-activity-removed` job row (even with nothing to remove), and
  is audited as `mcp_analytics.samples_removed` with the count. `demo:sample-data --remove` does the same.
- **Delivery: the site patch.** This branch changes no template page, so it needs no template
  point of its own: `template-versions.json` is main's and `site:versions` has nothing to add.
  The samples arrive with the first site patch run after it merges, whichever point that is. It
  adds them where the template is on, or is being added, once: not while the marker is there,
  and never once the removed row says an admin took them away (the once rule is in `job_runs`,
  not the audit log, which is append-only and so can't be reset by a test). Adding is audited as `mcp_analytics.samples_added` by the Site patch;
  `--skip agent-samples` leaves them out. Install site template, `site:reset` and
  `onTemplateInstall` don't add them; a site that wants them runs the patch.
- Samples are 30 days deep, the raw log's length, so at 30d and 90d the period before has none
  and the changes read "None in the 29 days before" (or 89). Deeper samples would mean writing
  rollups for them, which removal would then have to undo.

**Today so far.** The last hour or day of a range is under way, so the Overview chart, the
tiles' sparklines and the tools' sparklines draw it as a dashed segment with a hollow marker, and
its tooltip or readout says "so far" (`partial` on `TrendChart` and `Sparkline` in
`packages/ui/src/components/chart.tsx`). The chart's x-axis now always labels the last day and
skips a regular label too close to it, which overlapped at 90d.

**The changes now compare like with like.** At 24h and 7d the range runs from the start of its
first hour or day to now, and the period before used to be the same length ending where the
range starts. At 7d on a Thursday at 10:30 that set "Friday 00:00 to Thursday 10:30" against
"Wednesday 13:30 to Friday 00:00": today's morning against last Wednesday's afternoon, and Friday
to Wednesday against Wednesday afternoon to Thursday, a different mix of weekdays. With weekday
traffic twice the weekend's, that alone moved a delta by up to about 9% depending on the day.
The period before is now the same range a whole range earlier (7 days, or 24 hours): the same
weekdays and the same hours, today so far against the same hours a week ago. 30d and 90d still
compare whole UTC days, today left out, with as many days before, from daily totals; their
weekday mix differs by at most a day, about 2%. A line under the tiles says which comparison
applies.

**Tests.**

- `apps/server/tests/unit/mcp-analytics-samples.test.ts`: the generator.
- `apps/server/tests/integration/mcp-analytics-samples.test.ts`: the site patch once, rollups,
  every range against the log, sessions by sample people, the top-up, and removal (auth, audit,
  rollups untouched, never added again).
- `apps/server/tests/integration/demo-sample-data.test.ts`: the script adds them once and
  removes them.
- `apps/server/tests/unit/mcp-analytics.test.ts`: the new comparison windows.
- `apps/web/tests/e2e/agents-analytics.spec.ts`: today drawn as so far, an admin removing the
  samples, and the viewer's note without the button.

### Part B: intent and missing capabilities (2026-12-03)

Branch `autopilot/113b-intents-and-missing`, migration `mcp-intents` (`0109_mcp-intents.sql`, numbered
at merge): `agent_tool_calls.intent` and `intent_source`, `mcp_analytics_settings.context_parameter`
(default on), the tables `agent_capability_requests` and `agent_capability_groups`, and partial
indexes on `agent_tool_calls.created_at` for calls with an intent and for calls to a name no tool
has, so Intents and Missing don't scan the whole log. No template point: no template page changes.

**Intent.**

- `describe()` in `agent-tools/registry.ts` adds the optional `context` string to every tool's
  listing while the setting is on (`contextParameter` in `packages/contracts/src/mcp-analytics.ts`:
  15 to 25 words, at most 300 characters). `takeContext` takes it off the input before `admit`
  whatever the setting, so no tool or strict schema ever sees it, and `createRegistry` refuses a
  tool whose input has a `context` of its own.
- `record` keeps it as the call's intent (`intent_source = "context_parameter"`) only while the
  setting is on, cleaned like a client's text and redacted. Nothing is inferred.
- Intents are clustered when read, with no model (`wording.ts`): filler words dropped, endings
  cut by a small stemmer, and two wordings sharing at least half their words join. The cluster's
  label is its commonest wording. The Intents view reads the newest 5,000 calls with an intent in
  the range; a tool's drawer lists its top five; a session carries its first.

**Missing.**

- `request_capability` is public and on by default (`on: true`, though it writes), takes `goal`,
  `wanted`, `rating` (1 to 5) and `feedback`, and answers with up to five of the caller's own
  listed tools closest to the request by shared words (rarer words and name words count more).
  It's listed as `get_more_tools` while PostHog is sending, and answers to both names.
- 20 requests an hour from one caller key (429 `RATE_LIMITED`). Requests are kept 90 days.
- Requests are grouped when stored, against the first request of the newest 500 groups, so a
  group never moves. Unknown-tool calls join the feed as `tool:<name>` from the call log (30 days).
- Marks (`planned`, `built` with the tool it became, `wont_do`; `open` takes it off) are in
  `agent_capability_groups`, audited as `mcp_analytics.capability_updated`. The prune drops marks
  on request groups with no request left; marks on unknown tools stay.
- PostHog gets `$mcp_intent` and `$mcp_intent_source` on tool calls, and `$mcp_missing_capability`
  and `$mcp_feedback` from the tool.

**Admin → Agents → Analytics.** Two more views, Intents and Missing (`agents-intents.tsx`), in the
URL like the rest. Missing's marks are a select per group (built asks which tool); viewers read
them but can't change them. The tool drawer lists top intents; the session list shows each
session's intent and the drawer each call's where it changes. Settings gain "Ask agents what
they're doing". At 390px the six view buttons fill the row edge to edge.

**The Sessions list is now headed by its last call.** It was headed "Started" but ordered by the
latest call, so a long session that began days ago sat at the top with an old date. The column is
now "Last call" with the last call's time, and the line above says the list is the 50 with the
latest calls.

**`get_mcp_usage`** adds the top ten intent clusters and the top ten missing groups with their
marks, ratings and notes, every caller's wording as `{ callerSupplied }`.

**Demo privacy (PRD 114).** A real agent's intent, request, note and client name read "Hidden in the
demo", counts kept. The sample activity's calls never share an intent cluster with real ones, and a
real request never joins a sample group, so the clusters and groups the demo reads whole hold only
sample text. An unknown tool's name is hidden in its key too.

**Deleting an account** nulls its calls' intents and deletes its capability requests.

**Samples.** The sample activity now says what each session is doing most of the time, and asks
for something on most days (some with a rating), from generators of their own, so the calls are
unchanged and the generator stays `v1`. Calls written before part B have no intent; the hourly
top-up fills in from there, so production's board shows intents for new days first.

**Clip.** The `mcp-analytics` recipe adds the Intents and Missing views after Sessions; it needs
re-recording and publishing after merge.

**Tests.**

- `apps/server/tests/unit/mcp-intents.test.ts`: stemming, likeness, clustering (sample and real
  apart), closest tools, the `context` argument and the request schema.
- `apps/server/tests/integration/mcp-intents.test.ts`: the new routes' auth, intent over MCP, the setting,
  `get_more_tools` under PostHog, grouping, closest tools, Missing and its marks (audit,
  404), ratings, `get_mcp_usage`, the rate limit, forgetting an account, the prune, and a real
  request kept out of a sample group.
- `apps/server/tests/unit/demo-privacy.test.ts`: Intents and Missing as the demo reads them.
- `apps/web/tests/e2e/agents-analytics.spec.ts`: drawer intents, the session's intent, the
  setting, Intents and Missing (marking one built), a viewer reading Missing without marking, and
  the view switch at 390px.

### Part B in production (2026-12-03)

Live in #190 (dfc2b67c) with the GBP switch (#191) in one deploy; the server runs 135ca290.
Migration `0109_mcp-intents` is applied (110 in all): `agent_capability_groups` and
`agent_capability_requests` exist, and so do `agent_tool_calls.intent` and `intent_source` and
`mcp_analytics_settings.context_parameter`. `/api/admin/agent-tools/analytics/intents` returns 401
signed out. No template point. Sample intents and requests arrive with the hourly top-up.

The mcp-analytics clip was re-recorded with Intents and Missing and published on 2026-12-03.

Open items: none.
