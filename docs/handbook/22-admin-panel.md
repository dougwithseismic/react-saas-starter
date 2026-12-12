---
title: Admin panel
summary: The /admin screens for users, organisations, subscriptions, pages, experiments, affiliates and the audit log, how the server decides who is an admin, and the passkey step-up, impersonation and bans.
area: Product
order: 22
---

## What it does

The admin panel at `/admin` is where the people running the business look after it. From one
place an admin can:

- find any screen, tab, setting, record or action with ⌘K or the header's **Search**, landing
  on the setting itself (the command bar, PRD 139, below);
- see counts across the product (users, organisations, paying subscriptions, affiliates, pages,
  experiments);
- see what's set up and what's left (Admin → Setup, below);
- get a Slack or webhook message when something needs them (Admin → Alerts, below);
- get a weekly report and a note on every publish by email, Slack or webhook (Admin →
  Automations, see [Automations](automations));
- send product events to Zapier, Make or their own server (Admin → Integrations, see
  [Outbound webhooks](webhooks));
- see the hooks, guards and scheduled jobs registered in code, every run with its attempts and
  payload, retry a failed run, send a test event, read the delivery log of what each event
  reached (hooks, webhooks, automations), replay an event to its hooks and integrations and run
  a job now (Admin → Developers, see [Hooks and guards](hooks));
- manage runtime feature flags and gradual rollouts — kill switches, deterministic percentage
  rollouts, plan-tier targeting, and explicit organisation or user allow/deny lists — evaluated
  at runtime by `useFlag()` on the web and `isFlagEnabled()`/`requireFlag()` on the server
  (Admin → Flags, `/admin/flags`, PRD 166);
- see every app route, site block and UI kit component on one canvas, every page drawn live, and
  a map of any page with what it renders, and open any component alone at three widths in all
  its states (Admin → Design, see [Design workspace](design-workspace));
- search users, see their organisations and sessions, and make another user an admin;
- act as a user to see what they see (impersonation), ban and unban them, and end one or all of
  their sessions;
- read the audit log of every admin change (Admin → Audit), including each organisation's own
  entries (see the workspace audit log below);
- search organisations and see each one's members and plan;
- read subscriptions as Stripe last reported them;
- see gift memberships sold, redeemed, waiting and refunded (Admin → Gifts, PRD 121);
- read every verified review, by thing and state, hide one with a reason or show it again, and
  set when buyers and members are asked (Admin → Reviews, PRD 129; see
  [Verified reviews](reviews));
- manage the public roadmap and feature voting board at `/roadmap` — triage user requests,
  prioritise by automatic paying voter MRR computed from active/trialing subscriptions, update
  statuses with best-effort voter email notifications, pin items and moderate visibility
  (Admin → Roadmap, `/admin/roadmap`, PRD 167);
- create, edit, publish and delete site pages, and translate them into the site's other
  languages (Admin → Site settings → Languages, then a page's Languages section in Admin → Pages;
  see [Site editor and pages](site-editor));
- make a page or a folder members-only and design the paywall the rest see (PRD 94, part A):
  a page row's or folder's menu has "Make it members-only" (an Access dialog: Everyone, Signed
  in, Any paid plan, These plans or a plan feature, the paywall, and for a page how many
  sections show above it; on "Free with your email", a paywall whose text names `{plan}` gets a
  note that it reads "a free subscription" there), locked rows carry a Members badge and the
  page's details an Access
  line; Admin → Overlays → New → Paywall starts one from five starters (the fifth, part B's, for
  "Free with your email"), and a paywall's card reads "Paywall · In place" (or "Over the page",
  with "· default" for the site's default), "Shown where a page is locked" under its title, and
  opens results of shows, clicks, subscriptions (trials counted, without monthly revenue until
  they pay) and new monthly revenue (see [Site editor and pages](site-editor));
- see what's locked and what it earns in Growth → Paywalls (`/admin/paywalls`, PRD 94, part B;
  `features/paywalls/overview.tsx`, `GET /api/admin/paywalls/overview`, `requireAdmin`): every
  lock (pages and folders with their rule, pages with Locked sections, locked answers) with its
  lead-ins in words on the site's clock ("Free reads count · Open to everyone from 09:00 GMT on
  15 December 2026"); Free reads, the number a month (0 to 30, saved with
  `PUT /api/admin/paywalls/meter`, `requireAdmin`; a viewer sees it read-only) beside this month's
  real use (reads, readers, and "Locks with free reads", each published page, folder and answer
  whose lock allows them and hasn't lifted, counted once; months start on the 1st in the site's
  time zone, and the Readers tile says when the count resets); and What it earns, the last 30 UTC
  days of `paywall_shown`, `paywall_clicked` and `paywall_converted` counted as each paywall's
  results and Analytics count them (shows, clicks, conversions, trials, new monthly revenue and,
  once a "Bought a product" paywall has sold, a Store sales tile and column, by paywall and by
  page; the plain message is one row, `default`, and a paywall since deleted is named so, with no
  link, or "Paywalls since deleted" for two or more, as one row, `deleted`; rows sort by
  conversions, then shows, then addresses given, whatever was merged).
  The Emails column is the distinct addresses given on each paywall in the same 30 days (only a
  published paywall is recorded; anything else counts to the plain message), and the line under
  the tiles says how many of them confirmed after they were given (both counts read the readers
  given an address through a partial index on `email_at`). Nothing is
  estimated: each empty table says nothing happened yet. On a phone the tables keep to the
  screen: long names and paths wrap, and Clicks, Emails, Lead-ins and Page MRR are hidden. Page
  settings' and the folder dialog's Lead-ins set free reads and early access, and say how many a
  month the site allows (read from `GET /api/admin/paywalls/meter`, so they don't load the whole
  overview); an answer's are in its
  editor (see [Answers library](answers));
- write and publish answers, and manage their authors and topics (see [Answers library](answers));
- see traffic, bounces and every event the product sends (see [Analytics](analytics));
- see who's on the site now in Growth → Live (`/admin/live`, PRD 141, part A;
  `features/admin/live.tsx`, `GET /api/admin/live`, `requireAdmin`): one row per visitor with
  the page they're on, pages this visit, where they came from, country, device, time on site
  and, when signed in, their name, plan and workspace linking to Users and Organisations, asked
  again every 10 seconds; visitors an opt-in banner hasn't had a yes from are counted, never
  listed (see [Analytics](analytics));
- say hi from a Live row (PRD 141, part B): a message that pops up from that visitor's chat
  bubble and starts a conversation assigned to you, never emailed, only where the bubble shows
  on their page; the Right now strip on Overview links open chats to Admin → Support (see
  [Support chat](support));
- run experiments (see [Experiments](experiments));
- run the affiliate program (see [Affiliates](affiliates));
- run the store's catalogue: products, their variants and stock, categories and the currency
  (Admin → Store, see [Store](store));
- download the site's orders, customers, course students and community members as CSV from
  the screens they live on, or everything the site owns as one zip from Site settings → Export
  (export what you own, PRD 134, below);
- read this handbook (Admin → Docs).

Only accounts whose `role` is `admin` or `viewer` can use it. A viewer sees everything an admin
sees and can't change anything, which suits a shared demo account. A `content-editor` (PRD 83,
part B) opens Pages and Media only, to change the words and pictures on pages; see
[Site editor](site-editor). Everyone else is told "Admins only".

**A viewer can read every page's draft, members-only parts included.** On the live site a viewer
gets what a visitor on its own plans gets (only admins pass every lock, PRD 94), but the editor
and Admin → Pages show the whole draft. Don't hand a viewer or demo login to anyone who shouldn't
read your members' content.

Every admin change needs a passkey sign-in from the last 15 minutes, so a stolen password or
session cookie can't make one.

## How it works

**Who is an admin.** The `user` table has a `role` column, `text`, default `'user'` (migration
`packages/db/drizzle/0003_admin-role.sql`). Better Auth exposes it on the session as
`session.user.role`, declared with `input: false` in `apps/server/src/modules/auth/auth.ts`, so
no sign-up or profile update can set it. You make the first admin in the database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

After that, an admin can change other users' roles (User, Viewer, Content editor or Admin) in
Admin → Users. `setRole` in `apps/server/src/modules/admin/service.ts` refuses a change to your
own role with 409, so the last admin can't lock everyone out. Choosing Content editor
(`content-editor`) shows a "Can publish" switch (`canPublish`, off by default), and each role
says what it allows under the choice. The users list calls the role "Content editor" too. The roles and the `opensAdmin`, `isReadOnly`, `isContentEditor` and `entersAdmin`
helpers are in `packages/contracts/src/admin.ts`.

**Content editors.** In the web app `AdminGate contentEditors` lets a content editor into
`/admin` and the page editor only. `AdminShell` gives them Pages and Media
(`contentEditorSections` in `features/admin/nav.ts`) in the sidebar and section menu, opens
`/admin` on Pages, shows "Content editor" in the top bar with a note of what the role allows
(publish, or drafts for an admin to publish) in place of the site status bar and the inbox, and
answers any other section with "Not part of your role". Their Admin link shows in the app's user
menu, command menu and sidebar (`entersAdmin`). Their command bar (⌘K, below) finds the Pages
and Media screens and their pages, and starts nothing. The server's checks are in
[Auth and organisations](auth-and-organisations).

**Read-only accounts.** `readOnlyAccounts(auth)` in `apps/server/src/middleware/read-only.ts`
runs on every `/api/*` write (anything but GET, HEAD and OPTIONS) that carries a cookie. If the
session's role is `viewer` it answers 403 with `readOnlyMessage` ("This account is read-only, so
you can look around but not change anything", worded for the shared demo and a reports-only
viewer alike), for the app's own routes and Better Auth's alike,
so a viewer can't rename themselves, change the password, delete the account or create an
organisation. Better Auth paths get `{ code: "READ_ONLY", message }` so its client shows the
message. A few writes that store nothing are let through: sign-in, sign-out, choosing the active
organisation, experiment assignment and goals and analytics events (a viewer counts there as a
signed-out visitor, with no account on what's stored; see [Analytics](analytics) and
[Experiments](experiments)), and agent tool calls, which refuse write tools for viewers
themselves.

A viewer is still a visitor on the public site (PRD 106): after a feature page's Try it signs them
into the demo, they can send a form, join the newsletter, give an email for a members' read or a
download, fill a basket and check out, unlock a page and answer the cookie banner. Those public
visitor writes (`visitorWrites` in `read-only.ts`, `isVisitorWrite`) pass the guard as a signed-out
visitor's: the guard sets the request's cached session to none (`c.set("requestSession", null)`),
so the route, the audit log and everything after it see nobody, and nothing lands on the shared
account (no account email on an answer, no basket or unlock kept against it). None of them reaches
admin data. What only an account does stays refused: a course's progress, the community, the
account's own email settings, a paywall's checkout. Reads follow suit: free reads count on the
browser's own reader and never link a browser to the account (`account` in
`paywalls/readers.ts`), so one visitor's reads don't use up another's and signing out leaves
nothing behind; a course's progress answers as for someone signed out, so the player offers no
save to refuse; and the live site shows a viewer no editing tools (`editor` in
`features/site/page.tsx`), though it keeps the preview marks and test bar, which change nothing.
This was chosen over opening the demo without signing in, which can't work: the admin screens need a session, and a sign-in is the browser's.
Tested in `apps/server/tests/integration/read-only.test.ts`. A demo account for a public site:

```sql
UPDATE "user" SET role = 'viewer' WHERE email = 'demo@example.com';
```

Then set `DEMO_EMAIL` and `DEMO_PASSWORD` on the server, and the sign-in page shows that login
with an "Open the demo" button. `GET /api/demo-account` (`modules/demo/routes.ts`, public)
returns `{ account: { email, password } | null }`; it answers null unless both are set and the
account's role is `viewer`, so pointing it at an admin, or promoting the demo account, shows
nothing. The form is in `apps/web/src/features/auth/forms.tsx`.

