# PRD 94 — Members-only content: lock anything, and design the paywall like an overlay

## Goal

The user asked on 2026-12-01 for "a paywall for content, and we should be able to design the
paywall so it's just like an overlay", lockable from the page editor or in code, so that "if
you're not subscribed to a certain subscription, then it shows the locked thing instead".

A buyer of the starter should be able to put any part of their site behind a plan: a whole page,
a folder of pages, one section of a page, or a component in code. Visitors who don't have access
see a paywall the buyer designed in the same editor as their overlays, and can sign up and pay
without leaving the page. When they come back from checkout, the page opens up. Framer can only
password-protect a page. Ghost, Substack and Memberful lock posts but give you a fixed paywall
design and no tests. We lock anything, design the paywall freely, and A/B test it, with the
billing, analytics and agents already wired in.

The idea is one system with two halves:

- **The paywall** is what a visitor without access sees. It's designed once, like an overlay.
- **The lock** says who gets in. It goes on a page, a folder, a section or a component, and
  points at a paywall.

## Locked decisions

### Who gets in (the access rule)

- A lock has one rule, from `packages/contracts/src/paywalls.ts`:
  - **Signed in**: any account, free included ("Free with an account").
  - **Any paid plan**.
  - **These plans**: one or more of `planIds` (`pro`, `team`).
  - **This feature**: a `featureIds` entitlement, so a plan that gains the feature later opens it
    too.
- A visitor passes when any organisation they belong to has a subscription in billing's
  `entitledStatuses` (active, trialing or past due, as for entitlements; changed in part A from
  "active or trialing", so a failing card doesn't lock a member out before billing does) that
  meets the rule. Subscription state is read, never written: Stripe's webhook stays its only
  writer.
- Admins (`role` admin) always pass on the live site, and the editor can preview the locked
  state (below). A `viewer` (a read-only or demo login) gets what a visitor with its plans gets
  there, like any account (changed in the part A review). It can still read every draft in the
  admin, locked parts included, so a viewer login isn't for anyone who shouldn't read members'
  content.

### The paywall (designed like an overlay)

- A paywall is a new overlay kind, **Paywall**, made and edited in Admin → Overlays with the
  same editor, Style, Form block, translations and results. It has no triggers, frequency or
  audience rules, because locks decide when it shows. It shows in one of two ways, chosen on its
  Overlay tab:
  - **In place**: it takes the locked content's place in the page flow, with an optional fade
    over the last visible block above it ("keep reading" style).
  - **Over the page**: a modal that can't be dismissed. The page behind is faded, and the locked
    parts aren't there to see.
- Starters in the gallery, rendered with the site's own look:
  - Subscribe to keep reading;
  - Members only;
  - Upgrade to Pro;
  - Free with an account (sign up to read).
- Blocks only a paywall offers:
  - **Plans**: the plans that pass the lock, with names, prices and a button each, read from
    billing's plans. (The monthly/yearly switch was cut in part A: billing sells one price per
    plan.)
  - **Sign in**: a "Already a member? Sign in" link that returns to the page.
  - **Why it's locked**: says which plan opens it, in words.
- Text can use `{page title}` and `{plan}`.
- One paywall can be the site's default, which every lock without its own choice uses.

### Where locks go

- **A page**: Page settings → Access sets Everyone (the default) or a rule, which paywall, and
  how much shows before it: nothing, the first section, or the first N top-level sections (up
  to 20; "blocks" became sections in part A, so a cut never splits a section). It applies at
  once, with no publish: access isn't part of the draft.
- **A folder**: the same setting on a folder (as passwords already work, PRD 80) locks every page
  under it unless a page sets its own.
- **A section of a page**: a **Locked** block in the editor. It's a container whose children only
  visitors who pass see. Everyone else sees the paywall in its place, or nothing if it's set to
  hide.
- **In code**: a `<Locked rule={…} paywall="…">` component for coded pages, with the decision
  made in the route's server loader (`loadLock`, which asks `POST /api/site/lock-check`),
  documented in `/docs`. The children's markup is only rendered for visitors who pass; their
  code still ships in the page's bundle, so secrets belong in data a loader fetches.
- The editor gets a **Viewing as** switch (Everyone, Signed in, each plan, or "Has access"), so
  the admin sees and designs both states. Locked blocks are badged on the canvas and in Layers.

### Never leak

- Locked content never leaves the server for a visitor who doesn't pass. SSR and the page API
  replace locked nodes with the paywall node before the tree is serialised. CSS hiding is never
  used.
- Locked pages and pages with Locked blocks answer `Cache-Control: private, no-store` to signed-in
  visitors. The public cached version is the locked one; its page API answer is
  `public, max-age=0, must-revalidate`, so a browser doesn't keep the locked copy past a sign-in.
