# PRD 106: The site shows itself off — every feature running live on the marketing site

## Goal

The user, 2026-12-01: "update marketing site to show all features off properly (overlays,
banners, forms, course, everything ecommerce too etc)".

The marketing site at starter.withseismic.com is built with the starter, so it should be the best
demo there is. Today, apart from the cookie banner and search, most features are described,
listed (PRD 91) or about to be filmed (PRD 104), but they aren't running. A visitor reads that
there are overlays, forms, a shop and courses without meeting any of them.

This PRD turns the site into the product working. A visitor meets:
- an announcement bar;
- a content upgrade;
- a "was this helpful?" survey;
- real forms;
- an A/B test on the hero;
- a members-only guide behind a paywall;
- the shop with Fit for Business and the basket;
- the sample course;
- everything else that ships.

Each is set up the way a good customer would set it up, and each quietly says what it's built
with, so seeing it is learning it.

PRD 104 gives every feature a page, a menu entry and a clip. This PRD makes the features real on
the site itself. The two meet in "Try it here".

## Locked decisions

### Dogfood, tastefully

- Every feature a visitor can experience runs on the live site, with real copy and real data. The
  bar is classy, so it's never a carnival:
  - at most one interruption (a modal or slide-in) per visit, with the site's quiet time and the
    overlays' frequency caps;
  - nothing covers what someone is reading on a phone;
  - every overlay can be dismissed and stays dismissed;
  - cookie consent and reduced motion are respected.
- Never fake proof: no invented counts, testimonials, "X people are viewing" or countdowns to
  nothing. A countdown runs only for a real, dated offer.
- Speed stays within the site's budget: showcases load lazily, and the home page's numbers don't
  move.

### What runs where

The parts are named below; the exact copy and placement are the builder's to design within these
rules. Where a feature isn't live yet, its slot waits and fills when it ships, with no hand edit.