**Demo privacy (PRD 114).** Anyone can use the demo login, so a viewer never sees a real person.
The server masks every admin read, search and agent tool before the response leaves, and the web
app shows what it gets. The rule is in `apps/server/src/lib/demo-privacy.ts`. `privacyOf(c)` (or
`privacyFor(user)`) gives a `Privacy`. For a viewer it turns an email into `j•••@e•••.com`, a
name into its initials and free text into "Hidden in the demo" (`hiddenInDemo`), and drops IP
addresses, browsers and real people's avatars. Each call passes the row's ids (its own, the
person's). A row whose id starts `sample_` (`isSampleData`), or the viewer's own account, reads
in full, so the demo seed still looks alive. A row is sample only by its own id, never by its
container's: an answer to a sample form, a delivery to a sample endpoint, a reply on a sample
post or a real member inside a sample record are still masked. What a sample record holds without
an id of its own (a sample submission's answers, a sample order's customer) reads whole with it,
and so does an audit entry the seed wrote (a `sample_audit_…` id). The web app asks the same
question with `readsWhole(user, id)` from `@repo/contracts`. Counts, dates, statuses and amounts
always stay. Everyone else gets `fullView`, which changes nothing. Where walking a DTO by hand is
a chore, `maskedJson(transform)` masks a route's JSON after its handler. `privacy.who(body)`
masks only who did what, `privacy.people(body)` every email and person's name, and
`privacy.scrub(body)` those plus free text and addresses (a code the product names, like
`hard_bounce` under `reason`, stays). A person's workspaces in a result (under `organisations`)
read by their initials with a masked slug, since a workspace is often named for its owner. JSON
whose keys nobody controls, an audit entry's details, goes through `privacy.details(body)`, an
allowlist. A key stays only if the product names it (`isKnownField`: any field in
`@repo/contracts`' schemas, plus the keys of Better Auth's organisation and admin bodies the audit
records); the others are counted as one "Other keys (n)" entry, since Better Auth keeps whatever
else a body sends and a key can be a name or an address. Free-form JSON (Better Auth's
`metadata`) reads "Hidden in the demo" whole. Booleans stay. A number stays only under a field the
contracts keep a number in (`isCountField`: a count, an amount, a position), never one a person is
reached by (phone, WhatsApp, contact and the like), and not from a million up, a phone number's
length. An email is masked and a name becomes initials. A value under an id key (`id`, `ids`,
`…Id`, `…Ids`, `…_id`) stays only if it's one of the app's own ids, a uuid (bare or prefixed like
`aev_<uuid>`); Better Auth's random ids and `sample_…` read hidden too, since a name can be sent as
one (an entry about a sample record reads whole anyway). A code stays only if the product names it under that key: `isKnownCode(key,
value)` in `lib/demo-codes.ts` reads those from every enum and literal in the contracts' schemas,
by field name, plus the roles under `role`, `from` and `to`, so `reason: "hard_bounce"` stays and
`reason: "jo"` (an impersonation's one-word reason) doesn't. Every other string reads "Hidden in
the demo". Finding addresses in text takes one pass from each "@" (`maskEmailsIn`), so a long run
before one costs no more than its length. Register `maskedJson` on the exact path: middleware on a sub-app runs for
its siblings too. What a viewer sees:

| Where | Masked for a viewer |
| --- | --- |
| Users, organisations, subscriptions, a user's detail (`admin/service.ts`) | names to initials, emails and organisation slugs masked, ban reasons hidden, sessions without address or browser |
| Admin → Live and the Right now strip (`analytics/live.ts`, PRD 141) | signed-in visitors' names and workspaces to initials (sample ones whole); pages, campaigns, referring sites, countries and devices read whole |
| Gifts (`billing/gifts.ts`, `adminList`) | buyers' and recipients' emails masked, a workspace's name to initials; search matches sample rows only |
| Audit log and workspace audit (`audit/service.ts`) | actors' emails and an address used as a target's id (a suppression's) masked, a person's or workspace's label to initials, details through the allowlist, address and browser dropped. An entry on a content target (a page, form, component, design task, product and the like) made in the admin panel, with no workspace, keeps its details, with only emails and people's names masked, except a page comment's (`page.comment_*`), which is what someone wrote; a buyer's agent-tool entry carries their workspace, so it goes through the allowlist. A seed-written entry (`sample_audit_…`) reads whole. Filtering by a target or actor that isn't sample matches nothing, so the count can't confirm an address, and the "Everything done to this" links only show for sample rows |
| Affiliates (`affiliates/privacy.ts`) | affiliates' and customers' names, emails, sites, pitches and payout references masked, invite links without their token; affiliates' referral codes, named link keys and coupon codes (which often spell their name) cut to their first character, in their links too (`q•••`); payout details refused (403) |
| Alerts (`alerts/service.ts`) | the applicant in "… applied to be an affiliate" to initials, emails in titles masked |
| Subscribers and enquiries (`audience/service.ts`), launch-list and download requests too | emails masked; an enquiry's sender and company to initials, message and site hidden; emails in the first page and UTM tags masked |
| Form submissions and scores (`forms/privacy.ts`) | typed answers hidden, emails masked, files keep their place but not their name, ad click ids, the account email and attribution masked, "Was this helpful?" and "Other" words hidden; picked choices and ratings stay. Scores mask each real submission before counting (`scoredAnswersShown`), so a sample form's real answers stay masked too. Opening a new one doesn't mark it read |
| Form destinations, newsletter test sends and held-back addresses | emails masked, notes and errors hidden or their emails masked |
| Store orders and Meta events (`store/privacy.ts`, `feeds/routes.ts`) | the buyer to initials, email masked, phone, address, note and tracking hidden, attribution address and browser dropped, emails in errors masked |
| Course students (`courses/service.ts`) | names to initials, emails masked |
| Course imports (`courses/imports.ts`) | the dry run is refused, and `studentLabel` masks its addresses regardless; reports show a student by their line |
| Verified reviews (`reviews/privacy.ts`, PRD 129) | reviewers to initials on pages and in Admin → Reviews, emails masked, and a hidden or no-longer-verified review's words and the moderator's reason hidden; search matches sample rows only |
| Comments on lessons and posts (`comments/privacy.ts`, PRD 101 part B) | members to initials without photos or profile links, what they wrote hidden, emails masked in Admin → Comments; the demo's own people and sample comments read whole |
| Support chat (`support/service.ts`, PRD 140) | customers' names and emails masked, every message's words, subjects and previews hidden (`supportHiddenText`), teammates to initials; a read mark from the demo isn't kept |
| Community (`community/privacy.ts`) | members to initials and without avatars, what they wrote hidden with its picture and link preview; the template's posts read in full, but a real reply on one doesn't. Search matches a reply by its own id and author |
| Page comments (`pages/comment-routes.ts`) and notes on components (`annotations/routes.ts`, PRD 111) | authors, mentions and resolvers to initials without their avatars, what they wrote hidden (`commentShown`); a note's pin, status and task read whole, except the agent's note on the task, which can quote it: hidden. The design inbox says where, never who, and a viewer is never mentioned, so it isn't masked. A pin's element and state read whole everywhere (the notes, the inbox, the audit log), so the server takes only names the app writes there: an element named in sentence case as `nameOf` names one ("Button", "Menu item") or after its component, a state as a workshop's code names one (`hover`, `readOnly`), neither with an "@" or more than four digits |
| Design tasks (`design-tasks/routes.ts`, PRD 109) | who asked to initials; the text, the agent's note, files and images read whole, as an admin's uploads in the media library do, except on a task made from a note (`preset: "fix"`): its text is the note's words, and the agent's note and its files' notes can quote them, so all three are hidden |
| Pages, versions, edit requests, schedules, previews, page presence, components (`components/routes.ts`, with their versions and presence), media, site status | who edited, published, asked, uploaded or has it open, to initials, without their avatar; the content reads in full |
| Media library and `list_media` (`media/service.ts`) | only the site's files: an admin's or the seed's uploads. Members' uploads (a community post's picture) are left out of the list and its counts, and their detail answers 404 |
| Webhook deliveries (`webhooks/service.ts`) | event, status, timing and response codes stay; payload, response and error read "Hidden in the demo" |
| Automation runs, hook runs and guard runs | emails and names in outputs and messages masked |
| Agent call log and proposals (`agent-tools/routes.ts`, `agent-tools/privacy.ts`) | callers and deciders to initials, a client's own harness name (`Other (…)`) to its initials, a tool name no tool has to "Unknown tool". A proposal's input and result go through the strict allowlist, as an audit entry's details do (a tool picks its own keys: a note tool returns the note's words under `text` and `replies`), so ids, counts, the product's codes, masked emails and initials stay and every other string is hidden; the demo's own proposals read whole |
| Agents → Analytics and `get_mcp_usage` (`mcp-analytics/privacy.ts`, PRD 113) | a signed-in caller to initials with their email masked; kept arguments and responses, and error messages (which can repeat the input), hidden. A harness this app names (Claude Code, Cursor, …) reads whole; a client's own name reads `Other (<initials>)`, and a version only when it's shaped like one (digits and dots and a short pre-release, like `1.0.0-beta.2`, with at most eight digits; `1.0-jo` and a phone number split by dots, `07700.900123`, are hidden). A tool name reads whole only when the server registers that tool (admin tools included); the rest are one "Unknown tool" row. An argument key reads whole only when it's in that tool's input; the rest are counted as "Other keys (n)". The agent tools hand each tool's input keys to MCP analytics (`registerToolKeys`). Filtering by a client's own name or a made-up tool matches nothing, and a made-up tool's drawer opens empty. Counts, timings and error types stay. The sample activity's calls (`sample_` ids) and sessions (`c:sample_…`, `d:sample_…`) read whole, and so do sample callers; its clients are harnesses the app names (PRD 113, part A2). The demo login's own sessions don't: every visitor shares it, so one visitor's client name, version and tool names are masked for the next. A filter on a client's own name is answered as "(hidden in the demo)", and `get_mcp_usage` marks only callers' text as `callerSupplied`, not the product's placeholders. In part B, what a real agent said it was doing, asked for or wrote about the server reads "Hidden in the demo", counts kept: an intent cluster reads whole only when every session it names is a sample's (sample and real calls never share one), a request group only when it's a sample's (`r:sample_…`, which real requests never join), and an unknown tool's name never |
| Agents → Jobs and `list_agent_jobs` (`agent-jobs/privacy.ts`, PRD 152) | who a job is about and who claimed it through `privacy.person` (initials, email masked), emails in a job's instructions masked, and what the agent said hidden; the automation's or schedule's name, the status, times and claims read whole. A schedule's instructions have their emails masked, as its jobs' are; its name, timing and switch read whole. Every write is refused |
| Member home (`members/routes.ts`) | the workspace a membership is billed to, if it isn't the demo's, by its initials |
| Signed-in devices (Better Auth's `/api/auth/list-sessions`, `readOnlySessions`) | only the session the viewer is using |
| Better Auth's organisation and admin reads (`/api/auth/organization/*`, `/api/auth/admin/*`, `readOnlyAuthReads`) | after Better Auth answers, `maskedAuthRead` masks other members' names, emails and avatars, invitees' addresses (an invitation to the viewer's own address reads whole), inviters, ban reasons, and the name, slug, logo and metadata of a workspace that isn't sample. Choosing the active workspace (`POST /api/auth/organization/set-active`), a write a viewer may make, answers with the workspace, so it's masked too |

A viewer's search matches sample rows only (`privacy.limitsSearch(q)` with `sampleRow(column)`
in the `where`), so typing a real address confirms nothing. A CSV is read whole, so masking
can't reach it: every export is declared in `csvExports` (`packages/contracts/src/admin.ts`) as
carrying people (subscribers, enquiries, form answers, affiliate commissions and statements, a
workspace's audit log, every support conversation, and the site's orders, customers, students
and members) or not (the glossary, an overlay's daily counts, a course's revenue
row by row, PRD 135). An export of people
and a form's files are refused with the read-only message (`refusedRead` in
`middleware/read-only.ts`, through `exportsPeople`); an export of content or counts is a read
like any other. Add a new export to one list or the other: the demo privacy sweep fails on a
route shaped like an export, or answering CSV in the OpenAPI document, that's in neither. In
the web app every export button is an `ExportLink` (`apps/web/src/features/admin/export-link.tsx`):
for a read-only account and an export of people it's a disabled button that says why on hover,
on focus and to a screen reader ("Only admins can export: this read-only account shows people
masked."), so there's no download to fail; any other export downloads. Agent tools mask in `run()` (`agent-tools/service.ts`), which serves
REST and `/api/mcp` alike: `privacy.people` by default, or `privacy.who` for a tool marked
`demo: "content"`, which reads the site's own words. A handler whose result holds what people
wrote masks it itself (`list_form_submissions`, `list_affiliate_applications`,
`list_commissions`, `get_proposal`). `scripts/demos-stage.ts` signs the demo's admin up under
`sample_user_avery`, so their name reads in full in the staged demo.

**Export what you own (PRD 134, part A).** An admin downloads the site's own people and money
as CSV, built on the request from what's stored (`apps/server/src/modules/site-export/`; the
paths and file names are `siteExportPaths` and `siteExportFileName` in
`packages/contracts/src/site-export.ts`). Each is `text/csv` named `<kind>-YYYY-MM-DD.csv` (the
UTC date), served `private, no-store`, with a header row in snake_case:

- `GET /api/admin/exports/orders`: a row per line of every order that was paid at least once
  (`paid_at` set, refunded since or not), newest paid first: the order's id, number, paid at,
  status, buyer's name and email as on the order, product, variant, SKU, quantity, unit price,
  line total, the order's total and refunded, currency, the discount codes as typed (Stripe's
  own ids left out, as on the order's page), fulfilled, cancelled and tracking number.
- `GET /api/admin/exports/customers`: a row per buyer (the order's email, lower-cased) and
  currency across those orders, latest first: the name on their latest order, orders, spent,
  refunded, first and last order, and `has_account` (an account with that address). A buyer who
  paid in two currencies has two rows; an order without an email isn't a customer's.
- `GET /api/admin/exports/students`: a row per enrolment across every course: the course, the
  student's account name and email, `source` (free, email, plan, admin, purchase or bundle),
  enrolled at, lessons completed of the course's published lessons (as its Students tab counts
  them), percent, last active, completed and the certificate's issue date.
- `GET /api/admin/exports/members`: a row per person who has posted, replied, reacted or visited
  the community, by name: their account name and email, profile handle, level, level name and
  points (`standingsOf`, counted as the community counts them, 500 people at a time), posts and
  replies still up (not hidden, deleted or held, nor their thread), first and last visit, and
  whether they're banned.

Money is a decimal in the currency it was paid in (`decimalAmount`, so yen has no decimals),
with the code in upper case, never converted; dates are ISO 8601 in UTC; every cell goes
through `lib/csv.ts`. Rows whose id starts `sample_` (the demo's orders, made-up people and
their enrolments) are left out, so an owner's file never passes them off as real. Only admins
download them: `requireAdmin` answers 401 signed out and 403 for a member or a content editor,
and the four are in `csvExports.people`, so the read-only demo is refused with the read-only
message and its buttons are off. Reading changes nothing, so, like the other exports, it isn't
audited. The buttons (`ExportLink`) are **Export orders** and **Export customers** on Store →
Orders, **Export students** on Courses, and **Export members** on Community; all four are also
on Site settings → Export.

**Everything as one zip (PRD 134, part B).** Admin → Site settings → **Export**
(`/admin/site/export`, `apps/web/src/features/admin/site-export.tsx`) has the **Everything**
card (the data export card, `DataExportCard`, on `siteZipPath`) and the four lists above. It's
the data export job's fourth kind, `site` (see [Auth and organisations](auth-and-organisations)
for the queue, its lease, the email and the sweep):

- `GET|POST /api/admin/exports/site` (`apps/server/src/modules/data-export/routes.ts`,
  `requireAdmin`; signed out 401, a member or a content editor 403). It's in
  `csvExports.people`, so the read-only demo is refused both with the read-only message, and the
  card says why and reads nothing. `POST` queues the row and answers 202; `GET` is the site's
  newest export, whichever admin asked, and how many more may be asked for today.
- **One at a time for the whole site** (`data_exports_site_building`, a partial unique index
  in `0155_site-export`; a second ask, by any admin, gets 409), **three a day for the site**
  (429), each kept 24 hours. Any current admin downloads it
  (`GET /api/data-exports/{id}/download`); anyone else, and anything past `expires_at`, gets
  404. Asking is audited as `site.exported` with the export's id; downloading is a read and
  isn't.
