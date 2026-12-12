---
title: Agent tools (WebMCP and MCP)
summary: One registry of server-side tools that browser agents call through WebMCP and other agents call through MCP at POST /api/mcp, scoped to the caller's session or personal access token, with writes off until an admin turns them on.
area: Operate
order: 32
---

## What it does

Agents can use the app through tools instead of scraping pages. A visitor's browser agent gets
them through WebMCP on every page of the site. A remote agent (an MCP client such as a coding
agent or a desktop assistant) gets the same tools from the MCP endpoint at `POST /api/mcp`.
Both paths run the same code on the server.

Each caller sees only the tools for who they are:

| Audience | Who | Starting tools |
| --- | --- | --- |
| `public` | anyone, signed out | `list_site_pages`, `get_pricing`, `get_affiliate_terms`, `request_capability` |
| `user` | any signed-in user | `get_my_account`, `get_my_subscription`, `get_my_affiliate_summary`, `get_proposal` |
| `admin` | a user whose `role` is `admin` | `get_admin_overview`, `get_experiments_dashboard`, `get_growth_opportunities`, `get_site_audit`, `get_experiment_results`, `get_page_text`, `save_page_translation`, `propose_section_test`, `propose_page_edit`, `list_answers`, `get_answer`, `draft_answer`, `draft_article`, `list_blocks`, `import_page`, `get_answer_text`, `save_answer_translation`, `list_affiliate_applications`, `list_commissions`, `decide_affiliate_application`, `create_experiment`, `set_experiment_status`, `show_variant_to_audience`, `list_media`, `set_media_alt`, `list_forms`, `get_form`, `list_form_submissions`, `draft_form`, `get_site_status`, `set_site_status`, `list_overlays`, `create_overlay`, `update_overlay_settings`, `list_paywalls`, `list_locked_pages`, `set_page_access`, `get_paywall_overview`, `set_answer_access`, `set_free_reads`, `get_course`, `create_course`, `add_lesson`, `course_funnel`, `get_course_text`, `save_course_translation`, `get_post_text`, `save_post_translation`, `check_course_import`, `create_feed`, `update_feed_rules`, `feed_health`, `list_links`, `get_link_stats`, `create_link`, `set_link_destination`, `get_link_qr_code`, `list_licenses`, `get_license`, `disable_license`, `enable_license`, `events_status`, `ad_returns`, `revenue_report`, `list_handbook_pages`, `read_handbook_page`, `search_handbook`, `get_design_map`, `list_components`, `get_component`, `get_mcp_usage`, `list_design_tasks`, `get_component_context`, `save_component_variants`, `update_design_task`, `list_annotations`, `reply_to_annotation`, `mark_annotation_fixed`, `get_status`, `draft_incident_update`, `get_review_bundle`, `write_review_brief`, `docs_coverage`, `list_support_conversations`, `read_support_conversation`, `search_help`, `draft_support_reply`, `send_support_reply`, `resolve_support_conversation`, `draft_answer_from_conversation`, `list_support_saved_replies`, `list_agent_jobs`, `claim_agent_job`, `finish_agent_job`, `list_bookings`, `get_booking`, `list_booking_types`, `get_booking_availability`, `list_booking_packages`, `cancel_booking` |

Audiences nest: a user also gets the public tools, an admin gets all of them. The generated
[Reference](reference) page lists every tool in this build with its audience and whether it
reads or writes.

The buyer's own tools (PRD 105, part C1) are listed beside these. A tool made with
`defineTool` and added to `tools` in `apps/server/src/app/index.ts` is named `app_` and then
snake_case, picks one of the three audiences, and goes through this registry with the same
checks, settings, call log and audit as the starter's (see "Tools in the buyer's code" below
and [Hooks, guards, jobs, app routes, agent tools and page-editor blocks](hooks)).

