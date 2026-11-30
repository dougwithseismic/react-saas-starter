# PRD 82: Automations

## Goal

Framer's Automations (Nov 2026) run agent workflows on a schedule or on events: a weekly analytics
email, a Slack note per form submission, a Slack note per publish, and a site audit. We own the
data behind each, so ours can be precise and free.

## Locked decisions

- Admin → Automations with ready-made recipes, each on/off with a schedule and a channel (email,
  Slack, webhook): weekly report (visitors, top pages, form submissions, sign-ups and revenue vs last
  week), publish notification, site audit (broken links, missing alt text, missing descriptions,
  slow pages from PRD 69; typos via a connected agent's proposal), and a stale-content nudge.
- Runs are logged with their output; runs use the job runner and the email/Slack adapters.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: Automations, the weekly report and the publish notification.** Admin → Automations
  with ready-made recipes, each on or off with a schedule where it has one and its channels
  (email to chosen admins, the Alerts Slack channel, one outbound webhook), a test send, and a
  run log.
- **Part B: the site audit and the stale-content nudge.** Broken links, missing alt text, missing
  descriptions and slow pages (PRD 69), typos via a connected agent's proposal, and a nudge about
  pages nobody has touched in a long time. Left open.

### Part A, locked

- Two recipes in `packages/contracts/src/automations.ts`: the weekly report and the publish
  notification. A recipe is off until an admin turns it on; one row per recipe in `automations`
  holds on or off, the schedule and the channels. No recipe builder, no agent tools.
- Channels reuse what exists, nothing new to connect: email through Loops' notice template to
  the admins picked (only accounts that are still admins get it), the Slack channel saved in
  Admin → Alerts (any other webhook saved there gets JSON), and one endpoint from Admin →
  Integrations, signed with its own secret and the same headers as PRD 67. Each channel can be
  switched on or off without forgetting who or which endpoint it was.
- Sends are tried once, with the outcome kept per channel in the run log (sent, failed with the
  reason, or skipped with why). No retries: a report a day late is worse than a clear "failed"
  and Send a test now. Email without Loops keys is "skipped: email isn't set up", said up front
  in the UI too, never an error.
- The weekly report goes on a weekday and UTC hour the admin picks (Monday at 08:00 by default;
  the site has no time zone setting, so UTC, with the admin's own time shown beside it). It is
  claimed in `job_runs` (`automations.weekly-report`), so it goes once across servers; a server
  that was down sends it up to a day late, never older, never for a time before the recipe was
  turned on, and never twice within four days when the schedule changes.
- The report covers the last 7 whole UTC days (ending yesterday) against the 7 before:
  visitors (distinct visitors who viewed a page), the top 5 site pages by views (app screens
  left out), form answers from visitors (spam left out), sign-ups (accounts created) and
  revenue, each with the change as a percentage ("new" when the week before had none). The
  preview in the UI is the same function.
- Revenue comes from a small `paid_invoices` ledger written by billing's `invoicePaid` listener
  (once per invoice, inside the webhook's transaction, like the affiliate and experiment
  listeners): what customers paid less tax, per currency, before refunds. It starts empty, so it
  counts payments from the day this ships; there is no Stripe call and no backfill.
- The publish notification never touches the pages module: a job-runner tick every minute reads
  new `page.published` entries (and `page.bulk_changed` entries that published) from the
  append-only audit log after a cursor kept in `job_runs` (`automations.publish-cursor`). The
  cursor moves with one compare-and-set, so one server sends each batch; entries are read 5
  seconds behind the clock so none are missed. Everything published in one tick goes as one
  message, one line per page (repeats of a page collapse), with who published it and a link:
  the live address for a page, the home page for the header and footer, the editor for the
  not-found page and overlays. Turning it on never sends old publishes.
- Each run stores when, the recipe, its trigger (schedule, event or test), the overall status,
  each channel's result, a one-line summary and the output (the report's numbers or the
  publishes). Admin → Automations shows the latest 20 per recipe with details and more on
  request; writing a run deletes that recipe's runs beyond the newest 200.
- Admin only, checked on the server by `requireAdmin`: viewers see everything and change
  nothing. Saving a recipe (`automation.updated`) and a test send (`automation.test_sent`) are
  audited and need the passkey step-up like every admin write.
- Admin → Automations sits in the Settings group after Alerts. Which recipe is open is in the
  URL.

## Acceptance criteria

- WHEN the weekly report is on THEN admins SHALL get it each Monday with week-on-week numbers.
- WHEN a site audit runs THEN it SHALL list each broken link and missing alt text with the page.

## Implementation Notes

### Part A: automations, the weekly report and the publish notification (built 2026-11-30)

Branch `autopilot/82a-automations`, migration `0056_automations` (`automations`: one row per
recipe with its switch, day, hour, channels and `enabled_at`; `automation_runs`: recipe,
trigger, status, summary, channel results, output, test sender, time; `paid_invoices`: one row
per paid invoice for the report's revenue).

**What was built**

- Two recipes in `packages/contracts/src/automations.ts`, with zod DTOs and OpenAPI:
  `GET /api/admin/automations` (recipes, last run, and the admins, email status, masked Alerts
  channel and Integrations endpoints the pickers need), `PATCH /api/admin/automations/{recipe}`,
  `POST …/{recipe}/test`, `GET …/{recipe}/runs?limit=` and `GET
  …/weekly-report/preview`, all behind `requireAdmin`; the two writes are audited
  (`automation.updated`, `automation.test_sent`).
- `modules/automations/service.ts`: channels (Loops `notice` email to picked admins who are
  still admins, with an `html` data variable for the report; the Alerts Slack channel, Block Kit
  or JSON; one Integrations endpoint signed with its secret and the PRD 67 headers), each tried
  once with a readable outcome; runs logged and pruned to 200 per recipe on write.
- A one-minute tick in `index.ts`: the weekly report claimed in `job_runs`
  (`automations.weekly-report`) when due, never before `enabled_at`, never more than a day late,
  never twice within four days; publishes read from the audit log through a compare-and-set
  cursor (`automations.publish-cursor`) five seconds behind, batched, repeats collapsed.
- `report.ts`: the numbers in one query each, rendered as plain text, HTML and Slack blocks.
- Billing's `invoicePaid` listener writes `paid_invoices` (paid less tax is computed when read).
- Admin → Automations (`features/admin/automations.tsx`), in Settings after Alerts: recipe rows
  with a switch, schedule and last run; the open recipe in `?recipe=`; day and hour with the
  local time; channels with admin checkboxes, the Alerts channel and an endpoint picker, each
  linking to where it's set up; "Send a test now" with each channel's result; this week's
  numbers; the run log with details and "Show more". Viewers see it all with the controls off.
- Handbook `38-automations.md`, public docs `/docs/automations`.

**Decisions**

- Publishes are detected from the audit log, so the pages module and publish UI are untouched.
  A bulk publish whose ids the log shortened to "(changed)" falls back to the versions its admin
  published in the two minutes before the entry (`page_versions.published_by`).
- Revenue needed a ledger; it starts empty (no backfill, no Stripe call), which the public docs
  say.
- The publish cursor also moves while the recipe is off, so turning it on never sends old
  publishes.
- Changes save as they're made (no Save button), shown before the server answers and rolled back
  with a toast on error, matching Alerts.
- The site name in the report is Admin → Site settings' name, or `APP_NAME`.
- After review: a change loads, merges and saves under a per-automation advisory lock, and the page
  sends one change at a time per automation (a mutation scope), so a switch and a tick straight
  after it can't undo each other. The paid-invoice listener runs in a savepoint that logs and
  never throws, like the affiliate and experiment listeners. Banned admins can't be picked and get
  nothing. Top-page paths are cut to 80 characters in Slack and the section kept under 3,000.
  "Next run" skips a due time within four days of the last report, as the tick does.

**Known limits**

- Email depends on the Loops notice template showing `subject` and `body` (or `html`); there's no
  email preview in the app.
- No retries: a failed channel waits for the next run or a test.
- Times are UTC with the local time shown; the site has no time zone setting.
- A bulk publish whose ids the log kept lists a page that was already live even if its republish
  failed.
- The publish window ends at the ticking server's clock less five seconds; replicas with clocks
  more than five seconds apart could miss an entry (production runs one replica).

**Production** (2026-11-30): live 85dc4d4 (PR #86), migration 0056 applied by the pre-deploy step.
As the read-only demo viewer, Admin → Automations lists both recipes off; this week's preview
shows 25 visitors, 3 sign-ups and the top pages (/, /pricing, /answers); the run log is empty;
`PATCH /api/admin/automations/weekly-report` and `POST …/test` answer 403. Production has no
Loops or Slack set up, so only a webhook channel could send today.

**Open**

- Part B (site audit and stale-content nudge).
- No agent tools for automations yet.

### Part B: the site audit and the stale-content nudge (built 2026-11-30)

Branch `autopilot/82b-site-audit`, migration `0061_site-audit` (`automations.options` jsonb,
`{ staleDays }` for the nudge, and `automation_runs_running_idx`, one running audit per recipe;
the number is contested, regenerate at merge).

**What was built**

- A third recipe, `site-audit`, in `packages/contracts/src/automations.ts`: weekly on the
  report's schedule model (Monday 08:00 UTC by default, claimed in `job_runs` as
  `automations.site-audit`, a day's grace, never twice within four days, never before
  `enabled_at`) plus **Run now** (trigger `manual`), with the issue kinds, groups, limits,
  summary and state DTOs and the plain-language helpers.
- `modules/automations/audit.ts` (`siteAudit`): reads only published copies, with its own
  queries (the pages module is untouched), a batch of 50 copies at a time in two passes so a big
  site fits in memory. Subjects are published pages with an address, their published
  translations in the site's languages, the header and footer (and their translations),
  not-found page and live overlays, and published answers and their published translations.
  Checks: internal links that go nowhere, go to a draft page or translation, or open an overlay
  that isn't live, on the page or another (redirects count as landing, matched case-sensitively
  as the server does; `/docs/<slug>` against the public docs, `/design-system` as a known
  address, `/media/<id>/…` against public `media_assets` rows, `/r/<key>` against approved
  affiliates' codes and live short links; app screens and other files aren't checked); links to
  other sites through the webhooks' address guard (`links.ts`: HEAD then GET, body unread, no
  cookies, 5 s, four at a time, each address once, at most 300 a run; 404/410 broken, other
  failures "Couldn't reach"); `#anchors` with no matching id on the page and `/path#id` with none
  on the other page (block anchors, FAQ items, Article Markdown headings via `answerOutline`,
  `main-content`, `top`), the header's, footer's and overlays' judged on every page they show on,
  each with how to fix it; images with empty alt
  (block images unless the library has alt for the file, and Markdown; layout backgrounds and
  video posters are decorative); missing or over-160-character meta descriptions (not on noindex
  or password-protected pages); slow pages from PRD 69 (LCP, INP or CLS p75 in the poor band with
  at least 50 samples in 28 days, one problem per page); pages whose copy can't be read, listed
  as "couldn't check" while the rest carries on; and pages whose latest meaningful version (or
  publish) is older than `staleDays` (180 by default, 7 to 1,095, choices from 30 days to 2
  years). Each problem names its block as Layers does, with a few words of its text, and opens
  the editor at it (`?node=`). Kept: 500 problems, 50 per page, 100 stale pages; pages
  past the limit are counted (`pagesLeftOut`); counts cover everything.