- **When it's ready** the `notice` email ("Your export of everything is ready", the account
  stream) goes to the admin who asked and links to `/admin/site/export`. Every admin sees the
  same card, so the state carries `requestedBy` (the asker's name) and the card says "Queued by
  <name>. They'll get an email…" (`siteExportStatus`), or nothing about email without a name.
- **What's in it** (`collectSite` in `data-export/collect-site.ts`, named
  `site-export-YYYY-MM-DD.zip`): `README.txt` (what each file is), `manifest.json` (every file
  and its row count), the four lists as `orders.csv`, `customers.csv`, `students.csv` and
  `members.csv` (part A's own builders), `courses.json` (each course with its modules and their
  lessons, each lesson with its page's title, address and published date and its text file) with
  `courses/<course>/<module>-<lesson>-<slug>.md` holding each lesson's words (`pageText` of the
  draft), and `json/<table>.json` plus `csv/<table>.csv` for `store_products`,
  `store_variants`, `store_bundle_items`, `pages`, `newsletter_posts`, `subscribers`,
  `affiliates` (with the person's name and email), `affiliate_commissions`, `community_posts`
  (with the space's name and the author's name and email) and support's contacts,
  conversations, messages, ratings and files (`collectSupport`, as support's own export). A
  table with no rows has no files. Amounts are in the smallest unit, as stored.
- **Left out:** rows whose id starts `sample_`, and rows that belong to one (a sample product's
  variants, a sample course's lesson pages, a sample affiliate's commissions, a sample person's
  posts); columns matching `isSecretColumn` (a page's visitors' password, a subscriber's
  tokens) and binary columns; and each table's `drop` list in `siteTables`: affiliates'
  `payout_method` and `payout_details` (where each is paid), a product's `download` (a paid
  file's private address) and a commission's `stripe_event_id`. The README lists them. Every CSV
  cell goes through `lib/csv.ts`. Two slugs that fold into one file or folder name get a counter
  (`uniqueNames`), so no lesson file overwrites another.
- **Big tables** are read 1,000 rows at a time by id (`sitePageSize`; `pages`, which carries
  its blocks twice, 100), and each page is written into the zip and compressed as it's read
  (`zipWriter` in `data-export/zip.ts`), so only the compressed bytes are held. The build renews
  its lease after every page, course and list, and stops if the renewal finds the row no longer
  its own. The finished zip is stored in the row's `file` column, like the other exports.
- **Limits** (`service.ts`): a build that runs past 15 minutes (`siteBuildMs`) is stopped and
  failed ("It took longer than 15 minutes…"); a zip past 200 MB (`siteZipLimit`) is given up as
  it grows (`ZipTooBig`) and failed with a message pointing at the four lists, since it's read
  whole to download. A site build found `building` with its lease run out (the server restarted
  or ran out of memory) isn't built again, unlike the other kinds: `claim` fails it ("The last
  build stopped part-way. Ask again."), so one that can't finish can't take the server down
  every ten minutes.

**One click into the demo (PRD 106).** A feature page's Try it for an admin screen links to
`/sign-in?demo=1&redirect=<screen>` (`featureTryHref` in `packages/contracts/src/feature-catalogue.ts`).
With `demo=1` the sign-in page signs into the demo account by itself, once, and opens the screen,
so nobody types a password. It does that only when nobody is signed in in that browser, so a link
can never swap a person's session for the demo's: an admin or a viewer already signed in goes
straight to the screen with their own account, and anyone else signed in is told "You're signed in
as …" with "Sign out and open the demo", which signs out and lets the page open the demo. The
links are `rel="nofollow"` (the site's `SiteLink` marks every link to the app's own screens), and
robots.txt disallows each app path with a query too (`Disallow: /sign-in?`). If the sign-in fails (the demo isn't set up, or Better Auth's
sign-in rate limit, 3 tries in 10 seconds from one IP address, says wait) it stops and shows the form with
the error, and the "Open the demo" button still works. The demo stays read-only: every admin and
account write gets the 403 above, and the public site's visitor writes go through as a signed-out
visitor's. Its sessions keep no IP address or device (`isDemoLogin` in `modules/auth/auth.ts`, a
session `create.before` hook that clears both for `DEMO_EMAIL`'s account while it's a viewer):
everyone signed in to it can see them under Signed-in devices, and nothing needs them. Anyone
else's sessions keep both. The same hook clears what came before this, with no migration: each
sign-in to the demo also clears the IP address and device of its older sessions and unlinks any
browser its free reads were counted on (`forgetDemoTraces`, with `unlinkPaywallAccount` in
`paywalls/readers.ts`); once done, it updates nothing.

**The demo tour (PRD 56).** "Open the demo" signs in and lands on `/admin?tour=welcome` (or the
`redirect` if there is one), which offers a five-step tour on the real screens: the home page in
the editor (pointing at Publish), a new test from the headline template, a test's results, a
proposal waiting in Admin → Agents, and a finish with "Clone and run it" and "Read the docs".
The step is the root route's `?tour=` search param (`tourSearch` in
`apps/web/src/features/tour/steps.ts`), so refresh, Back and a shared link resume it, and a step
opened on another screen goes to its own. Screens that update their own search keep it; a plain
link drops it, which pauses the tour. `TourHost` (rendered in the router's `Root`) shows it only
to someone who can open the admin panel, after hydration, and lazy-loads `tour.tsx`. Each step
finds its element by `data-tour` (`editor-publish` or `pages-list`, `experiment-template`,
`experiment-verdict` or `experiments-list`, `agent-proposals`), rings it and places a
`Coachmark` (`@repo/ui`) beside it in a Radix popover; phones get a bottom sheet, and an element
that doesn't appear within 2 seconds gets a centred card. The card takes focus on each step; Esc
skips, the arrow keys move, all only while focus is in the card, so the editor's own Esc still
works. Zustand keeps only `tourResume`, the step it was left on, for the read-only banner's
"Resume the tour" ("Take the tour" when there's none). `/sign-in?tour=edit` (the template home
hero's "Take the tour", `sitemap.tour`) changes the demo box to "Take the two-minute tour" and
starts at that step. The production home page is stored content, so its hero button is changed
in the editor, not by the template.

**Sample data for the tour.** Experiments, pages and agent proposals are site-wide, not per
organisation, so the demo's numbers are rows with fixed `sample_` ids (`sampleTour` in
`packages/contracts/src/sample-data.ts`) written by a script; the app only keeps them fresh:

```sh
# Dry run (the default): prints the rows and a per-day table, writes nothing.
DATABASE_URL=... DEMO_EMAIL=demo@example.com pnpm --filter @repo/server demo:sample-data
# Write them. Running it again inserts nothing; it only resets the proposal's clock.
DATABASE_URL=... DEMO_EMAIL=demo@example.com pnpm --filter @repo/server demo:sample-data --apply
# Take them away.
DATABASE_URL=... pnpm --filter @repo/server demo:sample-data --remove
```

`--page <slug>` puts the test on another page (default `home`). `DEMO_EMAIL` must belong to a
`viewer`, the same rule as `/api/demo-account`. It writes a completed page test, "Sample: Shorter
hero headline" (Control against a new headline built with the headline template, no winner
chosen), with 2,297 made-up visitors over 14 days (3.4% against 3.8% sign-ups, no revenue),
and a pending `create_experiment` proposal from the demo account over MCP. It changes no page
and no real organisation or user. A completed test isn't served to visitors and, with no winner, can't
be applied; the server also refuses page rules from it and decisions on the sample proposal (409,
`sampleDataCopy.refused`), and the admin panel labels both "Sample data" with a note and disables
Approve and Decline. Proposals read as expired after 7 days, so once the seed is applied the
server keeps the sample proposal pending by itself: `createSampleProposalRefresh` (started from
`apps/server/src/index.ts`, checked every hour) resets its created time to 40 minutes ago once a
UTC day, claiming the day with a conditional upsert on `job_runs` (`demo-sample-proposal`) as the
flags email does. It only updates the row with the fixed sample id while it is pending: where the
seed was never applied, or after `--remove`, it reads that one row and stops, with no insert and
no `job_runs` row. Re-running `--apply` does the same reset. Delete the proposal and the tour
still works, pointing at an empty list. The code is `apps/server/src/modules/demo/sample-data.ts`
and `apps/server/scripts/demo-sample-data.ts`.

**The demo organisation and affiliate account (PRD 85).** The same script also gives the demo
account an organisation and a working affiliate account, so Team, Billing and Refer and earn
aren't empty. Northwind Studio (`sampleTour.organizationId`, slug `sample-northwind-studio`) has
the demo account as owner and three made-up teammates (`sample_user_priya`, `…_marcus`,
`…_lena`, at `@northwind.example`, with no password, so they can't sign in). Where a Pro price
is set it is on Pro, from a sample `customer.subscription.created` event; without one (billing
switched off, as on the demo site) it has no plan. A new session opens on the user's earliest
organisation, so the demo's next sign-in lands on it. The affiliate account (`sampleTour.affiliateId`,
code `northwind-demo`, approved, in the default group, PayPal, every email notice off) has about
7,900 visits over 151 days tagged `newsletter`, `youtube` or none, 18 referred sign-ups, 12
referred organisations and 10 paying customers. Their 30 monthly invoices and one refund are
Stripe-shaped sample events run through `applyStripeEvent`, so billing's commission listener
writes the commissions exactly as for a real customer (10 pending, 7 approved, 12 paid and 1
reversed at the default terms), and the two payouts over the $50 minimum are recorded through
`recordPayout` on a clock set to the 5th of the next month. Dates are anchored to the stored
organisation's creation, so a later run plans the same rows and inserts nothing. Planning
refuses, before anything is written, when the demo account has another affiliate account, when
stored sample rows belong to another account, or when a real organisation, person, affiliate
code or short link already uses one of the sample slugs, emails or the code. A run that stopped
part-way leaves fewer commissions than planned; the next run says so and asks for `--remove`
first. The code is
`apps/server/src/modules/demo/sample-affiliate.ts`; it reads the server's whole environment for
the Pro price, so run it where the server runs. It never calls Stripe or sends email.

**The demo's sample overlays (PRD 88, part B).** The same script writes three draft overlays,
so the read-only demo account can open the editor over a page and read a rule in "Who sees
it": "Sample: Newsletter signup" (returning visitors heading to leave or idle, who haven't
joined; gives up after three closes), "Sample: Launch week bar" (a top bar for a month, to
visitors from email or the launch campaign, not on pricing) and "Sample: Free guide slide-in"
(halfway down a page, not on phones, for half of visitors). The first and last come with a
draft form each. Ids are fixed (`sampleOverlayIds`, `sampleOverlayFormIds`) and addresses start
`overlays/sample-`, so a second run inserts nothing and a sample whose address another page or
form has is skipped. They are never published, so no visitor sees them, and the site's own
overlays (published or not, with a rule or from before part B) are left as they are; `--remove`
deletes the three and their forms with any answers. The code is
`apps/server/src/modules/demo/sample-overlays.ts`.

**The demo's sample agent activity (PRD 113, part A2).** The same script writes the last 30 days
of sample MCP calls, so Agents → Analytics has sessions, tools, clients and a chart to read: about
2,000 calls, fewer at weekends, from the three teammates in Claude Code, Cursor and VS Code, and
from signed-out visitors, ChatGPT's among them. Ids are `sample_mcp_v1_<day>_<n>` from one generator, so a second run inserts
nothing. Once they're there, the server's hourly upkeep adds each hour's calls as it passes, so
the 7-day board stays full; the job row `mcp-sample-activity` marks them. They never go to
PostHog, the daily rollups leave them out (the report reads them from the log), and the board
says so above every view. Admins can remove them there (`DELETE /api/admin/mcp-analytics/samples`,
audited), as `--remove` does; either one leaves a `mcp-sample-activity-removed` row, so the site
patch, which adds them to every site once, never adds them again. See
[Agent tools](agent-tools) ("Sample activity"). The code is
`apps/server/src/modules/mcp-analytics/samples.ts`.

