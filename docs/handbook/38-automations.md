---
title: Automations
summary: Admin → Automations takes people through steps (emails, waits, tags, plan access, notes to the admins, and if/otherwise branches) from what the product records, run once across servers and restarts; keeps segments of people that newsletter sends and automations share; and sends a weekly report, a note on every publish and a weekly site audit by email, Slack or webhook, logged run by run.
area: Product
order: 38
---

## What it does

Admin → Automations has three tabs: **For people** (`/admin/automations/people`, PRD 123), where
each automation takes people through steps one by one; **Segments**
(`/admin/automations/segments`, PRD 123 part B), saved rules about people that a newsletter
send or an automation can use; and **Reports and notices** (`/admin/automations`, PRD 82),
recipes that tell the team how the site is doing. Automations for people and segments have
their own section below.

The recipes are ready-made: an admin turns one on, points it at channels and tests it. Part A of
PRD 82 ships the first two; part B the third:

- **Weekly report**: on a chosen weekday and hour (UTC, Monday 08:00 by default), the last 7
  whole UTC days against the 7 before: visitors, the top 5 site pages, form answers, sign-ups
  and revenue, each with its change. The page previews the numbers it would send now.
- **Publish notification**: who published which page, the header or the footer, with a link,
  and when the whole site went live or into coming soon or maintenance. Publishes in the same
  minute go as one message. Each run is listed under the events it read in Admin → Developers'
  delivery log (see [Hooks](hooks)).
- **Site audit**: on the same weekly schedule as the report (Monday 08:00 UTC by default), or
  on **Run now**, reads every published page, translation, answer and site part and lists what
  a visitor would trip over: broken links on the site and to other sites, in-page `#anchors`
  that land nowhere, images without alt text, missing or too-long meta descriptions and slow
  pages (real-user speed in [Analytics](analytics), PRD 69), plus the pages nobody has changed
  in N days (180 by default, chosen on the recipe). Findings are grouped by page with a link
  that opens the editor at the block; the channels get the counts and the worst pages.

Each recipe sends to any of three channels, each switched on its own and remembering its
choice while off:

- **Email** to the admins picked, as the `notice` email (see [Email](email)).
- **Slack**: the channel saved in Admin → [Alerts](admin-panel). A non-Slack webhook there gets
  JSON instead of Block Kit.
- **Webhook**: one endpoint from Admin → Integrations, signed with its own secret and the same
  headers as [Outbound webhooks](webhooks).

Every run (scheduled, on an event, a test, or the audit's Run now) is logged with each channel's
outcome.

## How it works

**Settings.** One `automations` row per recipe, written the first time an admin changes it; no
row means off with the defaults. `enabled_at` is when it was last turned on: a schedule never
sends for a time before it, so turning a recipe on never catches up. Email recipients are saved
only if they're admins, and sends only go to those who still are.

**The tick.** `automations.tick()` runs every minute from `apps/server/src/index.ts` and does two
things, each in its own `try`:

1. *The weekly report.* `lastDue(schedule, now)` is the latest time the schedule fell due. If it
   is at or after `enabled_at` and less than a day ago, the server claims it in `job_runs`
   (`automations.weekly-report`) with an upsert that only wins while `last_run_at` is more than
   four days before that due time. One replica wins; moving the day can never send two reports
   within four days, and a server down for more than a day skips that week.
2. *Publishes.* The publish notification reads the app's event outbox (PRD 105, part B2;
   see [Hooks](hooks)), never the pages module: every publish (one page, a bulk publish, a
   schedule's, the site patch command's) raises `page.published` in its transaction, and a
   saved change of the site's status raises `site.status_changed`. A cursor in `job_runs`
   (`automations.publish-cursor`) over the events' `occurred_at` moves to five seconds ago with
   a compare-and-set, so one replica reads each window, and late commits aren't missed. The
   first tick only sets the cursor. The window is read even while the recipe is off, so turning
   it on never sends old publishes. Test events never count. A tick reads at most 500 events;
   when more are waiting, the cursor stops at the last one read and the next tick carries on. A
   page published twice in a window is one item ("2 times"). The run stores the ids of the
   events it read (`automation_runs.event_ids`) for the delivery log; a replay never runs it
   again.

**The numbers** (`modules/automations/report.ts`, `weeklyReport`): visitors are distinct
`visitor_id`s on client `page_viewed` events; top pages are those events by path with app
screens (`isAppPath`) left out; form answers are `form_submissions` from visitors that aren't
spam; sign-ups are `user` rows created; revenue is `paid_invoices`, amount paid less tax, per
currency, before refunds. The change is `(this − before) ÷ before`, or "New" when the week
before was 0.

**Revenue** comes from a `paid_invoices` ledger that billing's `invoicePaid` listener writes
inside the Stripe webhook's transaction, once per invoice (`on conflict do nothing`). It starts
empty when this ships: there is no backfill and no Stripe call.

**Sending.** Each channel is tried once; there are no retries. Results are `sent`, `failed` with
a readable reason ("Slack answered 404: no_service", "The email provider didn't accept the email") or
`skipped` with why (no Slack channel, endpoint off or deleted, email not set up, naming the
settings to add, no admin picked). The run's status is `sent`, `partial`, `failed`, or `skipped` when nothing was tried.
Slack and webhook posts go through `sendWebhook` from the webhooks module (address checks, no
redirects, a deadline). Writing a run deletes that recipe's runs beyond the newest 200.

**Payloads.** Email: subject, plain-text `body`, and for the weekly report and the site audit
`blocks` (`EmailBlock[]`: paragraphs, headings, lists, a table), which the `notice` template
draws in the email design like every other email (PRD 145, part A; see [Email](email)); the
report's numbers are a table, the audit's pages headings and lists. Slack: Block Kit with a `text` fallback. Webhook:
`{ id, type, created, data }` with `type` `automation.weekly_report` (`data.report`, `data.url`)
or `automation.pages_published` (`data.published`), plus `test: true` on tests.

**Tests.** "Send a test now" runs the recipe immediately on the channels that are on, whether
the recipe is on or not, marked as a test. The publish test uses the latest real publish, or a
sample page when there's none. Admin → Emails lists the three recipes' emails under Reports;
its preview and **Send me a test** use `sampleEmail(recipe, admin)`: this week's figures, the
latest audit (or `sampleAudit()` before the first) and a sample publish, marked as a test. The
site audit has no test send here: Run now is a real run, and
`POST …/site-audit/test` answers 400.

## The site audit