- The service runs one audit at a time across servers: a `running` row in `automation_runs`,
  claimed through a partial unique index, holds its progress (written at most once a second) and
  becomes the run when it ends. Run now during a run answers `alreadyRunning` with who started
  it; the tick only starts the scheduled audit. A run stops after 10 minutes; a running row older
  than 15 (a server restarted mid-run) is marked failed by the next tick. A run that throws is
  logged as `failed` with a plain `output.error` and sends nothing. The full audit is stored in
  the newest run's output only (older runs keep the summary); the run log reads the summary;
  `GET /api/admin/automations/site-audit/latest` serves the newest finished audit, the run in
  progress and the last failure; `POST …/site-audit/run` starts it (audited as
  `automation.audit_run`; viewers get 403); `POST …/site-audit/test` answers 400.
- `audit-message.ts`: email (text and HTML), Slack Block Kit and webhook
  (`automation.site_audit`, `data.audit`, `data.url`): the counts, the five pages with the most
  problems, five pages to refresh, how many links to other sites weren't checked and why, and a
  link to the full list.
- `get_site_audit` (admin, read-only, no input) returns the latest audit (its first 25 pages and
  150 problems, the rest counted), whether one is running and the last failure. Its description tells an agent to propose fixes, typos included,
  through `get_page_text` and `propose_page_edit` (and `set_media_alt`). No model call.