**The demo's sample community replies.** The same script answers the site template's sample
community posts, so their threads don't all say "No replies yet": three introductions under
"Introduce yourself" (Priya and Lena from Northwind Studio, and Omar Haddad, one of the
referred customers) and, under "How to ask a question that gets answered", Marcus asking whether
search reads replies, Priya's answer and his thanks quoting it. Only on those posts while they're
up: one that isn't there (the site patch adds them with the sample spaces), or is hidden,
deleted, held or closed, gets none, and the dry run says which it left out. Unlike a real reply,
they don't move their thread up, so no member's digest picks it up (and a digest never counts
sample people's replies); nobody is notified or emailed, nothing is reported or held, and a
member who later quotes or mentions a sample person tells nobody. The replies have fixed UUIDs
(a reply's address needs one), so a second run inserts nothing, and their authors' `sample_` ids
are what label them: wherever the community names an author (posts, replies, chat messages, the
thread beside the chat, search results, quotes and the moderation queue), a `sample_` person
has a **Sample data** badge (`sampleDataCopy.person` as its title). The read-only demo reads
them, and quotes of them, in full. `--remove` deletes them before the sample people. The site
template itself never gets made-up people. The code is
`apps/server/src/modules/demo/sample-community.ts`.

Every id it writes starts `sample_`, and that is how the app keeps it inert: billing returns no
invoices for a `sample_` Stripe customer and refuses checkout and the portal (409); a visit
through the sample affiliate's link counts nothing and sets no cookie, a referral cookie naming
it credits nobody, and it can't be given coupon codes; and Team, Refer and earn,
and Admin → Users, Organisations and Affiliates label the rows "Sample data"
(`sampleDataCopy.organization`, `.affiliate`, `.badge`). The hourly approval job approves its
pending commissions as they come due, like any other. `--remove` deletes the sample affiliate's
commissions and payouts, the account, every `sample_` organisation (with its members, billing
rows and referrals) and person, the `sample_` billing events, the sample community replies and the
sample agent calls; the demo account stays.

**The server check.** `requireAdmin(auth)` in `apps/server/src/middleware/admin.ts` reads the
Better Auth session. No session is 401 ("Sign in to continue"). A content editor is 403
`CONTENT_EDITOR` (`contentEditorMessage`) unless `contentEditorMay` lists the method and path. Any other role
than `admin` or `viewer` is 403 ("Only admins can open the admin panel"), and so is a viewer's
write. A viewer may `GET` and `HEAD`, and `POST` only to routes that read (`adminReadPosts`, which the read-only guard allows too: the conversion query,
`POST /api/admin/analytics/conversion`, which the demo's tour runs). Otherwise it
stores the session on the context
(`c.get("session")`). Each module registers it per path with `app.use(...)`:

| Module | Paths guarded |
| --- | --- |
| `modules/admin/routes.ts` | `/admin/overview`, `/admin/users`, `/admin/users/*`, `/admin/organisations`, `/admin/subscriptions` |
| `modules/pages/routes.ts` | `/admin/pages`, `/admin/pages/*` |
| `modules/media/routes.ts` | `/admin/media`, `/admin/media/*` (uploads are admin-only; see [Media library](media)) |
| `modules/experiments/routes.ts` | `/admin/experiments`, `/admin/experiments/*` |
| `modules/handbook/routes.ts` | `/admin/handbook`, `/admin/handbook.md`, `/admin/handbook/*` |
| `modules/affiliates/access.ts` | its own check: admin session (viewers read only), or `AFFILIATES_READ_TOKEN` for read-only reports |

All of these are mounted under `/api`: most in `apps/server/src/routes/index.ts`, the handbook
in `apps/server/src/app.ts`.

**Passkey step-up.** `requirePasskeyStepUp(auth)` in `apps/server/src/middleware/admin-security.ts`
runs on `/api/*` after the read-only and impersonation checks. When the session's role is
`admin` and `needsStepUp(method, path)` says the request is an admin change, it refuses unless
`session.passkey_verified_at` is under `adminStepUpMinutes` (15, in
`packages/contracts/src/admin.ts`) old. An admin change is any write to `/api/admin/*` or
`/api/auth/admin/*` except the conversion query, `stop-impersonating` and `has-permission`, plus
adding or deleting a passkey. The refusal is 403 with `PASSKEY_REQUIRED` when the admin has a
passkey and `PASSKEY_SETUP_REQUIRED` when they don't (Better Auth paths get `{ code, message }`,
the app's own the usual error envelope). Only a passkey sign-in sets `passkey_verified_at`: the
`session.create.before` hook in `modules/auth/auth.ts` stamps sessions opened by
`/passkey/verify-authentication`. An admin's first passkey needs no step-up, only the fresh
session Better Auth asks for (signed in within the last day).

In the browser, `stepUpFetch` in `apps/web/src/lib/step-up.ts` is the fetch for `api()` and the
Better Auth client. On a step-up code it asks `StepUpDialog`
(`apps/web/src/features/auth/step-up-dialog.tsx`, rendered at the root, which loads
`step-up-prompt.tsx` as soon as the session shows someone who opens the admin, so a prompt in a
tab opened before a deploy doesn't need a file the deploy removed) to add a passkey if
needed and sign in with it, then sends the request once more; cancelling returns the refusal,
as does a prompt whose file still fails to load (the next prompt asks for it again).
Refusals that arrive together share one prompt. The passkey sign-in opens a new session, so the
dialog puts the active organisation back. Passkey ceremonies themselves aren't retried (their
challenge is spent): the account page starts the whole ceremony again instead. Set
`ADMIN_PASSKEY_STEP_UP=off` on the server to switch the step-up off where admins can't use
passkeys.

**Impersonation.** Better Auth's `admin` plugin (`modules/auth/auth.ts`, permissions in
`modules/auth/admin-access.ts`) does the work. The Impersonate button in Admin → Users asks for
a reason (up to `impersonationReasonMax`, 500 characters), posts
`/api/auth/admin/impersonate-user`, and reloads the app at `/dashboard` as that user. The
session lasts `impersonationMinutes` (60) and carries `impersonated_by`. Admins and banned users
can't be impersonated. While it lasts:

- `ImpersonationBanner` (`features/admin/impersonation-banner.tsx`) shows who, the minutes left
  and "Stop impersonating", which posts `/api/auth/admin/stop-impersonating` (allowed even for
  viewers and without a step-up), restores the admin's own session and reloads at
  `/admin/users?selected=<id>`. If the hour runs out first, the admin is signed out.
- The admin panel answers 403: `requireAdmin` sees the impersonated user's role.
- `impersonationGuard(auth)` refuses, with 403 `IMPERSONATING`, writes that change how the
  person signs in (password, email, two-factor, passkeys, linked accounts, sessions), delete
  their account or an organisation, or touch billing and payouts (`blockedWhileImpersonating`).
  It refuses reads too (`readsBlockedWhileImpersonating`): a data export's download, and the
  person's direct messages, `/api/community/messages*` and the real-time stream
  `/api/realtime` (PRD 118: admins don't read members' messages), and every method on
  `/api/community/push/subscriptions`, since a device subscribed then would keep getting the
  member's pushes after the impersonation ends. The message agent tools (`my_messages`,
  `read_my_conversation`) refuse it themselves, over `/api/agent/tools` and `/api/mcp`. The
  bell's count still shows.
- Analytics stop: the web app pauses `analytics` and `POST /api/events` drops events from an
  impersonation session.
- Every other write is recorded in the audit log as `impersonation.write` under the admin's
  name.

**Bans and sessions.** Ban… in the user inspector calls Better Auth's `ban-user` with an
optional reason and a length (1, 7 or 30 days, or until lifted). Banning ends the user's
sessions; a banned user's sign-in is refused with "This account is suspended." until
`ban_expires` passes or an admin lifts the ban (`unban-user`). "Sign out everywhere" calls
`revoke-user-sessions`. Ending one session is the app's own
`DELETE /api/admin/users/{userId}/sessions/{sessionId}`, so the session token never reaches
the browser. The inspector offers none of these on your own account, and viewers get
sessions and audit entries without IP addresses or browsers.

**Profiles.** The user inspector's Profile section (PRD 101, part A2,
`features/admin/user-profile.tsx`) shows the member's profile, and lets admins change any field,
take the photo off or reset it, each audited (`user.profile_updated` with the fields' names,
`user.profile_reset` with the handle it had). Viewers see a real member's names by their
initials, the handle by its first letter, who sees it and the dates, not the bio, location,
links or photo (`privacyOf`, PRD 114). See [Members' home](members-home#profiles).

**Audit log.** `auditChanges(auth, audit)` in `apps/server/src/modules/audit/middleware.ts` runs
last on `/api/*`. After a successful write (status under 400) it records a row in `audit_log`
(`packages/db/src/schema/audit.ts`, migration `0014_admin-security.sql`) when:

- an admin's request matches a rule in `auditRules` (`modules/audit/actions.ts`, assembled from
  the domain rule modules `actions-site.ts`, `actions-commerce.ts`, `actions-email-newsletter.ts`,
  `actions-platform.ts`, `actions-growth-content.ts`, `actions-community-events.ts`, and
  `actions-shared.ts`): the rule
  names the action and where the target's id comes from (a path parameter, the body, the
  response, a fixed id or the admin themself);
- anyone's request matches a rule marked `everyone` (access tokens, and organisation changes:
  see the workspace audit log below);
- an admin writes to an `/api/admin/*` path with no rule: recorded as `admin.request`;
- the session is an impersonation: `impersonation.write`, or `user.impersonation_stopped` with
  when it started.

A route whose request turned out to change nothing sets `auditSkip` on its context, and gets no
row: the same store refund asked for again (PRD 93) is recorded once.

Each row holds the actor and their email, the impersonated user, the action, target type, id and
label, details (a role change's `from` and `to`, a ban's reason and expiry, an impersonation's
reason, otherwise the request body with secrets removed and long values shortened by
`summarizeBody`), IP address, browser and request id. Writes in `notChanges` (signing in and out,
switching session or organisation, analytics, experiment bookkeeping, the page editor's presence
beats and comment reads) aren't recorded. Agent
write tools are recorded by `auditAgentToolWrites` in `modules/audit/agent-tools.ts` through the
agent tools service's `onWrite` hook, with any other entries the tool's handler added through
its context's `auditAlso` (as a route's `auditAlso`: `create_overlay`'s draft form is recorded as
`form.created` too). A database trigger refuses any `UPDATE` or `DELETE` on
`audit_log`; trimming old rows means an operator disabling it in a migration. The labels for
each action are `auditActions` in `packages/contracts/src/audit.ts`. Overlays (PRD 88, part C)
add `overlay.paused` (with the links choice in the details), `overlay.resumed`,
`overlay.duplicated` (the new overlay, with `from`), `overlay.renamed` (`from`, `to`, how many
drafts were rewritten and wait to publish, and the page tests and audiences relinked at once,
counted in `relinked` and named in `relinkedItems`) and `overlay.test_created` (with the experiment's id; `experiment.created`
is recorded beside it).
Members-only content (PRD 94, part A) adds `page.access_changed`, a page's access
(`PUT /api/admin/pages/{pageId}/access`, the page as target) or a folder's
(`PUT /api/admin/page-folders/access`, with its `scope`), and `paywall.default_changed`, the
site's default paywall (`PUT /api/admin/paywalls/default`). Each has the setting `before` and
`after` in the details. The agent tool `set_page_access` records the same action, also with
before and after. Part B adds `paywall.meter_changed` (the free reads a month,
`PUT /api/admin/paywalls/meter`, no target) and `answer.access_changed` (who can read an answer,
`PUT /api/admin/answers/{answerId}/access`, the answer as target), both with `before` and
`after`; the agent tools `set_free_reads` and `set_answer_access` record the same. A paywall's card
has no Pause, Copy link or Change link name (a lock shows it, not an address), and its Test it
counts the subscribe goal.

The store (PRD 93) adds `store.product_created`, `store.product_updated` and
`store.product_deleted` (target `product`, labelled with its title, address, status and price),
the same three for categories (target `category`), `store.categories_reordered`,
`store.settings_updated` and `store.pages_added` (details `added`: the system pages' slugs).

The site's status (PRD 92) adds `site.status_changed` (details `from`, `to` and the launch or
back-by time; a launch at its set time adds `scheduled: true` and is recorded as the admin who set
it, and an agent's change adds `source: "agent"`), `site.preview_link_created` (the link's id and
expiry, never its address), `site.preview_link_revoked` and `page.keep_open_changed`. The publish
notification ([Automations](automations)) reports a change of status as news too.

Reusable components (PRD 78, part A) add `component.created`, `component.updated`,
`component.published` (with `variants`, the draft variants it took live),
`component.version_restored` (with the version's number as `version`) and `component.deleted` (target
`component`). A page's publish that takes components live with it records a
`component.published` for each, labelled with its name and with `with` (the page's id) in the
details; a scheduled publish that does the same records them as the scheduler's, with `with`
and `scheduled: true`. `component.deleted` is Detach all and delete, with `instances` (how many
became plain layers), `pages` (the titles of the pages it touched) and `elsewhere` (the split
tests, audiences and templates detached too). The component's row and versions are kept, marked
deleted. A component's presence beat isn't recorded.
Its routes are `/api/admin/components…`, behind `requireAdmin`: visitors get 401 and members
403 (see [Site editor](site-editor)).

Compare's share links (PRD 110, part B) add `page.compare_link_created` (target `page`, with the
link's id, expiry and its `before` and `after` sides, never its token). One is revoked through the
page's preview links, so revoking it is `page.preview_link_revoked`.

Explore (PRD 109, part A) adds these actions:

- `design_task.created`: the task as target, with its `target`, `preset`, `count` and whether it
  carried an image and how many screenshots;
- `design_task.updated`: Mark done, Cancel or Ask again, and an agent's `update_design_task`
  with the `status`, or the `files` it attached;
- `component.variant_applied`: Apply, with the `variant`;
- `component.variants_saved`: an agent's draft variants, with the `task` and the `variants`' ids.

An agent's writes are recorded beside its `agent_tool.called`. The task routes are
`/api/admin/design/tasks…`, behind `requireAdmin` (see [Design workspace](design-workspace)).

Admin → Audit (`features/admin/audit.tsx`) lists entries newest first. Search matches the
admin's email, the target and the action; the action menu, target and admin filters live in the
URL (`auditSearch`). The inspector shows the details and request, with links to everything done
to the same record or by the same admin. The user inspector links to "Changes to this user".
Entries that belong to an organisation show its id.

**Workspace audit log** (PRD 68). The same table gives each organisation its own log, which is
what the Team plan's `auditLog` feature sells. A row belongs to an organisation when its
`organization_id` is set (migration `0041_workspace-audit.sql`, indexed with `created_at`):

- A rule's `organization` says where the id comes from: the JSON body or the JSON response
  (dots reach in, as in `member.organizationId`), falling back to the session's active
  organisation. A rule whose target is an organisation (the single sign-on rules) uses the
  target's id.
- `everyone` rules cover Better Auth's organization endpoints under `/api/auth/organization/`:
  `create`, `invite-member`, `cancel-invitation`, `accept-invitation` (member joined),
  `reject-invitation` (declined, filed under the inviting organisation), `remove-member`,
  `update-member-role` (details `from` and `to`), `leave`, `update` and `delete`. Better Auth
  decides who may make each change; the log only records it.
- Plan and seat changes come from Stripe's webhook: `syncSubscription` in
  `modules/billing/webhook.ts` calls the billing hook `planChanged` when the plan or the seats
  Stripe confirms on a per-seat plan change, and `auditBillingHooks` (`modules/audit/billing.ts`)
  records `organization.plan_changed` or `organization.seats_changed` after the transaction
  commits, with actor id `stripe` and email `Stripe`. `src/index.ts` and `createApp` wire it into
  billing's listeners; tests that pass their own billing add it themselves.
- Personal access tokens and platform webhooks are not workspace events.

`GET /api/organizations/{organizationId}/audit` (`modules/audit/workspace.ts`) lists the
actions in `workspaceAuditActions` (`packages/contracts/src/audit.ts`) from the last
`workspaceAuditDays` (365) days, newest first, 50 a page, filtered by `actor` (a user id, or
`stripe`) and `action`, with every actor in the window for the filter.
`GET /api/organizations/{organizationId}/audit.csv` exports the same filtered entries. Both
answer 403 to anyone who isn't an owner or admin of the organisation, and 403
`UPGRADE_REQUIRED` when `billing.entitlements` lacks `auditLog`. Entries are never deleted (the
trigger above), so nothing is pruned: older entries stay for platform admins.

Organisation settings → Audit log (`/organisation/audit`, the active organisation,
`features/organisations/audit.tsx`, shown to owners and admins) has the table (when, who,
action, target, IP), the person and action filters in the URL (`workspaceAuditSearch`) and
Export CSV. Without the feature it lists what the log records and links to billing.

**The web check.** `AdminGate` in `apps/web/src/features/admin/gate.tsx` shows `AdminRefusal`
unless `opensAdmin(session.user.role)`. For a viewer the top bar's badge reads "Read-only" and a
line under it says changes won't save; the page editor opens, but saving is refused. The admin routes in `apps/web/src/app/router.tsx` also
run `requireSession`, which redirects a signed-out visitor to `/sign-in`. This only decides what
is shown. The server refuses every admin call from anyone else.

**Admin API routes** (`modules/admin`):

| Method and path | Returns |
| --- | --- |
| `GET /api/admin/overview` | `adminOverviewSchema`: counts of users, admins, new users in 30 days, organisations, active or trialing and past-due subscriptions, approved affiliates, pending applications, pages, published pages |
| `GET /api/admin/users` | `adminUserListSchema`, newest first, `q` matches name or email |
| `GET /api/admin/users/{userId}` | `adminUserDetailSchema`: memberships, active sessions, last seen |
| `PATCH /api/admin/users/{userId}` | body `{ role }`; 409 for your own role |
| `DELETE /api/admin/users/{userId}/sessions/{sessionId}` | ends one session; 404 when it's already gone |
| `GET /api/admin/organisations` | `adminOrganisationListSchema`, `q` matches name or slug; plan from the entitling subscription, else the latest |
| `GET /api/admin/subscriptions` | `adminSubscriptionListSchema`, `q` matches organisation name, status or plan. Read only |
| `GET /api/admin/gifts` (`billing/gift-routes.ts`) | `adminGiftListSchema`: paid gifts newest first and the counts sold, redeemed, not redeemed and refunded; `q` matches either email or the plan. Read only |
| `GET /api/admin/audit` (`modules/audit`) | `auditListSchema`, newest first; `auditListQuerySchema` adds `action`, `targetType`, `targetId` and `actorId` |
| `GET /api/organizations/{organizationId}/audit` (`modules/audit/workspace.ts`) | `workspaceAuditListSchema`, an organisation's log for its owners and admins on a plan with `auditLog`; `.csv` exports it |

Better Auth's admin plugin adds, under `/api/auth/admin/`: `impersonate-user` (body
`{ userId, reason }`), `stop-impersonating`, `ban-user`, `unban-user`, `revoke-user-session` and
`revoke-user-sessions`. `admin-access.ts` grants the `admin` role only those; roles change only
through `PATCH /api/admin/users/{userId}`.