**Running it.** A run in progress is an `automation_runs` row with status `running`, claimed with
an insert the partial unique index `automation_runs_running_idx` (one per recipe) lets through
once, so one audit runs at a time across every server. The row's `output.progress`
(`SiteAuditProgress`: checked, total, who started it and how) is written at most once a second,
so any server answers `GET …/site-audit/latest` with it; the row becomes the run when the audit
ends. `POST /api/admin/automations/site-audit/run` (`startAudit`) starts it in the background and
answers at once with `SiteAuditStart`: the state plus `alreadyRunning`, true when another admin,
the schedule or another server got there first (the page says "Already running, started by …").
The page polls `latest` every second while `running` is set and shows "Checking page X of Y" (then
"Checking links to other sites: X of Y", from `progress.links`) and who started it; when the run ends it says "finished" only if a new result was saved, else it
shows the failure. The tick only starts the scheduled audit (`scheduledAudit` answers `started`)
and never waits for it. The schedule is the weekly report's model: the same `lastDue`, a day's
grace and a `job_runs` claim (`automations.site-audit`) that never sends twice within four days.
Run now (trigger `manual`) sends to the channels that are on even when the recipe is off, like a
test.

A run stops at `siteAuditLimits.timeLimitMinutes` (10); one that throws or runs out of time is
saved as `failed` with `output.error` (a plain sentence; the error's name and message go to the
server log) and nothing is sent. Each tick first runs `expireAudits`: a `running` row older than
`siteAuditLimits.staleRunMinutes` (15), left by a server that restarted mid-run, is marked failed
with "The audit stopped answering…". Running rows never show in the run log or the recipe's last
run.

**What it reads** (`modules/automations/audit.ts`, `siteAudit`): only published copies, with the
automations module's own queries (the pages module is never called). It holds what each copy says
about itself (title, description, noindex, password) for every page, and reads the blocks
`siteAuditLimits.batch` (50) copies at a time, twice: first for the ids each address's anchors
may land on, then for the checks, yielding to the server between batches. Translations are
filtered in SQL to the offered languages and published copies.

- *Subjects*: published pages with an address and their published translations in the site's
  languages (`site_settings.languages`), the header, footer (and their translations, listed as
  "Header · FR"), not-found page and live overlays, published answers (Markdown body and next
  step) and their published translations in the offered languages (`answer_translations`, the
  translation's own body; listed as "· FR", opening `/admin/answers/<id>/translations/<lang>`).
- *The address set*: every published page and translation path, the answers, tools and public
  docs sitemap sources (`pathsOf`, so `/docs/<slug>` lands only on a doc that exists),
  `/design-system`, and redirects (site, page and answer redirects count as landing). Page
  addresses match whatever the case; redirects match as the server does: case-sensitive, on the
  decoded path without `?`/`#`, trailing slashes trimmed. App screens (`isSitePath`) and other
  file addresses (`/robots.txt`) aren't checked.
- *Links*: every `href` in a visible block (hidden blocks and what they hold are skipped),
  every link in Article Markdown and answers, and a formatted Text's links (PRD 97 part B: its
  `text` when `format` is `"markdown"`, named by its words). A site path with no page is "goes nowhere"; one
  whose page is a draft is "isn't published"; `#overlay-…` needs a live overlay, on this page or
  another (`/pricing#overlay-newsletter` opens it over pricing); `#id` needs a
  matching block id (anchor props, FAQ items, `answerOutline` headings in Article Markdown,
  `main-content` and `top`) on the page or its header or footer; `/path#id` checks the other
  page's ids. Full addresses on the site's own origin are treated as site paths;
  `mailto:`/`tel:` are ignored.
- *Anchors on shared parts*: a `#id` in the header, footer or an overlay is judged on every page
  it's shown on. The header and footer show on each page in their language (the translation if
  published, else the default; translated answers take the home page's language's copy only
  when the home page has one). An overlay shows where its own trigger targets the page
  (`overlayHasAutoTrigger` and `overlayShowsOn`) or a link on the page, its header or footer, or
  another overlay there opens it, as the pages module carries them. The problem says on how many
  ("2 of the 14 pages it's shown on, like /pricing") and, when some pages have the id, suggests
  putting the page in the link (`/about#team`).
- *How to fix an anchor*: anchor problems end with the fix as the editor offers it: a heading in
  an Article block (`## Getting started` is `#getting-started`) or an FAQ list's Anchor id in
  its Style panel; for answers, one of the answer's headings.
- *Library files and referral links*, looked up together once every page is read:
  `/media/<id>/…` needs a `media_assets` row with `visibility` public ("isn't in the media
  library any more", "goes to a private file"); `/r/<key>` needs a live `affiliate_links` key of
  an approved affiliate with a code, or an approved affiliate's own `code` (the redirect sends an
  unknown key to the home page). Only the affiliate tables are read; the affiliates module isn't
  called.