| Feature | On the site |
| --- | --- |
| Overlays: bars and banners | A site-wide, dismissible announcement bar for what's new (links to the changelog), changed as features ship |
| Overlays: modals, slide-ins, In place | A content upgrade on guides (the Launch Week Checklist, delivered through the audience's gated-download email); an In place "Was this helpful?" survey on docs and answers; a return-visit "Pick up where you left off" for the tour. Starters come from PRD 95's library |
| Forms | Contact/enquiry; a multi-step "What are you building?" qualifier on Get started that routes to the right pages; the newsletter signup into the audience (double opt-in) |
| A/B and bandit tests | A real test on the home hero's headline, reported honestly. The demo account's read-only admin shows its results |
| Audiences and personalisation | Returning visitors see "Continue the tour". Visitors from a campaign see a matching headline |
| Members-only content | A members-only guide (e.g. a Fit for Business chapter) behind the paywall: Free with your email and, once PRD 94B ships, a monthly free-read meter |
| Store | Shop in the main navigation. The home page's Sell band shows real product cards from the store: its four newest. The basket and inline checkout work, as a preview while Stripe isn't connected (PRD 104B) |
| Courses | Courses in the navigation. The sample course "Zero to One Growth for Challenger Brands" is on the home page, with a free preview lesson one click away |
| Glossary, Answers, comparisons, free tools, affiliates | Linked where they help: term links in copy, Answers and Glossary in the footer and resources menu, the affiliate programme page |
| Search, languages, cookie banner | Search in the header (⌘K). The language switcher wherever a page has a translation |
| Videos, tabs, slideshows and effects | Used on the feature pages and home, where they explain something |
| Newsletter, members' home, community, bundles, product feeds | Each joins as it ships: the newsletter archive and signup (100A), members' home after sign-in (101A), community in the navigation (102A), a bundle on the shop (93D) |

### Admin-side features: one click into the demo

The editor, page history, comments, organisations, SSO, the admin panel, agents, automations,
webhooks and email aren't things a visitor meets on a page. Each feature page's "Try it" opens
the **read-only demo account** at that feature's screen, in one click with no password typed. The
demo account stays read-only: writes answer 403 with a friendly "This is a read-only demo"
message. If one-click demo sign-in doesn't exist yet, this PRD adds it, read-only and
rate-limited.

### "Built with" — seeing it is learning it

- Each live showcase carries a quiet "Built with Overlays →" mark, linking to that feature's
  page. It's small and in the site's type. On a bar or modal it sits in a corner; elsewhere it's a
  footnote-style link.
- **Feature spotting:** a "What's built in?" switch in the footer (and in the Features menu)
  outlines every live feature on the current page, each with a label and a link to its page.
  - It's off by default, and its state is in the URL (`?spot=1`) so it can be shared.
  - It works with the keyboard, on phones (a list sheet instead of outlines), and without moving
    the layout.
- **Try it here:** each feature page (PRD 104) has a button that runs the real thing in place.
  For example:
  - open a live overlay;
  - fill a sandboxed form, which goes to a demo inbox and isn't stored in the real audience;
  - add Fit for Business to the basket;
  - open the free lesson.

### How production gets it

- The showcases are template content: pages, overlays, forms, the experiment and the paywall
  rule. Production gets them through the site patch:
  1. dry run, then apply;
  2. it's idempotent;
  3. anything an admin has edited is drafted, not replaced;
  4. it reports what it left.
- Overlays, forms and experiments installed this way are marked as template-owned, like sample
  products (`sample_` ids), and a person's changes win.
- Events from the showcases flow into Analytics like any customer's, so the site's own funnel is
  real data.

## Acceptance criteria

- WHEN a new visitor browses the site THEN they SHALL meet the announcement bar, at most one
  modal or slide-in per visit, the forms, the hero A/B test, the paywalled guide, the shop and the
  sample course. Each SHALL be configured with real copy, AND none SHALL show invented proof.
- WHEN a visitor dismisses an overlay THEN it SHALL stay dismissed for that visitor, AND quiet
  time and frequency caps SHALL apply.
- WHEN a visitor turns on "What's built in?" THEN every live feature on the page SHALL be outlined
  and labelled with a link to its feature page, on desktop and on a 390px phone, AND the URL
  SHALL carry the state.
- WHEN a visitor presses "Try it here" on a feature page THEN the real feature SHALL run in place,
  AND sandboxed submissions SHALL not enter the real audience.
- WHEN a visitor opens "Try it" for an admin-side feature THEN they SHALL land on that screen in the
  read-only demo in one click, AND any write SHALL be refused with a friendly message.
- WHEN a visitor adds a product to the basket on the live site THEN the basket and checkout SHALL
  work, as a labelled preview while Stripe isn't connected.
- WHEN the site patch runs in production THEN it SHALL install the showcases idempotently, AND
  SHALL leave anything a person edited as a draft, with a report.
- WHEN the home page is measured THEN it SHALL stay within its speed budget.

## Parts

- **Part A:** after PRD 104A merges, since it shares the template pages and the feature catalogue.
  - the navigation with Shop and Courses;
  - the announcement bar, the content upgrade, the helpful survey and the return-visit nudge;
  - the forms;
  - the hero A/B test and the personalisation;
  - the members-only guide;
  - the store and the course on the home page;
  - "Built with" marks and Feature spotting;
  - "Try it here" for what's live;
  - one-click read-only demo sign-in;
  - the site patch;
  - docs and changelog.
- **Part B:** as each lands:
  - the basket and checkout preview (with PRD 104B);
  - the free-read meter on the guide (94B);
  - the newsletter (100A), members' home (101A), community (102A) and bundles (93D);
  - the "creator platform you own" repositioning when its row is due.

## Implementation Notes

### Part A1 (branch `autopilot/106a-site-showcase`, 2026-12-02)

Part A is split in two. A1 is all of Part A except the hero A/B test and the personalisation
(returning visitors' and campaign visitors' headlines), which are **A2**: they need the
experiment and its read-only results, and a decision on what a campaign visitor's headline says.

**Shipping order.** The code deploys first and shows none of A1's new places that take a
visitor's details (the launch checklist's and the members' guide's email, the showcases'
answers): they're template content, and the one thing the code draws by itself, the docs' and
answers' In place overlays, draws only overlays that name those addresses
(`showcase-gate.test.ts`). The site patch at template point 47, which brings them, waits until
PRD 114 part A stops the demo's viewers reading real visitors' details.

**What shipped**