- Admin → Automations, Site audit (`features/admin/site-audit.tsx`): Run now with a progress bar
  ("Checking page 12 of 40…", then "Checking links to other sites: 150 of 300…", and who started it; "Already running, started by …" when another
  run is going), "finished" only when a new result was saved, counts at the top that filter the list (`?issues=` in the URL),
  findings grouped by page in plain sentences with the block's Layers name and text, "Open in
  editor" (the page or translation's editor at the block, the answer editor, or the answer
  translation's) and "See speed" for slow pages, a "Couldn't reach" count when there are any, pages to refresh with their age, an "All clear" state for a clean site, a plain alert
  when the last run stopped, "No audit yet" before the first. The recipe adds a "Pages to
  refresh" select; the run log shows "Run now by …" and "Not sent" when no channel was on.
  Viewers see the findings without Run now.

**Decisions**

- The stale-content nudge is a section of the audit, not its own recipe: one weekly message
  about the site's health, one place to look.
- Run now sends to the channels that are on even when the recipe is off, like Send a test now,
  and is a real run rather than a test (the site audit has no test button).
- Run now answers at once and the page polls `latest` every second while it runs, so a slow
  audit never holds a request open.
- Findings open the editor at the block through `?node=`, one effect in the editor (agreed as
  the only editor change): select, switch to a breakpoint that shows the block, scroll to it.