- **Search engines**: the page stays in the sitemap and carries Google's paywalled-content markup
  (`isAccessibleForFree: false` with `hasPart` pointing at the locked parts), so it isn't
  cloaking. Site search, `llms.txt`, share cards and translations' copies get only the visible
  part.
- Experiments, overlays, comments and previews keep working on locked pages. A preview link shows
  the locked state unless the admin picks a Viewing as.

### Paying from the paywall

- A plan's button starts billing's existing checkout, with the page as the return address and the
  paywall and page as metadata. A visitor who isn't signed in goes through sign-up first and comes
  back to the same checkout, then to the page.
- Back on the page, it waits briefly for the webhook-written subscription, then unlocks in place
  with "You're in" and keeps the scroll position. If the webhook is slow, it says so and offers a
  refresh. It never unlocks from the client alone.

### Results, tests and agents

- Events: `paywall_shown` (paywall, page, lock), `paywall_clicked` (plan or sign-in) and
  `paywall_converted` (a subscription that started from a paywall, attributed on the server from
  checkout metadata).
- The paywall's results page shows shows, clicks, subscriptions, conversion rate and new MRR, by
  day, page, plan, device and source, matching Admin → Analytics.
- Paywall designs can be A/B tested with the existing experiments ("Started a subscription" as the
  goal).
- Agent tools: `list_paywalls` and `list_locked_pages` (read), and `set_page_access` (write, off
  until an admin turns it on). Every access change is audited (`page.access_changed`, and the
  default paywall as `paywall.default_changed`), with the setting before and after.

## Acceptance criteria

- WHEN a visitor without a Pro plan opens a page locked to Pro THEN they SHALL see the page's
  visible part and the chosen paywall, AND the locked content SHALL be absent from the HTML, the
  page API's JSON, site search and `llms.txt`.
- WHEN a Pro member opens the same page THEN they SHALL see all of it, with `Cache-Control:
  private, no-store`.
- WHEN an admin wraps blocks in a Locked block set to "Signed in" THEN signed-out visitors SHALL
  see the paywall in its place and signed-in visitors SHALL see the blocks.
- WHEN an admin switches Viewing as between Everyone and Pro in the editor THEN the canvas SHALL
  show the paywall and the unlocked content respectively, without saving anything.
- WHEN a signed-out visitor picks a plan on a paywall THEN they SHALL go through sign-up and
  checkout and land back on the page, which SHALL unlock once the webhook has written the
  subscription.
- WHEN a folder is locked to "Any paid plan" THEN every page under it without its own setting
  SHALL be locked, AND a page set to Everyone SHALL stay open.
- WHEN Google fetches a locked page THEN it SHALL find `isAccessibleForFree: false` markup.
- WHEN an admin opens a paywall's results THEN shows, clicks and subscriptions SHALL match Admin →
  Analytics' counts.
- WHEN a coded page uses `<Locked rule={{ plans: ["team"] }}>` THEN its children SHALL only render,
  on the server, for Team members.

## Parts

- **Part A: locks and the paywall.** The access rule, the Paywall overlay kind with its starters
  and blocks, page and folder Access, the Locked block, Viewing as, server stripping and caching,
  the SEO markup, checkout from the paywall and unlock on return, events, the results page, the
  `<Locked>` component, docs, agent tools and audit.
- **Part B: metering and lead-ins.** "N locked pages free a month" (counted on the server, per
  account or per anonymous visitor cookie), "Free with your email" (the email joins the audience,
  then the page opens), early access ("members first, everyone after a date"), locks on answers,
  docs and changelog entries, and an Admin → Paywalls overview of what's locked and what it earns.
- **Part C: sell it once.** With PRD 93's checkout live: "Bought this product" as a rule (a digital
  product opens a course or guide), and "Unlock this page" as a one-off purchase.

Part A depends only on what's live (billing, overlays from PRD 88, page passwords' folder rules
from PRD 80). Part C waits for PRD 93 part B.

## Tasks (part A)

1. Contracts: `paywalls.ts` with the rule schema, `passes(rule, entitlements[])`, the Paywall
   kind's settings, and the events.
2. Server: access on pages and folders (migration), stripping locked nodes in the page and SSR
   paths, `private, no-store`, the sitemap and search filters, the JSON-LD, checkout metadata
   and attribution, results, agent tools, audit.
3. Editor: the Paywall kind and starters in Overlays, the Plans, Sign in and Why blocks, the
   Locked block, page and folder Access, the Viewing as switch, and badges.
4. Site: rendering in place and over the page, the fade, sign-up and checkout round trip, the
   unlock on return, events.
5. Code: `<Locked>` and its loader helper, and a docs page.
6. Tests: integration (stripping, caching, folders, attribution, audit), unit (rules), e2e
   (Viewing as, the checkout round trip with fixtures, the Locked block, the no-leak check on the
   HTML), and hydration.

## Implementation Notes