- *Links to other sites* (`links.ts`), checked last: each address once per run (the fragment
  dropped, `//host` read as https), the first `siteAuditLimits.externalLinks` (300), four at a
  time (`externalAtOnce`). Each goes through the webhooks' address guard (`resolveTarget` with
  `allowHttp`, so plain http on port 80 too): public addresses only, the connection pinned to
  the address checked, redirects never followed. A HEAD, then a GET when HEAD isn't 2xx/3xx, the
  body never read, no cookies, credentials or referrer sent, one 5-second deadline
  (`externalTimeoutSeconds`) for DNS and both. 2xx and 3xx are fine; 404 and 410 are broken
  links; anything else (another status, a timeout, a refused connection, a bad certificate, an
  address that doesn't lead to a public site) is "Couldn't reach" (`unreachable-link`), counted
  apart as it may be the other site's bad day. No check starts in the last 5 seconds of
  the run's time limit. `externalChecked` and `externalSkipped` say how many were checked and left;
  the card, the messages and `siteAuditSkippedText` say why ("a run checks the first 300").
- *Images*: an image prop `{src, alt}` with empty alt, unless it's a library file
  (`/media/<id>/…`, `mediaIdOf`) whose `media_assets.alt` isn't empty: the site shows that
  (`kit/media.tsx`). The library's alt is read in one query after the pages. Markdown images
  show only their own alt, so one without is flagged. Backgrounds on Section/Stack/Grid and video
  posters are decorative and skipped.
- *Descriptions*: pages and translations (not site parts, noindex pages, or pages behind a page
  or folder password) with none, or over `siteAuditLimits.descriptionMax` (160).
- *Slow pages*: `createSpeed(...).summary({ days: 28 })` (the top 100 paths); readings for paths
  that read the same ("/Pricing/" and "/pricing") are merged, keeping the one with the most
  samples per number. A page is slow when LCP, INP or CLS has a p75 in the "poor" band over at
  least `vitalsLimits.minSamples` (50): one problem per page naming each poor number.
- *Couldn't check*: a page whose published copy can't be read (a damaged snapshot) is listed with
  an `unchecked-page` problem, the page id and error message go to the server log, and the rest
  of the audit carries on.
- *Pages to refresh*: published pages whose newest meaningful `page_versions` row (something
  added, changed, removed, moved or a field changed; or the first or baseline version) is older
  than `staleDays`, else their `published_at`. Oldest first, at most 100.

Each problem carries its block (`id`, the Layers name, a few words of its text). "Open in editor"
adds `?node=<id>` to the page editor's address (translations too: `?language=fr&node=…`): the
editor selects the block, switches to the first breakpoint that shows it and its parents, and
scrolls it to the middle once the canvas has settled (see [Site editor](site-editor)). Repeats
of the same problem in the same block collapse. A run keeps at most 500 problems (50 per page); pages with none kept are
counted in `pagesLeftOut`, and the counts always cover all of them.

**Stored.** The full audit is the run's `output.audit`. When a run ends, older runs keep only the
summary (`pages` and `stale` are stripped), so one full audit is stored. The run log and the
recipe list read the summary only (counts, what was checked, external links checked and left) and `latestAudit()`
serves the newest finished one, read through `siteAuditSchema` so a run saved before a field was
added gets its default. `automations.options.staleDays` and the running index (migration
`0061_site-audit`) are its schema.

**Messages** (`audit-message.ts`; `auditBlocks` for the email, `auditText` for its text part): a subject with the count ("found 12 things to fix" or "all
clear"), the five pages with the most problems (three each), five pages to refresh, the links to other
sites left unchecked and why (when any were), and a link to `/admin/automations?recipe=site-audit`. In Slack, `*`, `_`, `~` and
backticks in titles and problems are swapped for look-alikes so they can't break the bold, and
each section is cut without splitting an `&amp;`. The webhook's `type` is
`automation.site_audit` with `data.audit` (the full audit) and `data.url`.

**Agents.** `get_site_audit` (admin, read-only, no input) returns `{ audit, running, failed }`,
the audit cut by `siteAuditExcerpt` to `siteAuditLimits.agentPages` (25) pages,
`agentIssues` (150) problems and `agentStale` (25) pages to refresh; `more` and `pagesLeftOut`
count the rest.
Its description tells an agent to fix problems through `get_page_text` and `propose_page_edit`
(and `set_media_alt` for alt text), and to look for typos the same way. The server calls no
model.

## Automations for people

PRD 123, parts A and B. An automation is a trigger, up to 5 conditions and up to 20 steps, a
branch's paths included in a limit of 40 in all (`flowInputSchema` in
`packages/contracts/src/automation-flows.ts`), saved as a draft by an admin or an agent and
turned on by an admin. Statuses: `draft` (never on), `on`, `off`. Eight starters (`flowStarters`:
onboarding, welcome a new member, welcome to Pro, welcome to Team, win-back, unfinished course,
recover a failed payment, win back an abandoned checkout) make drafts. Onboarding and Welcome a new member come first: both start
everyone who signs up, so they work on any site, with no billing or courses.

- **Onboarding** (PRD 145, part C): a welcome; getting started on day 1; on day 3 a branch on
  the site's key action (`did`, `onboarding_completed` until the admin picks another) with a
  nudge on the no path; a check-in on day 7. A starter's `billingSteps` go on the end only when
  billing is on (`starterInput`, called by `create` with the server's `billingOn()`): here a wait
  to day 10 and a branch on the Free plan whose email is a plan reminder, worded from `plans`
  (the trial when Pro has one) and marked `marketing`. Welcome a new member stays: two emails (a
  welcome, then a check-in three days later).

- **Win back an abandoned checkout** (`abandoned-checkout`, PRD 151): `checkout_abandoned`,
  repeating; wait 1 hour, "You left something in your cart", wait 1 day, "Your cart is still
  waiting" (`discount: null` until the admin ticks **Add a single-use code** and picks 1 to
  90 percent). Both emails have a `design` (`recoveryFirstDesign`, `recoverySecondDesign` in
  `packages/contracts/src/store-recovery.ts`): a heading, an opening line with
  `{{first_name}}`, the message block that the server fills with the cart, the "Return to your
  cart" button on `{{url}}`, and a closing line. `flowProblem` checks a checkout flow's emails
  against `checkoutEmailSlots` (`first_name`, `url`, `body`), and refuses a `discount` on
  any other trigger's email. In the step's fields, a checkout flow's email shows who it goes to
  and the code option in place of "It markets something". The trigger, the link, the code and
  the Orders numbers are in [Store](store#abandoned-checkouts).

- **Can't fire yet** (`triggerCantFire` in `apps/server/src/modules/automations/can-fire.ts`).
  The server says, in a sentence, when nothing on the site can set a trigger off as it is now:
  plan, payment, store-purchase and abandoned-checkout triggers while billing is off (no Stripe keys,
  `missingBillingSettings`; the store's checkout runs on billing's keys), a
  course trigger when there are no courses or its own course is gone. It's `cantFire` on each
  automation, each list row and each starter (null when it can fire). It's a warning, never a
  refusal: the starter says it under its description, the editor shows it above the steps and
  Turn on asks first ("Turn on anyway"), and an automation that's on with it shows "Can't start
  anyone yet" in the list. It starts people once the site changes. `get_automation` returns it
  and `draft_automation`'s message repeats it for agents.

- **Triggers** come from what the product already records, each read through a cursor in
  `job_runs` (`flowJobs`): the app event outbox (`user.signed_up`, `user.email_verified`,
  `subscription.started`, `.changed`, `.cancelled`, `payment.failed`, `order.paid`,
  `course.enrolled`, `.completed`), newsletter confirmations (`subscribers.confirmed_at`), community events
  that ended (their `going` RSVPs), abandoned store checkouts (`store_abandoned_checkouts`,
  PRD 151: each its own entry, at most one run per address in 7 days across every
  `checkout_abandoned` automation, and someone with a paid order since leaves before each step),
  and (PRD 147, part C2) tickets that became valid (`event_tickets.issued_at`, flowJobs `tickets`)
  and tickets let in at the door (`check_in_recorded_at`, flowJobs `check-ins`). A window is read up to 5 s behind the clock and 500 rows at
  a time (ties at its end included), everyone it starts is inserted, then the cursor moves by
  compare-and-set. Each tick also reads the 10 minutes behind the cursor again (`overlapMs`),
  for rows stamped before the cursor that committed after it; runs' unique keys make the
  re-read start nobody twice. A cursor's first tick starts at now. "Goes quiet" is looked for once an hour (claimed in
  `job_runs`): members whose last sign-in, visit or sign-up passed the days within the last two
  days, in one query for every automation listening (each its own band of days). A tag step that adds a new tag starts the `tag_added` automations at once, carrying a
  hop count in the run's `context`: past 3 hops (`tagHops`) the tag goes on but starts nothing,
  and the step's detail says so. Anything that happened before `enabled_at` starts nobody.
- **Only confirmed addresses start**, since anyone can sign up with anyone's address: people
  come from `user.email_verified = true` (`peopleByIds`, `owners`, the inactivity query).
  "Signs up" fires on `user.signed_up` when the account was confirmed at once (social sign-in)
  and otherwise on `user.email_verified`, keyed `signed-up:<user id>`, once per account
  (whatever its address now) and never for an account made before `enabled_at`. Plan triggers start the organisation's
  owners, with the organisation in the run's `context`; a move between paid plans
  (`subscription.changed`) starts only automations for that plan. Every subscription event
  (started, changed, cancelled) is also a "Changes plan" signal (`signalsOf`) from its
  payload's `from.plan` to its `to.plan`, matched against the trigger's `from` and `to` (null is
  any plan) and keyed on the event; a `subscription.changed` that keeps the plan (seats only)
  sets off nothing. "A payment fails" reads `payment.failed`, keyed on the event: each
  Stripe retry that fails is a new signal, and the one-active-run index keeps someone already
  in it from starting again. Billing's webhook writes both events; automations only read them.
- **Tickets** (PRD 147, part C2; see [Events](52-events.md)). "Buys a ticket"
  (`ticket_bought {eventId|null}`) starts a ticket's holder when it becomes valid (paid, free,
  approved or sold at the door), keyed `ticket-bought:<event id>` so a holder of several tickets
  starts once. "Checks in" (`ticket_checked_in {eventId|null}`) starts them when it's let in,
  read by when the server recorded the scan, so one kept offline counts when it arrives. At an
  event that sells tickets "Attends an event" fires with "Checks in" (the same key as at the
  end, `event-attended:<event id>`), and a ticketed event nobody was let in at starts its
  holders, with members who answered going, when it ends. A ticket's address can be anyone's,
  so it starts someone only when it's the verified email of the account that bought it (signed
  in for a free ticket, `buyer_user_id`, or on its paid order), the email Stripe took for its
  paid order, or it was let in at the door (`confirmedTicket`). Any account's matching email
  isn't enough: anyone can type a member's address for a free ticket. People with no account are
  started by address and name, as subscribers are. Tagging attendees is an automation with
  one of these triggers and a tag step.
