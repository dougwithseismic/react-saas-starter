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
- A visitor passes when any organisation they belong to has an active or trialing subscription
  that meets the rule. Subscription state is read, never written: Stripe's webhook stays its only
  writer.
- Admins and editors always pass, and the editor can preview the locked state (below).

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
  - **Plans**: the plans that pass the lock, with names, prices, a monthly/yearly switch and a
    button each, read from billing's plans.
  - **Sign in**: a "Already a member? Sign in" link that returns to the page.
  - **Why it's locked**: says which plan opens it, in words.
- Text can use `{page title}` and `{plan}`.
- One paywall can be the site's default, which every lock without its own choice uses.

### Where locks go

- **A page**: Page settings → Access sets Everyone (the default) or a rule, which paywall, and
  how much shows before it: nothing, the first section, or the first N blocks.
- **A folder**: the same setting on a folder (as passwords already work, PRD 80) locks every page
  under it unless a page sets its own.
- **A section of a page**: a **Locked** block in the editor. It's a container whose children only
  visitors who pass see. Everyone else sees the paywall in its place, or nothing if it's set to
  hide.
- **In code**: a `<Locked rule={…} paywall="…">` component for coded pages, with the decision
  made in the route's server loader, documented in `/docs`.
- The editor gets a **Viewing as** switch (Everyone, Signed in, each plan, or "Has access"), so
  the admin sees and designs both states. Locked blocks are badged on the canvas and in Layers.

### Never leak

- Locked content never leaves the server for a visitor who doesn't pass. SSR and the page API
  replace locked nodes with the paywall node before the tree is serialised. CSS hiding is never
  used.
- Locked pages and pages with Locked blocks answer `Cache-Control: private, no-store` to signed-in
  visitors. The public cached version is the locked one.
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
  until an admin turns it on). Every access change is audited (`page.access_changed`).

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

(Filled in as each part ships.)