Lists take `adminListQuerySchema`: `q` (up to 200 characters), `page` (1 to 10,000, default 1)
and `pageSize` (1 to 100, default 50). Search uses `ilike` with LIKE wildcards escaped
(`contains()` in `service.ts`). Counts in subqueries are written as raw qualified SQL, because
Drizzle renders unqualified columns in single-table selects.

**The shell.** `AdminShell` draws a Framer-style top bar, a left panel of sections, and the
current page in an `<Outlet />`. The sections come from `adminGroups` in
`apps/web/src/features/admin/nav.ts`: Overview and Setup with no heading, then Site (Pages,
Overlays, Media, Forms, Store, Courses, Community, Comments, Reviews, Experiments, Design), SEO (Answers, Glossary), Growth (Analytics, Live, Audience,
Affiliates), Customers (Support, Users, Organisations, Subscriptions, Gifts) and Settings (Site settings, Emails, Integrations, Developers, Alerts,
Status, Automations, Agents, Audit),
with Docs and "Back to the app" at the foot (`adminFoot`). Agents has tabs of its own (`AgentsTabs`
in `agents-shared.tsx`): Tools, Analytics and Jobs (`/admin/agents/jobs`, PRD 152: the schedules
and the log of jobs left for the site's agent; see [Agent tools](agent-tools)). Each section has `to`, `label`, a
Lucide `icon` and `count`, a key of `AdminOverview` shown as a badge (or `null`). A group's
heading folds it away; the folded labels are a UI preference in the Zustand `ui-store`
(`adminFolded`), and a folded group still shows the section you're in and a waiting count on its
heading. The waiting counts (`waitingCounts` in `nav.ts`: Agents' proposals, Comments' held
and reported comments and Support's open conversations) show only above zero, as a warning. ⌥ plus the section's position in `adminSections` (the groups flattened:
⌥1 Overview, ⌥2 Setup, ⌥3 Pages, and so on to ⌥7 Experiments, ⌥8 Answers and ⌥9 Glossary)
switches to the first nine. The mode menu at the
top left lists the same groups, opens Site settings into its pages and sets the theme. The left
panel hides below 810px, where the mode menu is the way round. Sidebar rows link through
`RowLink` (`useLinkProps`), which sets `aria-current` from the sidebar's own idea of the current
row: the router's `Link` would also mark every parent of the open page (Overview on every admin
page, Site settings and General on each of its pages).

**Site settings pages.** Site settings is one page per part, listed in `siteSettingsPages` in
`nav.ts`: General (`/admin/site`), Custom code, Cookie banner, Languages, Countries, Redirects
(with renamed pages), Response headers, Files and Site status (`/admin/site/<part>`). The sidebar opens Site
settings into these while one is showing. One component (`site-settings.tsx`) draws them all
from the path, and an old one-page link (`/admin/site#redirects`) replaces itself with the part's
page.

**Site status (PRD 92).** `/admin/site/status` (`features/admin/site-status.tsx`) has its own
component: the Live, Coming soon and Maintenance cards, the launch or back-by time, the pages that
stay open and the whole-site preview links ([Site editor](site-editor) has how they work). Taking a
live site off asks for a confirmation; going live doesn't. Viewers see it with every control
disabled; the server refuses their writes (`requireAdmin`). Only admins see the real site while
it's closed; viewers, such as the read-only demo, see what visitors see. When the server doesn't
render pages (no `WEB_TEMPLATE_URL`, `rendering: false`), a warning above the cards says search
engines won't see the switch. While the site isn't live,
`SiteStatusBar` (`features/site-status/admin-bar.tsx`) sits above every admin screen in
`AdminShell`, saying what visitors see (with coming soon's launch time, in the site's time zone), See
what visitors see and Change status (hidden on the Site status page itself). It reads
`siteStatusOptions` without retrying and draws nothing if the status can't be read.

**Emails (PRD 116, part B; PRD 145, part A).** Emails (`/admin/email`, `emails.tsx`) lists
every email the product sends, grouped by stream (account, newsletter, automations, reports): a
live render of each, who it goes to, what sends it, whether it's on and why not, Send me a test,
and a link to its editor or the page that owns it. There's no separate styles screen or sample
email (PRD 146): every email's editor has a Styles tab, which sets the one design every email
is drawn in, on the email being edited. `/admin/email/design` redirects to `/admin/email`, and
admin search's "Email styles" opens the password reset email on Styles. A campaign
(`/admin/email/campaigns/<id>`), a saved template (`/admin/email/library/<id>`) and an
automation's email open in that editor, the site's page editor in email mode
(`features/email-editor/`); [Email](email) has how. The old `/admin/email/templates` leads to `/admin/email`. An account email opens its
editor at `/admin/email/templates/<kind>` (`features/email/admin/`): the subject,
preview line and words in React Email's editor, the variables that email is given, the server's
preview of the draft with its size against Gmail's clip, Send me a test, Reset to default and the
version history. [Email](email) has how edits send. Viewers see the editor read-only; the server
refuses their writes (`requireAdmin`), and saves, resets and test sends are in the audit log.

**Store (PRD 93, part A).** One sidebar entry, Store (`/admin/store`), opens three tabs at their
own addresses: Products (`/admin/store`, with `?q=`, `?status=` and `?page=`), Categories
(`/admin/store/categories`) and Settings (`/admin/store/settings`). A product opens at
`/admin/store/products/<id>` inside the admin shell. The screens live in
`apps/web/src/features/store/admin/`, not `features/admin/`, and [Store](store) has how they
work. Viewers see every screen with the controls disabled; the server refuses their writes
(`requireAdmin`).

**List pages.** Users, Organisations, Subscriptions and Gifts share the parts in
`features/admin/list.tsx`:

- `ListToolbar`: title, total and a search box that updates the URL 250ms after typing stops
  (`ListSearch`: compared trimmed, as the URL keeps it, so a trailing space changes nothing, and
  held to the URL's 200 characters);
- `Pager`: shown only when `total > pageSize`;
- `SelectableRow`: a table row selected by click, Enter or Space, built on `ClickableRow`. A
  click on a control inside the row (a button, link, tick box, menu item or anything marked
  `data-row-control`), a key pressed on one, or an event bubbling up from a menu the row opened
  doesn't act on the row, so controls in rows need no `stopPropagation`. A focused row shows the
  system's 2px tint ring inside its edge over the hover fill, as a grid card does;
- `tickState` (a group's tick box: ticked, a dash or empty) and `withIds` (a Set with ids added
  or taken out), for lists with tick boxes;
- `Inspector`: the right-hand panel for the selected row, an overlay below 1100px. It takes
  focus when it covers the page. Escape closes it, except from a text field, menu or dialog, or
  while a layer opened after it is open: the app's own layers (this drawer, the app's navigation
  drawer on small screens) are a stack in `lib/layers.ts`, and one Escape closes only the top
  one. On close, focus goes to the shown item's row (`aria-selected`), else to what opened it,
  else to the table. A drawer re-keyed to show another item (Next, Previous) isn't a close: the
  new one inherits the opener, its place among the layers (still under a navigation opened
  after it) and, if focus was still in the drawer, focuses the same control, without
  scrolling. Focus that has left the drawer (a click on a blank part of the page) isn't
  brought back. A list's own shortcuts (Submissions' j and k) wait while a layer other than its
  drawer is on top, while a Radix confirm, dialog, menu or select is open (`role=alertdialog`,
  `dialog`, `menu`, `listbox`; a dialog marked `aria-modal=false`, like the tour's card, isn't
  one), and while focus is in one of those or a combobox (`shortcutsWait(event, "details")`), so
  j can't move the drawer under "Delete this submission?". Escape in an alert dialog is its own
  (`ownEscape`);
- `Fact` and `EmptyRow`.

Search, page and selected row live in the URL, validated by `adminListSearch` in
`features/admin/search.ts` (`q`, `page`, `selected`). `experimentListSearch` adds `status`, and
`affiliateAdminSearch` holds the affiliate tab, month, selected affiliate and group, and
`pagesSearch` adds an open page history (`history`, `version`, `against`, `device`; PRD 81, see
[Site editor](site-editor)). Query options in
`features/admin/queries.ts` put the search in the query key and keep the previous page on screen
while the next loads (`placeholderData`). Pages are the exception: `GET /api/admin/pages`
returns every page, and `features/admin/pages.tsx` filters by `q` in the browser.

**Overview.** `features/admin/overview.tsx` opens with Right now (PRD 141, part A), from
`GET /api/admin/live` every 30 seconds and drawn apart from the rest, so it neither waits for
nor breaks the cards. Four tiles, each a big figure, a line under it and a sparkline: visitors
on the site now (to Live, with the pages open with no cookie answer yet beside it, never added,
and the last half hour minute by minute), sign-ups today (to Analytics), orders today and takings less refunds today (to
Analytics → Store), each with its change on yesterday by this time and a running total from
midnight. Under them, only while there is one, a row for the community event on now (to
Community) and the open incident (to Status). Today is the UTC day, counted with Analytics' own
queries; `features/admin/live-charts.tsx` holds the pieces Live draws with too. Open chats join it with
support (part B). Then People, Revenue and Content cards from `/api/admin/overview`, each
figure linking to its section. Its Experiments card reads
`GET /api/admin/experiments/dashboard`: running tests, tests flagged `winner` ("Ready to call")
and visitors in tests over the dashboard window. Above the cards, a "Finish setting up" link
shows while Admin → Setup has anything needed left.