- **Runs** (`automation_flow_runs`): one per person and entry, unique on automation, address and
  entry key (`once`, or the trigger's own key when the automation repeats), and one active run
  per person per automation (a partial unique index). Inserts are `on conflict do nothing`, so a
  window read twice starts nobody twice, and go in only `where exists` the automation with
  status `on`: a tick that read it as on before an admin turned it off starts nobody after.
- **The scheduler**: `due_at` is when a run is looked at next (now, a wait's end, a retry), so a
  restart loses nothing. Each tick (every minute, from `index.ts`) claims due runs with `for
  update skip locked` and a 5-minute lease (`claimed_at`, `claim_id`), 100 at a time; every
  write to a run checks its `claim_id`. Each step a run takes is a row in
  `automation_flow_steps`, unique on run and step, written as `sending` before its effect, so a
  run picked up again never repeats a finished step, and an email's row id is its idempotency
  key with the provider. The lease is renewed (`renew`) before each step that does something
  and the run is dropped if it's no longer ours. An email row found still `sending` (cut off
  mid-send) is sent again only when the transport is `idempotent` (Resend); otherwise it's
  `skipped` with "Not sent again: …". A try after a retry marks the row `sending` again first.
  A wait is due at the step's start plus its length.
- **Conditions** are checked at the start and before each step; someone who stops matching
  leaves with "They stopped matching: …". `plan` reads the best of `plansOf` (subscriptions and
  plan grants, at the engine's clock). `bought` and `not_bought` take a product (or anything)
  and optional days. `in_segment` reads the segment's rules at that moment through
  `segment-match.ts` (a deleted one matches nobody). `payment_overdue` asks billing's own rule,
  `isPaymentFailing` (a failed payment Stripe is still retrying, or `past_due`/`unpaid`, and the
  subscription not ended), of the trigger's organisation, or else of the ones they own (a member
  who isn't an owner can't change the card), read only. `did` (PRD 145, part C) takes an event
  from `flowEventNames` (every event in the analytics registry that can be a goal) and holds when
  the run's account has one in `analytics_events` (kept `analyticsLimits.retentionDays`, 400 days); a run with
  no account (a subscriber) never has. Browser events are only recorded while analytics is
  allowed, and never for admins or the read-only login, so those count as not done, except
  `onboarding_completed`, which also holds once the account's `onboarded_at` is set.
  `flowEventText` says it as something they did ("They've finished onboarding"). Every
  condition goes through `holds`; person rules share `matchPeople` with segments.
- **Branches** (`type: "branch"`): a condition, then a `yes` and a `no` list of ordinary steps
  (at most 10 each; no branch inside a branch). `flowPlaces` walks the tree in order (a branch,
  its yes path, its no path) and gives each step its name ("Step 2's yes path, step 1"), its
  order and the step after it: a path's last step goes on to the step after the branch.
  `decide()` checks the condition once and records the path on the branch's step row (`path`,
  set only `where path is null`), so a run picked up again takes the same path; the row's detail
  says why ("Yes: They have the tag vip."). Ids are unique across the whole tree, so runs,
  people filters and numbers work on path steps unchanged. A branch with nothing on either path
  stops it being turned on (`flowProblem`).