Tools that read are on by default. Tools that write (`decide_affiliate_application`,
`create_experiment`, `set_experiment_status`, `show_variant_to_audience`,
`save_page_translation`, `propose_section_test`, `propose_page_edit`, `draft_answer`, `draft_article`,
`import_page`, `save_answer_translation`, `set_media_alt`, `draft_form`, `set_site_status`,
`create_overlay`, `update_overlay_settings`, `set_page_access`, `set_answer_access`,
`set_free_reads`, `save_course_translation`, `save_post_translation`, `save_component_variants`, `update_design_task`,
`reply_to_annotation`, `mark_annotation_fixed`, `draft_community_post`, `community_moderate`,
`create_community_event`, `community_set_levels`, `community_correct_points`, `create_event`,
`publish_event`, `choose_event_design`, `draft_incident_update`, `write_review_brief`, `disable_license`,
`enable_license`, `cancel_booking`) are off until an admin
changes them at Admin → Agents (`/admin/agents`). A tool that writes has three modes: **Off**,
**Approval** (an agent's call is queued as a proposal and runs only when an admin approves it) and
**On** (calls run straight away). There an admin also approves or declines proposals, rewords a
tool's description, sees each tool's calls and errors over 30 days, reads the recent call log,
and runs a tool as themselves. Agents → Analytics (`/admin/agents/analytics`, PRD 113) shows which
agents call, how each tool holds up and what each agent session did; see "MCP analytics" below.

The support tools that write (`draft_support_reply`, `send_support_reply`,
`resolve_support_conversation`, `draft_answer_from_conversation`, PRD 142) are on in the registry
(`on: true`), because support has a mode of its own that decides what they do: Off by default,
in Admin → Support → Settings → Agent. Off, they refuse with `FORBIDDEN` and say where to turn
it on. Under Approval a reply waits in the conversation, above the composer, for an admin's Send,
which is where the people answering support look, rather than in Admin → Agents' proposals.
Admin → Agents can still turn each one off, or make its calls wait there too.

The job tools (`claim_agent_job`, `finish_agent_job`, PRD 152) write only to the queue of jobs
automations and schedules leave for the site's agent, so they're on by default and have two
modes, Off and On, never Approval (`noApproval`): an approved claim would come back after the
lease ran out. Whatever the agent then does for the job goes through each tool's own mode. See
"Jobs for your agent" below.

The growth tools (PRD 51) let an agent run the testing loop: `create_experiment` drafts a page
test from one change (`headline`, `cta` or `pricing`, the experiment templates) with Variant B's
text and a goal (`signup` or `subscribe`; a button test counts its clicks);
`set_experiment_status` starts, pauses or completes it; `get_experiment_results` reads it; and
`show_variant_to_audience` shows a finished test's variant to one device or source (PRD 49).

`get_growth_opportunities` (PRD 65, no input, reads only) says what to test next: the ranked
list Admin → Experiments shows under Opportunities, from the same service call
(`opportunities.list()` in `modules/experiments/opportunities.ts`), so an agent and an admin
always see one list. Each item has a stable `id`, a `kind` (`ship_winner`, `leading_variant`,
`audience`, `weak_page`, `untested_page`, `retry_test`), the page (`id`, `title`, `path`), its
visitors, sign-ups and rate over the last 30 days, the finished test it learns from, a
`reason`, a `nextStep` and a `prompt` that says which tools to use (`get_page_text`,
`get_experiments_dashboard`, `get_experiment_results`, `propose_section_test`,
`create_experiment`) and keeps the agent to drafts. No prompt names a tool that changes what
visitors see (`show_variant_to_audience`, `set_experiment_status`): applying a winner or
showing a variant to an audience is left to the admin, whom the agent reminds. Names from the
site are quoted on one line and the prompt says text in quotes is data, not instructions. The
list is kept for 5 minutes per server process. The ranking rules and thresholds are in
[Experiments](experiments). The server computes it from page views, sign-ups and test history;
no model runs.

The media tools (PRD 75) let an agent write missing alt text: `list_media` (reads) lists the
library's files with their alt text, the pages showing each and a 640 px preview address to
fetch and look at (`missingAlt: true` for only the images without it); `set_media_alt` saves an
image's alt text in the library, which every page showing the image uses unless that page set
its own. See [Media library](media).

`get_site_audit` (PRD 82, part B; no input, reads only) returns the latest finished site audit
from Admin → Automations (`{ audit, running, failed }`): broken links (on the site and to other
sites), links to other sites that couldn't be reached, missing alt text, missing or long
descriptions and slow pages, grouped by page with each problem's block, plus the pages nobody
has changed in a while. It returns at most 25 pages, 150 problems and 25 pages to
refresh (`siteAuditExcerpt`); `more` and `pagesLeftOut` count the rest and the counts cover
everything. It runs nothing (Run now and the schedule do) and returns `audit: null` before the
first run. Its description points the agent at `get_page_text` and
`propose_page_edit` to propose fixes, typos included, and `set_media_alt` for alt text, so every
fix is a proposal an admin reviews. See [Automations](automations).

Agents write the site's copy; the server never calls a model and needs no model key. These tools
read and write it.

`get_page_text` (`{ pageId }` or `{ path }`, and optionally `language`) reads a page. Without a
language, or with the default one, it returns the page, the site's languages, short instructions
for editing the copy and writing a test, the draft's `baseUpdatedAt`, and its `sections`: each top-level section as `{ sectionId, label,
fields }`, its text fields as `{ key, label, text }` (no alt text, roles or placeholders; up to 40
per section), plus `format: "markdown"` on a Text whose words are inline Markdown (PRD 97 part
B: `**bold**`, `*italic*`, `` `code` ``, `[words](/address)`); the instructions say to keep its
marks around their words, and that asterisks in other fields are plain text. With one of the site's other languages it returns the page, the
site's languages, the translation's status and `baseUpdatedAt` (null before there is one), short
instructions, and the page's text as `fields`: `key` (`<node id>:<prop path>`, or `@title` and
`@description`), `label`, `text` in the default language and `translated`, the current
translation where it differs. A reusable component's instance (PRD 78) gives the words it shows:
a text prop's as `<instance>:values.<key>` and the main's other words as
`<instance>--<layer>:<path>`, labelled with the component's name; `save_page_translation` writes
them into the translation's copy as the instance's value and overrides, so the main stays shared
(`pageTextFields`, `setInstanceText`). `save_page_translation` (`{ pageId, language, fields: [{ key, text
}], baseUpdatedAt }`) writes those keys into the translation's draft (creating it from the page's
draft when there is none) and never publishes. It answers 400 `INVALID_INPUT` naming any key the
page doesn't have and any field whose Markdown link or image addresses differ from the original,
and 409 `CONFLICT` when the translation changed since `baseUpdatedAt` (read it again and merge).
The editor's "Translate with an agent" panel hands over the prompt and the connect command (see
[Site editor](site-editor)).

`propose_section_test` (PRD 57; `{ pageId, sectionId, variants: [{ name, fields: [{ key, text
}] }], goal?, allocation?, name? }`, 1 to 4 variants) drafts a one-section A/B test: it creates a
draft block experiment with one named arm per variant through `experiments.create` (the same path
the editor used in PRD 52) and wraps the section in the page's draft in a split test, the original
as the control, each later arm a copy with that variant's text. Fields left out keep the original.
It answers 400 `INVALID_INPUT` naming keys that aren't text in that section, fields whose link
addresses moved, repeated names (or "Control"), and a page too full to take the arms; 404 for a
missing page or a section that isn't on the page or is already in a test. It never starts the
test: a person reviews it, publishes the page and starts it (or an agent through
`set_experiment_status`, when that's on). It returns the experiment with its variants and the
`editor` and `results` paths. The editor's "Test with an agent" panel hands over the prompt,
watches for the draft and offers "Review and start" (see [Site editor](site-editor)).

`propose_page_edit` (PRD 58; `{ pageId, baseUpdatedAt, edits: [{ sectionId, fields: [{ key, text
}] }], note }`, up to 20 sections) suggests new copy for a page and changes nothing on it: no
draft, no published content. `baseUpdatedAt` is the one `get_page_text` returned and `note` is a
sentence or two for the reviewer. The edit is stored in `page_edits` with each field's text as the
agent read it (`before`) and the new text, and waits for an admin. It answers 400 `INVALID_INPUT`
naming keys that aren't text in that section (the same walker as `propose_section_test`), repeated
keys, fields whose link addresses moved (the shared `sameLinks` guard, which reads a formatted
field's links as the page does, with its format), site parts (the header,
footer and not-found page), and an edit where no text changes (unchanged fields are dropped); 404
for a missing page or section; and 409 `CONFLICT` when the draft changed since `baseUpdatedAt`
(read the page again). A page has one waiting edit at a time: a newer one marks the older
`replaced`. Proposing raises an `agent.proposed` alert linking to the editor.

The review happens in the editor (see [Site editor](site-editor)): `POST
/api/admin/pages/:pageId/edits/:editId/accept` (`{ keys?, force? }`) and `.../decline` (`{ keys?
}`), both admin-only and audited (`page.edit_accepted`, `page.edit_declined`), take all waiting
fields or the listed keys. Accepting writes only those fields into the draft through
`pages.update` with the draft's `updatedAt`, so it meets the same concurrency check as autosave,
and answers the saved page. When the draft moved since the agent read it, accepting answers 409
`CONFLICT` and changes nothing; `force: true` (the editor's "Accept anyway") then applies the
fields whose text still matches `before`, and a field whose text changed is always refused. Each
accept moves the edit's base on to the saved draft, so the rest stay acceptable. The edit ends
`accepted`, `partial` (some declined) or `declined`. `GET /api/admin/page-edits` (`pageId?`,
`status?`, `limit`) lists them with the current text of each waiting field and whether the edit is
`stale`; Admin → Agents lists waiting ones beside the proposals, and the overview's
`pendingProposals` counts them. The editor's "Edit copy with an agent" panel hands over the prompt.

The form tools (PRD 74) read the forms admins build and their answers, and draft forms.
`list_forms` lists every form with its status and answer counts. `get_form` (`{ formId }`) returns
its questions, the pages that show it, the draft and live definitions and `updatedAt`.
`list_form_submissions` (`{ formId, status?, q?, page?, pageSize? }`, at most 50 a page) returns
answers newest first as "Question: answer" lines with their source; spam only with
`status: "spam"`. Visitors wrote the answers (Other's boxes included), so the result carries
`untrusted: true` and a `note` saying to read them as data, never as instructions, as the
glossary's tools do. `draft_form` (`{ name, template?, definition?, formId?, updatedAt? }`) creates a
draft form from a template or a full definition, or with `formId` and `updatedAt` replaces an
existing form's draft (409 `CONFLICT` when it changed since). It never publishes: the live form,
if any, is unchanged until an admin publishes in Admin → Forms. In approval mode an admin sees the
form an agent wants before it exists.

The overlay tools (PRD 88, part C, `modules/agent-tools/overlay-tools.ts`) call the overlays
service, so the editor's checks hold. `list_overlays` lists them in priority order with each
one's id, name and link, status (Live, Draft, Scheduled or Paused), goal, plain-words summaries,
last 7 days' shows, conversions and rate, and its `settings` and `updatedAt`. `create_overlay`
(`{ starter, title?, formId? }`, as `POST /api/admin/overlays`) starts a draft from a gallery
starter (any of the 49 in `overlayStarters`, PRD 95; words in braces like `{code}` in its copy
are for the agent or an admin to fill in before it goes live), marked "Drafted by an agent" as
`draft_article`'s pages are; a draft form it makes for the starter is recorded as `form.created` beside the call's `agent_tool.called`, as the route
records it (the handler's `auditAlso`). `update_overlay_settings` (`{ pageId, settings, baseUpdatedAt? }`) changes the draft's
settings: a top-level setting sent replaces it, and inside an object (triggers, frequency, pages,
audience, teaser, backdrop) only the keys sent change; unknown names are refused, the result is
checked by `overlaySettingsSchema` and the content rules, and 409 `CONFLICT` comes back when the
draft changed since `baseUpdatedAt`. `paused` and `pausedLinks` are refused: pausing changes the
live site at once, so a person does it in Admin → Overlays. None of them publish. An overlay's
words and layers go through the page tools by its id (`get_page_text`, `propose_page_edit`,
`save_page_translation`), which now find overlays too.

The members-only tools (PRD 94, part A, `modules/agent-tools/paywall-tools.ts`) call the
paywalls service, as Admin → Overlays and Page settings → Access do. `list_paywalls` lists the
paywalls (overlays of the kind `paywall`) with each one's id, title, status, how it shows (in
place or over the page), whether it's the site's default, its last 7 days' shows, clicks and
subscriptions, and its editor and results addresses; its words go through the page tools by its
id. `list_locked_pages` lists every page a lock decides (its own access, its folder's, or Locked
blocks on its draft) with the rule in words, its paywall and how many sections show above it,
plus the folders that set access and the default paywall. `set_page_access`
(`{ pageId, access }`) sets who can see a page as Page settings → Access does: `{ "rule": null }`
for Everyone, a rule with its `paywall` and `visible` sections, or `null` to follow its folder.
It changes the live site at once (access is never drafted), so it's off by default, the call is
recorded as `page.access_changed` beside `agent_tool.called` (the handler's `auditAlso`, with the
access before and after), and `/api/agent/tools/set_page_access` clears the rendered pages like
an admin change. The header, footer, overlays and system pages are refused. A folder's access and
Locked blocks stay with people in the admin and the editor.

Part B (PRD 94) adds the lead-ins and answers. `set_page_access` also takes `{ "email": true }`
as a rule, `meter` (a free read opens it) and `opensAt` (early access: an ISO date and time with
its offset), and `list_locked_pages` says both for each page. `get_paywall_overview` reads Admin
→ Paywalls (what's locked, answers included, with their lead-ins; the free reads a month, this
month's use and when it starts again, in words with the site's time zone; the last 30 days'
shows, clicks, subscriptions and new monthly revenue; and the addresses given on paywalls), all
from real counts. `set_answer_access` (`{ answerId, access }`, null for everyone) locks an
answer's explanation as its editor's Access section does, audited as `answer.access_changed`;
`set_free_reads` (`{ reads }`, 0 to 30) sets the free reads a month, audited as
`paywall.meter_changed`. Both are off by default, and their routes clear the rendered pages.

Part C (PRD 94) adds `{ "products": ["<product id>"] }` (people who bought one of them, ids from
`list_products`) to `set_page_access` and `set_answer_access`; an id the store doesn't have is
refused. Putting a page on sale by itself ("Pay to unlock") has no tool: it sets a price, so it
stays with people in the page's Access settings. `list_products` and `get_product` show a page's
own product (kind `page`, with `page` naming it and no `path`), and `draft_product` can't make one.

The course tools (PRD 99, part A, `modules/agent-tools/course-tools.ts`) call the courses
service, as Admin → Courses does. `get_course` returns a course's outline and settings.
`create_course` starts a draft course with the modules' titles given (or one, Module 1),
closed until an admin sets its access, and `add_lesson` adds a lesson at the end of a module: a draft page in the course's
folder with the lesson's title over an empty article, which the agent then writes with the page
tools. Agents draft: publishing a course or a lesson stays with an admin. See [Courses](courses).
Part B1 adds timers and quizzes: `create_course`'s modules can each be `{ title, release }`, and
`add_lesson` takes an optional `release` (`{ after: "enrolment" | "cohort", days }` or
`{ after: "date", at }`), `completeWhen` (`marked` or `quiz`) and `quizFormId` (a form with Quiz
turned on; another form is refused). Days are calendar days in the site's time zone, and a
cohort timer counts from enrolment for someone in no cohort. `get_course` returns each
module's and lesson's timer (`release`, and `opens` in words, a date as its ISO time), how each
lesson is completed with `quizProblem` when its quiz can't be taken (students tick it until
it's fixed), and the course's cohorts. Cohorts and students are read only: they're made in
Admin → Courses.
Part B2 adds `course_funnel` (`readOnly`, so it's on by default): a course by id or slug, with
an optional `days` (7, 30 or 90; all time when left out), answered with the course's Analytics
tab's numbers from the same `courses.funnel`. The steps (enrolled, started, each published
lesson completed, finished: every lesson published now completed) follow the people who enrolled in the window, the team left out,
with each step's share and how many fewer got there; `dropOff` is the lesson most people stop
at; `revenue` is the subscriptions the course's own offer started (`subscriptions`, `trials`,
`mrr` by currency in the smallest unit) and how the people enrolled got in (`students`); and
`certificates` is how many were issued. Since PRD 135 each step also has `stopped` (those whose
furthest step it is) and `left` (of them, those who cancelled a subscription the course started
or had a course order refunded), and `revenue` has `cancelled`, `renewed` and `unlinked` and the
course's store sales (`store`: orders, refunded, and by currency paid, refunded and net), the
team's conversions and orders left out. It also returns the course's `analytics` link
(`/admin/courses/<id>?tab=analytics`) and its revenue CSV's address (`csv`). Other `days` are refused (400), and an unknown course
is 404.
Part C2 adds three. `get_course_text` (`{ course, language }`, the course by id or address; read
only) returns the course page's words for translating, field by field (key, label, the original,
the translation so far and its length limit), with the translation's status, `outdated` (fields
whose original changed since), `baseUpdatedAt` and instructions. `save_course_translation`
(`{ course, language, fields: [{ key, text }], baseUpdatedAt? }`) writes them into the
translation's draft, marked as drafted by an agent; keys left out keep their text, and a draft
changed since is refused with CONFLICT. It never publishes: a person does, in Admin → Courses →
Translations. It's a write, so it's off until an admin turns it on. Lesson bodies are pages, for
`get_page_text` and `save_page_translation`. `check_course_import` takes the import's own input
(`{ platform, kind, file, title?, courseId?, match?, invite? }`) and returns its dry run: what
importing would add, the first rows and every row it can't use with why, writing nothing, and
the admin page to import from. It reads only, but it looks people up by address, so it has
`viewers: false`: the read-only demo viewer doesn't see it and is refused it (403). There's no
tool that imports: that stays a person's step, with the choice to invite.

The hook tools (PRD 105, `modules/agent-tools/hook-tools.ts`) are read-only, for a coding agent
debugging the buyer's hooks. `list_app_events` returns every event with its "sent when", whether
webhooks offer it and its sample payload. `list_hooks` returns the hooks registered in
`apps/server/src/app/index.ts` by event, with their time limit, last run and failures, and the
guards. `hook_runs` lists recent runs (filtered by `event` and `status`) or, given `runId`, one
run with every attempt. `list_jobs` (part B1) returns the scheduled jobs with their cron, time
zone, schedule in plain words, next due time, last run and failures; `job_runs` lists recent job
runs (filtered by `job` and `status`), each with its due time, whether it was manual, how long it
took and, for admins, its error and stack. Viewers get them too, without payloads, errors, stacks
or guard input, as in Admin → Developers. `list_hooks` also returns the tools in code (name,
title, audience, `writes`, time limit). See [Hooks and guards](hooks).

The feed tools (PRD 103, parts A, C1 and C2, `modules/agent-tools/feed-tools.ts`) call the feeds
service, as Admin → Store → Feeds does. `feed_health` (`{ feed? }`) returns every feed's
destination, counts and push status (with `pushHold` when sending stopped and waits for an
admin) and `byDestination` (feeds, rows, held and left out for each platform), or one feed's rules, its
products with their status, reasons and a link to fix each, and its first 10 rows and fetches,
so an agent can say what to fix. It never returns a feed's private address. `events_status` returns what's connected to Meta, Pinterest and TikTok (never a token),
the missing variables by name, each one's test code and pause, the queued, sent and failed
counts and the latest events across them, each with its platform. The writes
`create_feed` (`{ name, destination?, ... }`, Meta by default) and `update_feed_rules` (`{ feedId,
name?, destination?, rules?, titleTemplate?, descriptionTemplate?, labels? }`, only what's given
changes; a feed that sends changes to Meta's catalogue or Google's Merchant API can't move
until an admin switches sending off, and one that leaves Meta or Google drops its push state)
are off until an admin turns them on; they take no `push`, so a new feed never sends and
sending changes stays with an admin, as does sending again after a hold (no tool can). See
[Product feeds](product-feeds).

The link tools (PRD 148, part B2, `modules/agent-tools/link-tools.ts`) call the short links
service, as Admin → Links does, and name a link by its key or id. `list_links` (`{ q?, tag?,
archived? }`) returns up to 200 links with where each goes, its tags, health, swaps waiting and
30 days of clicks, scans and revenue; `get_link_stats` (`{ link, range? }` of 7d, 30d, 12m or
all) returns the stats page's numbers; `get_link_qr_code` (`{ link, size? }`) returns what the
code encodes, the SVG as text when it's small, the download addresses, and over MCP the PNG
itself as an image. They read counts only, so viewers get them. The writes `create_link`
(`{ destination, key?, title?, tags?, utm?, variant?, experiment? }`; no QR design, share
card, devices or rotation) and `set_link_destination` (`{ link, destination, at?, variant?,
experiment? }`: now, through the link's history, or a scheduled swap at `at`) are off until an admin turns them on, and audited as `link.created`,
`link.updated` or `link.swap_scheduled`. `variant` (PRD 149) pins the page's test to one
variant (`pinFor`; `experiment` names the test when the page has more than one), refused with
the test's variants listed when it doesn't fit; links read back their `variant` and a
`variantProblem` once its test ended. See [Short links and QR codes](short-links).

The license tools (PRD 150, part B, `modules/agent-tools/license-tools.ts`) call the license
service, as Admin → Store → Licenses does, and name a key by its id or the key itself (any
case, dashes or not). `list_licenses` (`{ q?, status?, source?, product?, page? }`, `source`
being `order` or `plan`) returns 25 keys a page with their status, product or plan, order and
buyer or workspace, activations and end date, and the counts per status; `get_license` (`{
license }`) adds its instances. A viewer gets them masked as the admin panel shows them. The
writes `disable_license` and `enable_license` (`{ license }`) are off until an admin turns them
on, and audited as `license.disabled` and `license.enabled`; disabling sends `license.revoked`
to hooks and webhooks, turning back on sends `license.reinstated` when the key works then
(not when its plan has ended), and a refunded key can't be turned back on. No tool makes a key. See [License keys](licenses).

`ad_returns` (PRD 103, part B, `modules/agent-tools/ad-tools.ts`, read-only, `{ days? }` of 7,
30 or 90) returns Admin → Analytics → Ads: Meta ad spend beside the Stripe revenue credited to
Meta visits (less refunds), return on ad spend, Meta's own reported purchases for comparison,
each day and by campaign with its ads, in the store's currency, with whether the import is
connected, the variables still unset (by name, never values), when it last imported and why it
last failed. Counts and sums only. See [Analytics](analytics).

`revenue_report` (PRD 127, `modules/agent-tools/revenue-tools.ts`, read-only, `{ months?,
plan?, currency? }` with `months` of 6, 12 or 24) returns Admin → Analytics → Revenue: MRR and
ARR now, paying customers, trials and past-due subscriptions, each month's MRR with its new,
reactivated, expansion, contraction and churned movements, MRR by plan, plan invoices, store,
course and gift takings less refunds with the newsletter's share, cancellation reasons and the
last whole month's churn. Its description states the definitions (a yearly price a twelfth a
month, active and past_due only, before discounts and tax). The latest movements come with
every organisation nulled: no customer is named. A viewer's call lists only the demo seed's
movements, as the page does. See [Analytics](analytics).

The store tools (PRD 93, parts C and D1, `modules/agent-tools/store-tools.ts`) call the store and its
orders, as Admin → Store does. `list_products` (the admin list's `q`, `status` and `page`) and
`get_product` (`{ product }`, an id or a slug) read the catalogue, with whether a digital product
has a file but never its address. `orders_summary` (`{ days? }`, 30 by default) returns orders
paid and takings less refunds by currency, how many wait to be fulfilled (and how many of those
oversold), bank payments processing and the ten latest orders by number, never who bought them.
The write `draft_product` is off until an admin turns it on: without `productId` it starts a new
draft product (title, description, kind, price, tags; audited `store.product_created`), and with
one it keeps the description as a suggestion beside the product's own (audited
`store.product_suggested`), which the editor shows for a person to use or dismiss; it can't
make a bundle. Part D1 adds bundles: the write `create_bundle` (`{ title, slug?, description?,
price?, items }`, each item a `productId` with an optional `variantId`, or a `courseId`, and a
`quantity`), off until an admin turns it on, starts a draft bundle (audited
`store.product_created`) and returns what its items cost bought separately; it takes no status,
and a nested bundle is refused. `bundle_results` (`{ days?, bundle? }`, read only) returns each
bundle's status, price, what its items cost separately, paid orders, units, takings by currency
and orders taken back, and the share of paid orders with a bundle. Part D2 adds a plan item to
`create_bundle` (`{ plan, months? }`: months of the plan, or without months its subscription
started at checkout) and `upgradeFloor` (the fair upgrade price's floor, null for off), and
each bundle's plan and floor to `bundle_results`. No store tool publishes,
prices an existing product, grants or takes back what a bundle gave, or refunds, cancels or
fulfils an order. See [Store](store).

The content tools (PRD 59) let an agent research and write answers and articles; nothing they
write is published. `list_answers` (`{ filter?: all|drafts|published|agent|stale, q?, limit? }`)
lists the library with each answer's staleness and marker, every topic with its counts, and the
gaps. `get_answer` (`{ answerId }` or `{ path }`) returns one answer with its sources, any
waiting revision and the `updatedAt` to send back. `draft_answer` (`{ answerId?, updatedAt?,
question, slug?, shortAnswer, body, topics?, sources, note }`) saves a new draft, replaces a
draft's text, or, on a published answer, stores a revision that waits for review (see
[Answers](answers)); a redraft needs `updatedAt` (400 without it, 409 `CONFLICT` when the answer
changed since). Topics are matched by name or slug and a new name adds one. `draft_article`
(`{ title, slug, description, preset: guide|post|plain, kicker?, lead, markdown, sources }`)
makes a new unpublished page from the article presets in `site-template/pages/articles.ts`, the
Article block first with the Markdown and its sources listed under it; a taken slug is 409.

Both write tools check links before they save anything (`refusedLinks` in
`contracts/src/agent-drafts.ts`). A Markdown link, image or next-step address must be one of the
site's own published addresses (pages, tools, answers, docs, `/sign-up`, `/sign-in`, read fresh
for each call through the `siteAddresses` service in `routes/index.ts`) or one of the draft's
listed `sources`; anything else is a 400 `INVALID_INPUT` naming the links. Whatever they write is
marked `agent_drafted_at` ("Drafted by an agent" in Admin → Answers and Admin → Pages, and in
both editors) until a person edits or publishes it. Admin → Answers hands over the prompts: a
refresh prompt on each stale answer and "Draft with an agent" for a new one.

The import tools (PRD 66) move a buyer's existing marketing site (Framer, Webflow, WordPress)
into this one. The server fetches nothing: the agent reads the old site itself. `list_blocks`
(no input, reads only) returns the import catalogue, `importBlocks` in
`packages/contracts/src/site-import.ts`: 14 site blocks (`PageHero`, `FeatureGrid`, `FaqList`,
`Article`, `LetsTalk` and the rest), each with what it's for, its props as JSON Schema and an
example that fits, plus short instructions. A list holds as many items as the editor's does
(`blockListLimits` in `contracts/src/site.ts`, which the block definitions use too).
`import_page` (`{ sourceUrl, title, slug, description?, nav?, sections: [{ block, props }] }`,
1 to 40 sections) builds the page from those blocks with `buildContent`, the way the site
template does, and saves it through `pages.create` as a new unpublished page with
`imported_from` set to `sourceUrl` and the agent marker. Each section's props are checked
against its block's strict schema, so a misfit is a 400 `INVALID_INPUT` naming the field
(`sections.1.props.items.1.title: FeatureGrid: …`), and so is an unknown prop, a `javascript:`
link, a link with whitespace or a control character, or an `http://` image. `PageHero` is always
the near-black band (an older call's `variant` is accepted and changes nothing): its `kicker`
shows over the title, and an `image` sits behind it under a dark shade. A page that opens with
`PageHero` or `LegalText` gets the header floating over that band (`importNav`); any other page
leaves room for it on white. Images must load over https: an image path on the old site
(`/wp-content/team.jpg`, in a `src` or a Markdown image) becomes its full address on
`sourceUrl`'s host, and is refused when that host is `http://`. A slug already in use, by a page
or by an old address that redirects, is a 409 `CONFLICT`; nothing on the site is changed (a
person's new page still takes an address over from its redirect). Links are kept as given and
images stay where they are; the result counts them as `imagesOnOldSite` (`oldSiteImages`:
every absolute image whose origin isn't the site's own, so the old site's CDN, such as
`cdn.prod.website-files.com`, `framerusercontent.com` or `i0.wp.com`, counts too). It never
publishes. Admin → Pages marks the page "Imported" and the editor lists those images (see
[Site editor](site-editor)). Admin → Pages also has "Import with an agent", which hands over the
prompt, the tool's mode and the connect command.

**Reusable components (PRD 78, part A)** (`modules/agent-tools/component-tools.ts`). Two
admin tools only read: `list_components` returns each component's id and name, its props (key,
label, kind, options), its variants (id, name, whether it's a draft, note, how many settings it
changes), whether its draft has unpublished changes and where it's used (each page's instances,
whether its live copy has one, and `elsewhere`: how many started and draft split tests,
audiences and page templates hold one). Props whose layer was removed from the main (kept in
the draft for an undo, `activeProps`) aren't listed, and an instance can't set them. A deleted
component isn't listed; `get_component` (`{ componentId }`) returns one as the
editor has it, its draft: the tree, props, variants with their overrides, and usage. An
`import_page` section can be a `ComponentInstance` (`{ block: "ComponentInstance", props: {
component, variant, values } }`): `checkPlacedInstances` refuses an unknown component, a
variant it doesn't have, an unknown prop or a value of the wrong kind with a 400
`INVALID_INPUT` naming the section, and the page holds the instance by reference, like one
placed in the editor. Agents can't make, publish or delete a component. They can add draft
variants to one for a design task (below), and nothing else.