**In production (part A, 2026-12-01)**: merged as 082c39d (#114); server and web deployed at 14:43Z, and migration `0068_page-access` added `pages.access`, `page_folder_access` and `site_settings.default_paywall` (no locks set yet). Checked as the demo viewer:
- `GET /api/admin/paywalls/locked` and `GET /api/site/paywall-payer` answer 200 with `private, no-store`.
- Admin → Overlays → New offers the Paywall kind and its four starters.
- An unlocked public page (`/pricing`) keeps `public, max-age=0, must-revalidate` and carries no paywalled JSON-LD.
- Gallery previews showed the raw `{page title}` and `{plan}` tokens; PRD 95 part A fills them with sample values.

### Part A (2026-12-01)

Built to every acceptance criterion. Where things live:

- **Contracts**: `packages/contracts/src/paywalls.ts` holds the rule (`accessRuleSchema`, kinds
  and labels), `passes`, `plansFor`, `effectiveAccess` and `foldersOver` (a page's own access,
  else the deepest folder that sets one; `{ rule: null }` is Everyone and stays open in a locked
  folder), `lockContent` (seals Locked nodes, or keeps a locked page's first `visible` ROOT
  sections and appends the sealed `locked-page` node), the copy (`ruleSentence`,
  `whyLockedText`), the checkout input and metadata keys, results and the agent tool shapes.
  The Paywall kind, its `paywall` settings (`display`, `fade`) and four starters are in
  `overlays.ts` and `overlay-starters.ts`; the events in `analytics.ts`; `page.access_changed` in
  `audit.ts`; the JSON-LD in `seo.ts`.
- **Database**: migration `0067_page-access.sql` (to be regenerated as 0068 after PRD 93 part
  A's 0067): `pages.access`, table `page_folder_access`, and `site_settings.default_paywall`.
- **Server**: `apps/server/src/modules/paywalls/` (`access.ts` viewers and `plansOf`, `site.ts`
  sealing and the paywalls a page carries, `service.ts`, `results.ts`, `attribution.ts`,
  `routes.ts`); hooks in pages (the page answer, preview, published list for search, sitemap and
  llms), personalisation and experiments (variants sealed too), the SSR catch-all (`personal`
  renders), billing (`startCheckout`'s `from`) and the webhook (`paywall_converted`); agent
  tools in `modules/agent-tools/paywall-tools.ts`.
- **Web**: `features/paywalls/` (Access dialog and panel, results, queries),
  `features/site/paywall/` (the sealed view in place and over the page, the Plans, Sign in and
  Why blocks, `PaywallReturn`, `<Locked>` for code), `features/editor/locked-block.tsx`,
  `paywall-panel.tsx` and `viewing-as.tsx`, with one-line hooks in `editor.tsx`.
- **Docs**: `docs/public/22-members-only-content.md` (filed under Billing), the feature
  catalogue's `paywalls` entry and its clip recipe stub (not recorded), and handbook pages 00, 13,
  20, 22, 23, 25 and 32.

Decisions made while building (the locked decisions above are updated where they changed):

- Access passes on billing's `entitledStatuses` (past due included), not just active or
  trialing. Admin accounts pass everything; viewers don't (see the review fixes below).
- Access is immediate, not drafted, for pages, folders and the default paywall, and every change
  is audited. The default paywall lives in site settings; with none chosen, the first published
  paywall shows, and with none published a plain fallback paywall still offers the plans.
- "How much shows" counts top-level sections, 0 to 20.
- The monthly/yearly switch is cut (one price per plan in billing).
- A preview link shows the locked state unless staff add `?viewing=`; `?view=visitor` shows an
  admin what everyone sees.
- Signed-out locked page answers are `public, max-age=0, must-revalidate`; signed-in ones and the
  signed-in HTML render are `private, no-store`, and the render forwards the cookie only for that
  case and never caches it.
- A paywall's kind can't be switched from the kind tiles, and its Overlay tab shows only how it
  shows (in place or over the page, the fade) and whether it's the default; it has no triggers,
  frequency or audience. Its card has no address, Pause, Copy link, Change link name or CSV
  export; Test it uses the subscribe goal.
- `paywall_shown` and `paywall_clicked` are goals too, filtered by page.
- Viewing as shows only on pages that have a lock; the editor's page-lock preview hides the
  locked sections with an injected style rather than editing the tree.
- Locked pages stay in the sitemap and `llms.txt` (title and description); search and
  `llms-full.txt` get the open part only.
- `GET /api/site/page-access` reports `open` when nothing at the address (the page in its
  language, its header and footer) is still locked for the visitor, with `closed` naming the
  locks that are, sealed or hidden. The browser opens when a lock it holds is no longer closed,
  so a page whose paid block opened while a Team-only block stays hidden still opens.
- After sign-up, onboarding's last button reads "Back to where you were" when it has somewhere to
  return to, and the page resumes the plan's checkout on its own. On the way to a paywall's
  checkout, onboarding is only "Name your workspace", for someone with none.
- The reader's place is remembered across sign-up and checkout. When the page opens, they land at
  the start of what was locked (a little of the text above in view) if they'd scrolled into the
  paywall, since the members' part is usually shorter than the paywall was; still locked (a
  cancelled checkout), exactly where they were.
- `PaywallReturn` stays mounted after the page opens, so "You're in" is seen.

Known gaps for later parts: the paywall id a checkout credits isn't checked against the
published paywalls (it only labels a signed-in buyer's own subscription in analytics); an access
change reaches a CDN's copy of the HTML on its next revalidation, as a publish does. A change
clears only this server's own caches (`clearSite` in `app.ts`: the 60-second render cache, the
10-second folder access, the published list and site search); another instance catches up when
those expire.

#### Review fixes (part A, 2026-12-01)

Two reviews (checkout, events and the editor; then leaks, caching and the access rule) found no
leak through the normal flows. What changed, and the choices made:

- **Who's staff** on the live site is `role` admin only. A viewer is sealed like a visitor (an
  integration test checks the API and the HTML); the handbook and the public docs warn that a
  viewer can still read drafts in the admin.
- **Checkout**: the paywall is optional (`null` while only the plain fallback shows, credited as
  `default`). The payer is a workspace the visitor manages without an open subscription, their
  active one first; with none, a 409 coded `NO_WORKSPACE` or `ALREADY_SUBSCRIBED` (with the
  workspace's billing page, from `GET /api/site/paywall-payer`). Signed in, the Plans block says
  "Billed to …" when they have more than one workspace, sends someone with none to name one
  first, and points at billing when theirs already pays. While the session is still loading, a
  plan's button is the sign-up link, which checks the session on click.
- **A trial once**: no trial when the organisation, or any organisation the buyer owns or
  administers, has had a subscription (`hadSubscription`). A deleted workspace's history goes
  with it.
- **The return**: the wait stops when the reader leaves; "Subscription started" and the slow
  note don't mention payment (a trial takes none); a cancelled checkout tidies the address and
  stays put. A new account from social, magic-link or SSO sign-up lands on onboarding with the
  redirect, like email sign-up.
- **Variants and audiences**: their answers carry the paywalls their sealed locks show, merged
  with the page's. The page-access check can't know which variant a visitor saw, so the browser
  asks `lock-check` by rule for the locks `closed` doesn't cover.
- **One dialog per page**: the page's own lock, else the first lock that would show over the
  page (header first). The others show only their place ("Members only." and why), and the
  dialog has "Back to {site}" (none on the home page). A coded `<Locked>` claims the dialog once
  the page has hydrated, so the server's HTML draws its place and the two agree.
- **`paywall_shown`** is sent once per paywall per page view, when it's in view.
- **Personal renders**: 30 a minute for each signed-in visitor (`personalRenders`); past that
  they get the shared locked render, and the browser, seeing `signedIn: false` in what it
  holds, fetches its own once. The render reports `locks` (a site page with a lock, or a coded
  page that asked about a `<Locked>`), so a coded page's HTML is rendered for a signed-in
  visitor too, and every locked answer varies by `Cookie`. The render's fetch passes the
  method, body and content type.
- **Where a Locked block can't go**: an overlay (a paywall included), its translations and a
  form's screens refuse it; one that got in another way is sealed as everyone sees it. Sealing
  keeps only what's reachable from the page's root.
- **Folders**: a folder's own page counts as in it, so the folder's access stays while that page
  does; a duplicate keeps its access, or the folder's it followed when the copy lands outside.
  Setting a nested folder to Everyone works from the folder dialog.
- **Admin**: a paywall's card reads "Paywall · In place/Over the page · default"; a draft
  paywall says what visitors see until it's published; the default paywall's change is audited
  as `paywall.default_changed`; the Plans split drops the Shows and Rate columns (plans are
  chosen after the show); results count trials (no MRR yet) and take expanded discounts off.

### Part B (2026-12-01)

Built on part A and PRD 99's grant rule. Migration `0083_paywall-meter.sql` (self-contained,
so it regenerates with one `drizzle-kit generate` if another lands first) adds
`paywall_readers` (`id`, `user_id` with `cascade`, `subscriber_id` with `set null`, `email_at`,
`email_paywall`, `link_sent_at`, `bound_at`; indexed by user, by subscriber where set, and by
`email_at` where set), `paywall_reads` (primary key `subject, month, target`, indexed by month),
`paywall_source_reads` (primary key `source, day`, a count), `paywall_link_sends` (primary key
`subscriber_id, day`, with `cascade`: links sent to an address a UTC day, and the last one's
time), `answers.access` and `site_settings.paywall_meter` (default `{"reads":3}`). It was
regenerated after the third review, after main's `0082_store-checkout-preview`; a database that
ran an earlier `0072_paywall-meter` or `0082_paywall-meter` (a builder's or a PR preview's)
needs resetting.

- **Free reads** (`apps/server/src/modules/paywalls/readers.ts`, `meter` on a page's, folder's or
  answer's access). Counted on the server per subject: the account (`u:<id>`) when signed in,
  else the account the browser's reader was linked to, else the reader (`r:<id>`, the signed
  httpOnly `site_reader` cookie, a year). Signing in links the reader and moves its reads to the
  account, so clearing the cookie or signing out never resets an account's month. A read is
  `(subject, month, target)`, so a page read again that month costs nothing; `take` holds a
  per-subject advisory lock so two tabs can't share the last read. The month is the site's time
  zone. Bots and crawlers (empty user agent included), admins and free reads at 0 get no meter;
  signed out, one address mints at most 30 readers an hour. An opened page is the member's tree
  with a `metered` note where the paywall goes ("2 of 3 free reads left this month."); past the
  last it's sealed as before, with the count over the paywall, in the API and the HTML alike. The
  HTML route renders a metered page or answer for every non-bot browser with its reader (minted
  in that render, its cookie set on the HTML), `private, no-store`; the shared render sends no
  user agent, so it counts nobody. A browser holding a sealed copy that didn't ask the meter asks
  once more after its first commit.
- **Free with your email** is the rule `{ email: true }`. `POST /api/site/paywall-email` goes
  through `audience.subscribe` (source `paywall`, the page as `firstPage`, the consent line,
  double opt-in, the honeypot and fill time) on the audience's public form limit. It opens the
  lock for the browser session (`site_reader_email`, signed, no Max-Age, 12 hours at most) and
  records the subscriber and time on the reader; the lock opens for good once that subscriber
  confirms after the address was given (signed out), or, as courses decide, when the account's
  address is verified and a confirmed subscriber backs it (signed in). Signed in with an
  unverified address it answers `verify` and sends nothing. A paid member passes without an
  address.
- **Early access** (`opensAt`, an instant with its offset) on pages, folders, answers and Locked
  blocks. `lockLifted` against the server's clock in `effectiveAccess`, `sealTrees` and
  `answerLock`; the published list's `lifts`, the renderer's `until` and site search's
  `SeoEntry.until` end every cached copy at the lift. The integration test flips a page lock, a
  Locked block and an answer five seconds out and checks the headers on both sides
  (`public, max-age=0, must-revalidate` / `private, no-store` before; `public, max-age=60`
  after), the HTML, search and `llms-full.txt`. The editor's picker is in the site's time zone
  and writes the moment with its zone, plus the editor's own time when it differs.
- **Locks on answers**: `answers.access` (`answerAccessSchema`), set at once from the editor's
  Access section or `PUT /api/admin/answers/{answerId}/access` (`requireAdmin`, audited as
  `answer.access_changed`). The question and short answer always show; the body is cut out on
  the server for every language, and from library search, site search and `llms-full.txt`. The
  reply varies by `Cookie` (`private, no-store` for a session, a reader or a meter). JSON-LD adds
  `isAccessibleForFree: false`.
- **Admin → Paywalls** (`/admin/paywalls`, Growth, after Audience): what's locked (pages,
  folders, Locked sections, answers) with lead-ins in words; free reads (`PUT
  /api/admin/paywalls/meter`, audited as `paywall.meter_changed`) with this month's reads and
  readers; and the last 30 UTC days of the paywalls' own events by paywall and page, plus
  addresses given and confirmed. Empty tables say nothing happened yet.