- **Showcases are template content** (`packages/contracts/src/site-template/showcases.ts`),
  brought by Install site template, `site:reset` and the site patch:
  - six overlays under `overlays/` with fixed `template_overlay_` ids: What's new (a banner that
    makes room and scrolls away, not on `/changelog`, gone once closed), the launch checklist (In
    place after each guide's article, a content upgrade whose download step emails the
    checklist), Was this helpful? (In place at the end of the docs and answers), Welcome back (the
    one slide-in: returning, signed out, six seconds in, never on a phone, once a session, gone
    once closed or followed; it opens the demo tour where the visitor left it), and two modals
    only a link opens, for Try it here;
  - Get started (`/get-started`, the header's button): a two-step "What are you building?" form
    whose new answer routes (`settings.routes`, Forms → Settings → After sending → By their
    answer) send each answer to the page that fits;
  - the members' guide (`/guides/know-your-numbers`, Fit for Business chapter 2): an open
    opening, then the rest free with an email or as a free read (`meter: true`), using an Article
    with its title and lead off;
  - the four forms they use, with fixed `template_form_` ids, installed live beside their pages
    by `installShowcaseForms`, each form, step and download in the audit log by whoever
    installed it (the admin, or the site patch with its point); the Try it
    here form is a sandbox (`settings.sandbox`: answers stay in its inbox; no destination,
    webhook or hook hears of them) that asks nothing personal.
- **The site patch** adds a missing showcase overlay by its id: one a person moved stays where it
  is, and one the audit log shows deleted stays deleted, whatever the site's template point. A
  form a person deleted (`form.deleted`) or whose id or address is taken is left alone, and so is
  the launch checklist download after `download.deleted`. A showcase whose form can't be added
  for one of those reasons is left out too (`showcasePagesHeld`), by the patch, Install site
  template and `site:reset`, rather than added with an empty form. A site's own page at a
  showcase's address (their own `/get-started`, made before the template brought one) gets none
  of the template's sections: the patch drafts only into the template's own pages.
- **Home**: the shop's four newest products under Sell (the sample products, or a site's own;
  with none, the grid and its "Built with" mark show nothing), and the sample course with
  "Start the free lesson" under Teach (`homeShowcases`).
- **Header**: Shop, Courses, and Community with `whenLive: "community"`, which stays hidden until
  the feature index lists `community` as live; Get started goes to `/get-started`.
- **Built with** (`BuiltWith` block): "Built with Overlays →", linking to the feature's page, on
  every showcase; nothing for a feature that isn't live.
- **Feature spotting** (`features/site/spotting/`): `?spot=1`, the footer's switch and the
  Features menu's outline each live feature on the page with a linked name, over the page so
  nothing moves; a bar counts and lists them; Escape and Turn off end it; phones get outlines and
  a list sheet. It loads only once turned on.
- **Try it here** (`tryHere` in the catalogue) for overlays, forms, the store, members-only
  content and courses; **one-click demo**: an admin screen's Try it carries `demo=1`, and the
  sign-in page signs into the read-only demo once, only when nobody is signed in. A demo write
  shows the server's own "This is a read-only demo…" message.
- **In place on the docs and answers**: `GET /api/site/in-place?path=` returns the In place
  overlays for an address the site's pages don't answer, fetched with the page so they're in
  the server's HTML. Only those that name it (a page list or page condition in /docs or
  /answers): one set for every page stays on the site's pages, so the code alone shows no form
  there that wasn't before.

**Decisions**

- Only the overlays have template-owned ids, since links and forms name them. Get started and
  the members' guide are ordinary template pages, known by their slug like the rest.
- The PRD's "at most one modal or slide-in" is held in a test (`tests/unit/showcases.test.ts`):
  at most one showcase modal or slide-in opens by itself. What's new is a banner and the others
  are In place, part of the page.
- What's new scrolls away with the page, so on a phone it's only at the top (about 150px at
  390px wide) and never over what's being read.
- "Continue the tour" for returning visitors is the Welcome back slide-in, which opens the tour
  at the step they reached (`tourResume`). A personalised headline is A2.
- No proof is made up. The only number that changed is a real one: the this-site case study's
  count of section blocks (85, with Built with).