**Explore's design tasks (PRD 109)** (`modules/agent-tools/design-task-tools.ts`). An
admin asks for variants of a component in Admin → Design → Explore, and their own agent does the
work; the server calls no model. All four tools are admin-only and refuse viewers too.

- `list_design_tasks` (reads) returns the open tasks, oldest first, and closed ones with files
  the admin discarded, whose prompt only asks the agent to delete them. Each has its component
  (`target`, name), the preset, the count, the admin's words and a prompt that says what to do.
  Part B adds the files attached, the ones the admin discarded (the prompt says to delete them
  first) and, for an `apply` task, the variant file to make the baseline (`applyFrom`).
- `get_component_context` (`{ taskId }`, or `{ target }` without a task; reads) returns everything
  about the component in one call:
  - a reusable component's layers, props, variants and each block's props schema;
  - a code component's file, line, props and the `<name>.variants/` folder its variants go in;
  - for either, its states, the tokens file, the site's draft styles, where it's used, and the
    task's images.

  The images are the reference to match and screenshots of the view. Over MCP they come back as
  image content blocks beside the JSON, up to 4 MB in all. REST answers carry only their
  admin-only URLs.
- `save_component_variants` (`{ taskId, variants | files, baseUpdatedAt? }`, writes) saves what
  the agent made:
  - For a reusable component, it saves variants: each a name, a one-line rationale (`note`) and
    overrides on the main's layers. They're checked layer by layer (`applyOverrides`), then
    saved as draft variants through the components module, whose checks every component save
    goes through (`componentDataSchema`, `unsafeComponentLink`). A missing layer, a value of the
    wrong kind, a style the editor can't draw or a refused link is a 400 that saves nothing. A
    name that's taken gets a number.
  - For a code component, it saves files: paths of `<slug>.tsx` files inside the component's
    variants folder, attached to the task. The component's view draws them beside Current (part
    B).
  - For Try a new feature with no component (part B), it saves the new component's own file:
    one `.tsx` in `packages/ui/src/components/` or `apps/web/src/features/<area>/` (not
    `features/design/`, a workshop or a test), named by its export. Its workshop file goes beside
    it, listed in `uiWorkshopFiles` or `featureWorkshopFiles`, and the task links to it in the
    workshop once the build has it.
  - An `apply` task (an admin's Apply on a code variant, part B) takes nothing: the agent makes
    the file the baseline on its branch, deletes the variants folder and sets the task done.
  - No page changes until an admin applies a variant and publishes it. Audited as
    `component.variants_saved` (or `design_task.updated` for files).
- `update_design_task` (`{ taskId, status, note?, prUrl? }`, writes) sets `in_progress`,
  `needs_input` (with the agent's question as the note) or `done`. A task the admin closed
  answers 409, except `done` on one listed for its discarded files, which drops them and leaves
  it closed. Done drops the files the admin discarded from the task. `prUrl`, one https address,
  is for an Open a pull request task only (400 on any other): its review board links it.

See [Design workspace](design-workspace).

**Ship (PRD 112, part B)** (`modules/agent-tools/ship-tools.ts`). Ship's **Open a pull request**
makes a design task with the `ship` preset for the admin's own agent; the site holds no GitHub
token. Both tools are admin-only and refuse viewers too.

- `get_review_bundle` (`{ taskId }` or `{ board }`, reads) returns what the pull request needs:
  the board's brief, state and link, each change with its open, compare and screenshot links, the
  code changes with their files, the notes resolved, and a title and markdown description. Over
  MCP the 1280 px before and after come inline as images, up to 4 MB. A task without a board
  bundles the code changes and notes since the last ship. Any other kind of task answers 400.
  The agent then commits, pushes and opens the pull request with its own tools and reports the
  address with `update_design_task` (`prUrl`).
- `write_review_brief` (`{ board, brief, version? }`, writes) writes a board's brief: a new
  version, which needs approving again. Refused (409) once the board is published, or if it has
  moved past `version`. Audited as `review_board.updated`, beside `agent_tool.called`.
- No tool approves or publishes a board, or changes Ship's settings: only a person does.

**Notes on components (PRD 111, part A)** (`modules/agent-tools/annotation-tools.ts`). Admins pin
notes on components in Admin → Design, and **Fix with agent** turns each into a design task
(`preset: "fix"`) that names its note. All three tools are admin-only and refuse viewers too.

- `list_annotations` (`{ component?, status?, taskId? }`, reads) lists the notes that aren't
  resolved, or those in one status, on one component, or made into one task. Each has the part
  it's pinned on, the state, width and theme, the words and replies (a mention reads
  "@someone"), its status and links to the note and, once ready, its review.
- `reply_to_annotation` (`{ annotationId, text }`, writes) replies as the admin whose token it is.
- `mark_annotation_fixed` (`{ annotationId, note? }`, writes) says it's fixed: the note shows
  Ready to review and stays open, and the note is posted as a reply.
- Agents can't resolve or delete a note. There's no such tool, a `resolved` field is refused
  (400), and an agent's token can't reach the panel's routes (401). Audited as
  `annotation.replied` and `annotation.marked_fixed`, beside `agent_tool.called`.

An imported page's old address can redirect to it in one step: `POST
/api/admin/pages/{pageId}/import-redirect` (admin, audited as `page.import_redirected`) adds
`importOldPath(imported_from)` (the old URL's path, trailing slash dropped, percent-escapes
decoded the way the server's router reads paths, so `/über-uns` matches) to the same
`page_redirects` table renamed pages use (see [Search engines](seo-and-crawlers)), so it answers
301 once the page is published. It answers 400 for a page that wasn't imported, and 409 when the
old path is the page's own address, `/`, a reserved path, one of the API's (`backendPath`:
`/api`, `/r/*`, `/health`, `/openapi.json`, `/docs/api`, the RSS feeds), a language prefix, a
file, another page's address, or already redirects to another page. Saving the same redirect
again is fine, and an address that differs only in case (`/Pricing` for `pricing`) is the page's
own.

Answers translate the way pages do (PRD 60). `get_answer_text` (`{ answerId }` or `{ path }`, and
`language`) returns the answer's question, short answer and Markdown body as `fields` (`key`,
`label`, `text`, and `translated` where a translation differs), the translation's status and
`outdated` fields (the original's edits since it was translated), short instructions and
`baseUpdatedAt` (null before there's a translation). `save_answer_translation` (`{ answerId,
language, fields: [{ key: question|shortAnswer|body, text }], baseUpdatedAt }`) writes the
translation's draft, starting it when there's none, marks it "Drafted by an agent" and never
publishes. A field whose links, images or bare web addresses differ from the original's is a
400 `INVALID_INPUT` naming the addresses, so a translation can't point anywhere new, not even at
`/fr/...`. They're compared as the page renders them, counted per use, in any order
(`renderedTargets` and `linkChanges` in `apps/server/src/modules/agent-tools/links.ts`): each
use of a reference link counts as its definition's address, an image reference as an image, and
a definition nothing uses counts for nothing. In-page anchors aren't compared; each must point at
a `##` or `###` heading of the translated body (save the body in the same call when its headings
change). A stale `baseUpdatedAt` is a 409 `CONFLICT`. Publishing an agent's draft needs the
`baseUpdatedAt` a person saw, so nobody publishes it unread. `draft_answer`'s guard is unchanged:
it still checks every definition's address, used or not. The translation editor's "Translate
with an agent" section hands over the prompt and the connect command (see [Answers](answers)).
Public docs have no tool that writes: an agent translates a doc by adding
`docs/public/<code>/NN-slug.md` in the repo (see [Search engines](seo-and-crawlers)).
`docs_coverage` (`{ kind?, limit? }`, admin, reads only; PRD 117) returns what the public docs
don't cover yet, per kind, as covered of total with the uncovered keys and the frontmatter line
that covers them, and the stale docs with the changes to their sources, for an agent picking docs
work (see [Public docs](public-docs)).

Glossary terms translate the same way (PRD 96 part B). `get_glossary_term_text` (`{ termId }` or
`{ path }`, a translated address included, and `language`) returns the term's name, aliases,
short definition and body as `fields`, with the translation's words, status and `outdated`
fields and `baseUpdatedAt`. `save_glossary_term_translation` (`{ termId, language, name?,
aliases?, shortDefinition?, body?, baseUpdatedAt }`) writes the draft with the same link guard
and anchor check as answers, refuses a name or alias another term has in that language
(`NAME_TAKEN`), and never publishes (see [Glossary](glossary)).

The site's status (PRD 92): `get_site_status` (no input, reads) returns the mode (`live`,
`coming-soon` or `maintenance`), the launch or back-by time as ISO with a label in the site's time
zone, who changed it and when, the editor paths of the coming soon and maintenance pages, and the
pages that stay open. `set_site_status` (`{ mode, launchAt?, backBy? }`, `siteStatusInputSchema`)
switches it through the same `set` the admin route uses, so the same checks apply (times in the
future, within a year, only on their own mode), and records `site.status_changed` with `source:
"agent"`. It's marked destructive, and its description tells the agent to switch only when an
admin asks in so many words: an agent can put the site in maintenance before a migration and bring
it back after. A deploy goes through while it's in maintenance: Caddy answers the web service's
health check itself (`healthcheck.railway.app` and `/healthz`, see [Deployment](deployment)), so
the 503 every page gives never fails it. Viewers can read the status but never switch it.

The status page (PRD 72, `status-tools.ts`, admins only): `get_status` (no input, reads)
returns what `/status` shows now (the overall line, each component's state and 90-day uptime,
open and recent incidents) and, for admins, each check's failures and why it last failed.
`draft_incident_update` (`{ incidentId?, title?, impact?, components?, status, message }`)
drafts a new incident (no `incidentId`, so a `title` is needed and the status can't be
`resolved`), an update to an open one, or its resolution (`status: "resolved"`). It has
`needsApproval`, so every call waits as a proposal. Nothing reaches `/status` or its feed until
an admin approves it, and then it's posted as that admin with the same `status.incident_*`
audit entry as Admin → Status. An incident that's missing or already resolved fails the
approved run (`NOT_FOUND`, `CONFLICT`). See [Status page](status).

The bookings tools (PRD 153 part B, `booking-tools.ts`, admins only) read what Admin → Bookings
shows. `list_bookings` (`{ when? }`: `upcoming`, the default, or `past`) lists up to 200 with the
booker, their note, the price and the store order, and for one booked from a package of
sessions (part B2) its `creditId`, `packageTitle` and whether a cancellation gave the session
back (`creditBack`); its price is then 0. `get_booking` (`{ bookingId }`) reads one
(`NOT_FOUND` for an id that doesn't exist); `list_booking_types` lists the types with their
reminders; `list_booking_packages` (`{ packageId? }`) lists the packages with how many bought
and the sessions left, or with `packageId` one package's buyers, each with sessions used and
left, until when and the order; `get_booking_availability` (`{ type? }`, a type's id or slug)
reads the host's zone, weekly hours, time off and calendar (connected, last read, last error, busy times to come), and
with a type its open times as its booking page offers them (60 at most, and how many more). A
viewer reads bookers masked through `bookingShown` and buyers through `creditShown`, and never
the calendar's address (no one does: only its host is returned, and a viewer gets "Hidden in the demo" for that too).
`cancel_booking` (`{ bookingId }`) has `needsApproval`, so it's off by default and every call
waits as a proposal. Approved, it cancels the booking as that admin, as Admin → Bookings'
Cancel does: the booker is emailed, a paid booking is refunded in full through Stripe, and
`booking.cancelled` is recorded with the tool's call. Nothing here makes or moves a booking, or
changes hours, types, packages or the calendar. See [Bookings](bookings).

The newsletter tools (PRD 100, `newsletter-tools.ts`, admins only) let an agent write issues but
never send one. `draft_post` writes a new draft (title, Markdown body, an optional `paidBody`
below the paywall break with its `access` lock, topics, delivery, subject, preview line, SEO and
segment, and from part B a second subject `subjectB` with a `subjectTest` of
`{ sample, waitHours }`, and from PRD 120 a `poll`: a question, 2 to 10 answers, `multiple`,
`closesAt` and `results` "voters" or "admins"); `update_post` edits a draft with the `updatedAt` it last saw (a stale one is a 409
`CONFLICT`, and a scheduled, published or archived post is refused). Both run the same link
guard as answers: a link must be a published page on this site or a URL in `sources`. Both
answer with the post's `poll` and its answers' ids: an edit that sends a kept answer without its
id deletes that answer's votes, and `poll: null` removes the poll. A post an
agent drafted is marked "Drafted by an agent" in Admin → Newsletter until a person edits it.
`schedule_post` (`{ postId, at }`) only puts a time forward: the post stays a draft with a
schedule request, audited as `newsletter.schedule_requested`, and an admin confirms it in the
editor after the pre-send check and a test. `post_results` reads a send's results (opens counted
with Apple Mail privacy opens and machine opens apart; its note says to compare posts by clicks;
from part B also a subject test's two subjects and winner, and the revenue the post's readers
brought, first and last touch; from PRD 120 its poll's votes per answer, on the site and from
the email), and `newsletter_health` reads the sender: provider, the domain's records and what to add, why
sending is blocked, the warm-up's cap, the 30-day complaint rate and suppressions by reason.

Part C2 adds two, in `post-translation-tools.ts`. `get_post_text` (`{ postId, language }`, read
only) returns a post's words for translating, field by field (title, subtitle, body, the part
below the paywall break, the search title and description: key, label, the original, the
translation so far and its length limit), with the translation's status, `outdated` (fields
whose original changed since), `baseUpdatedAt` and instructions. Admins see the paid part
because they write it; it reaches readers only through the lock. `save_post_translation`
(`{ postId, language, fields: [{ key, text }], baseUpdatedAt? }`) writes them into the draft,
marked as drafted by an agent; keys left out keep their text, a draft changed since is refused
with CONFLICT, and a field whose links or images differ from the original's (added, dropped or
changed, PRD 60's rule) is refused with the addresses. It never publishes: a person does, in the
post editor's Translations panel, and the answer links there. It's a write, so it's off until an
admin turns it on. See [Newsletter](newsletter).

The email design tools (PRD 146, part C, `email-design-tools.ts`, admins only) build an email's
design the way the canvas does, by its key: `account:<kind>` (an account email, such as
`account:resetPassword`), `post:<id>` (a newsletter draft or campaign), `template:<id>` (a saved
template) or `automation:<flowId>:<stepId>`. `list_emails` (reads) is every email that can be
designed, with its key and its editor's address. `get_email_design` (reads) is one email's
subject line, preview text and blocks in order (id, type, parent, settings, and `locked` with why
when it can't be removed), the `{{variables}}` it can use, what Checks finds wrong and the
`updatedAt` to send with a change. `insert_email_block` adds a section to the email (`parent:
"ROOT"`) or a block to a section or column; `update_email_block` changes a block's settings and
the subject line or preview text; `remove_email_block` removes a block. Each takes `updatedAt`
(an older one is a 409 `CONFLICT`), saves as the canvas does (an account email's change is its
draft, which sends only once someone publishes it in the editor), keeps a version in the email's
History, and answers with the new `updatedAt`, what Checks finds and the editor's address. An
account email's action button and message are locked: neither can be removed (nor a section or
row holding them), and the button's link can't change, only its words. The footer stays too.
`check_email` (reads) is Checks' list, with "Add a subject first." for an account email without
one. `send_email_test` sends the saved email (an account email's draft with sample values) to
the caller's own address; a saved template doesn't send by itself. A post that's scheduled, sent
or written in Markdown is refused (`FORBIDDEN`, or `INVALID_INPUT` with how to start a design
in the editor). The writers are off until an admin turns them on, and the read-only demo account
reads only. See [Email](email).

The community tools (PRD 102, part A2, `community-tools.ts`) read the community and draft for
it; agents never post as anyone. `community_digest` (admins, reads) is the last seven days
across every space: posts, replies, active members, new voices, the five most active posts with
their addresses, and how many reports and held posts wait. The read-only demo gets a member's
post with its author, title and excerpt masked, and a sample post with its words but its
author (a real admin) masked. `draft_community_post` (admins,
writes, off until turned on) keeps a draft in a space by its address (`space`, `title`, Markdown
`body`, `question`, and from PRD 120 an optional `poll` with `anonymous` too; a title is needed
outside discussion spaces, and at most 50 drafts wait), and answers with
`review: "/admin/community#drafts"`, where an admin publishes it as their own post, poll and all.
`community_poll_results` (PRD 120; admins, reads) takes a post's id and returns its poll's
votes per answer, how many voted, whether it has closed and, unless it's anonymous, who chose
each answer; the read-only demo account gets the counts with no names.
`community_moderation_queue` (any signed-in user, reads) is the queue for the spaces the caller
moderates: reports grouped per post with reasons and notes, never who reported, whether each was
sent to admins, held posts and mutes; someone who moderates nowhere is refused.
`community_moderate` (admins, writes, off until turned on) hides, unhides, deletes, restores,
approves, declines or dismisses a post's reports, with the same checks and outcomes in the bell as
the queue. It's for admins only, since an agent's writes act as an admin.
`create_community_event` (part B; admins, writes, off until turned on) makes an unpublished
event in a space by its address: a title, start and end with an offset, an IANA time zone, a
place (online with a meeting or stream link, or in person with an address), and optionally a
Markdown description, a capacity and a host's user id. It's checked like Admin → Events'
form (`communityEventDraftSchema`, which has no `published`), audited as
`community.event_created`, and answers with the event and `review:
"/admin/events/<id>"`, the event's page in Admin → Events, where an admin publishes it.
`community_levels` (part C; admins, reads) is the community's levels: the nine names and the
points each starts at, what each kind of contribution earns, the daily reaction cap and the
leaderboard switch; with `member` (a user id or email) it adds where they stand, their points
by kind, level and last 50 corrections (`memberPoints`). `community_set_levels` (admins,
writes, off until turned on) changes any of those: what's left out keeps its value, `points`
can name one kind, and names and thresholds are given whole. The merged levels are checked with
`communityLevelsSchema`, the same schema as Admin → Community → Levels (a bad one is
`INVALID_INPUT` naming the field), saved with that card's `saveLevels`, audited as
`community.levels_updated` with the settings that changed, and the answer has the saved levels
and `changed`. `community_correct_points` (admins, writes, off until turned on) adds or takes
away points with a reason, as Members' points does (`pointAdjustmentInputSchema`, the same
`adjust`), audited as `community.points_adjusted` on the member. A member found by email is
matched whole, ignoring case; the read-only demo account finds by email only the demo's people
and itself, reads a real member's points masked, and is refused the writes. The read-only demo
account gets the digest and queue masked like the community (`communityView`). See
[Community](community).

The event tools (PRD 147, part C3, `event-tools.ts`) are for admins and go through Admin →
Events' own services. `create_event` (writes, off until turned on) drafts an event for anyone
(the default), unlisted, or a space's members by the space's address
(`eventDraftInputSchema`), always unpublished, audited as `community.event_created`; the answer
has its id, `/events/<slug>` address and `/admin/events/<id>` to review it. `publish_event`
(writes, off until turned on) publishes it, this date or this and the later ones of a series
(`applyTo`), as Publish does, audited as `community.event_updated` with `{ published: true }`;
publishing a published event changes nothing. `get_event_report` (reads) is an event's report
(tiers, days, revenue less refunds, discounts, sources, campaigns, check-in and no-shows), or,
without an event, every event's over the last 7, 30 or 90 days (`createEventReports`).
`list_event_attendees` (reads) is the People tab's list filtered as there (`q`, `tier`, `in`),
500 rows at most with a `total`. The read-only demo account reads the report whole (it has no
buyer) and the attendees masked like the People tab (`communityEventsView`), and is refused the
writes. `list_event_designs` (reads) lists the event page designs (PRD 155, part C): each one's
id, name, whether it's the default or a draft, and how many events chose it, with how many
follow the default. `choose_event_design` (writes, off until turned on) sets an event's design
by the design's id or name, or `default`, for this date or this and the later ones of a series
(`applyTo`), as the Page design card does; audited as `events.design_chosen`. See
[Events](events).

The comment tools (PRD 101, part B, `comment-tools.ts`) are for admins. `list_comments` (reads)
is every comment on lessons and posts, newest first, filtered by state (or `reported`), lessons
or posts, one lesson's or post's (`target`), and words. `comment_moderation_queue` (reads) is
the held and reported ones, longest waiting first, with why each was held and the reports'
reasons and notes, never who reported. `moderate_comment` (writes, off until turned on)
approves, hides, unhides, deletes, dismisses the reports on, pins or unpins a comment, audited
like Admin → Comments. `summarise_feedback` (reads) is one lesson's or post's published comments
as plain text from the last 90 days (or `days`), most hearted first, marked when they ask
something or come from its teacher or author, for drafting its update. The read-only demo
account gets them masked like the site (`commentsView`). See [Members' home](members-home).

The support tools (PRD 142, `support-tools.ts`) let the owner's agent answer support under a
name the owner gives it. `list_support_conversations` (reads) is the inbox by status (default
open), assignee (`me`, `none` or a teammate's id) and `since`, each with `handedOver`,
`draftWaiting` and `agentAnswering`, and support's agent mode and name.
`read_support_conversation` (reads) is one conversation oldest first, the team's notes marked
`internal: true` and the agent's own replies `byAgent: true`, with the customer's panel and any
draft. `search_help` (reads the site's own words, `demo: "content"`) searches the public
docs and published Answers and gives absolute links. `draft_support_reply` saves a draft above
the composer (a new one replaces the one waiting); `send_support_reply` sends under the agent's
name with support's agent On, and saves a draft under Approval (`sent: false`);
`resolve_support_conversation` resolves, with On only; `draft_answer_from_conversation` drafts an
answer from a resolved conversation with names, emails and numbers taken out, marked "Drafted by
an agent". The writers refuse (`CONFLICT`) a conversation someone on the team has, a blocked
contact's, and one whose customer asked for a person.
`list_support_saved_replies` (PRD 143, reads) is the team's saved support replies, each with its
id, title and words, `{first_name}` left in for the agent to fill with the customer's first name
(or "there"), so the agent answers the way the team does. See [Support chat](support).

## How it works

**The registry.** Tools are defined in code with `defineTool` (`registry.ts`): a snake_case
`name`, `title`, `description`, `audience`, a Zod `input` schema (always an object),
`annotations` (`readOnlyHint`, `destructiveHint`, optional `idempotentHint`, `openWorldHint`) and
an async `handler(input, { session, headers })`. Two optional fields are for reads that cost
money: `viewers: false` hides the tool from viewers and refuses their calls (otherwise viewers
may use any tool that only reads), and `limit` (`{ limit, windowMs }`) counts calls per user on
top of the shared limits, answering 429 `RATE_LIMITED` with `retryAfter`. `startingTools(services)` in `tools.ts` returns
the list. `createRegistry` checks it once at start-up and throws on a name that isn't snake_case,
a duplicate name or a non-object input. Inputs are served as JSON Schema draft 2020-12 through
`z.toJSONSchema`.

**Tools in the buyer's code** (PRD 105, part C1; `app-tools.ts`). `createAgentTools` adds the
`tools` from `apps/server/src/app/index.ts` (through `services.appEvents.app`) after the
starter's and `get_proposal`, and throws at start-up if one has a starter tool's name (the
buyer's start with `app_`, which no starter tool does). `asAgentTool` makes each a registry
tool whose handler calls the buyer's `run(input, ctx)` within its time limit (30 s unless
`timeoutMs` says) with `ctx.user` (the session's user with `role`), `ctx.organizationId`
(`callerOrganization`: the active organisation only while the caller is still a member of it,
else the one they joined first, else null; a token's session has none), `ctx.db`,
`ctx.logger`, `ctx.entitlements`, `ctx.requireEntitlement(feature)` (on that organisation) and
`ctx.signal`. Everything else is the registry's: listing by audience and setting, the steps
under "Calling", approval, logging and the audit entry. A `ToolError` from `run` is an
`AgentToolFailure` and reaches the agent as it is; anything else, an `HTTPException` too,
becomes `INTERNAL_ERROR` with no message, logged once on the server with its stack (by
`runTool`, which hands the registry an `AgentToolFailure`, so `outcomeOf` doesn't log it
again). A result JSON can't hold fails the same way before the call is logged as a success.
Past its time limit a tool that reads answers `TOOL_ERROR` 503 "try again shortly"; one that
writes answers `OUTCOME_UNKNOWN` 504, since its code can't be stopped and may still finish: the
error is an `UnsettledWrite`, whose `wrote` settles true if it does, and `run` audits it then
(the late finish is logged either way). `defineApp` refuses a tool that writes with the
`public` audience, since `run` audits a write only with a session.
`callAppTool(app, name, input, { user })` in `modules/hooks/testing.ts` runs one in a test as
a fake user through the same audience, viewer and input checks (`admit`).

**Who is calling.** `routes.ts` builds an `AgentCaller` for each request: the Better Auth session
(looked up only when a `Cookie` header is sent), the headers and the client address.
`audienceOf` turns the session into an audience: no session is `public`, `admin` and `viewer`
roles are `admin`, anyone else signed in is `user`. Viewers are read-only: listing leaves out
tools that write, and calling one answers 403 `FORBIDDEN`. What a viewer gets back has real
people masked (PRD 114), in `run()`, so REST and MCP answer alike: emails, people's names,
addresses and browsers by default, or only who did what for a tool with `demo: "content"`,
which reads the site's own words (pages, answers, forms' questions, the handbook). A tool whose
result holds what people wrote, such as `list_form_submissions`, masks it in its handler with
`privacyFor(session.user)`. The rule and the sweep that checks every tool are under "Demo
privacy" in [the admin panel's page](22-admin-panel.md).

**Personal access tokens (PRD 46).** `POST /api/mcp` also takes `Authorization: Bearer sst_…`, a
token the user makes in Account → Tokens. Better Auth's API key plugin (`@better-auth/api-key`,
table `apikey`) stores them hashed. `tokenCaller` in `routes.ts` builds headers with
`personalTokenHeaders(token)` from `modules/auth/auth.ts`: the token plus a per-process secret
made at boot. The plugin's `customAPIKeyGetter` only reads a token when that secret is present,
so a token becomes its user's session inside MCP tool calls (which pass `caller.headers` to
Better Auth, as `listOrganizations` does) and nowhere else: sent to any other route, or as
`x-api-key`, it is ignored. A token that is wrong, expired, revoked or whose user is banned gets
401 with `WWW-Authenticate: Bearer error="invalid_token"`; a bearer value without the `sst_`
prefix gets the same. Tools run with the user's role, so an admin's token reaches admin tools.
The plugin's own rate limit is off (the MCP limits apply) and `lastRequest` records the last use.
Making, changing or revoking a token is refused while impersonating
(`middleware/admin-security.ts`), and making and revoking one is audited for every user
(`user.token_created`, `user.token_revoked`, with the token's name and id, never the token).

**Settings.** A row in `agent_tool_settings` overrides a tool's default: `enabled`,
`requires_approval` and an optional `description` (up to 1,000 characters; null or empty restores
the one in code). Without a row a tool is enabled when `readOnlyHint` is true. The mode is derived:
off when not enabled, approval when enabled and `requires_approval` on a tool that writes, else
on. `enabled: true` without a mode means on. Read-only tools can't be set to approval (400).
A tool defined with `needsApproval: true` (`draft_incident_update`, `cancel_booking`) is always in approval mode
when it's enabled, whatever `requires_approval` says. `enabled: true` turns it on in approval
mode, `mode: "on"` is refused (400, "This tool always waits for an admin's approval"), and
Admin → Agents offers only Off and Approval for it (`approvalOnly` in the admin list).
A tool defined with `noApproval: true` (the job tools) is the other way round: `modeOf` never
reads approval for it, `mode: "approval"` is refused (400, "This tool only changes the job
queue, so it's off or on"), and Admin → Agents offers only Off and On (`noApproval` in the admin
list). Changes apply on the next listing everywhere.

**Proposals (PRD 51).** A call to a tool in approval mode passes every check below (rate limits,
enabled, audience, input) and is then stored in `agent_tool_proposals` with its input, the caller
and the source, instead of running. A proposal of one of the buyer's tools also keeps where it
was asked from: the organisation (`callerOrganization`, as a direct call would act in), and the
caller's address and browser for the audit entry (`organization_id`, `ip_address`, `user_agent`,
in `0085_proposal-asked-from.sql`; empty for starter tools, which never run as the asker). The
agent gets `{ ok: true, result: { status: "pending", proposalId, message } }`, and the tool's listed description ends with a note saying it needs
approval. `onProposal` raises the `agent.proposed` admin alert (PRD 48). An admin approves at
Admin → Agents: `approve` marks the row decided first (an `UPDATE … WHERE status = 'pending'`, so
two admins can't run it twice), re-parses the stored input and runs the handler **as the
approving admin**, not the agent's user, so it can never do more than the person who said yes.
The buyer's tools (PRD 105, part C1) are the exception: their `run` acts for `ctx.user`, so an
approved call runs **as the person who asked**, checked again first (`proposer` loads them;
gone or banned is 403 `FORBIDDEN`, and `admit` runs again, so a role they've lost fails it with
its reason), **in the organisation they asked from**: `stillIn` checks they're still a member of
it (403 `FORBIDDEN` "no longer a member of the organisation they asked from" if not; it never
falls back to another), and `run` hands it to the tool as `ctx.organizationId`. A proposal
asked with no organisation runs with none. Its audit entry names them as the actor with
`approvedBy` (the admin's id and email), the organisation in `organizationId`, and the address
and browser they asked from when those were kept, never the admin's. The approval's own entry
(`agent_proposal.approved`) has the outcome in its details (`status`, and `errorCode` when it
failed), so a refused run is in the log too. The result (or the error, leaving the row
`failed`, or `unknown` for `OUTCOME_UNKNOWN`) is stored and the write is audited as usual.
Declining stores an optional reason (up to 500 characters) and never runs the tool. A pending
proposal older than 7 days reads as `expired` and can't be decided. `get_proposal` lets an agent
read the outcome: admins see any proposal, others only their own (anything else is 404).
The read-only demo account reads a proposal's input and result through the strict allowlist
(`proposalShown`, `agent-tools/privacy.ts`, PRD 114): a tool names its own keys, so only ids,
counts, the product's codes, masked emails and initials stay, and every other string reads
"Hidden in the demo". Proposals are pruned after 30 days with the call log, since they hold inputs. A proposal whose
id starts with `sample_` is the demo tour's sample data (PRD 56, see the admin panel page): it
can't be approved or declined (409), and the screen labels it and disables both buttons.

**Listing** (`service.list`) returns the tools the caller's audience may use that are enabled,
with any description override applied. Disabled tools are never listed.

**Calling** (`service.call`) checks, in this order:

1. Rate limits: 60 calls a minute per signed-in user and 120 per address (an IPv6 address by
   its /64, `addressBlock`), both counted for every call (429 `RATE_LIMITED` with
   `Retry-After`). MCP's `initialize` and `server/discover`, and a signed-out caller's
   `tools/list`, count against the same limits.
2. The tool exists and is enabled. A disabled tool answers 404 `NOT_FOUND`, the same as a missing
   one.
3. The audience: 401 `UNAUTHORIZED` when signed out, 403 `FORBIDDEN` for a non-admin calling an
   admin tool, and for a viewer calling a tool that writes (or one with `viewers: false`).
4. The input against the Zod schema: 400 `INVALID_INPUT` with the first issue's path.

Steps 3 and 4 are `admit` in `registry.ts`, which `callAppTool` uses too.

Then the handler runs. An `AgentToolFailure` thrown by a handler keeps its code and status. An
`HTTPException` from a service maps to the matching code (400, 401, 403, 404, 409, 429); a 5xx
becomes `TOOL_ERROR` 503 with a fixed message, and any other error becomes `INTERNAL_ERROR` 500,
so internals never reach an agent. (The buyer's tools never get that far: `runTool` turns
anything but a `ToolError` into `INTERNAL_ERROR` itself.) `OUTCOME_UNKNOWN` 504 is a buyer's
tool that writes past its time limit. Every call past the rate limits is written to
`agent_tool_calls` through `analytics.record` (the one logging seam in `service.ts`; the module is
`modules/mcp-analytics/`), a tool that doesn't exist or is switched off too (`unknown_tool`), and
one the caller may not use (`forbidden`). Each row has the tool, user, audience, source (`api` or
`mcp`), ok, duration and error code, plus the client, harness, protocol, error type, a redacted
error message, the caller and session keys, and the input's key names (see "MCP analytics"
below). The input's values are kept only with full capture on. The server's hourly upkeep
(`agent-tools/prune.ts`, started in `src/index.ts` and claimed in `job_runs` so one server runs
it) rolls finished days up, then deletes calls and proposals older than 30 days, 5,000 rows a
statement. No request rolls up or prunes.

**Rate limits.** On top of the per-call limits above, `GET /api/agent/tools`,
`POST /api/agent/tools/{name}` and `POST /api/mcp` share the address limit of 240 requests a
minute (`requestLimit` in `routes.ts`), an IPv6 address counted by its /64 so stepping through a
block doesn't reset it. All counters live in memory, per server process.

**REST endpoints** (all in the OpenAPI document under "Agent tools"):

| Route | Who | What |
| --- | --- | --- |
| `GET /api/agent/tools` | anyone | `{ tools }` for this caller, `Cache-Control: private, no-store`, `Vary: Cookie` |
| `POST /api/agent/tools/{name}` `{ input }` | per tool | `{ ok: true, result }` or `{ ok: false, error: { code, message, requestId } }` with the status above |
| `GET /api/admin/agent-tools` | admin | every tool with its setting, `writes`, and calls and errors over 30 days |
| `PATCH /api/admin/agent-tools/{name}` `{ mode?, enabled?, description? }` | admin | changes a setting; `mode` (`off`, `approval`, `on`) wins over `enabled` |
| `GET /api/admin/agent-tools/proposals?status=&limit=` | admin | proposals newest first (`pending`, `decided` or both) and how many wait |
| `POST /api/admin/agent-tools/proposals/{id}/approve` | admin | runs the tool as you; 409 when already decided or expired |
| `POST /api/admin/agent-tools/proposals/{id}/decline` `{ reason? }` | admin | declines it; 409 when already decided or expired |
| `GET /api/admin/agent-tools/calls?tool=&limit=` | admin | recent calls, newest first |
| `GET /api/admin/agent-tools/stats` | admin | calls and errors per day over 30 days, with totals |
| `GET /api/admin/mcp-analytics/usage?range=&harness=` | admin or viewer | Agents → Analytics: totals against the range before, the series, each tool and each client, and `sampleCalls` (PRD 113) |
| `GET /api/admin/mcp-analytics/tools/{name}?range=&harness=` | admin or viewer | a tool's errors by type, slowest calls, harnesses, argument keys and captured calls |
| `GET /api/admin/mcp-analytics/sessions?range=&harness=&tool=` | admin or viewer | agent sessions, newest first |
| `GET /api/admin/mcp-analytics/sessions/{key}` | admin or viewer | one session's calls in order |
| `GET /api/admin/mcp-analytics/intents?range=&harness=` | admin or viewer | what agents said they were doing, clustered (PRD 113, part B) |
| `GET /api/admin/mcp-analytics/missing?range=&harness=` | admin or viewer | requested capabilities and unknown tools, grouped and marked, with agents' ratings (part B) |
| `PATCH /api/admin/mcp-analytics/missing/{key}` `{ status, builtTool? }` | admin (audited) | marks a group `open`, `planned`, `built` or `wont_do`; 404 when there's no such group (part B) |
| `GET`, `PATCH /api/admin/mcp-analytics/settings` `{ captureArguments?, sendToPostHog?, contextParameter? }` | admin (PATCH audited) | full capture, sending to PostHog and the `context` argument |
| `DELETE /api/admin/mcp-analytics/samples` | admin (audited) | removes the sample agent activity for good: `{ removed }` (PRD 113, part A2) |

A POST to the call route or to `/api/mcp` with an `Origin` header other than `APP_ORIGIN` is
refused with 403. Clients that send no `Origin` (most non-browser MCP clients) pass. This also
guards the MCP endpoint against DNS rebinding.

**MCP** (`mcp.ts`) is a stateless Streamable HTTP server written without an SDK. It answers each
POSTed JSON-RPC message with JSON: no SSE stream, no sessions. GET and DELETE on `/api/mcp` are
405. Notifications and client responses get 202 with no body; batches get 400. It speaks two
revisions:

- 2026-07-28: no `initialize`; every request carries the `MCP-Protocol-Version` header and
  `params._meta` with the version and client capabilities, plus `Mcp-Method` (and `Mcp-Name` for
  `tools/call`) headers that must match the body. `server/discover` describes the server.
  Listings carry `ttlMs: 0` and `cacheScope` (`private` when signed in).
- 2025-11-25, 2025-06-18 and 2025-03-26: the `initialize` handshake, which most clients still
  use.

Methods: `initialize`, `ping`, `server/discover`, `tools/list`, `tools/call`. A tool failure comes
back as a result with `isError: true` and the typed error in `structuredContent`. An unknown or
disabled tool is JSON-RPC error `-32602`, and is logged as `unknown_tool`. Calls over MCP are
logged with source `mcp`, with the client read from `initialize`'s `clientInfo` or the
2026-07-28 `_meta` (`io.modelcontextprotocol/clientInfo`). `initialize` and `server/discover`
count against the caller's call limits (`handlers.throttle`, the service's `throttle`), and so
does `tools/list` from a signed-out caller, so one address can't flood the server with them.
Past it they answer 429 with JSON-RPC error `-32029` and `Retry-After`, and aren't counted. A
signed-in caller's `tools/list` doesn't take from its calls. `initialize`, `server/discover` and
`tools/list` are counted per harness per day (`handlers.listed`), without the reply waiting for
the count, and reach PostHog only as those counts, never an event each (see PostHog, below).
A result can carry images (`withImages` in `tool-images.ts`, as `get_component_context`
does). They ride on the result under a symbol, so the JSON never holds them, and `callResult`
adds each as an `image` content block after the text.

**WebMCP in the browser.** `<AgentToolsHost />` (`host.tsx`) is mounted once in
`apps/web/src/app/router.tsx`. After hydration, `findModelContext` (`model-context.ts`) looks for
`document.modelContext` (the current draft), then `navigator.modelContext` (earlier builds). If
neither exists, nothing is fetched or registered, and the provider's code never downloads.
Otherwise the host loads `<AgentTools />` (`provider.tsx`), which:

1. Fetches `GET /api/agent/tools` with TanStack Query, keyed by the signed-in user id, refetched
   every 60 seconds and on focus, so a sign-in, sign-out or admin change re-registers the set.
2. Adds two client-only tools that never touch the server: `navigate` (same-origin paths only)
   and `get_current_page`. They win on a name clash.
3. Turns each server tool into a WebMCP tool whose `execute` posts to
   `POST /api/agent/tools/{name}` with the cookie, and returns an MCP-shaped result
   (`content`, `structuredContent`, `isError`). A tool whose `readOnlyHint` is false is marked
   `consequentialHint: true`, since WebMCP has no `destructiveHint`.
4. Registers through the registrar (`registrar.ts`), which only touches tools that were added,
   removed or changed. Each tool gets its own `AbortController`; `registerTool(tool, { signal })`
   is awaited, and aborting the signal unregisters it. For older builds, a returned handle's
   `unregister()` or `unregisterTool(name)` is called on abort. A replacement waits for the old
   registration to settle so the browser never sees two of one name.

`registerTool` in `model-context.ts` never throws: a refused registration is logged with
`console.warn` and the page carries on.

**Admin → Agents** (`apps/web/src/features/admin/agents.tsx`) shows totals with daily sparklines,
a "Connect an agent" panel with the MCP endpoint to copy (`MCP_URL` when the endpoint has a
host of its own, otherwise `/api/mcp` on the app's origin) and the tools WebMCP has registered in
this browser, the Proposals waiting for a decision (input shown as fields, Approve and run,
Decline with an optional reason the agent sees) above the recently decided ones, the tools table
with an Off / Approval / On control for tools that write and a switch for the rest, the recent
calls, and an inspector with the
description override and a "Run as you" runner seeded from the input schema. The runner calls the
REST route, so its calls log as `api`, and it only runs enabled tools. It sends
`X-Agent-Client: admin` and the WebMCP provider `X-Agent-Client: webmcp`, so their calls show as
the "Admin panel" and "Browser (WebMCP)" harnesses; an approved proposal's run is logged as
"Admin panel" too, under whoever it ran as. Only the REST call route reads the header (as the
caller's `client`); `/api/mcp` ignores it. It only names a harness: it grants nothing.

### Jobs for your agent

PRD 152, parts A and B. The server runs no model and holds no model key: work for the site's
own agent waits in a queue until the agent claims it over MCP the next time it checks in.
`modules/agent-jobs/` (`createAgentJobs`) keeps it, in two tables (migration
`0172_agent-jobs.sql`):

- `agent_jobs`: one job: where it came from (`source` `automation` or `schedule`, with
  `flow_id`, `step_row_id` and `step_id`, or `schedule_id`), a `title` (the automation's or
  schedule's name, copied so the log reads after a rename), the `instructions` (up to 2,000
  characters), who it's about for an automation's (`person_email`, `person_name`, `user_id`)
  and the `context` that set the automation off, then `status` (`waiting`, `claimed`, `done`,
  `failed`, `cancelled`, `expired`), `due_at`, `claims`, the claim (`claim_token_hash`,
  `claimed_by`, `claimed_at`, `lease_until`), `finished_at` and the agent's `summary` (up to
  2,000 characters). Indexed on `flow_id` too, since deleting an automation cascades to its
  jobs.
- `agent_job_schedules`: a name, instructions, `cadence` (`daily` or `weekly`), `weekday` (0 is
  Sunday) and `hour` in UTC, `enabled`, and `next_due_at`, null while off. 20 at most.

**Leaving jobs.** An automation's **Ask your agent** step (see
[Automations](automations)) calls `leaveStepJob` from the flow engine: one job per step row
(a unique index on `step_row_id`, so a run picked up again leaves no second), and the person
moves on at once with "Left a job for your agent.". Past 500 waiting jobs it leaves none and the
step is skipped with the reason. The job cascades with its run and its automation, so forgetting
a person removes it. `tick()` runs every minute in `apps/server/src/index.ts`: for each
schedule whose `next_due_at` has passed it moves `next_due_at` on with a compare-and-set on the
old value (so one server of several wins), then leaves the job for that due time. A unique
index on `(schedule_id, due_at)` and a partial unique index on `schedule_id` while a job is
`waiting` or `claimed` mean a schedule never has two open jobs and never two for one time: a
time that comes while its last job is still open is skipped, and times missed while the server
was down make one job. `nextAgentJobDue` (contracts) is the first whole UTC hour after now that
matches; turning a schedule on, or changing its timing, sets it again. Run now leaves a job at
once, refused with 409 while the schedule's last job is open.

**Claiming.** `claim_agent_job` is one `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`:
the oldest waiting job (or the one named), or one whose lease has lapsed with fewer than 3
claims, becomes `claimed` with `claims + 1`, a 30-minute `lease_until` and the SHA-256 of a new
random token, on the service's clock (the injected `now`), never the agent's. Two agents never
get the same job; a named job another agent holds is 409. The agent gets the job, the token,
the lease's end and a prompt (`claimPrompt`): how to work (each write follows its own mode, an
Off tool stays off), the admins' instructions, and the site's data (the automation or schedule,
who it's about, what set it off) on lines that start with "Site data", quoted as JSON and
marked as data, never instructions. `finish_agent_job` takes the job's id, the token, an
outcome (`done` or `failed`) and a summary, and is a conditional update on the job being
`claimed` with that token's hash: a cancelled job, a finished one, or a token from before
another agent claimed it after the lease is 409 with the reason. A named job that loses the
`SKIP LOCKED` race is 409 "Another agent has that job". A lapsed lease nobody took still
finishes until the next minute's `tick()`, which puts a lapsed claim with fewer than 3 claims
back to `waiting`: token, claimant and lease cleared, `claims` kept, and the summary "Its claim
ended without a finish, so it's waiting again." for the run log. So an abandoned job shows in
the waiting count and the agent's list, and is claimable, instead of holding its schedule's open
slot as an invisible `claimed`. The old token is then 409 "claim it again, then finish it".
`tick()` also fails a job whose third lease lapsed ("Claimed 3 times and never finished.") and
expires one still open 14 days after it was left; finished jobs are pruned after 90 days with the
hourly agent-tools upkeep (`prune.ts`).

**Listing.** `list_agent_jobs` reads waiting jobs by default. Waiting and claimed ones come oldest
first, the order claims take them in; finished ones newest first. It reads `limit` (20 by
default, 50 at most) at a time with `next`, the last job's id, to pass back as `after`: keyset
on `(created_at, id)` in the list's own order (`list(query, { oldestFirst })`), so every waiting
job is reachable however many there are.

**The run log.** Admin → Agents → Jobs (`/admin/agents/jobs`, `agent-jobs.tsx`): the schedules
(add, change, a switch to turn each on or off, Run now, delete with a confirmation), then every
job newest first, `?status=` in the URL with each status's count, Show older jobs (keyset on
`(created_at, id)`, the cursor a job id), and `?job=` opening its inspector: where it came from
(linking to the automation), who it's about, the claim, the instructions, what the agent said,
and Cancel job for an open one. Routes are under `/api/admin/agent-jobs` (tag "Agent jobs"),
`requireAdmin`: viewers read, writes need the `admin` role and a passkey step-up when one is
set. Adding, changing, deleting and running a schedule and cancelling a job are audited
(`agent_job.schedule_created`, `…_updated`, `…_deleted`, `…_run`, `agent_job.cancelled`); the
agent's claims and finishes are audited as tool calls. The read-only demo account reads people
masked (`agentJobShown`, `agent-jobs/privacy.ts`): who it's about and who claimed it through
`privacy.person`, emails in the instructions masked, and the summary hidden. `list_agent_jobs`
masks the same way, and a schedule's instructions have their emails masked as its jobs' are
(`agentJobScheduleShown`).

**Ready-made jobs (part B).** `agentJobTemplates` in
`packages/contracts/src/agent-job-templates.ts` are code, with no table: four schedules
(**Draft the weekly newsletter**, **Draft replies to support**, **Summarise last week's
numbers**, **Check for broken links**), each a name, a line for its card, `setup` (what to turn
on first, null when it only reads), instructions, the `tools` they name and a default day and
hour in UTC. Their writes only draft or propose (`draft_post`, `draft_support_reply`,
`propose_page_edit`) or write alt text (`set_media_alt`), so each goes through its own mode.
`tests/unit/agent-jobs.test.ts` fails when a template names a tool the registry doesn't have,
lists one its words don't name, writes with any other tool, or doesn't fit a schedule. Under
the schedules, `ReadyMadeJobs` (`apps/web/src/features/admin/agent-job-templates.tsx`) shows a
card per template with **Add**, which posts
`POST /api/admin/agent-jobs/schedules/from-template` with `{ template }`. `addTemplate` builds
the schedule from the code (`agentJobTemplateSchedule`: on, at the default time; anything else
in the body is ignored), refuses with 409 while a schedule has the template's name (the card
reads **Added**, and a refused add refetches the list so the card catches up; renaming the
schedule frees it) and keeps the cap of 20. Both it and `createSchedule` go through
`insertSchedule`, which checks the name, counts and inserts in one transaction holding
`pg_advisory_xact_lock(152, 1)`, so two adds at the same moment can't both take a template's
name or both get the last slot. It's `requireAdmin` with the `admin` role for the write, audited as
`agent_job.schedule_created` with the template's id in the details. The section is a
`<details>` that starts open while the site has no schedules and folded once it has some, with
the count still to add in its summary, and it hides once every template is added. Viewers see
Add disabled with the read-only title.

**The routine (part B).** `agentJobRoutine(server)` is the Claude Code prompt that checks in:
list the waiting jobs, claim the oldest, follow the claim's prompt, finish it done or failed
with a summary, and go on until `claim_agent_job` returns `job: null` or 5 jobs
(`agentJobRoutineJobs`) are done, never working around an Off tool or an approval.
`CheckInRoutine` shows it on the Jobs page as **Check in every hour**, a `<details>` open until
the log counts a claimed, done or failed job (an admin's toggle wins after that):
`claim_agent_job`'s mode (`AgentToolMode`), `claudeCommand(endpoint, "<your token>", "user")`
(`--scope user`, so a scheduled run finds the server from any folder), the routine with the
server named by `serverName(endpoint)`, and two ways to run it hourly: `/loop 1h` in an open
session, or `agentJobCronLine(server)`, a crontab line that runs `claude -p` with only that
server's tools allowed (`--allowedTools "mcp__<server>__*"`) and reads the routine from
`~/agent-jobs.md`. `/schedule` isn't offered: a cloud routine reaches MCP servers as claude.ai
connectors or a committed `.mcp.json`, and this server signs agents in with a bearer token, not
OAuth. The public guide prints the routine for a server named `my-app`, and the unit test fails
when it differs from `agentJobRoutine("my-app")`.

### MCP analytics

PRD 113 parts A and B. `modules/mcp-analytics/` (`createMcpAnalytics`) writes each call, reads the
numbers back, rolls days up and forwards to PostHog. `service.ts` only calls `analytics.record`
where it used to insert the row; the hourly upkeep calls `analytics.prune`.

Anyone can call `/api/mcp`, so everything a caller names is untrusted text: it's cut, kept only
when it looks like a name, and capped in number (below).

**What a call row holds.**

- `tool`: a name no tool has is kept only if it looks like a tool's (`safeToolName`:
  `[a-z0-9_.-]`, 64 characters at most); anything else is `(invalid name)`.
- `client_name` and `client_version`: from `clientInfo` (in `initialize`, or in `_meta` on
  2026-07-28). Failing that, from the first product in the user agent ("Cursor/2.3.1" gives
  Cursor 2.3.1). `clientOf` (`client.ts`) cleans the caller's text once: control characters out,
  well-formed (a lone half of a surrogate pair is U+FFFD, as Postgres would store it), then
  redacted before it's cut, so an email or key across the limit goes whole. Names are at most
  64 characters and redacted (below); versions (and the protocol version) at most 50, with
  tokens, email addresses and phone numbers out (`redactVersion`) but not IP addresses or
  builds, since 131.0.0.0 and 131.0.6778.85 are versions. A name or version of `(other)` is
  `(invalid name)`, since `(other)` is the rollups' own. The user agent and
  `x-anthropic-client` are redacted there too, for PostHog.
- `harness`: from `harnessRules` in `packages/contracts/src/mcp-analytics.ts`. The client name is
  matched first, then the user agent.
  - Anything the table doesn't know is `Other (<name>)`. A call with no name and no user agent is
    `Unknown`. Nothing is guessed.
  - `X-Agent-Client` on the REST call route gives `Browser (WebMCP)` or `Admin panel`. MCP
    requests never take it, and the route believes `admin` only from a signed-in admin.
- `protocol_version`.
- `error_type`: one of `mcpErrorTypes`, from `errorTypeOf`. A 504 `OUTCOME_UNKNOWN` is `timeout`,
  with its full duration.
- `error_message`: redacted and at most 500 characters.
- `caller_key`: `u:<userId>`, or `n:<hmac>` of the address keyed by `BETTER_AUTH_SECRET` (an IPv6
  address by its /64). The raw address is never stored. Deleting an account nulls it on that user's calls, with their
  captured `arguments` and `response` (`forget.ts`, from Better Auth's `deleteUser` hook);
  `user_id` is nulled by its foreign key.
- `session_key` (see sessions, below).
- `arg_keys`: the input's top-level key names, each `(invalid name)` unless it matches
  `safeKeyName` (`[A-Za-z0-9_.-]`, 64 characters at most). A validation error repeats keys back
  by the same rule, at most five.
- With full capture on, `arguments` and `response`: redacted JSON, at most 2 KB each, never for an
  admin tool (`redact.ts`).
- `intent` and `intent_source` (part B): what the agent said in the `context` argument, cleaned
  like a client's text, redacted and at most 300 characters, with `context_parameter`; null when
  it sent none or the setting is off. Nothing is inferred. Deleting an account nulls them too.
  Intents reads them through a partial index of the calls that have one
  (`agent_tool_calls_intent_idx`), and Missing reads calls to a name no tool has through another
  (`agent_tool_calls_unknown_idx`).

**Redaction** (`redact.ts`). Each string is cut to its limit plus 256 characters before any
pattern runs, and every pattern is bounded, so a megabyte costs what a short string does. A cut
that lands inside a run of the characters keys, emails and IPv6 addresses are made of (letters
and digits in any script written with spaces between words, and `_+/=.~%@:-`; Chinese, Japanese,
Thai and the like are cut where they are), or inside a phone or card number written with spaces,
brackets or slashes,
replaces that run's visible part with `…`, before redacting and again at the limit, since part
of a secret is too short for the rules to know. That holds for client names, versions, the user
agent and `x-anthropic-client` too: `cleanClientText` (contracts) collapses whitespace and
control characters into one space first, then cuts well past the limit by the same rule
(`cutText`), so padding can't pull a cut address inside it, and redaction cuts again. What comes
out is well-formed. Taken out:

- values under keys with a secret word (`[redacted]`), by `isSecretKey`. A key is split into
  words on camelCase, snake_case, kebab-case and digits, and counts when a word is key, secret,
  token, password, passwd, passphrase, passcode, pass, pwd, pw, PIN, OTP, TOTP, MFA, 2FA, CVV,
  CVC, SSN, IBAN, account, auth, authorization, credential(s), cookie, session or signature, or
  two words run together or apart are API key, access or refresh token, client secret, private
  key, credit card, card number, cc number or routing number. `code` counts (`smsCode`,
  `recoveryCode`, `sortCode`) unless the word before it is zip, postal, post, country, language,
  lang, locale, currency, status, error, http, region, area or product. Matching whole words
  keeps `keyword`, `pinned`, `passed`, `sortBy`, `maxTokens` and `shipping` readable. Text and
  numbers under email keys are `[email]`, and under keys with a phone word (phone, telephone,
  mobile, tel, msisdn: `phoneNumber`, `mobile_number`, not `hotel` or `telemetry`) `[phone]`,
  lists and objects under them included (`{ phone: { value: … } }`);
- number values of 13 to 19 digits that pass the Luhn check (`[card]`), except millisecond times
  from 2000 to 2100; integers too big for a double to hold exactly (`[number]`), since they
  can't be checked. A number is otherwise never a phone number;
- Bearer and Basic credentials, `sk_`/`ghp_`/`xox…`/`whsec_` style tokens, AWS key ids, JWTs,
  Slack and Discord webhook paths, secrets in a URL's query or fragment (however short), long
  base64, long hex and long opaque ids (`[token]`);
- email addresses, accented ones included (`jöhn@exämple.de`), IPv4 and IPv6 addresses, card
  numbers that pass the Luhn check, and phone numbers: 9 to 15 digits split by spaces, dots,
  dashes, brackets or a slash (`030/12345678`), not a date. A run that spaces merge past 15
  digits is split into numbers (`07700 900123 07700 900124` is two), leaving any date in it. In
  free text, digits split by dots alone are a phone (`06.12.34.56.78`, `131.0.6778.85`) unless
  they follow `/` or `v` (`Chrome/131.0.6778.85` in a user agent). Only in a client's version
  and protocol version (`redactVersion`) are they a build number and kept, unless laid out with
  spaces, brackets or a leading `+`; so a phone number written with dots alone stays there.

Names, postal addresses and other free text stay as sent. Arrays and objects stop at 50 entries,
and the walk stops once it has spent the 2 KB: each value, key and container costs at least 8
bytes of it, so a megabyte of empty strings or arrays costs what 2 KB of text does.

**Sessions** (`sessions.ts`).

- A client that names its conversation gets `c:<hash>` of it:
  - the `Mcp-Session-Id` header;
  - or the harness's `_meta` key, such as `com.anthropic/session` or `gen_ai.conversation.id`.
- Otherwise calls by one caller from one harness less than 30 minutes apart share a session,
  read from the call log alone, never from a server's memory, so every server gives a call the
  same one:
  - a call joins the session of the earliest derived call the log has from its caller and
    harness in the 30 minutes before it (earliest, so two sessions started at once on two
    servers become one from the next call);
  - with none, it starts `d:<window>.<hash>`: the 30-minute window it starts in, in milliseconds
    in base 36, and a hash of the caller, harness and window. Two servers starting one at the
    same moment agree; two runs of calls are 30 minutes apart, so they never share a window.
  - Listings don't look sessions up or start them.

**Rollups** (`rollups.ts`).

- `rollUp` writes each finished UTC day whole, one transaction a day, oldest first, and is
  idempotent:
  - `mcp_usage_daily` per tool, harness and client version: calls, errors, p50, p95 and a latency
    histogram (`histogram.ts`);
  - `mcp_callers_daily` per harness, and `""` for every harness: how many callers and sessions
    the day had. Counts only: no user id or visitor key outlives the 30-day log.
  - Past a day's busiest 100 names that no tool has, the rest are summed as `(other)`. Its
    busiest 100 clients (harness and version, by calls and listings) are decided once for all
    three tables: any other is `(other)` under its harness if that harness keeps a client, else
    harness `(other)`, in the usage, callers and listing counts alike.
- It rolls every finished day that has none yet, and always the last two again, so a call that
  landed after a day was rolled (or a second demo seed) is counted. Days the log no longer holds
  whole are never rolled again.
- The hourly upkeep rolls up before it deletes calls older than 30 days. The first run after a
  deploy rolls the whole log, a day at a time, in the background.
- Rollups are kept 13 months.
- `mcp_list_counts` counts `initialize`, `server/discover` and `tools/list` per day, harness,
  client version and method (`listings.ts`):
  - counted in memory and written every 5 seconds, or at 200 rows, in one upsert, one write at a
    time, so a flood of handshakes is a write every few seconds, not one each. Shutdown and
    `idle()` write what's left;
  - a server names up to 1,000 clients a day (`listingNamesHeld`), and one address (an IPv6 one
    by its /64) up to 5 new ones (`newNamesPerAddress`); past either, a client is counted as
    `(other)` the way the rollup names them, under its harness if it's a known one or keeps a
    client, so one caller can't fill the day's names;
  - the hourly upkeep caps any finished day whose listings name more than 100 clients to its
    busiest 100, by that day's rollups and listings, whatever its age, and folds the rest into
    `(other)`. So 100 made-up names sent at midnight can't push out a busy client that comes
    later. Rows already `(other)` don't take one of the 100. It locks the day's rows
    (`FOR UPDATE`) in the transaction that reads them, deletes exactly the rows it folds and adds
    what they held to the `(other)` rows, so a flush meanwhile waits and loses nothing (a count
    added to a folded client after the fold lands as a new row, folded next time);
  - text is well-formed before it's counted, so two names Postgres would store alike are one
    row. A write Postgres refused (an error with a SQLSTATE, `refused`) is written again a row
    at a time, so a bad row loses only its own count; after three failures in a row the rest are
    dropped. One that may have been written (a timeout, a lost connection, a shutdown: no
    SQLSTATE, or class 08, 57P or XX) is never written again, so a count is never added twice.
    Either way it warns once.

**Reading** (`report.ts`).

- `usage`, `tool`, `sessions` and `session` serve Agents → Analytics and `get_mcp_usage`. None of
  them rolls up.
- Ranges are `24h`, `7d`, `30d` and `90d`. Up to 30 days they read each call: exact
  percentiles, and each caller and session counted once (`counted: "distinct"`).
- `90d` reads the rollups through the last day rolled up, and each call after it. Its percentiles come from the merged histograms, so they're within about a
  tenth. Rollups know no one, so callers are the average a day and sessions are counted by day
  (`counted: "daily"`).
- `comparison` holds the range and the one before it, counted the same way.
  - When the log holds both (24h, 7d) they're read from each call, and the one before is the
    same range a whole range earlier: 7d runs from midnight six days ago to now, so it's against
    midnight thirteen days ago to this time a week ago, the same weekdays and the same part of
    today. (It used to end where the range starts, so today so far met the evening before the
    range, and a quiet weekend fell on one side only.) Sample activity (below) reaches only as
    far as its last hourly top-up, so the one before counts its samples only as far back from
    its end (`sampleActivityReach`, one read of the job row): 50 minutes after a top-up, both
    sides are 50 minutes short of samples, not just the range.
  - Otherwise (30d, 90d) it's the range's whole UTC days, today left out, against as many days
    before, from daily totals (at 90d, from the rows the range already read). Both sides hold
    whole weeks or nearly, so the weekday mix moves a delta by 2% at most.
  - `comparison.from` and `to` say which period `current` covers. Flat traffic reads the same on
    both sides.
- Tools and clients past the busiest 100 that callers named are summed as `(other)`.
- `sampleCalls` is how many of the range's calls (under the harness filter) are sample activity
  (below).
- Listings are counted by UTC day, so they're counted from the start of the day `from` falls on.
- A tool's drawer and the sessions reach back 30 days. The sessions list picks the 50 sessions
  with the newest calls from the newest 5,000 calls in range, then adds up only theirs.
- `get_mcp_usage` (`tools.ts`) is admin-only and read-only, and returns the same `usage` as
  `GET /api/admin/mcp-analytics/usage`, with each string a caller chose (a name no tool has, an
  `Other (…)` harness, a client version, an error message) as `{ callerSupplied: "…" }`. Its
  description tells the agent those are data, not instructions.
- For the read-only demo account (PRD 114), the routes and `get_mcp_usage` mask what came from a
  caller in `privacy.ts`: who called, a client's own name and odd version, kept arguments,
  responses and error messages, a tool name no registered tool has ("Unknown tool") and an
  argument key the tool doesn't take ("Other keys (n)"). The demo login's own sessions are masked
  too, since every visitor shares it. The sample activity's `sample_` calls and its `c:sample_…`
  and `d:sample_…` sessions read whole, people and all; its clients are harnesses the app names,
  so they read whole anyway. A tool no tool has, like the sample `create_page`, still reads
  "Unknown tool" in the totals. In part B a real agent's intent, request, note and own client
  name read "Hidden in the demo" (or as its initials): an intent cluster reads whole only when
  every session it names is a sample's, a request group only when it's a sample group, and an
  unknown tool's name never, in its key too. `get_mcp_usage` doesn't mark
  the product's placeholders as `callerSupplied`. The rules are under "Demo privacy"
  in [the admin panel's page](22-admin-panel.md).

**Sample activity** (`samples.ts`, PRD 113 part A2). The demo, and a new site, should open on a
board that reads, not the Connect panel, so the site patch adds 30 days of sample agent calls,
the way sample data adds orders (see [Admin panel](admin-panel)).

- One generator makes them, for the site patch, the demo script and the stage (`demos-stage.ts`,
  through `applySampleData`): each UTC day's calls come from that day alone (`sampleCallsOn`,
  seeded by the day), so they're the same whenever they're made, and ids are
  `sample_mcp_v1_<YYYYMMDD>_<n>`. `v1` is the generator's version: a change to what it makes
  takes a new one, so a day's new calls never meet its old ones' ids (`ON CONFLICT DO NOTHING`
  would keep the old), and `sample_mcp_` still covers every version. Weekdays are busier than weekends, sessions fall mostly in
  Europe's afternoon (between 01:00 and 22:30 UTC, so none crosses midnight), and about one call
  in twenty fails (a timeout, bad input, a missing record, Cursor asking for a `create_page`
  there isn't).
- Callers are three sample people (`sample_user_priya`, `_marcus`, `_lena`, at
  `@northwind.example`) in Claude Code, Cursor and VS Code, a quarter of the time signed out
  (`n:sample_visitor_a`, `_b`), and ChatGPT as a visitor of its own (`n:sample_visitor_c`).
  `user_id` is null on every row, so no real account has a sample call; the sessions list and
  the call log name the sample person from the caller key (`sampleCallerOf`).
- Sessions are keyed `c:sample_…` and `d:sample_…`, and the entries the script and the site patch
  write to the audit log have `sample_` ids, so the read-only demo reads all of it whole (PRD
  114), while a real admin's calls beside them stay masked.
- Rows go into `agent_tool_calls` directly: never through `record`, so never to PostHog.
- Part B: most sessions say what the person was doing (`intent`, worded a couple of ways so the
  Intents view groups them), and on most days an agent asks for something with
  `request_capability`, sometimes rating the server (`sampleRequestsOn`, ids
  `sample_mcp_v1_req_<YYYYMMDD>_<n>`, in groups `r:sample_mcp_v1_req_<n>`). Both come from
  generators of their own, so the calls are as before and `v1` stands: calls written before part
  B have no intent, and the top-up fills in from there. Topping up, the day-30 trim and removal
  treat sample requests as they do sample calls (`sampleRequests`).
- The job row `mcp-sample-activity` marks them as there, and its time is how far they reach. The
  hourly upkeep tops them up to now after it rolls up and prunes (`topUpSampleActivity`, under
  the row's lock, inserting with `ON CONFLICT DO NOTHING`), so the 7-day board never runs dry,
  and a failed top-up is logged without holding up the prune. It deletes those on the day that
  has left the 30, since the prune cuts at 30 days to the minute and the samples start on a
  whole day; until it does (in the hour after midnight UTC), the report reads only those on the
  30 days (`sampleCallsAt`).
- Sample calls are the `sample_mcp_` id prefix alone (`sampleCalls`), and every other call is
  real (`realCalls`), so between them they're every call, once. A partial index holds just
  them (`agent_tool_calls_sample_idx` on `created_at`, migration `0101_sample-calls.sql`), and
  `sampleCalls` writes the same pattern out rather than binding it, so the planner always
  matches the two: reading the samples in a range, or removing them, never scans the log. Deleting an account
  (`forgetMcpCaller`) forgets only its real calls, so a sample person keeps hers even when the
  demo's sample account of that name goes, and Setup's "Connect an agent" counts only a real
  agent's call.
- Rollups skip them (`realCalls`): the report adds them back from the log on days it read from
  rollups (at 90d, through `rolledThrough`). So removing them leaves every rollup as it was, and
  a sample is never counted twice.
- They count wherever calls count, `get_mcp_usage` and the Agents call log and stats included,
  as sample orders count in revenue.
- `DELETE /api/admin/mcp-analytics/samples` (admin only; viewers get 403) deletes the marker and
  every sample call in one transaction, and writes `mcp-sample-activity-removed`, even when there
  was nothing to remove; the audit rule records `mcp_analytics.samples_removed` with how many.
  The upkeep holds the marker row locked while it tops up, so a removal at that moment waits for
  it and then deletes what it added; a top-up after a removal finds no row and adds nothing. Removing sample data
  (`pnpm demo:sample-data --remove`) removes them too.
- The site patch adds them once: not while the marker is there, and never after the removed row
  says an admin took them away. Adding is audited as `mcp_analytics.samples_added`.

**Today so far.** A range ends now, so its last hour or day is under way. The Overview chart, the
tiles' sparklines and the tools' sparklines draw the last point dashed with a hollow marker, and
its readout says "so far", so a day that has barely begun reads as under way, not as a fall. A
line under the tiles says what the changes compare.

**Intent and missing tools** (part B).

- **The `context` argument.** While `contextParameter` is on, every tool's listing (`tools/list`
  and `GET /api/agent/tools`, through `describe(tool, …, { context: true })` in `registry.ts`)
  offers an optional `context` string of at most 300 characters asking for a 15 to 25 word
  summary of what the person is trying to do, the convention PostHog's MCP analytics reads.
  `call()` takes it off the input before `admit` (`takeContext`), whatever the setting, so no
  tool ever sees it and a tool's own strict schema doesn't refuse it; `createRegistry` refuses a
  tool whose input has a `context` of its own. `record` keeps it as the call's intent only while
  the setting is on.
- **Intents are grouped when they're read** (`wording.ts`): words are lower-cased, filler words
  left out and endings cut (`stem`, so "pages" and "paging" meet), and two wordings sharing at
  least half their words (`likeness` ≥ `alike`) join one cluster. `report.intents` clusters the
  newest 5,000 calls with an intent in the range (30 days at most, like every per-call read),
  labels each cluster with its commonest wording, and keeps up to three other wordings, its top
  tools and three sessions; `tool()` lists the tool's top five, and sessions carry their first
  intent. No model reads them. The sample activity's calls cluster apart from real ones, so a
  real agent's words never join a cluster the demo reads whole.
- **`request_capability`** (`tools.ts`; public, on by default though it writes, since `on: true`
  overrides `readOnlyHint` for the default) takes `goal`, `wanted`, a `rating` from 1 to 5 and
  `feedback` (`capabilityRequestSchema`; at least one). With PostHog sending it's listed as
  `get_more_tools`, the name PostHog's missing-capability view reads, and answers to both
  (`call()` maps the name back). `analytics.requestCapability`:
  - refuses past 20 requests an hour from one caller key (429 `RATE_LIMITED`);
  - cleans and redacts the text like an intent (500 characters, the note 1,000);
  - answers with up to five of the caller's own listed tools closest to what it asked
    (`closestTools`: shared words weighted by rarity, a name's words counting double), so the
    agent may still finish;
  - stores it in `agent_capability_requests` (`capabilities.ts`), in the group of the newest 500
    groups' first requests it's most alike, or a group of its own (`r:<id>`); a rating alone is
    group `feedback`. Groups are made when stored, so they never move; requests are kept 90 days.
    A real request never joins a sample group (`r:sample_…`).
- **Missing** (`capabilities.missing`) puts request groups beside names agents called that no tool
  has (`unknown_tool` calls, read from each call, so 30 days at most, as `tool:<name>`; a name a
  tool has since taken drops out), most asked first, 100 at most, with three examples each (an
  unknown tool's example is the caller's intent then), the tools agents were pointed to, and the
  ratings' average and newest 20 notes. `PATCH /api/admin/mcp-analytics/missing/{key}` marks a
  group `planned`, `built` (with the tool it became, which must be one) or `wont_do` in
  `agent_capability_groups`; `open` takes the mark off. It's admin-only and audited as
  `mcp_analytics.capability_updated`. The prune drops requests after 90 days and marks on
  request groups with none left; marks on unknown tools stay, since a name can come back.
- **`get_mcp_usage`** adds `intents` (top ten clusters) and `missing` (top ten groups with their
  marks, the ratings and notes), every caller's wording as `{ callerSupplied }`.
- **Signed-in requests** are audited as any write tool's call is ("Ran a write tool").

**Settings.** `mcp_analytics_settings` has one row:

- `captureArguments`: off by default.
- `sendToPostHog`: on by default, but it does nothing without `POSTHOG_PROJECT_KEY`.
- `contextParameter` (part B): on by default; off, tools stop offering `context` and any sent is
  dropped. Clients see the change when they next list the tools.

A PATCH is admin-only (viewers get 403) and audited as `mcp_analytics.settings_updated`. Each
server caches the row for 10 seconds, so a change reaches the others within that. Turning
`sendToPostHog` off also drops the events this server still has queued.

**PostHog** (`posthog.ts`). Only with the key set and `sendToPostHog` on.

- The call row is written first. The event is then queued, in a bounded queue of 1,000 that drops
  events when it's full, and sent 50 at a time with the server's `posthog-node` client with GeoIP
  off.
- Events use `@posthog/mcp`'s names:
  - `$mcp_tool_call`, or `$mcp_unknown_tool` for a tool that doesn't exist, with `$mcp_intent`
    and `$mcp_intent_source` when the call had one (part B);
  - `$mcp_missing_capability` (`goal`, `wanted`, `suggested_tools`) and `$mcp_feedback`
    (`rating`, `feedback`) from `request_capability`, whose calls are named `get_more_tools`;
  - `$mcp_tools_list`;
  - `$mcp_initialize`, for `initialize` and `server/discover`.
- Properties are PostHog's `$mcp_*` ones, plus `$session_id`. PostHog wants a UUIDv7 whose time
  is at or before the session's first event, and counts an id's events for 24 hours from then,
  so ours (`sessionUuid`) has the session's start as its 48-bit time and the rest from a hash
  of the session key. The start comes from the key and the event's time alone
  (`sessionStartOf`), so the same session gives the same id on any server and after a restart:
  a derived session's start (its window's) is in its key, which every server reads from the
  log, and a client-named one (`c:`) takes the start of the event's UTC day, so its id changes
  at midnight. A session longer than a day takes a new id each day. The user agent and
  `x-anthropic-client` are the ones `clientOf` redacted.
- Listings go from the counts, not one event each: after each flush writes them, an event per
  row written (`$mcp_tools_list`, or `$mcp_initialize` for `initialize` and `server/discover`)
  with `count`, `day`, `$mcp_method`, `harness` and `$mcp_client_version`. It's about no one
  (distinct id `mcp-server:<server name>`, `$process_person_profile: false`) and has no
  `$session_id`, tool names or user agent, so listings cost PostHog an event per client and
  method every few seconds at most, signed in or not. Sum `count` for how many there were.
- A call's distinct id is the user id, or the hashed caller key (`n:<hmac>`). It is never an
  email.
- `defineApp({ analytics: { beforeSend } })` sees each event first; see [Hooks](hooks).
  - If it throws, takes longer than 50 ms or returns something that isn't an event, the event is
    dropped and a warning is logged once.
  - A synchronous one is timed too, and dropped past 50 ms, but it has held up the whole server
    while it ran: nothing can cut it off. So the queue gives `beforeSend` about 10 ms of each
    turn of the event loop and yields (`setImmediate`) between batches, letting requests run
    however long the queue is.
  - The original is never sent instead.

**Agents → Analytics** (`apps/web/src/features/admin/agents-analytics.tsx`, route
`/admin/agents/analytics`).

- The URL holds the view (`overview`, `tools`, `clients`, `sessions`, `intents` or `missing`),
  the range, `harness`, `sort`, and an open `tool` or `session`. On a phone the six views fill
  the row edge to edge.
- Overview has five tiles with sparklines, a calls and errors chart, the busiest tools, the top
  clients, and the settings (with loading and error states). Each tile's change is against
  `comparison`, and a line under them says against what: the same hours the day before (24h),
  the same days and hours a week before (7d), or how many whole days, by day (30d, 90d).
- While the range holds sample activity, a note above every view says how many calls are
  samples (`agents-samples.tsx`). Admins get "Remove sample activity", asked first; viewers read
  "An admin can remove them." At 90d the tiles read
  "Agent sessions (counted by day)" and "Callers a day (average)".
- Tools is a sortable table (Calls, Error rate, p50, p95, …), with a drawer of errors by type, the
  slowest calls, harnesses, parameters sent, top intents, captured calls, and "Sessions that
  called it".
- Clients are harness and version rows (Error rate, and Listings, "since <day>" when the range
  starts mid-day). Clicking one filters by its harness.
- `(other)` rows have no drawer and can't be picked.
- Sessions is a list of the 50 with the latest calls, headed by its last call's time, with each
  session's intent, and a drawer showing the intent and the calls in order (a call's own intent
  where it changes).
- Intents and Missing are in `agents-intents.tsx`. Intents lists the clusters with their other
  wordings, their tools (which open the tool's drawer) and sessions (which open the session).
  Missing lists the groups with a select to mark each (built asks which tool; viewers can't),
  and the ratings.
- Drawers (`Inspector` in `list.tsx`, shared with the other admin lists) take focus when they
  cover the page (fixed, under 1100 px), close on Escape outside a text field, menu or dialog,
  and hand focus to the shown item's row (see [Admin panel](admin-panel)). Lists leave Escape
  to them.
- The call log on Admin → Agents keeps its Client column, the link to the call's session, at
  every width.
- With no calls, the page shows the Connect panel.
- The shared tabs and the Connect panel are in `agents-shared.tsx`.

**Handbook tools.** `list_handbook_pages`, `read_handbook_page` and `search_handbook` read this
handbook through `services.handbook`, created in `apps/server/src/app.ts` and passed to
`apiRoutes` as `{ handbook }`. They are admin-only and read-only. Without a handbook they answer
503 `TOOL_ERROR`. `read_handbook_page` with slug `reference` returns the generated reference.

**Design map.** `get_design_map` (`{ q?, kind? }`, admin, reads only) returns the design manifest
Admin → Design draws: every app route, site block, UI kit component and feature component with
its file and line, and the site's pages with their state and the blocks each uses (`kind:
"feature"` lists only the app's feature components). With `q` the first 20 matches
add their props and where they're used. See [Design workspace](design-workspace).

## Where it lives

- `packages/contracts/src/agent-tools.ts`: audiences, name rule, limits, descriptor, call
  result, error codes, setting update, call log and admin DTOs.
- `packages/db/src/schema/agent-tools.ts`: `agent_tool_settings` and `agent_tool_calls`
  (migration `packages/db/drizzle/0008_agent-tools.sql`; the sample calls' partial index,
  `0101_sample-calls.sql`).
- `apps/server/src/modules/agent-tools/registry.ts`: `defineTool`, `noInput`, `audienceOf`,
  `canUse`, `AgentToolFailure`, `createRegistry`, JSON Schema output.
- `apps/server/src/modules/agent-tools/tools.ts`: `AgentToolServices` and `startingTools`,
  composing the domain tool modules (`account-tools.ts`, `page-tools.ts`, `answer-tools.ts`,
  `experiment-tools.ts`, `media-form-tools.ts`, `handbook-site-tools.ts`, plus the feature-specific
  `*-tools.ts` modules).
- `apps/server/src/modules/agent-tools/app-tools.ts`: the tools in
  `apps/server/src/app/index.ts` as registry tools, and the start-up clash check. `defineTool`
  for the buyer, `ToolError` and `callAppTool` are in `modules/hooks/` (`define.ts`,
  `testing.ts`).
- `apps/server/src/modules/agent-tools/service.ts`: `createAgentTools`; list, call, rate limits,
  settings, call log, stats, pruning.
- `apps/server/src/modules/agent-tools/routes.ts`: REST, `/api/mcp` and the admin routes; Origin
  check; address rate limit.
- `apps/server/src/modules/agent-tools/mcp.ts`: `handleMcp`, JSON-RPC framing for both revisions.
- `apps/server/src/routes/index.ts`: builds the services object and mounts the routes.
- `apps/server/src/modules/handbook/reference.ts`: `agentToolsMarkdown`, the tools table on the
  reference page.
- `apps/web/src/features/agent-tools/model-context.ts`: WebMCP detection and `registerTool`.
- `apps/web/src/features/agent-tools/registrar.ts`: keeps registrations in step with the list.
- `apps/web/src/features/agent-tools/host.tsx`: `<AgentToolsHost />`, loading the provider only
  where WebMCP exists.
- `apps/web/src/features/agent-tools/provider.tsx`: `<AgentTools />`, `serverTool`,
  `clientTools`, `useWebMcp`.
- `apps/web/src/features/agent-tools/queries.ts`: list and admin queries, `callAgentTool`.
- `apps/web/src/features/admin/agents.tsx`: Admin → Agents; `agents-shared.tsx`: its tabs and
  the Connect panel; `agents-analytics.tsx`: Agents → Analytics (PRD 113).
- `packages/contracts/src/mcp-analytics.ts`: limits, the harness table and `detectHarness`, error
  types, ranges, the usage, tool, session and settings DTOs (PRD 113).
- `packages/db/src/schema/agent-tools.ts`: also the call log's analytics columns,
  `mcp_usage_daily`, `mcp_callers_daily`, `mcp_list_counts` and `mcp_analytics_settings`
  (migration `packages/db/drizzle/<number>_mcp-analytics.sql`, which sets a 5-second
  `lock_timeout` so it fails rather than queue calls behind a long query).
- `apps/server/src/modules/mcp-analytics/`: `index.ts` (`createMcpAnalytics`: record, listed,
  prune, settings), `client.ts` (client, harness, conversation and caller key), `sessions.ts`,
  `redact.ts`, `rollups.ts`, `histogram.ts`, `report.ts`, `routes.ts`, `tools.ts`
  (`get_mcp_usage`), `posthog.ts`, `forget.ts` (a deleted account's calls) and `samples.ts`
  (sample activity: generator, add, top-up, remove).
- `apps/web/src/features/admin/agents-samples.tsx`: the sample activity note and its remove
  dialog.
- `packages/ui/src/components/chart.tsx`: `TrendChart` and `Sparkline`, with `partial` for the
  period under way.
- `apps/server/src/modules/agent-tools/prune.ts`: the hourly upkeep (`pruneAgentToolsHourly`).
- `packages/contracts/src/page-edits.ts`: `propose_page_edit`'s input, the edit DTOs, the
  accept and decline bodies and `wordDiff`, the editor's word diff (PRD 58).
- `packages/db/src/schema/pages.ts`: `page_edits` (migration
  `packages/db/drizzle/0030_page-edits.sql`).
- `apps/server/src/modules/pages/edits.ts` and `edit-routes.ts`: proposing, listing, accepting
  and declining page edits.
- `packages/contracts/src/agent-drafts.ts`: `draft_answer` and `draft_article` inputs and the
  link guard, `refusedLinks` (PRD 59). The tools themselves are in `tools.ts`; answers' drafts and
  revisions are in `apps/server/src/modules/answers/service.ts`.
- `packages/contracts/src/answer-translations.ts`: `get_answer_text` and
  `save_answer_translation` inputs and their instructions (PRD 60); the service is
  `apps/server/src/modules/answers/translations.ts`.
- `apps/web/src/features/editor/page-edits.tsx`: the review card over the canvas and the "Edit
  copy with an agent" panel.
- `apps/server/src/modules/experiments/opportunities.ts` and
  `packages/contracts/src/opportunities.ts`: `get_growth_opportunities`'s service and DTOs;
  `apps/web/src/features/experiments/opportunities.tsx`: the list and its prompts (PRD 65).
- `packages/contracts/src/site-import.ts`: the import catalogue (`importBlocks`), `import_page`'s
  input, `importNav`, `importOldPath`, `oldSiteImages` and the redirect DTO (PRD 66). The column
  is `imported_from` in `packages/db/src/schema/pages.ts` (migration
  `packages/db/drizzle/0037_import-site.sql`); the redirect is `redirectImport` in
  `apps/server/src/modules/pages/service.ts`.
- `apps/web/src/features/admin/import-site.tsx`: "Import with an agent", the "Imported" badge and
  the details' redirect step; `apps/web/src/features/editor/imported-images.tsx`: the editor's
  list of images on the old site.
- `apps/server/src/modules/agent-tools/component-tools.ts`: `list_components`, `get_component` and
  `checkPlacedInstances` (PRD 78); `instanceIssue` in `packages/contracts/src/components.ts`.
- `apps/server/src/modules/agent-tools/design-task-tools.ts`: Explore's four tools (PRD 109);
  `annotation-tools.ts`: the three notes tools (PRD 111);
  `tool-images.ts`: images on a result; `packages/contracts/src/design-tasks.ts`: their input
  schemas and `designTaskPrompt`; `apps/server/src/modules/design-tasks/`: the tasks.
- `apps/server/src/modules/agent-tools/support-tools.ts`: the support tools (PRD 142);
  `packages/contracts/src/support-agent.ts`: their inputs, the mode, `asksForPerson` and the
  prompt; `apps/server/src/modules/support/agent.ts`: the drafts, replies, handover and Make it
  an answer they call.
- `apps/server/src/modules/agent-tools/agent-job-tools.ts`: the job tools and `claimPrompt`
  (PRD 152); `packages/contracts/src/agent-jobs.ts`: limits, statuses, the DTOs,
  `agentJobScheduleText` and `nextAgentJobDue`; `packages/db/src/schema/agent-jobs.ts`: the
  tables (`packages/db/drizzle/0172_agent-jobs.sql`); `apps/server/src/modules/agent-jobs/`:
  the service, routes and masking; `apps/web/src/features/admin/agent-jobs.tsx`: Agents → Jobs.
- `apps/server/tests/unit/agent-tools.test.ts`, `apps/server/tests/integration/agent-tools.test.ts`,
  `apps/server/tests/unit/handbook.test.ts`, `apps/web/tests/e2e/agents.spec.ts`: tests.

## Change it

### Add a tool

1. Make sure the module's service already does the work, including its own authorization
   (membership, ownership, role). If not, add the method to the service first, in its module.
   Tools never query the database.
2. If the tool needs a service that isn't in `AgentToolServices` (`tools.ts`), add it there and
   pass it in the services object in `apps/server/src/routes/index.ts`. Use it only inside
   handlers: the reference page builds the registry with an empty services object, so touching a
   service while building the list throws.
3. Append a `defineTool({...})` to `startingTools` in the section for its audience:
   - `name`: snake_case, unique, verb first (`get_`, `list_`, `set_`).
   - `description`: what it returns or changes, in one or two sentences an agent can act on.
   - `audience`: the lowest that should see it. User and admin handlers get a non-null
     `session`.
   - `input`: `noInput`, or `z.object({...}).strict()` with `.describe()` on each field.
   - `annotations`: `readOnly` if it only reads, `writes` otherwise (set `destructiveHint: true`
     if it deletes or can't be undone).
   - `handler`: call the service with `session.user.id` or `headers`. Throw `AgentToolFailure`
     for an expected failure; let service `HTTPException`s through, they are mapped.
4. Add the name to the expected list in "the starting tools are valid" in
   `apps/server/tests/unit/agent-tools.test.ts`. If it writes, add it to the `writers` list there.
5. In `apps/server/tests/integration/agent-tools.test.ts`, call it over REST as the right
   audience and as one below (expect 401 or 403), and with bad input (expect 400). For a writer,
   check it answers 404 until enabled with `PATCH /api/admin/agent-tools/{name}`.
6. Open Admin → Agents, check it is listed (and off, if it writes), and try it with "Run as you".
   The reference page picks it up on its own.

### Turn on a tool that writes

1. Sign in as an admin and open Admin → Agents.
2. Switch the tool on. Rewording its description is optional; clear the field to restore the one
   in code.
3. Open pages pick up the change within a minute or on focus; MCP clients on their next
   `tools/list`.

### Connect an MCP client

1. Sign in as the user the agent should act as and open Account → Tokens. Make a token with a
   name and an expiry (30 days, 90 days, a year or none).
2. The token is shown once, with a ready-made Claude Code command and an `mcpServers` JSON block
   for Cursor and VS Code. The endpoint is `MCP_URL` when set (production:
   `https://mcp.starter.withseismic.com`), else `APP_ORIGIN` plus `/api/mcp`
   (`http://localhost:4300/api/mcp` in development). For Claude Code:
   `claude mcp add --transport http my-app <endpoint> --header "Authorization: Bearer sst_…"`.
3. Without a token the client sees only the public tools. A session cookie still works too, for
   a quick local test.
4. The client must not send an `Origin` other than `APP_ORIGIN`. Revoke the token in Account →
   Tokens when the agent no longer needs it; it stops working on the next call.

### Let a coding agent read the handbook

1. An agent working in this repo reads `docs/handbook/*.md` directly. Point it at
   `docs/handbook/00-start-here.md` and `AGENTS.md`; no server is needed.
2. An agent outside the repo (or one that should see the live reference) connects over MCP as an
   admin, following "Connect an MCP client" with an admin's token. It then has
   `list_handbook_pages`, `read_handbook_page` (`{ "slug": "billing" }`, or `reference` for the
   generated routes, variables, blocks and tools) and `search_handbook` (`{ "q": "webhook" }`).
3. Without MCP, an admin session can fetch every page as one document from
   `GET /api/admin/handbook.md`.
4. Pages are re-read on each request in development, so an edit to `docs/handbook` is visible to
   the agent on its next call.

## Rules

- Authorization lives in the service the tool calls, not only in the tool's `audience`. A user
  tool that takes an id must reach a service method that checks the caller owns or belongs to it
  (as `billing.summary(organizationId, userId)` does).
- Handlers call module services. Never import `@repo/db` or query the database in `tools.ts`.
  The buyer's tools in `apps/server/src/app/` are the buyer's code and get `ctx.db`, as their
  hooks and jobs do.
- The buyer's tools join this registry; never give them a list, route or check of their own.
  Never name a starter tool `app_…`.
- `readOnlyHint` must be true only for tools that change nothing. It decides whether a tool is on
  by default (unless `on` says otherwise, as `request_capability`'s does) and whether browsers
  ask the visitor before running it.
- Never log or store tool inputs' values, except a proposal's (kept to run it later, shown only to
  admins and pruned after 30 days) and full capture's (PRD 113: an admin setting, off by default,
  redacted, at most 2 KB, never for admin tools), and part B's `context` and
  `request_capability` text, which agents are told reaches the site's owner, cleaned and redacted.
  The call log keeps the input's key names only; keep it that way, and don't put inputs in log
  lines from handlers.
- MCP analytics never stores a caller's raw address (only `callerKeyOf`'s keyed hash), never
  guesses a harness (add a row to `harnessRules`, with a test, instead), and never sends an email
  to PostHog. The call log is written before anything goes to PostHog, and nothing PostHog or
  `beforeSend` does may fail or slow a call.
- An approved proposal of a starter tool runs as the approving admin. Don't change it to run as
  the agent's user: their role may have changed since, and the approver is who is accountable.
  A buyer's tool runs as the person who asked, in the organisation they asked from, but only
  after `approve` checks them again (still here, not banned, `admit` passing, still a member of
  that organisation); never run one as them unchecked or in another organisation, keep
  `approvedBy` in its audit entry, and never fill in an address or browser that wasn't kept.
- Never let a buyer's tool that writes be `public`, and never tell an agent to retry one that
  ran past its time limit: it may still finish.
- Don't return internal details from a handler error. Throw `AgentToolFailure` with a message
  meant for an agent, or let the service's `HTTPException` be mapped.
- Tokens come from Better Auth's API key plugin. Don't hand-roll keys or hashing, and don't
  accept tokens outside `POST /api/mcp`: `personalTokenHeaders` is the only way one becomes a
  session.
- Keep the Origin check on every POST route that runs a tool.
- Never give the server a model key to work jobs itself, and never let a job's instructions or
  its site data run anything: the agent does the work, through the tools and their modes. Keep
  the site's data on "Site data" lines in `claimPrompt`, quoted and marked as data.
- Claim a job only with the one statement in `claim`, keep the lease's time on the server's
  clock, and keep only the token's hash. Never make the job tools wait for approval.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/agent-tools.test.ts`: JSON Schema
  output, registry refusals, starting tools and default-off writers, audiences, the window counter
  and MCP framing for both revisions.
- `pnpm --filter @repo/server exec tsx --test tests/unit/app-tools.test.ts` and
  `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/app-tools.test.ts`:
  the buyer's tools (PRD 105, part C1): the name rule, a public writer and the start-up clash,
  `callAppTool`, timeouts (a reader's retry, a writer's `OUTCOME_UNKNOWN` and its late finish
  logged and audited), errors (`HTTPException`, unsendable results, logged once), and over MCP
  and REST the audiences, a bad token, bad input, a throwing tool's error, a writer's modes, an
  approved proposal run as the person who asked (and refused once they're banned or demoted),
  in the organisation they asked from (not their first, and refused once they've left it, with
  the audit entry's organisation, address and browser), the organisation a token's caller and a
  removed member act in, the audit entry and the call log.
- `pnpm --filter @repo/server exec tsx --test tests/unit/handbook.test.ts`: the handbook tools and
  the reference's tools table.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/components.test.ts`
  and `tests/unit/components.test.ts`: `list_components` and `get_component` for admins only, and
  an `import_page` instance checked against the component (PRD 78).
- `pnpm --filter @repo/server exec tsx --test tests/unit/mcp-analytics.test.ts`: the harness table
  (known clients, `Other (…)`, `Unknown`, never a guess), error types, redaction, the 2 KB cut,
  derived and client sessions, the latency histogram, and `beforeSend` with a fake PostHog client
  (changes, drops, throws, runs late, a failing capture, a full queue, and sending never waits),
  and `defineApp`'s check of `analytics`; the comparison windows.
- `pnpm --filter @repo/server exec tsx --test tests/unit/mcp-analytics-samples.test.ts`: the
  sample generator: the same calls each time, unique dated ids, sample people and visitors
  through known clients only, failures, days kept whole, quieter weekends.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/mcp-analytics-samples.test.ts`:
  the site patch adding them once (dry run, apply, audit), rollups untouched by them, every
  range's totals, harnesses, comparison and 90d series matching the log, sessions by sample
  people, the hourly top-up, and the remove route (auth, audit, rollups as they were, an empty
  board after, never added again).
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/mcp-analytics.test.ts`:
  real MCP calls as Claude Code, Cursor, an unknown client and none; unknown and forbidden calls
  logged; listing counts; sessions; rollups and the prune; every route's auth (viewer reads,
  admin-only PATCH, audited); full capture; `get_mcp_usage` matching the REST numbers; PostHog
  only with a key and the setting on.
- `pnpm --filter @repo/web exec playwright test tests/e2e/agents-analytics.spec.ts`: Agents →
  Analytics with the API stubbed, on desktop and mobile: range and harness in the URL, tool sort
  and drawer, clients, a session drawer, the settings and the empty state; today drawn as so far;
  the sample note, removing it as an admin, and a viewer without the button.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/design-tasks.test.ts`
  and `tests/unit/design-tasks.test.ts`: Explore's four tools for admins only (members, viewers
  and signed-out callers refused), the writers' tool-off error, the context with images inline
  over MCP only, untrusted variants refused with nothing saved, drafts saved with their
  rationale, files kept in their folder, and a closed task taking no more (PRD 109).
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server exec tsx --test tests/integration/agent-tools.test.ts`:
  every route and its auth, enable and disable, description overrides on REST and MCP, logging
  without input, the call log and stats, rate limits per user and address, pruning, and hidden
  server errors.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/personal-tokens.test.ts`:
  a token runs MCP tools as its user and records its last use; it is nobody on other routes; wrong,
  expired, revoked and banned-user tokens get 401; making and revoking are audited; an
  impersonating admin can't make one.
- `pnpm --filter @repo/web exec playwright test tests/e2e/access-tokens.spec.ts`: Account →
  Tokens with the API stubbed: make, copy the command, revoke, and expiry labels.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/agent-jobs.test.ts`:
  jobs for your agent (PRD 152): ten claims racing for five jobs get each once, a live lease
  refused, a lapsed one claimed again with the old token refused, a lapsed lease nobody took
  finished, an abandoned claim back to waiting on the tick (listed, counted, its old token told
  to claim again, Run now still refused, claimed again), a named claim losing the race, three
  lapsed claims failing a job and 14 days expiring one; 120 waiting jobs listed oldest first in
  three pages with nothing skipped; schedules' next times
  daily and weekly, three ticks at once leaving one job, a time skipped while the last is open,
  missed times making one, Run now refused while open, turning off; the claim and finish tools
  on by default, refused in approval mode, off refusing calls, members and viewers refused; the
  Ask your agent step leaving one job per person who moves on, its prompt quoting them as data;
  viewers reading people masked; paging; audit rows; the job going with her run; the prune.
- `pnpm --filter @repo/web exec playwright test tests/e2e/agent-jobs.spec.ts`: Agents → Jobs
  with the API stubbed: a schedule added, turned off and run, the status in the URL, a job's
  inspector and Cancel job, deleting with a confirmation, a viewer changing nothing, and the
  claim tool offering Off and On only.
- `pnpm --filter @repo/web exec playwright test tests/e2e/agents.spec.ts`: Admin → Agents with
  the API stubbed, and a fake `document.modelContext` that checks tools register, re-register
  when a writer is enabled, and call the API when executed, an `app_` tool from the buyer's
  code included.
- By hand, with `pnpm dev` running:
  `curl -s localhost:4301/api/agent/tools` lists the public tools, and
  `curl -s -X POST localhost:4301/api/mcp -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
  returns them over MCP. Add `-H 'User-Agent: Cursor/2.3.1'`, or an `initialize` with
  `"clientInfo":{"name":"claude-code","version":"2.1.4"}`, and the call shows under that harness
  in Agents → Analytics.
- `pnpm --filter @repo/server exec tsx --test tests/unit/page-edits.test.ts` and
  `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/page-edits.test.ts`:
  `propose_page_edit`'s modes (off, Approval, On), its refusals, the draft unchanged until an
  accept, partial accepts and declines, 409 on a stale page and `force`, replaced edits and audit
  rows.
- `pnpm --filter @repo/web exec playwright test tests/e2e/page-edits.spec.ts`: the review card
  with the API stubbed, on desktop and mobile.
- `pnpm --filter @repo/server exec tsx --test tests/unit/answer-drafts.test.ts` and
  `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/answer-drafts.test.ts`:
  the content tools' modes, viewers kept out, the link guard, markers, conflicts, revisions and
  `draft_article`'s unpublished page (PRD 59).
- `pnpm --filter @repo/server exec tsx --test tests/unit/opportunities.test.ts` and
  `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/opportunities.test.ts`:
  the ranking rules, and `get_growth_opportunities` returning the admin route's list (PRD 65).
- `pnpm --filter @repo/server exec tsx --test tests/unit/site-import.test.ts` and
  `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/site-import.test.ts`:
  every block's example fits and builds, field-path refusals, `import_page`'s modes, viewers kept
  out, the slug clash left alone, the imported draft, and the redirect with its refusals and
  audit row (PRD 66). `pnpm --filter @repo/web exec playwright test tests/e2e/site-import.spec.ts`:
  the marker, the handoff, the redirect step and the editor's image list.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/site-status.test.ts`:
  `get_site_status` and `set_site_status`'s roles, the switch and its audit row (PRD 92). With the
  site in maintenance, `curl -s https://<web domain>/healthz` still answers `ok`.
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/status.test.ts`:
  `draft_incident_update` off by default, refused when set straight to on, waiting for approval
  even with `requires_approval` cleared, and posted as the admin who approved it (PRD 72).
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/bookings-calendar.test.ts`:
  the bookings tools' reads, a viewer's masked, and `cancel_booking` off until enabled, refused
  when set straight to on, and run as the approving admin (PRD 153 part B).
- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/bookings-packages.test.ts`:
  `list_booking_packages` with and without a package, a viewer's buyers masked, and
  `list_bookings` and `get_booking` saying a package's session paid (PRD 153 part B2).
- `pnpm verify` from the repo root.
