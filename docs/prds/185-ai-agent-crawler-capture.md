# PRD 185 — Server-Side AI Agent & Crawler Detection, Capture Engine & Reporting API

**Status:** Shipped & verified live (2026-12-13, PR #409, commit `b2880934b`)  
**Wave:** AI Agent & Crawler Analytics (PRDs 185–186)  
**Migration:** `0191_ai-crawler-visits.sql`  
**Owner:** Autopilot lead  

## Problem

AI assistants and AI search engines (`ChatGPT-User`, `OAI-SearchBot`, `GPTBot`, `Claude-User`, `Claude-SearchBot`, `ClaudeBot`, `Perplexity-User`, `PerplexityBot`, `Google-Extended`, etc.) do not execute client-side JavaScript, and browser analytics intentionally drops bots via `isBot()` so human conversion funnels stay clean.

As a result, operators have zero visibility into:
- How many times AI agents and crawlers visit their site overall and day-by-day.
- Which pages (and machine-readable files like `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`) AI systems read most.
- Whether visits are **live user-triggered fetches** (someone actively asking ChatGPT, Claude, or Perplexity about the product right now), **AI search indexing**, or **model training crawls**.
- Whether AI crawlers are hitting errors (`404`, `503`) or being blocked by `robots.txt`.
- How AI crawling connects to real human referrals arriving back from `chatgpt.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, etc.

## Solution

Build a zero-PII, server-side AI agent capture and reporting engine inside `packages/contracts`, `packages/db`, and `apps/server/src/modules/analytics`:

1. **Curated AI Crawler & AI Referrer Registry (`packages/contracts/src/ai-crawlers.ts`)**
   - Typed catalogue of 24+ verified AI user agents across providers (`openai`, `anthropic`, `perplexity`, `google`, `meta`, `apple`, `mistral`, `amazon`, `bytedance`, `cohere`, `duckduckgo`, `commoncrawl`, `you`, `diffbot`, `deepseek`).
   - Every bot classified by **intent**:
     - `user_fetch`: Live user-triggered assistant fetch (`ChatGPT-User`, `Claude-User`, `Perplexity-User`, `MistralAI-User`, `DuckAssistBot`, `Meta-ExternalFetcher`).
     - `search`: AI search / citation indexer (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `YouBot`, `Amazonbot`, `Applebot`).
     - `training`: Foundation-model training crawler (`GPTBot`, `ClaudeBot`, `anthropic-ai`, `Google-Extended`, `Meta-ExternalAgent`, `Applebot-Extended`, `Bytespider`, `CCBot`, `cohere-ai`, `Diffbot`, `Omgilibot`, `Timpibot`, `DeepSeekBot`).
   - Longest/most-specific deterministic matcher `identifyAiCrawler(userAgent)` (e.g., `Claude-SearchBot` before `ClaudeBot`, `Applebot-Extended` before `Applebot`, `OAI-SearchBot` before `GPTBot`).
   - `identifyAiReferrer(host)` mapping human referral hosts (`chatgpt.com`, `chat.openai.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com`, `you.com`, `phind.com`, `grok.com`, `kagi.com`, `meta.ai`, `deepseek.com`, `mistral.ai`) back to provider keys.
   - `classifyAiResource(path)` classifying `/llms.txt` & `/llms-full.txt` (`llms_txt`), `/sitemap.xml` (`sitemap`), `/robots.txt` (`robots`), RSS/Atom feeds (`feed`), and public pages (`page`).
   - `parseRobotsAllowance(robotsText, botName)` evaluating whether the site's effective `robots.txt` currently allows or blocks a given AI crawler on `/`.
   - `buildAiRobotsPolicy(policy, existingRobots)` generating/updating a clean `# AI crawler policy` block inside `site_settings.robots` for three presets (`welcome_all`, `search_only`, `block_all`) while preserving all non-AI custom directives.
   - Full Zod DTOs for query filters (`days`, `intent`, `provider`, `bot`, `path`) and report response (`AiAgentsReport`).

2. **Database Schema & Migration (`packages/db/src/schema/analytics.ts`, `0191_ai-crawler-visits.sql`)**
   - Append-only table `ai_crawler_visits`:
     - `id` (`text` PK), `bot_id`, `bot_name`, `provider`, `intent`, `path`, `resource_kind`, `status_code` (`integer`), `user_agent` (`text`, max 300 chars), `occurred_at` (`timestamptz` defaultNow).
   - Zero PII (no IP address, cookie, email, or user ID).
   - Indexes on `(occurred_at)`, `(bot_id, occurred_at)`, `(provider, occurred_at)`, `(intent, occurred_at)`, `(path, occurred_at)`.
   - Retention pruning wired alongside existing analytics retention (90 days).

3. **Zero-Latency Server-Side Capture Middleware (`apps/server/src/modules/analytics/ai-crawlers.ts`)**
   - Buffered, fire-and-forget batch writer (`createAiCrawlerTracker(db, options)`) with `flush()` and `stop()` lifecycle hooks — never slows down or fails a public HTTP response.
   - Mounted as a lightweight post-response middleware in `apps/server/src/app.ts`:
     - Inspects `GET` and `HEAD` requests on public pages (including Caddy `X-Render-Request` SSR requests), `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`, and public RSS feeds.
     - Ignores `/api/*`, `/admin/*`, `/health*`, `/og/*`, `/preview/*`, and static asset file extensions (`.js`, `.css`, `.png`, `.svg`, `.woff2`, `.ico`, `.map`).
     - Normalizes paths via `cleanPath` (strips query strings, hashes, trailing slashes).
     - Never writes to `analytics_events`, keeping human traffic and conversion metrics 100% isolated.

4. **Reporting Queries, AI-to-Human Referral Loop, Demo Sample & OpenAPI Routes**
   - `GET /api/admin/analytics/ai-agents` (admin/viewer read access via `requireAdmin`):
     - Totals: total AI visits, live user fetches, AI search hits, training hits, unique pages read, unique bots seen, `/llms.txt` + `/llms-full.txt` hits, error hits (`status >= 400`), error rate, and total human AI referrals + sign-ups.
     - Daily series split by intent (`user_fetch`, `search`, `training`, `total`).
     - Bot table (hits, unique pages, error hits, last seen, live `robots.txt` allowed/blocked posture).
     - Provider table (crawler hits by intent + paired human referrals & sign-ups from `analytics_events` / `first_touches`).
     - Top pages table (path, resource kind, hits, unique bots, intent split, paired human referrals, last status code, last seen).
     - Machine-readable files summary (`/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`).
     - Recent visits feed (latest 50 visits with bot, provider, intent, path, status code, occurredAt).
     - Active `robots.txt` policy summary (`welcome_all`, `search_only`, `block_all`, or `custom`).
     - Shared read-only demo login (`DEMO_EMAIL` viewer) receives a deterministic, realistic `sample: true` report (`sampleAiAgentsReport`) matching `sampleOverview`; real admins always see real database data.
   - `GET /api/admin/analytics/ai-agents/export` — CSV export of top pages read by AI agents (respecting active filters, with formula-injection neutralization).

## Acceptance Criteria

- [ ] `identifyAiCrawler`, `identifyAiReferrer`, `classifyAiResource`, `parseRobotsAllowance`, and `buildAiRobotsPolicy` exported from `@repo/contracts` with thorough unit tests.
- [ ] Migration `0191_ai-crawler-visits.sql` generated cleanly via Drizzle and verified against live Postgres (`TEST_DATABASE_URL`).
- [ ] Server captures real `GET`/`HEAD` requests from AI crawlers across public pages, `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`, and RSS feeds without adding latency or polluting `analytics_events`.
- [ ] `GET /api/admin/analytics/ai-agents` and `GET /api/admin/analytics/ai-agents/export` enforce `requireAdmin`, support `days`, `intent`, `provider`, `bot`, and `path` filters, pair AI-referred human visits/sign-ups, evaluate live `robots.txt` posture, and serve labelled sample data to the read-only demo login.
- [ ] `pnpm verify` and Postgres integration tests pass cleanly.

## Implementation Notes

- **Shipped in PR #409 (`b2880934b`):**
  - `packages/contracts/src/ai-crawlers.ts`: 25+ curated AI crawler definitions with `user_fetch`/`search`/`training` intents, longest-token `identifyAiCrawler`, `identifyAiReferrer`, `classifyAiResource`, RFC 9309 `parseRobotsAllowance`, `buildAiRobotsPolicy` / `detectAiRobotsPolicy`, and Zod DTOs.
  - `packages/db/src/schema/analytics.ts` + `packages/db/drizzle/0191_ai-crawler-visits.sql`: zero-PII `ai_crawler_visits` table with 5 composite indexes.
  - `apps/server/src/modules/analytics/ai-crawlers.ts`: fire-and-forget capture tracker (`flush`, `prune` wired in `apps/server/src/index.ts`), full SQL reporting + AI-to-human referral loop + CSV export + deterministic demo `sampleAiAgentsReport`.
  - `apps/server/src/app.ts` & `apps/server/src/modules/analytics/routes.ts`: post-response capture middleware on public `GET`/`HEAD` routes and OpenAPI endpoints `GET /api/admin/analytics/ai-agents` & `GET /api/admin/analytics/ai-agents/export`.
  - Registered `ai_crawler_visits` (and missing PRD 172–178 columns) in `apps/server/src/modules/media/usage-sources.ts`.
- **Production verification (`https://starter.withseismic.com`):**
  - Railway `server` deploy `SUCCESS` at `14:56Z`; migration `0191_ai-crawler-visits.sql` applied cleanly.
  - Unauthenticated `/api/admin/analytics/ai-agents` & `/export` return `401`.
  - Live AI user-agent probes (`ChatGPT-User`, `Claude-SearchBot`, `PerplexityBot`) to `/llms.txt`, `/llms-full.txt`, and `/` returned `200`.
  - Demo read-only viewer returns labelled `sample: true` JSON (`2,580` sample hits, `robotsPolicy: "welcome_all"`) and CSV export.