- **Agent tools**: `get_paywall_overview` (read), `set_answer_access` and `set_free_reads` (off
  by default, audited as the screens are); `set_page_access` takes the email rule, `meter` and
  `opensAt`.
- **Housekeeping**: the daily events prune also drops reads from before the month 62 days ago
  and readers over a year old never linked to an account or an address.

Decisions:

- The email grant without a confirmation lasts the browser session (a cookie with no Max-Age),
  capped at 12 hours for browsers that restore sessions.
- `paywall_clicked` gains the target `email`; an answer's paywall reports `lock: page`.
- Paywalled `/api/pages` and answer replies carry the site's `timeZone`, so dates read the same
  on the server's render and in the browser.
- An answer's paywall always shows in place, never over the page: the question and short answer
  stay readable above it.
- Free reads open a page's own (or its folder's) lock only; Locked blocks inside it keep their
  own rules. Course lessons are never metered.
- The reader cookies aren't held back by the cookie banner's Ask first: they carry no personal
  data, serve only these features, and without them a visitor gets no free reads.
- Deleting an account forgets its free reads at once: its readers cascade, and
  `forgetPaywallAccount` deletes its `u:` reads (Better Auth's `user.delete.after` hook).

#### Review fixes (part B, 2026-12-01)

A browser pass and a review of the diff found no leak of a sealed page's text. What changed:

- **Preloads use no read.** Hovering a link to a metered page or answer preloads it through the
  router; that preload asked the meter and used a read. Preloads now ask with `?preload=1`
  (`meterPreloadParam`), which the meter ignores, and the client doesn't keep that uncounted
  copy in its cache. The site header and footer that answers and tools borrow from a page are
  fetched the same way, so opening an answer never uses a read on another page.
- **Giving an address signed in** from a browser with signed-out reads links its reader and moves
  the reads to the account, as signing in does.
- **New readers per address**: IPv6 addresses count by their /64, so one home or phone can't
  step through its addresses to mint readers past the limit.
- **A locked answer's HTML** reports `locks`, so it varies by `Cookie` as a locked page's does.
- **Preview links** showed an email-locked draft to a signed-out holder of the email cookie; they
  show the locked state to them, as to anyone.
- **Admin → Paywalls earnings**: the plain message's shows (no paywall id) and its subscriptions
  (`default`) are one row, and a deleted paywall's row is named so, with no link.
- **The paywall's look**: the "used up" note sits above the paywall's fade, the consent
  checkbox is drawn in the paywall's colour (a dark scheme drew the empty box as ticked), and the
  reset date doesn't wrap apart.

#### Second review (part B, 2026-12-02)

Nineteen findings, none high. What changed:

- **The meter is soft, and capped per source.** A signed-out browser is counted by its cookie,
  so a private window starts again. Each source (HMAC of the IPv4 address or IPv6 /64 and the
  user agent) may take three times the month's free reads a day across its readers
  (`paywall_source_reads`), and the mint limit counts readers per address block and browser
  (`addressBlock`). The handbook says not to put anything behind free reads that must never leak.
- **One budget for the public forms.** The paywall's email form and the audience's forms share
  one limiter per address block (`publicForms()`), so the paywall can't be used to double a
  visitor's sends.
- **Lasting access only from a signed link.** Giving a pending address no longer opens a
  browser for good when someone else confirms it. The confirm link carries `open`, a signed
  reader token, and only that browser is bound (`bound_at`). An address confirmed before, given
  in another signed-out browser, answers `already`, opens the session, and is sent a
  `paywallLink` email that binds that browser. Five binds and five links a day per address,
  five bound browsers (the oldest is closed for a sixth); giving the same address again within
  a day keeps `email_at` and sends nothing.
- **Email locks have their own paywall.** An email lock without its own paywall shows the plain
  email message rather than the site's default (written for members), and Overlays has a "Free
  with your email" starter.
- **Analytics**: `subscribed` is tracked only when the audience took a new address (`joined`),
  not for "already" or a bot check.
- **Admin → Paywalls numbers**: emails in the 30-day window, per paywall (`email_paywall`),
  confirmed only after they were given; locks with free reads counted once each, published and
  not lifted; the Resets hint; two or more paywalls since deleted are one row ("Paywalls since
  deleted"). The tables fit a 390px phone (a Playwright case checks it), and
  the lock dialogs read `GET /api/admin/paywalls/meter` instead of the whole overview.
- **Wording**: "You've used your 3 free reads this month."; the email form says what it did
  ("We've sent a link to open this device for good."); a signed-in unverified address is told
  it'll be asked to confirm it first; the confirm page says whether the browser opened and
  offers "Keep reading".
- **Sealed answers send no sources.**
- **Early access on time everywhere**: the sitemap and llms files are kept no longer than the
  seconds to the next lift, and a tab left open asks again just after a lift within a day.
- **Housekeeping**: deleting an account forgets its reads and readers; idle readers that never
  read and were never linked go after 62 days, sources' day counts after a day; a partial index
  on `subscriber_id`.
- **Fewer queries**: the reader row is read once a request, an answer's lock once, a repeat
  read is one query with no lock, and a new read's count and membership are one query. Pages,
  variants and answers share `meterOpen`, and pages and answers share `LockNotes` and
  `MeterNote`. `holds` verifies the reader cookie's signature before choosing a private reply.
- **Lock checks use the paywall field**: `lock-check` and answers pass the rule to `paywallFor`,
  so an email lock never falls back to a members' paywall.

#### Third review (part B, 2026-12-02)

Fifteen findings: three medium, nine low, three to simplify. Where these differ from the second
review's notes above (the source's key and allowance, five links a day, "this device"), these
hold. What changed:

- **Links to a confirmed address are counted by the address.** `paywall_link_sends` keeps the
  links sent to each subscriber a UTC day (`claimLink`, under an advisory lock): three a day
  and two minutes apart, whichever browsers ask, so a browser switching between addresses can't
  send any of them more. Past that, the answer is the same as when one went, and nothing goes.
- **The network cap counts only new readers, by the network alone.** Readers less than a day
  old share 20 times the month's reads a day per address block (no user agent in the key), and
  readers a day old or more are never counted. The mint limit is 60 new readers an hour per
  block, in each server process. A capped meter carries `capped`, and the lock says
  "Too many free reads from your network today. Leave your email or sign in to keep reading."
  (`meterCappedWords`). The handbook says plainly that the meter is soft.
- **A pruned reader's cookie counts as new.** `renderCookie` mints when the cookie's reader is
  gone, through the mint limit, sets the new cookie on the HTML response the browser gets, and
  replaces the stale one in the cookie it forwards to the render; `current` already treated a
  missing row as no reader.
- **Only the browser a confirmation names opens.** `audience.subscribe` asks for the token with
  `resend`, and a resend names the browser the first confirmation named (`namedFor`), so a
  stranger typing a pending address after the resend window gets nothing it opens. A token also
  needs its reader to still hold the address, and its own address's confirmation.
- **The page promises only what went.** `giveEmail` answers `link` (`sent`, `sent-earlier`,
  `open` or `none`) and the form words its message from it (`paywallOpenedWords`), saying "this
  browser" throughout. The expired-link page names the day's limit.
- **The browser link has its own template.** No fallback to the download template; unset, it
  isn't sent, the server logs it once and Admin → Audience warns (`email.paywallLink`). The
  Email handbook has its copy, with "If this wasn't you, ignore this email".
- **Account deletion forgets reads inside the deletion** (`user.delete.before`), so a failure
  stops it and it can be tried again; readers go by the foreign key.
- **`joined`** comes from `subscribe`: a new signup, not a pending address given again. The
  public subscribe route still answers `{ result }` only.
- **`{plan}` on an email lock** reads "a free subscription", and the Access dialog warns when an
  email lock picks a paywall that names a plan (`namesPlan` on the paywall list).
- **`email_paywall`** is stored only for a published paywall (`publishedPaywall`).
- **Admin → Paywalls' email counts** use a partial index on `email_at`.
- **Simpler**: personal renders without a reader are limited by network (`renderKey` uses
  `addressBlock`); both route factories require the shared forms limiter; `oneDeletedRow` only
  merges and the overview sorts once (`byEarnings`).
- **Tests** for each: the network cap with rotating user agents, a day-old reader, the mint
  limit and a signed cookie for a pruned reader; a pruned reader's cookie through the HTML with
  the meter holding; the link cap with one browser switching addresses; a stranger after the
  resend window; an expired token, a token with another address's confirmation and one for a
  browser given another address; `GET /api/admin/paywalls/meter` for a visitor and a member; the
  deletion hook failing and retried; the earnings order; the capped note, the form's messages
  and the Access dialog's warning in the browser.

Lifecycle moments app code may want to hook (for PRD 105's catalogue, in its snake_case names,
not added here): `paywall.free_read_used`, `paywall.free_reads_used_up`, `paywall.email_given`,
`paywall.email_confirmed`, `paywall.browser_link_sent`, `paywall.browser_opened`,
`paywall.early_access_ended`, `paywall.free_reads_changed` and `answer.access_changed`.

#### In production (2026-12-02)

Merged as 9b37ee67 (#133) and deployed at 10:04Z. Checked read-only:
- Production has 84 migrations, ending at `0083_paywall-meter`.
- `paywall_readers`, `paywall_reads` and `paywall_link_sends` exist, along with `answers.access` and `site_settings.paywall_meter` (`{"reads": 3}`).
- No reader rows yet, because no production page is locked. PRD 106A adds the members-only guide that will use the meter.
- `GET /api/admin/paywalls/meter` answers 401 to a visitor.
- `/`, `/features`, `/answers`, `/guides`, `/pricing`, `/shop`, `/courses`, `/glossary`, `/docs`, the sitemap and `llms.txt` answer 200.
- The server logged no errors in the 15 minutes after the deploy.

Open:
- The browser-link email waits on `LOOPS_PAYWALL_LINK_TEMPLATE_ID`, which the user sets. Until then Admin → Audience warns, and no browser-link email is sent.
- The lifecycle hooks above join PRD 105's catalogue when that lane takes them.

### Part C (2026-12-03)

**In production (part C, 2026-12-03)**: merged as 5045ee49 (#183) after rebasing onto PRD 109B
and PRD 115A, with the migration renumbered to `0103_store-page-unlock`; server and web deployed
at 16:02Z. Production has 104 migrations, `store_products.page_id` and the indexes
`store_order_items_product_idx` and `store_orders_email_idx`. /shop, /products/<slug> and
`GET /api/store/products` (12 sample products, GBP) answer 200. No page products or
product locks set in production yet. Gates: server 1112/1112 on a fresh DB, 164 e2e passed
(store, paywalls, courses, design explore).

Built on PRD 93's checkout and PRD 99's course grants. Migration `0103_store-page-unlock.sql`
adds `store_products.page_id` (unique, `cascade` with the page) and `store_orders_email_idx` on
`lower(email)`.

- **Bought a product** is the rule `{ products: [...] }` (1 to `accessProductLimit`, 20, store
  product ids), on pages, folders, Locked blocks, answers and community spaces' schema. `passes`
  opens it for a signed-in viewer whose `products` include one; `viewers.of` (and courses'
  `viewerOf`) fill `products` from `ownedProducts` (`modules/store/owned.ts`) only when a lock
  names products. Owned means a line of an order of theirs (or a guest order at an address their
  account has verified), `paid` or `partially_refunded`, not cancelled, line not taken back, a
  bundle's items included. Saving a rule naming an unknown product answers 400. The Access
  dialog picks products by search; the newsletter's post settings don't offer it and
  `postAccessSchema` refuses it (an email reader's purchases aren't known).
- **The paywall's offers**: a products lock's paywall shows `ProductOffers` in place of the
  plans, from public `GET /api/store/offers?products=` (`lockOffers`): each product that's
  active, priced, with a variant on sale, and whose course or page is published. Buy adds it to
  the cart and goes to checkout, remembering the page so the paid order's page links "Back to …";
  options to pick open the product's page; an account kind signed out goes through sign-up
  first. No Stripe keys: the checkout preview label, as on product pages.
- **Pay to unlock**: `PUT /api/admin/pages/{pageId}/unlock` (`requireAdmin`, audited as
  `page.access_changed` with `productId` and `price`) makes or updates the page's own product
  (kind `page`) and locks the page to it in one transaction; `GET` answers the dialog with the
  price, whether it's selling and paid orders that bought it. Any other lock turns the product
  back to a draft (`stopSellingPage`); selling again reuses it. Page products are kept out of
  the shop, product pages, the catalogue, feeds, bundles and the store's agent tools; they're
  bought once per account, need an account, are delivered by paying, revocable like a course,
  and Account → Orders links them to the page. Admin → Store's editor shows "Unlocks the page …"
  in place of Kind and can't change the kind, and a page's product can't be deleted (400), since
  its buyers own the page through it. `store_order_items_product_idx` keeps the ownership read
  and the bought count on an index.
- **Tests**: `tests/integration/store-page-unlock.test.ts` (admin only, price above zero, the
  audit, not in the shop, the offers, locked before, 401 signed out, paid opens it for the buyer
  alone with the order fulfilled and linked, 409 bought twice, a full refund locking it again,
  off sale to draft, sold again on the same product, unknown products refused, guest orders by
  verified address) and unit tests for the rule, `isUnlockRule`, the offers' query and a page's
  activation.

Decisions:

- A page is sold as a store product rather than a new table, so cart, checkout, refunds, orders,
  receipts and Admin → Store work unchanged.
- A page product needs an account at checkout, like a course: a guest's purchase could only open
  the page once they signed up with the same verified address, which the rule supports but the
  checkout doesn't invite.
- Clicks on a product offer are `paywall_clicked` with target `plan` and plan `product`.

Open:
- The product editor's description hint doesn't fit a page product.

### Part C follow-ups (2026-12-05)

- Admin → Community's space access already offered "Bought a product" (102C's shared
  `RuleFields`); the server now refuses a space naming a product the store hasn't got (400), as
  page, folder and answer locks do (`assertRuleProducts`).
- A paid store order a paywall's Buy started is that paywall's conversion: Buy remembers the
  paywall, page, device, source and product with the way back, checkout keeps it in the order's
  attribution, and the paid webhook sends `paywall_converted` with plan `product` and `sale`
  (the paywall's products' lines after the order's discount). Results and Admin → Paywalls
  count it as a conversion ("Subscriptions" became "Conversions") and show its takings as Store
  sales, never as new monthly revenue; a course's funnel leaves it out.
- Admin → Store won't delete a product any lock names (409 `PRODUCT_IN_LOCK`, naming up to
  three: pages, folders, answers, spaces, and Locked blocks in pages, translations, rules, test
  variants and components). Archiving is the way to stop selling it.
- Pay to unlock has no free reads: the dialog hides the choice and the server drops `meter`, so
  switching a lock with free reads to it turns them off.
- The Sign in block reads "Already bought it?" on a products lock, unless its words were
  changed.

### Part C follow-ups in production (2026-12-05)

- Merged as 0b06b88c (#233); server and web deployed 03:26Z. No migration (the paywall on a
  store order rides in the order's existing attribution JSON) and no template point; production
  still has 131 migrations.
- Signed out, deleting a product and reading paywall results answer 401. The deployed bundle has
  the products lock's "Already bought it?" footer and the results' Conversions and Store sales
  labels.
- Rebased at merge onto chat spaces (#232) and polls (#230); the only conflict was the community
  service's imports.