- Links to other sites go through the webhooks' address guard rather than a second one, with
  `allowHttp` added for plain http on port 80. A refused address and a name that doesn't
  resolve get the same words, so the audit can't be used to map the server's network.
- "Couldn't reach" is its own group, apart from broken links: a timeout or a 500 may be the
  other site's bad day, a 404 or 410 isn't.

**Known limits**

- A run checks the first 300 addresses on other sites; the rest are counted and named as
  unchecked. Sites that refuse unknown visitors (some answer 403 to anything but a browser) show
  as "Couldn't reach".
- A redirect to another site counts as landing: where it goes isn't followed.
- An answer translation's next step is the original's, checked on the original.
- Basic Heading blocks render no ids, so an anchor needs an Article heading or an FAQ list's
  Anchor id.
- Slow pages need 50 samples in 28 days and come from the speed report's top 100 paths.
- A run is held by the server that started it: if that server restarts mid-run, the run shows
  as running until the next tick past 15 minutes marks it stopped.
- Library alt text is read for block images only; Markdown images need their own, as on the
  site.

**Open**

- Following redirects to other sites, each hop through the address guard.

**Production (part B, 2026-11-30):** live as 1a3d9a2 (PR #93, migration `0061_site-audit`). Verified as
the demo viewer: Admin → Automations lists Site audit (off) with When, Pages to refresh, Where it goes
and Findings; `GET /api/admin/automations/site-audit/latest` answers 200 with no audit yet,
`POST …/site-audit/run` answers 403 for the viewer (read-only) and the API 401s signed out. No audit
has run in production: the first one waits for an admin to press Run now or turn it on.