**Verified**

- Unit: `showcases.test.ts` (template ids, overlay settings, the one-interruption limit, forms
  valid and placed, moved and deleted showcases left alone); `forms.test.ts` (routes);
  `feature-catalogue.test.ts` (each `tryHere` opens something the template installs).
- Integration: `site-patch.test.ts` (the showcases and their forms on a new site, once, with
  audit entries; a deleted form, a moved overlay and a deleted overlay stay as a person left
  them); `form-sandbox.test.ts`.
- e2e, desktop Chrome and mobile WebKit: `feature-spotting.spec.ts`, `demo-sign-in.spec.ts`, a
  scroll-away top banner opening over its room at its size (`overlay-targeting.spec.ts`), and
  the specs these changes touch.
- The site patch on a local database seeded from main's template (89 pages) with an edited
  published page and an unpublished draft: dry run and apply both "8 to add, 36 to replace, 0
  with new sections in the draft, 51 up to date, 2 left alone", plus the 4 forms; the second run
  "0 to add, 0 to replace, 0 with new sections in the draft, 95 up to date, 2 left alone". The 36
  replacements are the header, footer, home, 32 feature pages (Try it opens the demo in one
  click, or Try it here is new) and the this-site case study. The forms and the launch checklist
  download were there once, with 4 `form.created` entries.

**Speed**

The home page, main (`df38b4f0`) against this branch: production builds on the local stack
(`tests/demos/stack.ts`) with the front door speaking HTTP/2 and gzip as Caddy does, Lighthouse
13.6 with its usual throttling, six phone runs and three desktop runs each, back to back at the
same load. Medians:

| | Main | This branch |
| --- | --- | --- |
| Phone: LCP | 1.35 s | 1.37 s |
| Phone: TBT | 298 ms | 315 ms |
| Phone: CLS | 0.015 | 0 |
| Phone: score | 93.5 | 93 |
| Desktop: LCP | 0.35 s | 0.32 s |
| Desktop: TBT | 31 ms | 20 ms |
| Desktop: CLS | 0.063 | 0 |
| Desktop: score | 99 | 100 |

- What the page carries now: its HTML is 36.7 KB gzipped, up from 30.4 KB (What's new, drawn
  once in its room and once in the overlays the page is sent with; the shop, the course and the
  Built with lines). The overlays runtime loads on it (12 KB more script on load, gzipped) with
  one more stylesheet (1.7 KB).
- Two things this part fixed to get there, both in PRD 88's banner code and now on the home page
  for the first time. A top banner that scrolls away lost its room (the header jumped 154 px on
  a phone as it opened; a test now holds it). And the header's offset below the banner, a
  property on the page's root, was written three times as the page loaded, each time restyling
  the whole page: phone TBT was 423 ms against main's 303 before `setBannerOffset`.
- Main's CLS is its headline growing as its display font swaps in. On this branch it doesn't
  shift, most likely because the room's measurement before the first paint asks for the fonts
  sooner (requested at 73 ms rather than 126 ms on desktop), so they're in before the page shows.