- **Opens**: an automation email carries a 1×1 pixel (`lifecycle.pixel`),
  `GET /api/automations/open/{token}.gif`, where the token signs the step row's id
  (`flowOpenToken`, purpose `automation-open`). The first load stamps `opened_at` on the row;
  a bad token still gets the gif and changes nothing. A scanner's load doesn't count: its user
  agent, or within 10 seconds of sending (`byMachine` in `lib/tracking-pixel.ts`, which the
  newsletter's pixel and links use too). A branch's `opened` condition names an email step
  before it and reads that row. Mail apps that fetch every image for privacy count as opens, so
  the editor calls it a hint.
- **Emails** go through the newsletter's provider (`newsletter.provider.transport`) from its
  sender, gated by `newsletter.sending.block()`, rendered by `renderNewsletterEmail`
  (`packages/emails/src/newsletter.tsx`, in the email design) with the `lifecycle` frame (no headline; a footer saying why and an unsubscribe link; the automation's
  own open pixel, not the newsletter's),
  with `List-Unsubscribe` one-click headers and the `newsletter` stream. An email step's words
  are written in the formatted text editor with the newsletter's email blocks (a button, a post
  or product card, two columns: type `/`), and its cards are looked up each time it's drawn
  (`emailCardsFor`). **Start from a template** puts a starting or saved template's subject,
  preview line and words in the step (`templateForFlowEmail` trims them to the step's limits,
  and a template whose words are too long for a step can't be chosen); **Save as a template**
  keeps the step's, its blocks too when it has them, for posts and other automations (PRD 145,
  part B; [Email](email) has how).
  **Build it with blocks** (or **Edit email** once it has them, PRD 146) opens the step's email
  in the email editor at `/admin/automations/people/<flowId>/emails/<stepId>`, with a
  `{{first_name}}` chip under Insert → Personalise; it saves the step's `design`, subject and
  preview line back into the automation (an agent's `update_automation` keeps a `design` only if it sends it back). It needs the
  automation saved, and opens read-only while the automation is on. Each save is kept in the
  email's History (key `automation:<flowId>:<stepId>`), with pinned comments and Share as any
  email has (PRD 146, part C). A step with a `design`
  sends its blocks; one without sends its words as before. While sending can't
  happen, the step is recorded `skipped` with the reason and the person moves on: emails aren't
  held. Suppressed addresses, automation unsubscribes (`automation_unsubscribes`) and newsletter
  unsubscribes are skipped. An email step marked `marketing` ("It markets something", PRD 145,
  part C) goes only to people who agreed to marketing email, which is a confirmed newsletter
  subscription (the only consent to marketing the product records); anyone else's row is
  `skipped` with "Not sent: it markets something, and they haven't agreed to marketing email"
  and they move on (`stopped`). An abandoned checkout's emails always count as marketing, with the
  box ticked at checkout as consent too (`stopped(email, true, agreed)`), and each asks
  `FlowEngineDeps.recovery.prepare` for its link, message and code before it's drawn; the
  message reaches the email as the `body` value (`renderFlowEmail`'s `values`). At most 5 automation emails per address per 24 hours
  (`emailsPerDay`, counted on `automation_flow_steps_sent_idx`): the next is a `retry` due when
  the oldest of them is a day old, plus a minute. A provider failure that may pass is tried
  again, 3 tries in all, 5 then 10 minutes apart; one that won't ends the run as `left` with the
  step's failure. `{{first_name}}` (`fillFirstName`) keeps only the first word's letters, marks,
  dashes and apostrophes, at most 40, so a name can't inject Markdown.
- **Unsubscribe**: the link signs the step row's id and the address (`flowEmailToken`, HMAC
  with the auth secret, purpose `automation-email`), so an unsubscribe is counted on the email
  it came from while that row exists, and still works (with `flow_id` null) after the
  automation is deleted. `/email/automations?token=` asks before stopping;
  `POST /api/automations/unsubscribe/one-click` is RFC 8058's. Both are visitor writes in
  `middleware/read-only.ts`, so the demo's viewer opening the link isn't refused.
- **Deleted accounts**: Better Auth's delete hook calls `forgetFlowAccount` (`forget.ts`), which
  deletes the account's runs (by user id or address; their step rows cascade) and its tags.
  The unsubscribe stays, like a newsletter suppression.
- **Access**: give is `grantPlan` with order id `automation:<flowId>` and item
  `automation:<runId>:<stepId>`, to the run's organisation or the person's oldest owned one;
  take revokes running grants with an `automation:` order id for that organisation and plan.
  Subscriptions are never written.
- **Notes to the admins** use account mail (`notice`), idempotency key `<step row>:<admin>`.
- **Ask your agent** (`agent`, PRD 152): instructions for the site's own agent, up to 2,000
  characters (empty stops it being turned on, `flowProblem`). The step leaves a job about the
  person in Admin → Agents → Jobs (`leaveStepJob`, one per step row, with their name, address,
  account and the run's `context`) and they move on at once: the row reads "Left a job for your
  agent.", or `skipped` with the reason past 500 waiting jobs. The server runs no model: the
  agent claims the job over MCP when it next checks in, and what it does goes through each
  tool's own mode. The job goes with the run and the automation. Claiming, leases and the run
  log are in [Agent tools](agent-tools) → "Jobs for your agent". It can go on a branch's path.
- **Saving** locks the row (`for update`) and checks, in that transaction, the `baseUpdatedAt`
  an agent read and that an agent's target isn't on and has no active run (people finishing
  after it was turned off would get the new steps); each refusal is a 409. **Turning on**
  locks the row too and refuses an `updatedAt` older than the row's (someone saved since the
  admin opened it), so what's checked is what goes on. Saving one that's on runs the same
  checks as turning on (`flowProblem`; 400 if it couldn't be turned on) and moves only the runs
  the change touches, in the save's transaction (`rehome`): anyone on a removed step, or on one
  whose id stayed but changed between a branch and a plain step, goes to the next step that
  stayed as it was, due now (or finishes); anyone on a step that moved into a branch, between
  its paths or out of one goes back to the branch that now decides (the new one, or the one it
  came out of if that's still before it), due now, where they walk their path again (a recorded
  path stands, steps they've done are passed over, and a wait they finished doesn't hold them
  again; one they were part way through starts again); anyone on a step whose kind or wait
  length changed is due now, and the engine parks a wait again until its start
  (`step_started_at`) plus its new length. Everyone else keeps their due time,
  so a save doesn't send a burst. **Turning off** stops new entries; people finish their steps, or
  leave now with "The automation was turned off." One that's on can't be deleted.
- **What an email earned**: store orders by address and paid invoices through the organisation's
  members, paid within 7 days after a sent automation email, each payment credited once to the
  latest such email before it (`distinct on`); buyers are distinct addresses.
- **Agents**: `list_automations`, `get_automation`, `list_segments` (reads), `draft_automation`
  and `update_automation` (writes, off until an admin turns them on). A create is always a
  draft; an agent can't change one that's on or has people in it (409), and `updatedAt` guards
  against an older copy. Agents write branches like any step; segments are made by admins.

## Segments

PRD 123, part B. A segment (`people_segments`) is a name, a description and rules: `all` or
`any` of up to 10 conditions about a person by address (`personConditionSchema` in
`packages/contracts/src/segments.ts`): their plan, has or lacks a tag, bought or hasn't bought
(a product or anything, ever or in the last N days, paid and not refunded), subscribes to the
newsletter.

- **Matching** (`segment-match.ts`) takes many addresses at once and reads each kind of fact
  once per call, only when a rule needs it: tags, store orders, confirmed subscriptions. The
  caller supplies plans: the newsletter reads each address's best plan across its
  organisations; automations read the run's account at the engine's clock. A subscriber
  without an account matches tag, purchase and subscription rules.
- **Newsletter**: a post's `segment.segmentId` narrows its recipients after the audience and
  topics (`recipientsOf` in `newsletter/recipients.ts`), a chunk at a time; the send dialog's
  count goes through the same function, so it matches what sends. A segment that's gone sends
  to nobody rather than everyone, and a post's save naming one that doesn't exist is refused
  (400).
- **Campaigns** (PRD 145, part C): one email to a segment, a newsletter post of kind
  `campaign` whose recipients are the confirmed subscribers the segment matches
  ([Newsletter](newsletter) has how). A scheduled or sent one keeps its segment.
- **Automations**: the `in_segment` condition, in conditions or a branch. A save naming a
  segment that doesn't exist is refused (400).
- **Saving** checks `baseUpdatedAt` (409 for an older copy). A segment named by an automation
  (any step or condition, including inside branches), a post or campaign not sent yet, or one whose send
  hasn't started (queued, or paused before it started: it reads the rules when it starts) can't
  be deleted (409, saying what uses it). The
  delete locks the segment's row and saves that name it hold it (`segmentsFound`), so neither
  lands between the other's check and write. `GET …/count?rules=` counts confirmed subscribers and accounts with
  a confirmed address that the rules match, for the editor's live count. It reads them all, and
  read-only accounts can ask, so it's limited to 30 a minute per address (429 after).

## Where it lives

Automations for people:

- `packages/contracts/src/automation-flows.ts`: triggers, conditions, steps and branches,
  `flowPlaces` and `flowAllSteps`, limits, labels, `flowProblem` (what stops turning on), the
  starters and every DTO; `segments.ts`: a segment's rules, `personConditionText` and its DTOs;
  `newsletter-email.ts`: the `lifecycle` frame and its `pixel`; `flow-mail.ts`'s
  `renderFlowEmail` draws a step's email in the email design (`currentEmailDesign`).
- `packages/db/src/schema/automations.ts`: `automation_flows`, `automation_flow_runs`,
  `automation_flow_steps` (with `path` and `opened_at`), `automation_tags`,
  `automation_unsubscribes`, `people_segments`; `audience.ts`: the `subscribers_confirmed_idx`
  (migration `0132_automation-flows`); `auth.ts`: `user_email_lower_idx` (migration
  `0134_automations-branch`, with the segments table and the step row's columns).
- `apps/server/src/modules/automations/flow-engine.ts`: triggers, conditions, branches, steps
  and the scheduler; `flow-mail.ts`: the email, its unsubscribe token and its open pixel;
  `flows.ts`: the service (list, detail and numbers, drafts, saves and `rehome`, turning on and
  off, tests, people, activity, unsubscribes, opens); `can-fire.ts`: `triggerCantFire`, what a
  trigger waits for on this site; `flow-routes.ts`:
  `GET`/`POST /api/admin/automations/flows`,
  `GET`/`PUT`/`DELETE /api/admin/automations/flows/{flowId}`, `POST …/turn`, `POST …/test`,
  `GET …/people`, `GET …/activity` (behind `requireAdmin`, people masked for read-only
  accounts) and the public `POST /api/automations/unsubscribe`, `…/one-click` and
  `GET /api/automations/open/{token}.gif`.
- `apps/server/src/modules/automations/segments.ts`: the segments service (list with what uses
  each, save, delete, count); `segment-match.ts`: who rules match; `segment-routes.ts`:
  `GET`/`POST /api/admin/automations/segments`, `GET …/count`,
  `GET`/`PUT`/`DELETE …/{segmentId}`, behind `requireAdmin`.
- `apps/server/src/modules/newsletter/recipients.ts`: a post's recipients, narrowed by its
  segment.
- `apps/server/src/modules/audit/actions.ts`: `automation.flow_created`, `flow_updated`,
  `flow_turned`, `flow_deleted`, `flow_test_sent`, `segment_created`, `segment_updated`,
  `segment_deleted`.
- `apps/server/src/modules/agent-tools/automation-tools.ts`: the five tools.
- `apps/server/src/index.ts`: the one-minute tick; `app.ts`, `routes/index.ts`: wiring.
- `apps/web/src/features/admin/automations-tabs.tsx`: the tabs;
  `apps/web/src/features/automations/`: the list and starters (`list.tsx`), the editor
  (`editor.tsx`, `fields.tsx` with branches and their paths), a condition's fields wherever one
  is checked (`conditions.tsx`), people and activity (`people.tsx`), segments (`segments.tsx`,
  `segment.tsx`), queries and search, and the public unsubscribe page (`email-link.tsx`).
- `apps/web/src/features/newsletter/admin/fields.tsx`: a post's "Only people in a segment".

The recipes:


- `packages/contracts/src/automations.ts`: recipes, channels, limits, the report and publish
  shapes, formatting helpers and every DTO.
- `packages/db/src/schema/automations.ts`: `automations` (with `options` for the audit's
  `staleDays`), `automation_runs` (with the one-running-audit index, and `event_ids` with its
  GIN index from `0081_deliveries-on-outbox`), `paid_invoices` (migrations `0056_automations`,
  `0061_site-audit`).
- `apps/server/src/modules/automations/service.ts`: settings, channels, runs and pruning, the
  weekly claim, the publish cursor, tests and the billing listener.
- `apps/server/src/modules/automations/report.ts`: the numbers and the report in text, HTML and
  Slack blocks.
- `apps/server/src/modules/automations/publishes.ts`: publishes and status changes from the
  event outbox, and their messages.
- `apps/server/src/modules/automations/audit.ts`: the site audit's reads and checks;
  `links.ts`: the check of links to other sites (`createLinkProbe`, `probeAll`);
  `audit-message.ts`: its email, Slack and text.
- `apps/server/src/modules/webhooks/address.ts`: the address guard the link check shares
  (`allowHttp` is the audit's).
- `apps/server/src/modules/automations/routes.ts`: `GET /api/admin/automations`,
  `GET /api/admin/automations/weekly-report/preview`, `PATCH /api/admin/automations/{recipe}`,
  `POST /api/admin/automations/{recipe}/test`, `GET /api/admin/automations/{recipe}/runs`,
  `GET /api/admin/automations/site-audit/latest`, `POST /api/admin/automations/site-audit/run`,
  all behind `requireAdmin`.
- `apps/server/src/modules/audit/actions.ts`: `automation.updated`, `automation.test_sent` and
  `automation.audit_run`.
- `apps/server/src/modules/agent-tools/tools.ts`: `get_site_audit`.
- `apps/server/src/app.ts`, `routes/index.ts`, `index.ts`: wiring, the billing listener and the
  one-minute tick.
- `apps/web/src/features/admin/automations.tsx`: the page; the open recipe is `?recipe=`.
- `apps/web/src/features/admin/site-audit.tsx`: the audit's findings card (counts that filter by
  `?issues=`, findings by page with "Open in editor" at the block, pages to refresh, progress and
  who started it, the clean and failed states).
- `apps/web/src/features/editor/search.ts` and `editor.tsx`: the editor's `?node=` (one effect).

## Change it

### Add a recipe

1. Add it to `automationRecipes` in the contracts with its trigger (`schedule` or `event`).
2. Build its message in the service (`Message`: email, Slack, webhook data) and its run output;
   add any output shape to `automationRunSchema`.
3. Trigger it from `tick()` (claim it in `job_runs` if more than one server could send it) or a
   listener registered in `createApp`. Don't import automations into another module.
4. Show its settings and output on the page, and cover it in the integration test.

Webhook payload fields are a contract with other people's Zaps: add fields, never rename them.

### Add a trigger to automations for people

1. Add the type to `flowTriggerTypes`, its shape to `flowTriggerSchema` and its words to
   `flowTriggerLabels` in the contracts.
2. Read it in the engine from something already recorded: an app event name in `signalOf` (and
   `outboxNames`, `outboxTypes`), or a source of its own with a cursor in `flowJobs` read by
   `advance`. Give each signal a key that's the same however often it's read.
3. Match its options in `fires`, add its field to the editor (`fields.tsx`), and cover it in
   `automation-flows.test.ts`.

### Add a step

1. Add it to `flowStepSchema` and `flowStepLabels` (and to `flowProblem` if it can be
   incomplete).
2. Run it in `perform` in the engine: claim its row first (done for you), settle the row with
   what it did, and return `done`, `retry` or `failed`. An effect outside the database takes the
   row id as its idempotency key.
3. Edit it in `fields.tsx`, count it in `statsOf` if it has numbers of its own, and test it.
   A step that can go on a branch's path belongs in `flowLeafStepSchema`; a branch holds only
   those.

### Add a condition, or a rule to segments

1. A rule about a person by address goes in `personConditionSchema` and
   `personConditionLabels` (`segments.ts`), which automations' conditions include; one that
   needs a run (its organisation, an earlier step) goes only in `flowConditionOptions`
   (`automation-flows.ts`).
2. Match a person rule in `segment-match.ts`, reading its facts once for every address in the
   call; match a run condition in the engine's `holds`.
3. Give it fields in `conditions.tsx` and words in `conditionText` and `personConditionText`,
   and test it in `automation-flow-branches.test.ts`.

### Add a site audit check

1. Add the kind to `siteAuditIssueKinds` and to a group in `siteAuditGroups` (or a new group with
   its label and count) in the contracts.
2. Find it in `check()` in `siteAudit` and `add(...)` it on its subject, with the block when
   there is one, in a plain sentence that says what's wrong. Anything a page's copy needs is read
   in `copiesOf`, a batch at a time: never load every copy at once.
3. Never fetch a URL from the audit except through `links.ts`, which keeps every request behind
   the address guard; tests pass a `probe` stub.
4. Cover it in the integration test's seeded page.

## Rules

Automations for people:

- Triggers read what the product already records; never call the engine from another module.
- Emails go through the newsletter's provider and respect suppressions and unsubscribes; access
  goes through plan grants. Never write subscription state.
- Every run write checks the claim, and every step's row is written before its effect.
- The Ask your agent step only leaves a job; never run a model, call an agent or wait for one
  from the engine.
- Agents write drafts only; only an admin turns an automation on. No server-side model keys:
  copy an agent wrote comes in through the tools.
- Only confirmed addresses start; an email row cut off mid-send is resent only on an
  idempotent transport; no more than 5 automation emails per address a day.
- Tests use the fake transport and their own clock; nothing reaches a provider.
- A branch decides once and records it; a run picked up again never decides again.
- Opens are a hint: never stop or charge anyone on an open alone.
- Payment and plan triggers and "payment is overdue" read what billing records (the outbox,
  `subscriptions.status`); automations never write billing state.
- A segment in use can't be deleted, and a segment that's gone matches nobody: never fall back
  to everyone.

The recipes:


- Never touch the pages module or the publish UI to detect publishes: read `page.published`
  and `site.status_changed` from the event outbox. A new way to publish raises
  `page.published` in its transaction.
- Every send is claimed first (`job_runs`), so two replicas never send the same thing.
- Billing's listener only writes `paid_invoices`; Stripe's webhook stays the only writer of
  subscription state.
- Never show the Alerts webhook or an endpoint's full URL: they're masked.
- Admin routes check the role on the server; viewers read, writes need an admin and a passkey
  step-up, and both writes are audited.
- Agents read the audit (`get_site_audit`) and change nothing through it; fixes go through the
  page tools' proposals. No server-side model calls.
- The audit fetches only links to other sites, only through the address guard, HEAD or a GET
  whose body is never read, with no cookies, at most 300 a run, four at a time.
- Tests never call Slack, the email provider or any URL: the service takes `sendEmail`, `post` and `probe`
  stubs; `links.ts` is tested against a server on this machine.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/automation-flows.test.ts tests/integration/automation-flow-branches.test.ts tests/integration/automation-flow-routes.test.ts tests/integration/automation-onboarding.test.ts tests/unit/automation-flows.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/automations.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/automation-flows.spec.ts tests/e2e/automations.spec.ts
```

- `apps/server/tests/integration/automation-flows.test.ts`: drafts start nobody; a sign-up
  recorded twice starts one run; the email (subject, stream, one-click headers, the row id as
  idempotency key); a wait across a restart and two servers moving the run once; a dead
  server's lease lapsing; welcome to Pro and Team (a move to Team starts Team's only; Pro's
  leaves), win-back's note to the admins, coming back leaving it, and repeating; the unfinished
  course nudging only who hasn't finished; turning off with people finishing or leaving;
  deleting refused while on; emails skipped when sending is paused, with no provider and for a
  suppressed address; a retry after a busy provider and a run that leaves on a refusal; the
  unsubscribe token (bad, tampered, good) and a later email skipped; what an email earned (7
  days, not 10); plan access given and taken through grants, and skipped with no organisation;
  a tag starting the automation waiting for it; unconfirmed sign-ups (and an event claiming a
  confirmation the account lacks) starting nobody, confirming starting them once, a changed
  address and an account older than the automation not starting; a link typed as a name staying
  text; an agent's save refused while people finish and allowed after, and turning on from an
  older copy refused; a cut-off email skipped on a non-idempotent transport and resent under
  the same key on an idempotent one; two automations tagging each other stopping after 3 hops;
  the sixth email in a day waiting a day; unsubscribing after the automation is deleted;
  `forgetFlowAccount`; and an event committed 3 minutes behind the cursor starting someone
  while one 15 minutes behind doesn't.
- `apps/server/tests/integration/agent-jobs.test.ts`: the Ask your agent step refused empty,
  leaving one job per person who moves on with "Left a job for your agent.", no second when the
  step is left again, and the job going with her run (PRD 152).
- `apps/server/tests/integration/automation-flow-branches.test.ts`: a tag branch taking people
  down each path and on to the step after, with the path and its reason on the row, a run
  picked up again keeping its path, and the yes and no numbers; an opened branch through the
  email's pixel (the first open kept, a bad token changing nothing); "Changes plan" from Pro to
  Team and from any plan; "A payment fails" with a Stripe retry starting them once, the overdue
  branch, someone who paid taking the other path, and with no organisation on the trigger only
  the ones they own counting; segments (bought in the last 30 days
  without a tag) narrowing an automation and a newsletter send, the count, delete refused while
  used (a send queued or paused before it started included), an older copy refused, and a
  deleted segment matching nobody; and a save of one that's on leaving others' due times,
  counting a shorter wait from the step's start, moving people off a removed step, refusing
  one that couldn't be turned on, sending people back to the branch when their step moves into
  it or between its paths (someone on the other path never getting its steps), and moving
  people past a step that became a branch. It deletes only its own rows.
- `apps/server/tests/integration/automation-onboarding.test.ts`: the Onboarding starter offered
  first; made without its plan reminder while billing is off and with it once billing is on;
  through the engine, the welcome and getting started, the day-3 branch taking someone with an
  `onboarding_completed` event down the yes path and nudging someone without, the day-7
  check-in, and the plan reminder sent to the confirmed subscriber (with one-click unsubscribe)
  and skipped for the member who never agreed to marketing email.
- `apps/server/tests/unit/automation-flows.test.ts`: `flowPlaces` and `flowAllSteps`, what
  stops a branching automation being turned on, ids unique across the tree, no branch in a
  branch, the 40-step limit, every starter complete, the open pixel only where it's asked
  for, and a key action only from the goal events, said as something they did.
- `apps/server/tests/integration/automation-flow-routes.test.ts`: 401/403, viewers read with
  people masked and can't write, starters and drafts, invalid saves, turning on refused with
  what's missing, delete refused while on, the test email, people and activity, the public
  unsubscribe (opened by the demo's viewer too) and one-click, the agent tools (off until turned on, drafts only, an older
  copy and one that's on refused), the open pixel, and segments (401/403, viewers read, saves,
  the count, an older copy, what uses one, delete refused while used, `list_segments`, each
  write in the audit log), and a save of one that's on refused when it couldn't be turned on.
  It deletes only its own rows.
- `apps/server/tests/integration/store-recovery.test.ts` (PRD 151): the `checkout_abandoned`
  trigger end to end, from Stripe's signed expired-session payloads to the two emails, the
  week's limit, a buyer leaving and the code; see [Store](store#abandoned-checkouts).
  `automation-flow-routes.test.ts` lists the starter and says its trigger can't fire while
  billing is off.
- `apps/web/tests/e2e/automation-flows.spec.ts`, with the API stubbed: an admin using a
  starter, changing its trigger and steps and saving; Turn on waiting for a complete, saved
  automation and Turn off asking about the people in it; each step's numbers leading to its
  people with the filter in the URL; a viewer reading without changing anything; the list and
  editor at 375px and the notice when emails can't go; a "Changes plan" trigger with a branch
  on an email being opened and both paths filled, saved; a segment made with its live count,
  checked by an automation, and one in use that can't be deleted; a viewer reading segments
  at 375px; and the email link asking before it stops the emails, and a bad link saying so.

The recipes:


- `apps/server/tests/integration/automations.test.ts`: 401/403, viewers read but can't write,
  bad changes refused; the weekly numbers from seeded events, answers, users and paid invoices
  (each invoice once); never before turned on, claimed once by two servers, never twice within
  four days, skipped when a day late; each channel's payload and the webhook signature; a failed
  Slack post, failed email, missing channel, disabled endpoint and missing email set-up recorded; the
  publish cursor over the outbox (nothing old, a batch with repeats collapsed, the settling
  window, one send from two servers, test events left out, the run's event ids); the audit entries; and pruning to 200. The site audit: each broken link (nowhere,
  a draft, a missing anchor on the page and on another page, a missing overlay opened from
  another page, a redirect typed in the wrong case) and missing alt text listed with its page and
  block (a library alt passes; missing both fails), long and missing descriptions (none needed
  behind a password), one slow-page problem with each poor number from seeded vitals, a damaged
  page listed as couldn't check, the header's French copy and its `#anchor` judged on the French
  pages, overlays' anchors on the pages that open them, an answer's French copy, library files
  (deleted, private), referral links (an approved code and short link pass; a suspended code and
  an unknown one don't), `/docs/<slug>` and `/design-system`, the fix in each anchor problem,
  links to other sites through a stub (a 404, a refused connection, one address typed three ways
  checked once, the 300 cap with four at a time), a page to refresh past the chosen days, Run now
  audited and logged, Run now during another server's run, a run given up after 15 minutes, the
  test route refused, the Slack payload, viewers refused, the agent tool, the tick returning
  while a scheduled audit is held at its links, and older runs stripped to their summary.
  `tests/unit/site-audit-links.test.ts` checks `links.ts` against a local server (HEAD, GET after
  a refused HEAD, 404/410, 500, a timeout, redirects not followed, no cookies, private and
  unresolvable addresses never requested, concurrency and stopping);
  `tests/unit/agent-tools.test.ts` covers the agent excerpt's limits and
  `tests/unit/site-audit-message.test.ts` the Slack escaping.
- `apps/web/tests/e2e/automations.spec.ts`: turning the report on, picking channels, the day, a
  test with a failed channel, the run log and its details, the recipe in the URL, "Show more", a
  viewer's read-only view and the load error, on desktop and mobile with the API stubbed. The
  site audit: Run now with progress and who started it, the counts filtering in the URL, each
  finding's editor link (with `?node=`), the links-to-other-sites progress and the unchecked
  note, the days for pages to refresh, "Open in editor" landing on a block hidden on desktop
  (phone width, selected, in view), the clean state, a stopped run, Run now
  during another admin's run ("Already running, started by …") ending in a failure with no
  "finished", and a viewer without Run now.
