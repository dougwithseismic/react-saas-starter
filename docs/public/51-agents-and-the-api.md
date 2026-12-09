---
title: Agents and the API
summary: How AI agents use the app through MCP and WebMCP tools scoped to who's signed in or their personal access token, how writes wait for approval, how to add tools of your own, and where to find the API reference.
section: Operate
covers-features: agents
covers-screens: /admin/agents
covers-tools: get_proposal, create_experiment, set_experiment_status, get_experiment_results, show_variant_to_audience, get_page_text, save_page_translation, propose_section_test, propose_page_edit, get_site_audit, list_forms, get_form, list_form_submissions, draft_form, list_answers, get_answer, draft_answer, draft_article, get_growth_opportunities, list_emails, get_email_design, insert_email_block, update_email_block, remove_email_block, check_email, send_email_test
covers-api: Agent tools, Api-key, Site
covers-env: MCP_URL
sources: apps/server/src/modules/agent-tools/**, packages/contracts/src/agent-tools.ts, apps/web/src/features/agent-tools/**, apps/web/src/features/admin/agents.tsx, apps/web/src/features/admin/agents-shared.tsx, apps/web/src/features/account/tokens.tsx
---

Agents can use your app through tools instead of scraping pages. A remote agent, such as a coding agent or a desktop assistant, connects to the MCP endpoint at `/api/mcp`. A visitor's browser agent gets the same tools through WebMCP on every page. Both run the same code on the server, and each caller sees only the tools for who they are.

::video{demo="agents" title="Agents and the API"}

## The tools

| Who | Tools |
| --- | --- |
| Anyone, signed out | `list_site_pages`, `get_pricing`, `get_affiliate_terms` |
| Any signed-in user | `get_my_account`, `get_my_subscription`, `get_my_affiliate_summary`, `get_proposal` |
| Admins | `get_admin_overview`, `get_experiments_dashboard`, `get_growth_opportunities`, `get_experiment_results`, `get_page_text`, `save_page_translation`, `propose_section_test`, `propose_page_edit`, `list_answers`, `get_answer`, `draft_answer`, `draft_article`, `list_forms`, `get_form`, `list_form_submissions`, `draft_form`, `get_site_audit`, `list_automations`, `get_automation`, `list_segments`, `draft_automation`, `update_automation`, `list_affiliate_applications`, `list_commissions`, `decide_affiliate_application`, `create_experiment`, `set_experiment_status`, `show_variant_to_audience`, `get_mcp_usage`, `set_lesson_chapters`, and three tools that read your internal handbook |

Audiences nest: a signed-in user also gets the public tools, and an admin gets all of them. Viewers get the admin tools that read, never the ones that write.

Tools that read are on by default. Tools that write (`decide_affiliate_application`, `create_experiment`, `set_experiment_status`, `show_variant_to_audience`, `save_page_translation`, `propose_section_test`, `propose_page_edit`, `draft_answer`, `draft_article`, `draft_form`, `draft_automation`, `update_automation` and `set_lesson_chapters`) are off until an admin changes them at Admin → Agents. Each has three modes:

- **Off**: the tool isn't listed and can't be called.
- **Approval**: an agent's call is checked, then waits as a proposal. An admin sees its input at Admin → Agents and approves it, which runs it as that admin, or declines it with a reason. One of your own tools runs as the person who asked instead, in the organisation they asked from, checked again first, so it fails if they've been banned, lost the role or left that organisation since. A proposal not decided in 7 days expires. The agent can read the outcome with `get_proposal`.
- **On**: calls run straight away.

Only admins can call tools that write, and each call that writes is recorded in the audit log.

## What an agent can do

- **Find what to test next.** `get_growth_opportunities` returns the list under **Opportunities** on Admin → Experiments, best first, up to 50: pages with traffic and no test, pages converting at less than half the site's median rate, winners or clear leaders not yet on the page, tests worth running again, and audiences where a variant led. It's worked out on the server from the last 30 days of page views and sign-ups and your finished tests; a page shows up once it has 100 visitors in that time. Each item has the page, its visitors, sign-ups and rate, why it's worth testing, a next step and a prompt to follow. The agent drafts the test with `propose_section_test` or `create_experiment`, and never starts one.
- **Run tests.** `create_experiment` drafts a page test from one change (the headline, the call to action or the pricing layout) with the agent's own text for Variant B and a goal. `set_experiment_status` starts, pauses or completes it, `get_experiment_results` reads it, and `show_variant_to_audience` keeps showing a finished test's variant to one device or traffic source. See [A/B and bandit tests](/docs/ab-and-bandit-tests).
- **Translate pages.** `get_page_text` returns a page's text, field by field, in the default language and any translation so far. The agent writes the translation and `save_page_translation` saves it into the translation's draft. It never publishes; an admin reviews and publishes the translation in the editor.
- **Write test variants.** `get_page_text` on the default language also returns each section's id and text. The agent writes up to four variants of a section, and `propose_section_test` saves them as a draft split test on that section. It never starts the test; an admin reviews and starts it.
- **Edit your copy.** The agent rewrites any of a page's text and `propose_page_edit` sends it with a short note. Nothing on the page changes: the editor shows the suggestion as a diff, old text above new, and an admin accepts all of it, some fields, or none. Accepted text goes into the draft, to publish as usual. If the page changed since the agent read it, the editor says so and only accepts fields that still read as the agent saw them. Links stay as they are. Waiting edits are also listed at Admin → Agents.
- **Fix what the site audit found.** `get_site_audit` reads the latest [site audit](/docs/automations): broken links, images without alt text, missing or long descriptions and slow pages, page by page, and the pages nobody has changed in a while. The agent reads each page with `get_page_text`, fixes the copy (typos too) and sends it with `propose_page_edit` for an admin to accept. The audit itself runs from Admin → Automations; the tool only reads it.
- **Work your forms.** `list_forms` and `get_form` read the forms you've built, and `list_form_submissions` reads a form's answers, newest first, with where each came from, so an agent can summarise this week's leads or spot a pattern. `draft_form` drafts a new form, or a new version of one, from a template or from scratch. Nothing goes live until an admin publishes it in Admin → Forms.
- **Draft automations.** `list_automations` and `get_automation` read your [automations for people](/docs/automations#automations-for-people) with their numbers: who's in each, each step's results and what its emails earned. `draft_automation` makes a new one as a draft, from a starter or with the agent's own trigger, steps (if/otherwise branches included) and email copy, and `update_automation` changes one that isn't on and has nobody in it. An agent never turns one on, or changes one that's on or that people are still going through: an admin reads it in Admin → Automations and turns it on. `list_segments` reads the saved [segments](/docs/automations#segments) a condition or a branch can check; admins make them.
- **Write answers and articles.** `list_answers` shows what your answers library covers, which answers are stale and where the gaps are, and `get_answer` reads one. The agent researches and `draft_answer` saves a new answer, or a new version of one, as a draft; on a live answer the new version waits beside it, and visitors keep the live one until an admin publishes the revision. `draft_article` makes a long guide or blog post as a new unpublished page. Links may point only at your own pages or at the sources the agent lists, which the page shows. Nothing is published: the work is marked "Drafted by an agent" in Admin → Answers and Admin → Pages until someone edits or publishes it. Admin → Answers has a ready prompt for each stale answer and "Draft with an agent" for new ones.
- **Chapter your lessons.** `get_course` lists a course's lessons with their chapters, and `set_lesson_chapters` sets a lesson's chapters, each a start time and a title, usually from the video's transcript or description. They're live at once, like the lesson's other settings: the player lists them under the video, the lock screen skips between them, and search engines see them as the video's parts. See [Courses](/docs/courses).
- **Design emails.** `list_emails` lists every email that can be built on the canvas (account emails such as the password reset, campaigns, newsletter posts, saved templates and automations' emails), and `get_email_design` reads one's subject line, preview text and blocks, with what Checks finds. `insert_email_block`, `update_email_block` and `remove_email_block` build it the way the editor does, `check_email` runs Checks, and `send_email_test` sends the saved email to your own address. Each change is kept in the email's [history](/docs/email#history-comments-and-sharing). An account email's button with its link and its message can't be removed, and a change to an account email is a draft until an admin publishes it in the editor. The tools that change emails are off until you turn them on.
- **Ask your audience.** A newsletter draft (`draft_post`, `update_post`) or a community draft (`draft_community_post`) can carry a poll: a question with two to ten answers. `post_results` reads a newsletter poll's votes, on the site and from the email, and `community_poll_results` a community poll's, with who chose each answer unless it's anonymous. See [The newsletter](/docs/the-newsletter) and [The community](/docs/the-community).
- **Quote your prices.** `get_pricing` reads your plans for anyone's agent, signed in or not: each plan's price labels, trial, seats and features, whether billing is on, and which plans checkout sells yearly (`soldYearly`). A plan's yearly label alone doesn't mean it can be bought yearly. See [Plans and billing](/docs/plans-and-billing).
- **Manage short links.** `list_links` lists your [short links](/docs/short-links-and-qr-codes) with their clicks, scans and revenue, `get_link_stats` reads one link's stats, and `get_link_qr_code` returns its QR code as an image. `create_link` makes a link, and `set_link_destination` sends one somewhere new, now or at a time you choose, so a printed code can point at this week's offer; either can open one variant of the page's A/B test. Those two are off until you turn them on.
- **Read your revenue.** `revenue_report` returns what Admin → Analytics → Revenue shows: MRR and ARR, each month's new, reactivated, expansion, contraction and churned MRR, MRR by plan, what else was paid less refunds, and why subscribers cancelled, over 6, 12 or 24 months. It names no customer. See [Analytics and the audience](/docs/analytics-and-the-audience#revenue).

## Connect an agent

Admin → Agents has a **Connect an agent** panel with the MCP endpoint to copy. By default it's `https://<your domain>/api/mcp`. To give agents their own address, add an `mcp.` host to the `web` service, set `MCP_HOST` on `web` and `MCP_URL=https://mcp.<domain>` on `server`; agents then connect to `https://mcp.<domain>`. See [Deploy to Railway](/docs/deploy-to-railway).

The endpoint is a stateless Streamable HTTP MCP server. It supports the `initialize` handshake most clients use (protocol revisions 2025-03-26, 2025-06-18 and 2025-11-25) and the 2026-07-28 revision without it.

An MCP client signs in with a personal access token. Sign in as the person the agent should act as, open Account → Tokens and make one with a name and an expiry (30 days, 90 days, a year or none). The token is shown once, with a ready-made command for Claude Code and a JSON block for Cursor and VS Code. For Claude Code it looks like:

```
claude mcp add --transport http my-app https://<your domain>/api/mcp --header "Authorization: Bearer sst_…"
```

The agent then has that person's tools and role, and nothing more. The token works only on the MCP endpoint. Revoke it in Account → Tokens and it stops working on the next call. Without a token, a client gets the public tools.

A request with an `Origin` header other than your app's own is refused, which also guards the endpoint against DNS rebinding. Clients that send no `Origin`, as most MCP clients do, pass.

## WebMCP in the browser

In a browser that supports WebMCP, every page registers the caller's tools, plus two that run in the page: `navigate` (same-site paths only) and `get_current_page`. The set refreshes every minute and on focus, so signing in or out changes the tools at once. Tools that write are marked as consequential. In other browsers nothing is fetched or registered.

## Manage the tools

At Admin → Agents an admin can:

- switch each tool on or off; a disabled tool is never listed and answers as if it didn't exist;
- reword a tool's description for agents, up to 1,000 characters, or clear it to restore the original;
- see each tool's calls and errors over 30 days, with daily sparklines, and read the recent call log;
- see which agents call, how each tool holds up and what each session did, under **Analytics** (see [MCP analytics](/docs/mcp-analytics));
- run a tool as themselves, with a form built from its inputs.

Calls are limited to 60 a minute per signed-in user and 120 per address. The log keeps the tool, user, audience, source, result, duration, error and the agent that called for 30 days. It keeps the names of a call's inputs, not their values, unless an admin turns on keeping them in full ([MCP analytics](/docs/mcp-analytics#keep-arguments-and-responses)). Errors come back with a code and message, never server internals.

## The API reference

The app's API is described by an OpenAPI document. Read it two ways:

- **Interactive reference** at [/docs/api](/docs/api), where you can browse every route and its request and response shapes.
- **The raw document** at `/openapi.json`, for generating clients or loading into other tools.

Every route checks access on the server. Signed-out requests to protected routes get 401; a signed-in user without the right role or membership gets 403. Admin routes need an admin session, and admin changes need the passkey step-up described in [The admin panel](/docs/the-admin-panel).

The reference groups routes into areas. Two of them are worth knowing here:

- **Api-key**: the personal access tokens behind Account → Tokens, Better Auth's routes under `/api/auth/api-key/` to `create`, `list`, `get`, `update` and `delete` the signed-in person's tokens. A token's name is up to 60 characters, and its expiry anything from 1 to 365 days, or none. Making and revoking a token are recorded in the audit log for every account, not only admins, and an admin acting as someone else can't make, change or revoke that person's tokens.
- **Site**: the public routes your site's pages call without signing in. They're the cookie banner's question and the visitor's answer (`GET` and `POST /api/site/consent`, see [Cookie banner](/docs/cookie-banner)), site search (`/api/site/search`, see [Site search](/docs/site-search)), the Social proof block's counts of verified sign-ups and paying customers (`/api/site/proof`, rounded down, and empty below 100 sign-ups or 10 customers), the changelog (`/api/changelog`, see [The changelog page](/docs/edit-pages-in-place#the-changelog-page)), the status page and the footer's status dot (`/api/status` and `/api/status/summary`, see [The status page](/docs/the-status-page)), and the library's files (`/media/{id}/{file}`, see [The media library](/docs/the-media-library)).

Agent tools also have REST routes: `GET /api/agent/tools` lists the caller's tools, and `POST /api/agent/tools/{name}` with `{ "input": ... }` calls one. For read-only affiliate reports from a script, set `AFFILIATES_READ_TOKEN` and send it as a bearer token; see [The affiliate programme](/docs/the-affiliate-program).

## Adding your own tools

Write your own in `apps/server/src/app/index.ts` with `defineTool`, beside your hooks and jobs, and list it under `tools` in `defineApp`. Each has a name starting `app_`, a description, who may call it (anyone, anyone signed in, or admins), a zod input schema and whether it only reads. It shows up in MCP, WebMCP, Admin → Agents and Admin → Developers at once, next to the app's own tools, and gets exactly the same treatment: the same personal access tokens and sign-ins, the audience and input checks, the call limits, the call log and the audit log. A tool that writes starts switched off, with the same Off, Approval and On modes, and can't be open to signed-out callers. Errors come back in the same shape, and anything your code throws that isn't a `ToolError` reaches the agent as a plain "The tool could not complete", never your stack. One that writes and runs past its time limit answers `OUTCOME_UNKNOWN`, so the agent checks before trying again. A `callAppTool` helper calls one in your tests as a pretend user. See [Hooks: Tools](/docs/hooks#tools-your-own-tools-for-ai-agents) for an example.