- Without HTTP/2 (the demo recorder's own front door), the extra stylesheet waits for one of
  six connections, and desktop's first paint was 0.61 s against 0.53 s. Production is HTTP/2.

**Open**

- A2: the hero A/B test, with its results in the demo's read-only admin, and personalisation.
- The read-only demo can read Audience and form inboxes, so emails left in the launch checklist
  or the footer signup are visible to anyone in the public demo. This predates PRD 106; the Try
  it here form is a sandbox and asks nothing personal.
- The header, footer, home and feature pages reach a live site only where they're unedited:
  the patch replaces an unedited page and leaves an edited one (none of these changes are new
  sections it could draft).
- The feature index has no `community` entry yet, so the header's Community link stays hidden.
- The home page's first button is now "Start the free lesson", but the experiments' button
  template (`findPrimaryCta`) skips a section a "Built with" band sits under, so it still tests
  "Let's talk".
- Installing the showcase forms adds the launch checklist download to Audience → Downloads.
- What's new is on every page but the changelog, so the overlays runtime loads on all of them
  while it can still show; once it's closed (and nothing else can open by itself), a page loads
  none of it, as before.

### Part B (branch `autopilot/106b-site-shows-new-features`, 2026-12-04)

Part B puts the features that landed since part A on the marketing site, read against
production on 2026-12-04. The repositioning is done (PRD 115 part A), and the hero's headline is
A2's, so neither is touched.

**Already live, nothing to build**

- **The basket and checkout preview (104B).** Fit for Business shows Add to cart, Buy now and
  "Preview: payments aren't connected yet", and the header's basket (`data-spot="store"`)
  appears once it has something in it.
- **The free-read meter (94B).** The members' guide is `meter: true`: production says "You're
  reading this with a free read. 2 of 3 free reads left this month."

**What shipped**

- **The newsletter's first issue** (`templateNewsletterIssue`, `site-template/newsletter-issue.ts`):
  "Everything on this site is the starter", a short tour of the features running on the site
  with a link to each (the shop, the members' guide, the free lesson, members' home, the
  community, the RSS feed, Get started, the changelog). The site patch and `site:reset` add it
  (`installNewsletterSamples`, `modules/newsletter/samples.ts`) to a newsletter with no posts,
  once, published with `delivery: "web"`: it's never emailed, so nobody's inbox gets it unasked.
  It doesn't come back once added, or once an admin has written or deleted a post (the audit log
  says so). Its byline is the answers library's Sam Rivera when the site has them, else none. The
  patch prints one line for it (`Newsletter: added the first issue, …`).
- **The newsletter in the header and footer**: a Newsletter item in the Resources menu and the
  footer's Resources column. An edited footer gets the link in its draft, as the status page's
  did (`patchedFooterLinks`); an edited header's Resources menu doesn't. The archive's page has
  "Built with Newsletter" under it.
- **The community on the home page**: under the sample course in the Teach band, "Ask, share
  and hear from the team" with **Join with a free account** (sign-up, then `/community`), How it
  works and "Built with Community". Sample spaces are open to anyone signed in, and sign-up asks
  for no email confirmation first, so the button leads straight in.
- **Members' home's feature page** (`/features/members-home`, Teach and community): its index
  entry and copy, the public docs page `docs/public/62-members-home.md`, a `home` icon, and a
  clip recipe whose demo staging puts the admin part way through the sample course
  (`demos-stage-members.ts`). Try it is "Make a free account", which lands on `/home`. Feature
  spotting outlines members' home's welcome and a member's page.

**Not done here**

- **Bundles (93D).** Production's sample bundle, "The Fit for Business bundle", is a draft: the
  patch adds it as a draft when the shop's other items aren't untouched samples, and publishing
  it there would overrule an owner who left it so. Publishing it in Admin → Store puts it on
  `/shop`, under "In bundles" on Fit for Business, and in the home page's shop grid.
- **Events (102B).** No sample event: an event is a dated promise only the owner can make, so
  the community shows events once the owner runs one.
- The members' home clip isn't recorded yet (`pnpm demos:record members-home`); until it's
  published, its page and docs show no clip.

**Production**

- The site patch at this part's template point (taken at merge) adds the first issue and the
  feature page, refreshes an unedited header, footer, home, `/features` and newsletter archive,
  and drafts the edited ones' new sections and links. No migration.

### Part B in production (2026-12-04)

Live in #209 (59c301f4); server and web deployed with #210 and #211.
- No migration. Template point 60: the site patch added `/features/members-home` and replaced
  `/site-header`, `/site-footer`, `/`, `/features`, `/demos`, `/pricing` and
  `/newsletter/archive`; the dry run after it found 114 pages up to date.
- `/newsletter` shows "Built with Newsletter", Newsletter is in the header's Resources menu and
  the footer, and the home page has "Ask, share and hear from the team" with Join with a free
  account.
- The members' home clip was recorded and published (`demos/published.json`). Its poster shows
  the page editor's Edit page button, since the recipe records as the admin.
- Production's newsletter has one draft, "Hello World", by an admin (2026-12-02), and the audit
  log records it, so the template's first issue isn't added there and `/newsletter` shows no
  issues. That's the rule working as written; BACKLOG, Needs you, has the choice.
- The draft Fit for Business bundle (PRD 93, part D) is still a draft (BACKLOG, Needs you).
