# PRD 186 — Admin → Analytics → AI Agents UI, Site Settings AI Policy Controls, MCP Tool & Docs

**Status:** Shipped & verified live (2026-12-13, PR #410, commit `920124113`)  
**Wave:** AI Agent & Crawler Analytics (PRDs 185–186)  
**Depends on:** PRD 185  
**Migration:** None  
**Owner:** Autopilot lead  

## Problem

With PRD 185 capturing and aggregating server-side AI agent traffic, operators need a clear, actionable interface in Admin → Analytics, one-click control over how their `robots.txt` welcomes or restricts AI crawlers, MCP access so their own coding/marketing agents can query AI visibility, and up-to-date documentation.

## Solution

1. **Admin → Analytics → AI Agents View (`/admin/analytics?view=ai`)**
   - Add `"ai"` (`AI agents`) to `analyticsSearch` (`apps/web/src/features/analytics/search.ts`), `apps/web/src/features/analytics/queries.ts`, and `apps/web/src/features/admin/analytics.tsx`.
   - URL-driven state for `days`, `aiIntent`, `aiProvider`, `aiBot`, and `aiPath` so every filtered view is shareable and survives reload.
   - New component `apps/web/src/features/admin/ai-agents-report.tsx`:
     - Labelled `SampleDataBadge` banner when viewing via the shared demo account.
     - **4 KPI Tiles** (`Tile` + `Sparkline`):
       1. `AI visits` (total hits + live-fetch share + daily sparkline).
       2. `Live user fetches` (real-time assistant lookups + daily sparkline).
       3. `Pages read` (unique pages + `/llms.txt` & `/llms-full.txt` hit callout + error warning if any 4xx/5xx hits occurred).
       4. `AI → Human referrals` (human visits from ChatGPT, Perplexity, Claude, Gemini, etc. + sign-ups attributed to them).
     - **Multi-series TrendChart** (`--chart-1..3`): Daily AI visits broken down by **Live user fetch**, **AI search**, and **Training**.
     - **Filter Toolbar**: Intent selector (`All intents`, `Live user fetch`, `AI search`, `Training`), Provider selector, active filter reset chips (including clicked bot/path), **Export CSV** button, and live **AI crawler policy** badge linking directly to Site Settings.
     - **Machine-Readable Files Strip**: 4 compact status tiles for `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, and `/robots.txt` showing hits and last crawled timestamp.
     - **Bots `DataTable` (v2)**: searchable, sortable table of AI bots with provider, intent badge, hits, unique pages, error count, last seen, and live `robots.txt` status (`Allowed` / `Blocked`). Clicking a bot filters the Pages & Recent visits tables.
     - **Top Pages Read by AI `DataTable` (v2)**: searchable, sortable table showing path, resource badge, total AI hits, live fetches, search/training counts, unique bots, paired human AI referrals, last HTTP status badge, and last seen. Clicking a page drills into its recent visits.
     - **Providers & AI-to-Human Loop `DataTable` (v2)**: compares each AI platform's crawler visits against real human referrals and sign-ups it sent back.
     - **Recent AI Visits `DataTable` (v2)**: latest 50 requests (bot, intent, path, status, timestamp) so operators see live bot traffic immediately.
   - Register the AI agents view in `apps/web/src/features/admin-search/registry.ts` (`⌘K` command bar).

2. **One-Click AI Crawler Policy Presets in Admin → Site settings**
   - Add 3 clear preset buttons directly above the `Extra robots.txt lines` editor in `apps/web/src/features/admin/site-settings.tsx`:
     - **Welcome all AI** (clears AI block rules; default welcome for search, user fetch & training).
     - **Allow AI search, block training** (blocks `GPTBot`, `ClaudeBot`, `Google-Extended`, `Meta-ExternalAgent`, `Applebot-Extended`, `Bytespider`, `CCBot`, `cohere-ai`, `Diffbot`, `Omgilibot`, `Timpibot`, `DeepSeekBot` while keeping `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User` allowed).
     - **Block all AI bots** (disallows all known AI crawlers).
   - Uses `buildAiRobotsPolicy` from `@repo/contracts` so custom non-AI robots rules are always preserved cleanly.

3. **MCP Agent Tool (`analytics_ai_agents`)**
   - Add read-only `admin` MCP tool `analytics_ai_agents` in `apps/server/src/modules/agent-tools/` so connected assistants (Claude Code, Cursor, etc.) can inspect AI crawler activity, `/llms.txt` reads, crawler error paths, and AI human referrals for 7/30/90 days.

4. **Documentation, Changelog & E2E Tests**
   - Update `docs/handbook/13-analytics.md` and `docs/handbook/25-seo-and-crawlers.md`.
   - Update `docs/public/` analytics & search-engines guides (`pnpm docs:history` refreshed) while keeping `feature-catalogue.test.ts` green.
   - Add desktop & mobile WebKit Playwright e2e test `apps/web/tests/e2e/ai-agents-analytics.spec.ts`.
   - Write non-technical `CHANGELOG.md` entry.

## Acceptance Criteria

- [ ] `/admin/analytics?view=ai` renders cleanly on desktop and mobile with KPI tiles, multi-series chart, filters, machine files strip, Bots / Pages / Providers / Recent Visits `DataTable` v2 tables, CSV export, and sample-data badge for the demo account.
- [ ] Site Settings offers 1-click AI crawler `robots.txt` policy presets without clobbering custom non-AI rules.
- [ ] `analytics_ai_agents` MCP tool is registered, admin-only, read-only, and covered by unit tests.
- [ ] `⌘K` search finds the AI agents analytics view and `admin-search.test.tsx` / `feature-catalogue.test.ts` pass.
- [ ] `pnpm verify` and Playwright e2e tests (desktop + mobile WebKit) pass cleanly.
- [ ] Verified live on `https://starter.withseismic.com` via curl + browser subagent with 0 console/network errors.

## Implementation Notes

- **Shipped in PR #410 (`920124113`):**
  - `apps/web/src/features/admin/ai-agents-report.tsx`, `analytics.tsx`, `apps/web/src/features/analytics/{search,queries}.ts`: `Admin → Analytics → AI agents` (`/admin/analytics?view=ai`) with 4 KPI tiles + sparklines, multi-series `TrendChart`, intent/provider/bot/path URL filters, live `robots.txt` policy pill, CSV export link, machine-readable files strip (`/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`), drillable `DataTable` v2 tables (Pages, Bots, AI-to-human referral loop, Recent visits), and copyable `curl` empty-state helper.
  - `apps/web/src/features/admin/site-settings.tsx`: 1-click AI crawler policy presets (`Welcome all AI`, `Allow AI search, block training`, `Block all AI bots`) preserving custom non-AI `robots.txt` directives.
  - `apps/server/src/modules/agent-tools/ai-agents-tools.ts`: read-only `admin` MCP tool `analytics_ai_agents`.
  - `apps/web/src/features/admin-search/registry.ts`: registered `/admin/analytics?view=ai` in `⌘K` search.
  - `apps/web/tests/e2e/ai-agents-analytics.spec.ts` (4/4 desktop + mobile WebKit) + regression pass on `site-settings.spec.ts` & `speed.spec.ts` (12/12).
  - Updated `docs/handbook/13-analytics.md`, `docs/handbook/25-seo-and-crawlers.md`, and `CHANGELOG.md`.
- **Production verification (`https://starter.withseismic.com`):**
  - Railway `server` + `web` deploys `SUCCESS` at `15:03Z`.
  - Browser check verified `/admin/analytics?view=ai` (4 KPI tiles, daily chart, 4 machine-readable file cards, 4 DataTables, interactive `OAI-SearchBot` click filter `?view=ai&aiBot=oai-searchbot` + `Clear filters`, `Export CSV`), `/admin/site` (all 3 AI policy preset buttons above `Extra robots.txt lines`), and `/changelog` (both 2026-12-13 entries), with 0 console errors and 0 failed HTTP responses.
  - Verified `analytics_ai_agents` registered live via `/api/admin/agent-tools` (`audience: "admin"`, `readOnly: true`).
