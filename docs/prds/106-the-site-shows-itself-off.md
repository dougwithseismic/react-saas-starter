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
| Store | Shop in the main navigation. The home page's Sell band shows real product cards from the store, led by Fit for Business. The basket and inline checkout work, as a preview while Stripe isn't connected (PRD 104B) |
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

(Filled in as each part ships.)