**Setup checklist.** Admin → Setup (`features/admin/setup.tsx`, `/admin/setup`) lists every piece a
buyer has to switch on, grouped as Basics, Payments, Email, Sign-in, Site and Agents. Each item is
**done**, **needed** (the product isn't sellable without it) or **optional**, and says what it
unlocks, the next step, and links to the handbook section that explains it. The summary at the top
counts what's done and names the one thing to do next. `GET /api/admin/setup`
(`modules/setup/service.ts`) works it out on each request, read-only, from the server's
environment and the database:

| Item | Needed when | Read from |
| --- | --- | --- |
| Your address | production without `https://` | `APP_ORIGIN` |
| Database | the migrations table can't be read | `drizzle.__drizzle_migrations` |
| Your passkey | the admin looking has none and the step-up is on | `passkey`, `ADMIN_PASSKEY_STEP_UP` |
| Stripe | no secret key, or fewer than two prices (test or live comes from the key's prefix) | `STRIPE_*` |
| Yearly prices | Stripe's key is set and a plan with a `yearlyPrice` label has no yearly price, so checkout would refuse the Yearly the pricing page shows (PRD 125); optional without the key | `STRIPE_PRICE_<PLAN>_YEARLY`, `plans` |
| Stripe webhook | no signing secret, or no event has arrived yet | `STRIPE_WEBHOOK_SECRET`, `billing_events` |
| Account emails | no provider or no `EMAIL_FROM` ("Not set: RESEND_API_KEY, EMAIL_FROM", whatever is missing); once done, "From <EMAIL_FROM> through Resend" (or "Amazon SES"), with " · bounces aren't reported back" and a step while the webhook isn't set | `EMAIL_FROM`, `RESEND_*` or `AWS_SES_*` (`missingEmailSettings`) |
| Marketing site | the home page isn't installed or published | `pages` (`slug = 'home'`) |

Optional: audience emails and the magic link (both on once account emails are), Google and GitHub, the demo login, the Search Console
tag (`site_settings`), country targeting (done once a country header is named in
`site_settings.country_header`; its step names the header for Cloudflare, Vercel and CloudFront,
and says Railway sends none, PRD 61), PostHog, `MCP_URL` and "Connect an agent" (done once an admin has a
personal access token in `apikey`, or an agent has called a tool over MCP in `agent_tool_calls`).
Keys and secrets are only ever reported as set or not, never their values, and nothing calls Stripe or the email provider. Viewers can read it like the rest of
the panel, except that the Stripe, Yearly prices, Stripe webhook and Store checkout steps read "An admin sets
Stripe's keys on the server." instead of naming the settings, so the read-only demo account
never sees a Stripe setting's name. To add an item, push one more `add({...})` in `checklist()` with a handbook slug and
heading (`headingId` turns a heading into its anchor), and cover it in
`apps/server/tests/integration/setup.test.ts`.

**Alerts.** Admin → Alerts (`features/admin/alerts.tsx`, `/admin/alerts`) posts the moments that
need an admin to one Slack incoming webhook or any HTTPS webhook. Until a webhook is saved nothing
is queued. Six events, each on until it's switched off (`muted` in `alert_settings`):

| Event | Raised by | Sent once per |
| --- | --- | --- |
| `experiment.ready` | the hourly `watchReadyTests` job, for tests the dashboard flags as a winner | test |
| `experiment.stopped` | `runSchedule`, when a test reaches its end date | test and day |
| `affiliate.applied` | `createAffiliates`' `onApplication`, after a new application | application |
| `agent.proposed` | the agent tools' `onProposal`, when a call to a tool in approval mode is queued (PRD 51) | proposal |
| `payment.failed` | billing's `invoicePaymentFailed` listener, after the webhook commits | invoice |
| `speed.poor` | the hourly `watchSlowPages` job (`alertSlowPages`), for pages whose p75 LCP or CLS was Poor yesterday or today from 50 samples or more (PRD 69) | page and day |

`createAlerts` (`modules/alerts/service.ts`) queues each alert in `alert_deliveries` under a unique
`key`, so the same moment never goes out twice, and posts it at once. Slack gets `{ text }` in its
mrkdwn (`&`, `<` and `>` escaped); any other address gets `{ event, title, body, url, text }`. Each
post times out after 8 seconds and doesn't follow redirects. A failure waits 1 minute, 5 minutes,
30 minutes, then 2 hours, and after five attempts the delivery is **failed**, with the webhook's
answer in `lastError`. The `deliverAlerts` job (every minute, in `index.ts`) picks up what's due;
a row is claimed for five minutes before it's posted, so two replicas don't both send it. Queueing
never throws: an alert can't fail the work that raised it.

The webhook URL is a secret: the API only returns it masked (host, then the last four characters),
the audit log redacts `webhookUrl`, and local or private hosts are refused. The page saves the
switches as they change, sends a test (`POST /api/admin/alerts/test`), lists the last 20
deliveries, and retries a failed one (`POST /api/admin/alerts/deliveries/{id}/retry`). To add an
event, add it to `alertEvents` in `packages/contracts/src/alerts.ts`, call `alerts.enqueue` with a
stable key where it happens, and cover it in `apps/server/tests/integration/alerts.test.ts`.

**Status.** Admin → Status (`features/admin/status.tsx`, `/admin/status`, PRD 72) is the back of
the public `/status` page. It lists open incidents, each with Post an update (a status and a
note) and Resolve (a closing note), then the checks: each component's state (Operational,
Degraded, or Not set up for email or payments with no key), its 90-day uptime, when it was last
checked and why it last failed (shown here only, never on `/status`). Below that it lists
incidents resolved in the last 90 days. New incident opens a form with a title, the impact
(Minor or Major outage), the affected components, a status and the first note. Writes go to
`POST /api/admin/status/incidents`, `…/{id}/updates` and `…/{id}/resolve`, audited as
`status.incident_opened`, `status.incident_updated` and `status.incident_resolved`. Viewers
see the page but can't post. The page refreshes every minute. See [Status page](status).

**Formatted text fields (PRD 97).** The admin's long Markdown fields are written as they will
look: an answer's full answer and its translation, the Article block's body in the page editor's
Style panel, a product's and a category's description, and a glossary term's explanation. They are TipTap 3 with
`@tiptap/markdown`, and still read and write Markdown, so nothing stored, sent to agents or
rendered changed. Screens use `MarkdownEditor` (`features/markdown/markdown-editor.tsx`), which
passes the media library and the site's link search (pages, then published glossary terms by
name or alias, then the site's search: `defaultLinkSources` in `features/markdown/links.ts`)
into the generic `RichTextEditor`
(`components/rich-text/`). That editor has no feature imports; it takes them as `providers`
(`searchLinks`, `checkLink`, `ImagePicker`, `uploadImage`).

- **Its own chunk.** `components/rich-text/index.tsx` holds only types and a placeholder of the
  same height; `./editor` and TipTap load with `lazy()` the first time a field shows, so the public
  site never downloads them, and nothing jumps when they arrive. If the chunk fails, it's asked
  for twice more, 300 ms and 1.2 s apart, at its address with a fresh query (a browser keeps a
  failed module and won't fetch it again). After that the field says "Couldn't load the editor"
  with Retry, its value untouched; any other error goes on to the screen's own boundary.
- **The dialect** is what `AnswerMarkdown` renders, in `packages/contracts/src/markdown.ts`:
  `markdownTree` parses it, `markdownOutlines` gives each field its heading levels (`standard`
  is `##` and `###`; `article` adds `####`), `dialectIssue` names the first thing outside it,
  and `sameMarkdown` compares two strings' mdast after normalising, with the parser the server's
  link guard uses. `markdownLinkProblem`, `tidyLinkInput` and `isMarkdownImageSrc` are the link
  and image rules.
- **Opening never edits.** `openMarkdown` (`components/rich-text/dialect.ts`) opens a field
  visually only when it has nothing outside the dialect and parsing and writing it again gives the
  same mdast. Otherwise it opens as Markdown with one line saying why ("It has a footnote.",
  "The visual editor would change line 12, …"). `onChange` runs only after an edit, a beat after
  each pause (`commitDelay`), on blur, on ⌘S and on unmount, so opening a field never marks it
  changed, adds an undo step or saves a draft. The editor writes the house style (`**bold**`,
  `*italic*`, `-` bullets, `1.` numbers, fenced code, unpadded tables) and drops empty
  paragraphs, so a field resaved without an edit keeps its bytes. Two guards make sure of it:
  only a transaction that changes the document marks the field changed (`setEditable` emits an
  update that doesn't), and a document equal to the one it opened with gives back the opening
  bytes, kept from the first render. `tests/rich-text-open.test.tsx` mounts uneven Markdown
  (`_em_`, `*` bullets, a setext heading) under StrictMode, toggles read-only and unmounts, and
  checks `onChange` never runs.
- **Writing.** Markdown input rules, a slim toolbar (`toolbar.tsx`: text style, bold, italic,
  link, lists, table, image and the Markdown switch, pinned at the right), a bubble toolbar over
  a selection, and a slash menu (`slash.tsx`). In a narrow field the less-used tools fold into a
  More menu by container query on the field's width (`.rich-text-fold[data-fold]` in
  `rich-text.css`): task list, table and image first, then the other lists, then the style
  button shrinks to its icon, then Italic, sooner on touch screens. The More menu lists the
  folds hidden when it opens; arrow keys skip hidden buttons. Headings in the field scale with
  its width (`cqi`), so the Style panel's `##` isn't the page's 32px. All their actions come from one list in `commands.ts`. Menus are appended to the
  field's `.rich-text` root (`menuHost`), so they take the admin's colours, not the `.site`
  surface's.
- **Pasting** (`paste.ts`) tidies Google Docs, Notion, Word, Pages and web-page HTML into the
  dialect before TipTap reads it: Google's bold spans and Word's list paragraphs become tags, and
  every style, class and wrapper goes. Headings clamp to the field's levels. A paste that would go
  over the limit pastes nothing and says by how much.
- **Links** (`link.tsx`): ⌘K opens one box that searches `defaultLinkSources` (the site's pages,
  the glossary's published terms, then site search) and the text's own `##` and `###` headings,
  or takes an address as typed.
  Results are one list, best match first (`rank.ts`: the whole title, then its start, then a
  word's start, then anywhere); for the same match the site's places come before the headings.
  Site search results are named by what they are: answers, topics, authors and the answers'
  index. A field's `self` (the answer, page, product or category being edited) is never
  offered, in any language. Saved links pass `markdownLinkProblem`: site paths, `#anchors`,
  `https:`, `mailto:` and `tel:`. A site path is checked against the pages list
  (`checkSiteLink`).
- **Images** (`image.tsx`) come from `MediaPicker` with the asset's alt text, or upload in place
  when pasted or dropped (`uploadMedia`, with progress and cancel), then ask for alt text.
- **Markdown mode** is a monospace box. Going back to visual is refused, with the reason, when the
  Markdown has something outside the dialect. Which mode a browser prefers is kept per field kind
  (`markdownKinds` in the UI store), not per item. The cursor keeps its place across the switch
  (`caret.ts`): a private-use marker goes in at the cursor, the text is read or written with it,
  and where it comes out is the cursor on the other side. Where the marker would change the text
  (between the two `*` of `**`, inside a link's address) it tries just before or after the marks,
  then the start of that line's text, then the same share of the way through.
- **Limits** count the serialised Markdown, as the server does (a short field counts its words;
  see below). A count shows from 80%; at the limit typing stops.
- **⌘S** in a field, or in a text written on the page canvas, passes the text on and then saves
  the page (or the screen's own save), never the browser's Save Page As. The page editor and
  the live page's editor handle ⌘S before they check whether someone is typing
  (`features/editor/editor.tsx`, `features/site/live-editor.tsx`).
- **Keys on the menus.** Backspace or Delete on a menu's button (Bold, the image's or link's
  buttons, the Done button on the canvas) does nothing (`keepMenuKey` in `commands.ts`): WebKit
  would delete the words still selected behind the button, and the menu with them.
- The writing area is a `.site` with `.answer-body`, so text uses the site's type styles, with the
  site's colour tokens swapped for the admin's (`rich-text.css`).
- **Videos** (part B, `video.tsx`, in fields with `video`: an answer's body and translation, and
  the Article body): Video in the slash menu opens `MediaPicker` for videos and puts in a block
  written as the docs write one, `::video{src="media:<id>" title="…"}` (`clip` for a muted
  loop). In the field it shows as the page plays it, through the screen's `VideoPreview`;
  Backspace and undo take it out like any block. The media library's usage counts `media:<id>`
  as well as `/media/<id>/`. A video plays only on a line of its own, as the docs play it: picked
  with the cursor in a list or a quote, it goes in after it (`insertVideo`), and a `::video` line
  inside a list or a quote opens the field in Markdown, saying to move it out
  (`dialectIssue`). Its title is the library's description on one line, cut to 200 characters
  (`docVideoTitle`).
- **Writing checks** (part B, `checks.ts`, `checks-view.tsx`, in fields with `checks`: an answer's
  body and the Article body) sit in the field's footer, read a
  pause after each edit: the words and minutes (230 a minute), then a heading that skips a level,
  an image with no alt text, a link to a site page that isn't published or doesn't exist (the
  screen's `checkLink`; an answer holds for three minutes, or until the window is back in focus
  as the page may have been published in another tab, and a lookup that fails isn't kept), and
  a paragraph over 150 words. Two show, then "N more". Each is a button
  that selects its place and scrolls to it; the group is labelled "Writing checks" for screen
  readers. They advise; nothing is refused for them.
- **Unsafe links are refused on the server** (part B): every long Markdown field
  (`checkMarkdownLinks` in `markdown.ts`: answers and their translations, product and category
  descriptions, glossary explanations, and an Article's body on saving through
  `pageContentInputSchema`) answers 400 "can't go to a javascript: address" (naming the scheme)
  for a link with any scheme but `https:`, `http:`, `mailto:` and `tel:` (`refusedScheme`, which
  ignores spaces and control characters as browsers do), inline, as a reference, as an autolink
  or spelled with character references, and with its address on a quote's next line or the line
  after a reference's label. A page saved before the check still opens, to be fixed. A page tree
  is checked by one function, `unsafeContentLink` (contracts `pages.ts`), on every write: see
  [the site editor](./23-site-editor.md).

**Short fields with formatting (PRD 97 part B).** An author's bio, a topic's description, a form's
Paragraph and step intro, and a form's auto-reply use `ShortTextField`
(`features/markdown/short-text-field.tsx`): the same editor, compact, with bold, italic, links and
the two lists; no headings, images, tables, quotes, code or strikethrough (Markdown with one of
them opens in Markdown mode, saying which). It has no menu over a selection, which would cover
its toolbar: Alt+F10 moves to the toolbar (labelled "Formatting (Alt+F10)") and Escape comes
back to the text, leaving a dialog round the field open. Its limit counts the words people read
(`shortTextLength`), so formatting a field near its limit never refuses it; the Markdown stored
may be up to four times the limit (`shortMarkdownCap`). The value is saved with a format field beside it
(`bioFormat`, `descriptionFormat`, `format`): `"markdown"` once someone edits it in the editor,
absent otherwise, so everything written before stays plain text, shown as typed, until it's
edited. `packages/contracts/src/short-text.ts` holds the rules: `textFormatSchema`,
`checkShortText` (the same unsafe-link refusal), `shortTextPlain` (the words, for search and
meta descriptions) and the auto-reply's email-safe HTML (`markdownEmailHtml`: inline styles, absolute
links, merge tags filled and escaped in the words and URL-encoded in link addresses). A change of
format alone (plain to Markdown) is checked like a change of the words. `ShortText` (`short-text.tsx`) renders a value on the site,
on the server, in its element's own type style. A field's label points at the editor
(`<Field htmlFor>` with the editor's `id`) rather than wrapping it: a `<label>` around the editor
would press its first button, Bold, with every click in the text.

**The page canvas (PRD 97 part B).** The page editor writes formatted text in place; see
[the site editor](./23-site-editor.md) (`Text` and `Article`). The editors load with the editor's
screens (`CanvasEditorsProvider` in `features/markdown/canvas-editors.tsx`), never on a published
page.

**Full-window screens.** The page editor (`/admin/pages/$pageId/edit`) and the variant editor
(`/admin/experiments/$experimentId/variants/$variantId/edit`) sit outside the shell, each
wrapped in `AdminGate`.

**The command bar (PRD 139).** One `CommandMenu` (`features/shell/command-menu.tsx`, cmdk
through `@repo/ui`'s `CommandDialog`) is mounted in both the app shell and `AdminShell`.
Plain ⌘K on a Mac, Ctrl+K elsewhere, opens it (`opensBar`: not with Shift or Alt held), and so
does the admin header's **Search** button (just the magnifier on a phone). Its window listener
runs in the bubble phase and leaves a key someone already took (`defaultPrevented`), so a rich
text field's ⌘K opens its link box. It also waits a moment before opening, and doesn't if a
later listener takes the key, because the design canvas's find listens on the window as well.
The full-screen editors outside the shell (the page and variant editors, the form editor,
answers and glossary with their translations, design compare) mount the bar and the landing
hook through `<AdminGate search>`, which loads them lazily (`features/admin/search-menu.tsx`). The page editor keeps ⌘K for its quick actions, even while
someone types; **Search the admin** there opens the bar. On a phone the bar fills the screen,
with **Cancel** at the top.

- **Places**, searched in the browser: `features/admin-search/registry.ts` lists every admin
  screen without a parameter (`screens`, by address), the tabs and views kept in an address
  (`tabs`), every setting with the key its field carries (`settings`), each email
  (`emails`, from `emailKindLabels`) and the actions (`actions`), each with a label, its trail
  ("Site settings › Cookie banner") and the words people use. `places.ts` turns them into rows
  and loads with the bar for anyone who opens the admin, as its own chunk. `adminIndex(role)`
  keeps the rows whose sidebar section the role opens (`sectionsFor`: every section for an
  admin or a viewer, Pages and Media for a content editor, none for anyone else) and drops
  actions for anyone but an admin (`startsThings`): a viewer changes nothing, and a content
  editor changes the words and pictures of pages that exist. The app's
  own places (Dashboard, Account, Security, the organisation switcher, themes, Sign out, Invite
  someone) are ranked with them; a read-only account gets no Invite someone or Create
  organisation anywhere. With the box empty, Go to lists the sidebar's screens in its order
  inside the admin (`adminIndex(role).sections`) and the app's pages in the app.
- **Matching** (`fuzzy.ts`): every word typed must match a word of the row's label, its other
  words or its trail, whole, at its start, inside it (three letters or more), or with slips (one
  for four to seven letters, two from eight; a swapped pair is one). The label counts most,
  then the other words, then the trail, and a label that is or starts with what was typed comes
  first, so "cookie" puts Cookie banner first. Ties keep the registry's order. While typing,
  the group with the best match leads: Go to (screens, tabs, settings, ten), Actions (five),
  Switch organisation (five), then the records.
- **Landing on a setting.** A setting's address is its page with `?find=<key>` (and its tab,
  as `search`). `useLandOnSetting()` (`land.ts`), mounted in `AdminShell` and the full-screen
  editors, reads `find` whenever the page or the key changes and looks for the element with
  `data-find="<key>"` for up to 5 s. Meanwhile it scrolls the nearest key it falls under into
  view once (`consent.text` under `consent`), and only after the 5 s settles for that one. It
  scrolls the field to the middle (no smooth scroll with reduced motion), focuses its checked
  radio, then its first input, switch or select, then its first button (waiting for a card
  that draws its fields late), and sets `data-found` for 2 s, which glows (`[data-found]` in
  `app/styles.css`). A key pressed or a click anywhere stops it: the page is the person's
  again. Choosing the place already open lands again (`landAgain`), judged by its path and
  `find` alone, so another parameter in the address doesn't stop it. A `new.*` key presses that
  button instead (New page, New product, New post) and takes `find` out of the address with a
  replace, so a reload doesn't press it again. The bar stops its dialog from handing focus back
  when it closes after a pick, so the field keeps it.
- **Records** come from `GET /api/admin/search?q=` (`apps/server/src/modules/admin-search`,
  DTOs in `packages/contracts/src/admin-search.ts`), behind `requireAdmin`, so admins and
  viewers, and content editors through their allow-list (`content-editor.ts`), who get the
  pages kind only (`contentEditorSearchKinds`; media has no record kind, and the Media screen
  is a place). `q` is 2 to 100 characters after trimming. Each kind is asked at once
  (`Promise.allSettled`); one that fails is logged and left out, and only kinds with a match
  come back, in `adminSearchKinds` order, each with up to five hits, `more`, and `seeAll` (its
  list, filtered by `q`: Courses and the Affiliates tab filter by it in the browser, and
  community posts, which no admin screen lists, go to the community's own search at its
  address). Community hits open the post on the site, as there's no admin view of one post.
  People (`admin.users`), products
  (`store.listProducts`), orders (`orders.list`, `sampleOnly` for a viewer, `orderRowShown`) and
  community posts (`community.search` in the request's scope, through `communityView`) use their
  module's own query and its privacy; pages, newsletter posts, courses, forms, experiments and
  affiliates are a light `ILIKE` on title, name, slug, code or email, as their lists' own
  queries are heavy or write (the affiliates list approves what's due). Pages leave out
  overlays and put the closest title first. A viewer's search on people, affiliates and orders
  matches the sample rows only (`privacy.limitsSearch`, `sampleRow`) and their names and emails
  come back masked. `%` and `_` match themselves. It adds no migration: like the lists, it's
  `ILIKE` without a trigram index, which a much larger site would want.
- **In the browser** (`records.tsx`, its own chunk, loaded when someone who opens the admin
  first types): asked 150 ms after typing pauses, with the query's `signal`, so the next key
  cancels a question on its way. The earlier answer stays while the next loads, dimmed, and
  none of it can be chosen until the answer for what's typed comes. Each hit links to its own
  admin page; **See all in …** shows when there are more than five.
- **Recent places** (`recent.ts`): the last eight picked, newest first, kept in this browser
  with Zustand (`admin-search-recent`) for the account that picked them (another sign-in starts
  afresh), shown first while the box is empty. People, affiliates, orders and community posts
  are never kept. A place is shown as the registry names it now, and left out once the role
  can't open it.
- **Keys**: ↑ ↓ move, Enter opens, ⌘Enter or Ctrl+Enter (and ⌘-click) opens in a new tab,
  Escape closes.

## Where it lives

- `apps/server/src/middleware/admin.ts`: `requireAdmin`, the one role check.
- `apps/server/src/lib/demo-privacy.ts`: what a viewer sees of people (`privacyOf`,
  `maskedJson`, `sampleRow`); each module's own walk is in its `privacy.ts` (affiliates, forms,
  store, community, agent tools).
- `apps/server/src/middleware/read-only.ts`: `readOnlyAccounts` (writes, exports of people and
  form files refused for viewers; `csvExports` in `packages/contracts/src/admin.ts` says which
  exports carry people), `readOnlySessions` (a viewer's own session only) and
  `readOnlyAuthReads` (Better Auth's organisation and admin reads masked).
- `apps/web/src/features/admin/export-link.tsx`: `ExportLink`, every CSV export's button, off
  for a read-only account when the export carries people, and `useReadOnly`.
- `apps/server/src/modules/site-export/`: export what you own (PRD 134): `service.ts` builds the
  four CSVs, `routes.ts` serves them; `packages/contracts/src/site-export.ts` for the paths.
- `apps/server/src/modules/data-export/collect-site.ts`: the zip of everything (PRD 134, part
  B): `collectSite`, `siteTables` (each table and what's left out) and the courses' lesson
  files; `zip.ts`'s `zipWriter` writes it a piece at a time. The routes are in the data export
  module's `routes.ts`; the screen is `apps/web/src/features/admin/site-export.tsx`.
- `apps/server/src/middleware/admin-security.ts`: `requirePasskeyStepUp`, `needsStepUp`,
  `impersonationGuard`.
- `apps/server/src/modules/auth/admin-access.ts`: what the admin plugin lets each role do.
- `apps/server/src/modules/audit/`: `actions.ts` (rules, `notChanges`, `summarizeBody`),
  `middleware.ts` (`auditChanges`), `service.ts` (`createAudit`: record and list), `routes.ts`
  (`GET /api/admin/audit`), `agent-tools.ts`.
- `packages/contracts/src/audit.ts`: `auditActions` and the audit DTOs.
- `packages/db/src/schema/audit.ts` and `packages/db/drizzle/0014_admin-security.sql`: the
  `audit_log` table, the append-only trigger, and the ban, impersonation and step-up columns.
- `apps/web/src/lib/step-up.ts` and `apps/web/src/features/auth/step-up-dialog.tsx`: the
  step-up in the browser.
- `apps/web/src/features/admin/impersonation-banner.tsx`: the banner while acting as someone.
- `apps/server/src/modules/admin/routes.ts`: admin routes, OpenAPI definitions, guarded paths.
- `apps/server/src/modules/admin/service.ts`: `createAdmin(db)`: overview, lists, user detail, `setRole`.
- `apps/server/src/modules/setup/`: the setup checklist (`service.ts`, `routes.ts`), with its DTOs
  in `packages/contracts/src/setup.ts`.
- `apps/server/src/modules/alerts/`: admin alerts (`service.ts`, `producers.ts`, `routes.ts`), with
  DTOs and the event list in `packages/contracts/src/alerts.ts`, and the `alert_settings` and
  `alert_deliveries` tables in `packages/db/src/schema/alerts.ts` (migration `0025_admin-alerts.sql`).
- `apps/server/src/routes/index.ts`: mounts every module under `/api`.
- `packages/contracts/src/admin.ts`: `userRoles`, `adminListQuerySchema` and every admin DTO.
- `packages/db/src/schema/auth.ts`: the `user` table with `role`.
- `packages/db/drizzle/0003_admin-role.sql`: the migration that adds `role`.
- `apps/web/src/app/router.tsx`: `adminRoute` and its children, lazy imports, `validateSearch`.
- `apps/web/src/features/admin/nav.ts`: `adminGroups`, `adminFoot`, `adminSections`, `currentSection`, `siteSettingsPages`.
- `apps/web/src/features/admin/shell.tsx`: `AdminShell` (sidebar, mode menu). The router loads it
  lazily with the admin's routes, so the site's pages never download it.
- `apps/web/src/features/admin/gate.tsx`: `AdminGate`, `AdminRefusal`. Kept apart from the shell
  because the router imports it for every admin route; `<AdminGate search>` loads
  `search-menu.tsx` (the bar and the landing hook) lazily.
- The command bar (PRD 139): `apps/web/src/features/shell/command-menu.tsx` (the bar),
  `apps/web/src/features/admin-search/` (`registry.ts` what's findable, `places.ts` rows and
  roles, `fuzzy.ts` matching, `land.ts` landing on a setting, `recent.ts` recent places,
  `records.tsx` the records), `apps/server/src/modules/admin-search/` (`service.ts`,
  `routes.ts`) and `packages/contracts/src/admin-search.ts`; `find` on `Field` and
  `SettingsCard` in `packages/ui`.
- `apps/web/src/features/admin/list.tsx`: toolbar, pager, rows, inspector.
- `apps/web/src/features/admin/search.ts`: URL search schemas.
- `apps/web/src/features/admin/queries.ts`: TanStack Query options; `adminKey` lives in `key.ts`
  (re-exported here) so the site's reviews and comments can use it without the admin's queries.
- `apps/web/src/features/tour/`: the demo tour (`steps.ts` pure step and URL logic, `host.tsx`,
  `tour.tsx`); `packages/ui/src/components/coachmark.tsx` for the card.
- `apps/server/src/modules/demo/sample-data.ts` and `apps/server/scripts/demo-sample-data.ts`:
  the tour's sample data and its daily refresh; `packages/contracts/src/sample-data.ts` for its
  ids and labels; `apps/server/src/modules/mcp-analytics/samples.ts` for the sample agent calls.
- `apps/web/src/features/admin/overview.tsx`, `users.tsx`, `organisations.tsx`, `subscriptions.tsx`, `pages.tsx`, `experiments.tsx`, `experiment.tsx`, `affiliates.tsx`, `audit.tsx`, `setup.tsx`, `alerts.tsx`: the screens.
- `apps/web/src/features/store/admin/`: Admin → Store (PRD 93): `products.tsx`, `product.tsx`,
  `categories.tsx`, `settings.tsx` and their parts; `apps/server/src/modules/store/routes.ts`
  for its routes.
- `apps/web/src/components/rich-text/`: the formatted text editor (PRD 97): `index.tsx` (types,
  the lazy `RichTextEditor`), `editor.tsx`, `dialect.ts` (schema, Markdown
  writer, `openMarkdown`), `toolbar.tsx`, `commands.ts`, `slash.tsx`, `link.tsx`, `image.tsx`,
  `paste.ts`, `rich-text.css`; `apps/web/src/features/markdown/` for `MarkdownEditor` and the
  link sources; `packages/contracts/src/markdown.ts` for the dialect and the link rules.
- `packages/ui`: the primitives and Framer chrome (`TopBar`, `SidePanel`, `PanelSection`, `PanelRow`, `Table`).

## Change it

### Add an admin page

1. Add the response DTO to `packages/contracts/src/admin.ts` (it is exported through
   `packages/contracts/src/index.ts`). For a list, spread the `paged` fields and take
   `adminListQuerySchema` as the query.
2. Add the query to `createAdmin` in `apps/server/src/modules/admin/service.ts`. Use
   `contains()` for search and `offset()` for paging.
3. In `apps/server/src/modules/admin/routes.ts`, add `app.use("/admin/<name>", requireAdmin(auth))`
   (and `"/admin/<name>/*"` for nested paths) next to the others. Then add an
   `.openapi(createRoute({ ..., security: signedIn, responses: { 200: ..., ...adminErrors } }), handler)`.
   A path without its own `app.use` line is not protected.
4. Add query options to `apps/web/src/features/admin/queries.ts`, with a key starting with
   `adminKey` and the response parsed by your schema through `api()`.
5. Create `apps/web/src/features/admin/<name>.tsx` with a default export. Build lists from
   `ListToolbar`, `Pager`, `SelectableRow` and `Inspector`, and read the URL with
   `useSearch({ from: "/admin/<name>" })`.
6. In `apps/web/src/app/router.tsx`, add a `lazy(() => import("../features/admin/<name>"))`,
   a `createRoute({ getParentRoute: () => adminRoute, path: "<name>", component, validateSearch: (search) => adminListSearch.parse(search) })`,
   and add it to `adminRoute.addChildren([...])`.
7. Add an entry to the right group in `adminGroups` in `apps/web/src/features/admin/nav.ts`. Set
   `count` to a key of `AdminOverview`, or `null`. The ⌥ shortcuts follow the flattened order,
   so a section added before Glossary moves the later ones off ⌥1 to ⌥9; update the groups in
   `apps/web/tests/e2e/admin.spec.ts` when you add a group.
8. If the page adds writes, give each an audit rule (below).
9. Add 401 and 403 checks for the new route to `apps/server/tests/integration/admin.test.ts`,
   and an e2e test with the API stubbed in `apps/web/tests/e2e/admin.spec.ts`. Admins in
   integration tests need `passkey_verified_at` set on their session before they write.
10. Make it findable with ⌘K (below): `apps/web/tests/admin-search.test.tsx` fails until it is.

### Make a screen or setting findable with ⌘K

1. A screen: add its address to `screens` in `apps/web/src/features/admin-search/registry.ts`
   with its label and the words people would type for it (old names, other products' names,
   what it's for). A tab or view kept in the address goes in `tabs`. An address with a
   parameter goes in `recordRoutes` with where it's reached from; if people look for its
   records by name, add a kind to the records search (step 4).
2. A setting: give its field a key, `<Field find="store.taxMode">`, `<SettingsCard find="…">`, or
   `data-find="…"` on any element, and add it to `settings` with the same `key`, its `page` (and
   `search` for its tab), a `trail` from the page down (the card it's in) and its words. Name
   keys `<area>.<field>`: a key that isn't on the page lands on the one it falls under.
3. A new settings schema in `packages/contracts` (`<name>SettingsSchema`, or its `…Input…`
   schema where it has one): add its key to `settingsHomes` with `fields`, each field name with
   the setting key (or keys) that edits it, and `reported` for a field the server only reports
   (with why); or `elsewhere` saying where it's set. A field added to the schema later fails
   the test until it has a key or a reason.
4. A new kind of record: add it to `adminSearchKinds` and `adminSearchKindInfo` in
   `packages/contracts/src/admin-search.ts`, a source in `createAdminSearch`
   (`modules/admin-search/service.ts`) that uses the module's own query and privacy where it has
   one (a viewer finds sample people only), an icon in `kindIcons` (`records.tsx`), and a case in
   `apps/server/tests/integration/admin-search.test.ts`. A kind that names people goes in
   `adminSearchPeopleKinds`.
5. An action: add it to `actions` with an address that does it, either its own screen
   (`/admin/forms/new`) or the page with `?find=new.<thing>` on its button. Never a delete.
6. Run `pnpm --filter @repo/web exec vitest run tests/admin-search.test.tsx`: it names any admin
   route (read from the router's built route tree), settings schema, schema field or `find` key
   without an entry, and any registered key no field carries.

### Give a field the formatted text editor

1. Render `MarkdownEditor` from `features/markdown/markdown-editor.tsx` with `value`,
   `onChange`, `limit` (the server's limit for the field), a `kind` (the name its Markdown mode
   is remembered under, such as `"product-description"`), a `label` or an `id` a label points
   at, `self` (the address of what's being edited, so the link box never offers it), and
   `outline="article"` only if the field takes `####`.
2. Keep the field's save path as it is. `onChange` gets Markdown, after edits only.
3. To search more places from the link box, add a `LinkSource` to `defaultLinkSources` in
   `features/markdown/links.ts`; every field then searches it, as the glossary's terms are.
4. Add its Markdown to the round-trip corpus in `apps/web/tests/rich-text-dialect.test.ts` if it
   ships content with the template.

### Record a new admin change

1. Add the action and its label to `auditActions` in `packages/contracts/src/audit.ts`, and a
   target type to `auditTargetTypes` if it's a new kind of record.
2. Add a rule to the matching domain file under `apps/server/src/modules/audit/actions-*.ts`
   (re-exported through `auditRules` in `actions.ts`) with the method, the OpenAPI-style path and
   where the target id comes from.
3. For details beyond the summarized body, add a case in `auditChanges`
   (`modules/audit/middleware.ts`), and a label lookup in `modules/audit/service.ts` if the
   target needs one.
4. A write outside `/api/admin/*` that should need the step-up goes in `needsStepUp`
   (`middleware/admin-security.ts`).
5. Run `tests/unit/audit.test.ts`: it fails while any admin write in the OpenAPI document has no
   rule or no step-up, or a rule names a route that doesn't exist.

### Add a column to a list

1. Add the field to the row schema in `packages/contracts/src/admin.ts`, for example
   `adminOrganisationSchema`.
2. Select it in the matching method in `apps/server/src/modules/admin/service.ts`. Correlated
   subqueries must use qualified names, like `"member"."organization_id" = "organization"."id"`.
3. Add a `<TableHead>` and `<TableCell>` in the page, for example
   `apps/web/src/features/admin/organisations.tsx`, and raise `EmptyRow columns`. Add
   `className="max-md:hidden"` if phones don't need it.
4. Add the field to the stubbed responses in `apps/web/tests/e2e/admin.spec.ts`. The web app
   parses every response with the schema, so a stub missing a required field fails.

### Add a filter to a list

1. Extend the query schema in `packages/contracts/src/admin.ts`, either `adminListQuerySchema`
   for every list or a new schema built with `.extend()` for one route.
2. Apply it to the `where` in `apps/server/src/modules/admin/service.ts`, and use the new
   schema in the route's `request.query`.
3. Add the parameter to the URL schema in `apps/web/src/features/admin/search.ts`, with
   `.optional().catch(undefined)`, the way `experimentListSearch` adds `status`.
4. Pass it through `listPath` and into the query key in `apps/web/src/features/admin/queries.ts`.
5. Set it from the page with `navigate({ search: (prev) => ({ ...prev, <param>, page: undefined }) })`.

## Rules

- Authorize every admin route on the server with `requireAdmin`. The web gate is never the
  protection.
- Never take `role` from a request. It is granted in the database or by another admin through
  `PATCH /api/admin/users/{userId}`.
- An admin can't change their own role.
- Every admin write needs the passkey step-up and an audit rule. Don't add paths to
  `notAdminChanges` or `notChanges` for writes that change something.
- The audit log is append-only. Never update or delete its rows from the app.
- An impersonation never changes how the person signs in, deletes their account or
  organisations, or touches billing. Admins can't be impersonated.
- Subscriptions are read only. Stripe's webhook is the only writer of subscription state.
- A new admin read, search, export or agent tool that holds people goes through `privacyOf`
  (or `privacyFor` in a tool) on the server, and reading never changes anything for a viewer.
  A new export's button is an `ExportLink`.
  Add a real-looking row for it to the seed in `tests/integration/demo-privacy.test.ts`, through
  the route that writes it where there is one; the sweep there calls every admin GET route,
  Better Auth's GETs and every tool as a viewer. A filter on a personal field matches only
  sample rows for a viewer, like a search.
- Better Auth owns authentication. Don't read cookies or sessions by hand.
- Keep routes in `apps/server/src/modules`, DTOs in `packages/contracts`, schema and migrations
  in `packages/db`.
- A formatted text field never rewrites what it can't show exactly: it opens as Markdown and
  says why. Opening one never calls `onChange`. The generic editor in `components/rich-text`
  has no feature imports; screens pass the media library and link search in.
- Navigable state (search, page, selection, tabs) goes in the URL through `validateSearch`.
  Remote data goes through TanStack Query. Zustand holds UI preferences only.
- The command bar never deletes anything: its actions start something, and only an admin sees
  them. Its records come only from `GET /api/admin/search`, which asks each module
  with that module's own access rules; recent places never keep a record that names someone.

## Check it

```sh
pnpm verify
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server test
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/admin.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/admin.spec.ts
```

- `apps/server/tests/integration/admin.test.ts` needs `TEST_DATABASE_URL` and is skipped
  without it. It covers 401 and 403 on admin routes, overview, search and paging limits, role
  changes (your own refused), organisation plan and members, and the page lifecycle.
- `apps/server/tests/integration/admin-security.test.ts` signs in with a software passkey
  (`tests/fixtures/passkey.ts`) and covers the step-up codes, the first-passkey bootstrap,
  impersonation (start, blocked writes, audited writes, stop, admins refused), bans, session
  revokes, the audit routes and masking, the append-only trigger and `ADMIN_PASSKEY_STEP_UP=off`.
- `apps/server/tests/unit/audit.test.ts` needs no database: every admin write in the OpenAPI
  document has an audit rule and needs the step-up, and rule matching, the step-up window and
  `summarizeBody` behave.
- Runtime feature flags (PRD 166): `packages/contracts/src/flags.ts` (`evaluateFlag`,
  `evaluateFlags`, `flagRolloutBucket`), `packages/db/src/schema/flags.ts` (`feature_flags`),
  `apps/server/src/modules/flags/` (`GET /api/flags`, `GET|POST /api/admin/flags`,
  `PATCH|DELETE /api/admin/flags/{key}`, 15-second in-memory TTL cache invalidated immediately on
  writes, audited as `flag.created`, `flag.updated` and `flag.deleted`),
  `requireFlag(key)` / `isFlagEnabled(c, key)` in `apps/server/src/modules/hooks/app-routes.ts`,
  `apps/web/src/features/flags/queries.ts` (`useFlag()`, `useFlags()`) and
  `apps/web/src/features/flags/admin/page.tsx` (Admin → Flags, read-only for viewers). Tested in
  `apps/server/tests/unit/flags.test.ts`, `apps/server/tests/integration/flags.test.ts`, and
  `apps/web/tests/e2e/flags.spec.ts`.
- `apps/server/tests/integration/demo-privacy.test.ts` seeds one real-looking person into every
  table that holds people. Much of it goes through the real writers: their workspace created
  and renamed through Better Auth, a personal token, an admin's suppression with a note, a ban
  with a reason, a member removed by address, an invitation to the demo address, a reply on a
  sample post, a community upload, and an answer to each of the site template's showcase forms
  (PRD 106) sent through the public route, which an admin reads with only the launch
  checklist's address in it and that address's new subscriber. It then calls every admin GET route (read from
  `app.routes`, so a new one is swept without listing it), the community, the workspace audit
  and SSO, the account's own pages, every Better Auth GET (read from `auth.api`), a dozen
  searches and every agent tool a viewer can list (and one through `/api/mcp`) as a viewer, and
  fails on any of their details in an answer: email, full, first or last name, phone however
  it's written, address, IP, browser, payout details, invite token or their words. It also
  checks the refused exports, files and payout details, that every CSV route is declared in
  `csvExports` (an export of people refused, the glossary's read), that opening a submission leaves it
  "new", webhook deliveries, the viewer's own session list, a sample row read in full, the
  audit filters finding nothing for a real person, the media library leaving the upload out,
  and that an admin still sees the person. A route with a path parameter it doesn't know fails
  it, so give the parameter a value in its `param` map. `tests/unit/demo-privacy.test.ts`
  covers the masks themselves, the details allowlist, `maskedAuthRead`, `readsWhole`,
  `scoredAnswersShown` and `studentLabel`.
  `apps/web/tests/export-link.test.tsx` and the last test in `tests/e2e/audience.spec.ts` check
  the export button is off, with its reason, for the demo on an export of people, and downloads
  on one of counts.
- `apps/server/tests/integration/site-export.test.ts` seeds orders (paid, refunded, in three
  currencies, one never paid), a course with a draft lesson, community posts, a reaction, visits,
  a profile and a ban, with sample rows beside them, and reads each of the four CSVs as an admin:
  the header and every row, the sample rows left out, a name starting `=` prefixed with `'`,
  and the headers. Signed out it's 401; a member, a content editor and the read-only demo get
  403.
- `apps/server/tests/integration/site-export-zip.test.ts` seeds a product, a course with a
  lesson, pages, a newsletter post, a subscriber, an affiliate with a commission and community
  posts, each beside sample rows, and asks for everything: 401 signed out, 403 for a member, a
  content editor and the read-only demo; 409 while another admin's builds; the email through a
  fake transport; the zip's file list, the lesson's words, the joined names, secrets and sample
  rows absent and a formula made text; any admin downloads it and nobody else; the audit entry;
  429 at three; and nothing after 24 hours. `tests/unit/site-zip.test.ts` covers `zipWriter`,
  `apps/web/tests/admin-site-export.test.tsx` the card's states and
  `apps/web/tests/e2e/site-export-zip.spec.ts` the screen.
- `apps/server/tests/integration/demo-sample-data.test.ts` runs the sample-data seed twice
  against the test database: the dry run writes nothing, the second apply inserts nothing, no
  organisation, user, page or real test changes, and the guards refuse the sample rows. It also
  runs the daily refresh: nothing (not even a `job_runs` row) before the seed, a reset of an old
  pending proposal, once a UTC day, and a decided proposal left alone. The first apply adds a
  month of sample agent calls, a second only those made in the seconds between, and `--remove`
  takes them all.
- `apps/server/tests/integration/demo-sample-affiliate.test.ts` applies the demo organisation
  and affiliate account: the dry run writes nothing; the commissions come out pending,
  approved, paid and reversed with the planned payouts; the overview and dashboard read it as a
  working account; its link counts nothing; billing never reaches Stripe for it; a second run
  inserts nothing; and it can be removed and applied again.
- `apps/web/tests/tour.test.ts` covers the tour's steps, targets and URL parsing, and
  `apps/web/tests/e2e/tour.spec.ts` runs the tour from "Open the demo" to the finish on desktop
  and mobile, with Escape, Back, the arrow keys and resuming from the URL.
- `apps/web/tests/e2e/admin.spec.ts` runs against a stubbed API on desktop and mobile. Stub
  `**/api/auth/get-session*` with a user whose `role` is `admin`. Admin pages that list pages
  (Pages, Experiments, the editors and on-page editing) need `/api/admin/pages` stubbed. The
  overview needs `/api/admin/overview`, `/api/admin/experiments/dashboard` and
  `/api/admin/live` (its Right now strip shows an error with a retry without it).
- The suite fails on any console error or page error, so stub every call the page makes.
- The formatted text editor: `apps/web/tests/rich-text-dialect.test.ts` (the dialect, the writer's
  house style and the round trip over every template article and answer and every public doc,
  with the few that open as Markdown listed with their reason), `rich-text-paste.test.ts` (the
  Google Docs, Notion, Word and web-page fixtures in `tests/fixtures/paste/`),
  `apps/server/tests/unit/markdown.test.ts` (`sameMarkdown`, `dialectIssue` and the link rules)
  and `tests/e2e/rich-text.spec.ts` (shortcuts, slash menu, link box, images, pasting, Markdown
  mode, the limit, no change on open, the phone toolbar, and no editor chunk on public pages).
- The command bar: `apps/web/tests/admin-search.test.tsx` (every admin route, settings schema
  and `find` key has an entry and the reverse, the synonyms and slips find the right rows,
  "cookie" puts the cookie banner first, roles, recent places, and landing: scroll, focus, glow,
  waiting, the nearest key, the chosen radio and pressing New page);
  `apps/server/tests/integration/admin-search.test.ts` (401, 403 for a member, 400 for one
  letter, each kind, five and `more`, overlays left out, `%` and `_`, and the viewer's limits:
  sample people, orders and community posts only, no affiliates, nothing of a real person in
  the answer); `apps/web/tests/e2e/admin-search.spec.ts` ("cookie" lands on the banner,
  glowing and focused, then shows under Recent; an email finds the person, asked once typing
  pauses; the phone layout at 390 with no sideways scroll).
- `WEB_PORT=<port>` runs the e2e suite against a dev server on another port.
- By hand: sign in as an admin, open `/admin`, search users, select one and check the URL holds
  `selected=<id>`. Change their role: the passkey prompt appears, and after it the change shows
  in Admin → Audit. Impersonate a user, check the banner, stop, and check both entries.
