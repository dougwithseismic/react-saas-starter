# PRD 88: Overlays designed where you see them, with real triggers and targeting

## Goal

The user's words (2026-11-30), about Admin → Overlays → New overlay: "vastly improve the overlays
thing, along with being able to design the overlay and including forms, because right now,
choosing the form and a name and stuff like this isn't great. We should be able to see the actual
overlay and design it just like a page does, so we can really improve upon what it means to
trigger overlays and have some really robust filtering and loads of stuff there."

**Today (PRD 79 part C):**

- New overlay is a form, not a design surface:
  - three starter cards that are text only (Newsletter signup, Promotion, Blank);
  - three kind cards (Modal, Drawer, Banner);
  - a Name field;
  - a Form dropdown.
  You choose a name and a form before you've seen anything.
- The editor shows the overlay's content alone on a bare canvas at its width. You don't see it the
  way a visitor does: over a page, dimmed behind, at its position, animating in. Seeing that means
  leaving for "Preview on page".
- The Overlay settings panel is one long column: kind, position, width, closing, three triggers,
  pages, frequency and after-submit. The look of the overlay itself (backdrop, entrance, close
  button, phone behaviour) isn't designable.
- Triggers are exit intent (desktop only), a delay, scrolling, and a click on a link. Targeting is
  pages and folders plus countries. Nothing else: no device, source, campaign, new or returning,
  signed in, schedule, or "not after they've signed up".
- There are no per-overlay results, no pause, no way to check why an overlay did or didn't show,
  and a link from another page only works when that page carries the overlay.

**What we want:** the best popup builder a small team can own.

- You start from a gallery of overlays you can see, and land in the editor with your overlay
  sitting over a real page of your site, exactly as visitors will see it.
- You design every part of it, including its form, in place.
- Then you decide, in plain words and with real rules, when it opens and who sees it.
- You can check any visitor against those rules before publishing, and read how it's doing
  afterwards.

**The bar to beat:** OptinMonster, Klaviyo/Privy popups, Sleeknote, Poptin and Framer/Webflow
overlays.

- Those tools have galleries, rule builders and per-popup analytics.
- None of them designs the popup in the same editor as the site's pages, with the site's own
  blocks, styles, forms and split tests.

## Locked decisions

### Overlays stay pages

- An overlay is still a page row under `overlays/` with its settings on the root layer's
  `overlay` prop (PRD 79C).
- Drafts, publishing, versions (81), schedules (81B), comments (83), autosave, undo, media and
  split tests keep working for free.
- Every new setting below is a field of `overlaySettingsSchema`, with schema defaults, so
  existing overlays parse unchanged and no migration rewrites content.
- Site-wide overlay rules (quiet time, one per visit) live in site settings.

### Part A: the overlay studio

**New overlay is a gallery.**

- `/admin/overlays/new` shows starters as real previews: each card renders the starter with the
  site renderer and the site's own styles at thumbnail scale, over a faint page.
- Filter chips:
  - by goal: Grow your list, Announce, Convert, Ask;
  - by kind: Modal, Slide-in, Banner, Full screen, Corner.
- Both filters are kept in the URL.
- Hovering or focusing a card plays its entrance once.
- At least 12 starters, built from ordinary blocks with written copy (no stock photos):
  - newsletter;
  - lead-magnet download;
  - discount for an email;
  - launch announcement (modal);
  - top bar;
  - bottom bar;
  - exit offer;
  - book a demo;
  - pricing nudge;
  - one-question feedback;
  - a cookie-free "what brings you here?" ask;
  - blank in each kind.
- "Use this" (or Enter) creates the overlay and opens the editor. Nothing is asked first:
  - **Name:** taken from the starter ("Newsletter signup", then "Newsletter signup 2"), renamed
    inline in the editor's title.
  - **Link name** (`#overlay-<name>`): set from the first name, shown with a copy button.
  - **Form:** a starter with a form makes a new draft form named after the overlay. You can
    change it or make another in the canvas (below).

**The editor shows it as visitors see it.**

- **Backdrop page.** The canvas stage renders a real page of the site behind the overlay. It is
  read-only, not selectable, and dimmed by the overlay's own backdrop.
- **The overlay itself** sits at its kind, position and size, with the page scrolled to the top.
- **Choosing the backdrop page.** A "Behind it" picker in the toolbar chooses the page. It
  defaults to the first page in "Show on", else Home. "Plain canvas" hides the page.
- **Breakpoints** show the overlay where it lands on phones and tablets. A slide-in that becomes a
  bottom sheet on phones is shown as one.
- **"Play" replays the entrance** in the canvas. Reduced motion is honoured: it shows the end
  state.
- **Preview on page** keeps opening the live page with the draft overlay, and gains a small admin
  bar (like PRD 84's) to fire its triggers by hand: "Leave the page", "Skip the wait", "Scroll
  to …%". Part B adds "Why it would or wouldn't show".

**The overlay's frame is designable.**

- **The frame is a layer.** The overlay's frame (the box) is the root layer, selectable in the
  canvas and in Layers.
- **Its look uses the Style panel:** fill, border, radius, shadow, padding, max height and
  scrolling inside.
- **The Overlay tab** in the right panel holds what's specific to overlays:
  - **Kind:** modal, slide-in (today's drawer, renamed in labels only), banner, full screen, and
    corner (a floating card with no backdrop that doesn't lock scroll or take focus when it opens
    by itself). Positions per kind as today, plus the new kinds' own positions.
  - **On phones:**
    - the same;
    - a bottom sheet;
    - full screen;
    - not on phones.
  - **Backdrop:** a colour token, opacity, and blur. Modal, slide-in and full screen only.
  - **Entrance:** fade, slide, scale, pop or none, with duration and easing from the motion
    tokens. The exit mirrors it.
  - **Close button:**
    - style: icon, or icon and "Close";
    - placement: inside or outside the corner;
    - colour.
    The "everyone can close it" rule from 79C stays and is checked on save.
  - **Banner:**
    - stays on scroll, or scrolls away;
    - sits over the page, or pushes it down. Pushing reserves its height to avoid layout shift
      when shown by a link.
- **Right panel tabs.** The right panel's overlay settings become tabs:
  - **Design:** the above;
  - **Opens when:** triggers;
  - **Who sees it:** pages and countries today, rules in part B;
  - **How often:** frequency;
  - **After sending.**
  Each tab is short, with a plain-words summary at its top ("Opens when someone heads to leave,
  or after 8 seconds").

**Forms in place.**

- The Form block inside an overlay draws the real form, and its screens from PRD 87A (Thank you,
  Error, Closed) behind a screen switcher on the block. You can see the Thank you inside the
  overlay at its size.
- The Form block's inspector:
  - **Form picker:** search, each form's status and field count;
  - **New form:** makes a draft form named after the overlay with an email field and selects it;
  - **Edit fields:** opens that form's builder in a sheet over the editor. The canvas updates
    when it closes. When PRD 87B lands, fields edit in the canvas itself.
- **After sending:**
  - show the form's Thank you inside the overlay (default);
  - close after N seconds;
  - or go to a page.
- **Publishing.** Publishing an overlay whose form is a draft offers to publish the form too, in
  the same dialog, so an overlay never goes live with a form that can't take answers.

**Publishing checks.** Publish lists problems before going live:

- no way to open it: no trigger, and no link to it on any published page;
- a target page that no longer exists;
- a form that's closed or a draft;
- a banner taller than a third of a phone screen.

Problems are warnings, except "everyone can close it" and invalid settings, which refuse as
today.

### Part B: triggers and targeting

**Opens when** (any trigger opens it; the rules below decide whether it may):

- as the page opens;
- after a delay;
- after scrolling X%;
- when a block with a chosen anchor scrolls into view;
- heading to leave:
  - desktop: the pointer leaves through the top, as today;
  - phones: a quick scroll back up after reading at least a third of the page, or coming back to
    the tab after leaving it;
- after N seconds of no activity;
- after N pages in this visit;
- after N seconds on the site across pages;
- a click on an `#overlay-` link (as today), or on any layer with a chosen anchor;
- after a form is sent (open this overlay after form X, e.g. a thank-you offer);
- for developers, `window.site.overlays.open("<name>")` and a `site:open-overlay` DOM event;
- from a link with `?overlay=<name>` (for emails and ads).

**Who sees it:** a rule builder.

- **Structure:**
  - "Show it when **all** / **any** of these are true";
  - groups that can themselves be all/any, one level deep;
  - every condition reads as a sentence and can be negated ("is not").
- **Page:** address is, starts with, contains, or in a folder (today's targets become these
  rules); the page's language (PRD 54).
- **Device:** desktop, tablet or phone.
- **Where they're from:**
  - **Country:** as today. An unknown country never matches.
  - **Source:** search, social, email, direct, referral, using PRD 49's buckets.
  - **Referrer domain:** contains.
  - **UTM:** source, medium or campaign equals or contains.
  - **Query parameter:** is present, or equals.
- **The visitor:**
  - new or returning;
  - visit number at least N;
  - pages this visit at least N;
  - time on the site at least N.
- **Their account:**
  - signed in or out;
  - on plan P (from `billing.ts` plans);
  - on a trial.
- **What they've done:**
  - has or hasn't sent form X in this browser;
  - has or hasn't seen, closed or acted on overlay Y;
  - is or isn't in variant V of test T.
- **When:**
  - between two dates (start and end);
  - on certain days of the week;
  - between certain hours, in the site's time zone (set in Site settings → General, default UTC).
- **Traffic share:** a random X% of visitors, sticky per browser.
- **Consent:** the visitor has accepted analytics, or marketing (PRD 80's banner categories), for
  overlays that load third-party embeds.

**How often and how many:**

- today's caps, plus:
  - stop after it's been closed N times;
  - wait N days after a close;
  - never again after they act on it (the default for overlays with a form);
- a priority order across overlays, set by dragging in the list: when two are due, the higher one
  shows and the other waits;
- site-wide quiet time: at most one automatic overlay per visit, or one every N minutes. Links
  always open.

**Facts and evaluation:**

- One pure function in contracts, `overlayVerdict(settings, facts) → { show, reasons[] }`, decides
  eligibility. The runtime, the checker and the tests share it.
- Browser facts (visits, pages, sent forms, seen overlays, traffic bucket) stay in the visitor's
  storage, as frequency does today. They are functional and never sent to the server.
- Server facts come from one `private, no-store` call, `GET /api/site/visitor`, made only when a
  rule needs them:
  - country;
  - signed in;
  - plan;
  - trial.
  It returns those flags and nothing personal.

**The checker.** "Would it show?" on the Who sees it tab:

- pick or type a page;
- device;
- country;
- source and UTM;
- new or returning;
- signed in and plan;
- a date and time.

It answers yes or no, with every rule ticked or crossed and the reason. The same verdict appears
in the Preview on page admin bar for the real visitor.

**Links from anywhere:**

- When a page's hash or `?overlay=` names an overlay the page doesn't carry, the runtime fetches
  `GET /api/site/overlays/<name>` (published only, cached) and opens it. This closes 79C's
  cross-page known limit.
- A click before hydration that followed the hash gives focus back to the first link with that
  hash.

**Analytics:** `overlay_shown` records its trigger and the page; `overlay_closed` records how
(button, Escape, outside, link). Part C reports on them, so they start collecting here.

### Part C: results, management and reach

**The list:**

- Admin → Overlays becomes cards, each with:
  - a live thumbnail;
  - its status: Live, Draft, Scheduled, or Paused;
  - a plain-words summary ("Exit intent and 8 s on /pricing and /blog/*, not on phones, once a
    week");
  - the last 7 days' shows and conversion rate.
- Filters for status, kind and goal, plus search and sort, all in the URL.

**Pause and resume:**

- Pause stops its automatic triggers at once without unpublishing. Links still open it, or not,
  as chosen.
- Both actions are audited (`overlay.paused`, `overlay.resumed`).
- Pause patches `paused` into the published and draft settings in one transaction. No migration.

**Duplicate.** Duplicate copies the overlay as a draft.

**Change the link name:**

- It lists the pages and parts that link to the overlay.
- It rewrites their drafts' `#overlay-` links, and says which need publishing.

**Results page** (`/admin/overlays/<id>`):

- shows, closes, conversions and rate;
- a daily chart;
- split by trigger, page, device and source;
- how it was closed;
- its form's answers (the inbox filtered by `context.overlay`);
- CSV export.

**Test it.** One click wraps the overlay's content in a split test with two arms and the goal
"Acted on this overlay".

**Teaser:**

- an optional second canvas: a small tab or pill, in a corner, that stays after a close and
  reopens the overlay;
- designed in the same editor, behind the overlay's screen switcher (Overlay / Teaser).

**Translations.** Overlays translate like pages (PRD 54 and 60's flows and agent tools). A
translated page carries the overlay in its language.

**Agent tools:**

- `list_overlays`, `create_overlay` (from a starter) and `update_overlay_settings`, with the same
  validation and audit;
- content edits go through the page edit tools, since overlays are pages.

**Docs.** Update `/docs/overlays` and handbook 23 for each part.

### Rules for every part

- **Accessibility:**
  - modal, slide-in and full screen are `aria-modal` dialogs;
  - banner and corner are labelled regions that never take focus when they open by themselves;
  - everything has keyboard paths;
  - reduced motion is honoured.
- **Performance:**
  - the runtime stays lazy, loading only on pages with overlays and after hydration;
  - rules run once per page view plus on trigger events;
  - no overlay markup in the server's HTML.
- **Privacy:**
  - frequency and visitor facts stay in the browser;
  - analytics events wait for consent, as today;
  - `/api/site/visitor` returns flags only.
- **Admin rights.** Every admin write is audited and checked for the admin role on the server.
  Viewers read everything and write nothing.

## Parts

Split so each part ships on its own:

- **Part A: the overlay studio.**
  - the gallery;
  - the editor over a real page;
  - the frame's design and the new kinds;
  - forms in place;
  - the tabbed settings;
  - the publish checks.
- **Part B: triggers and targeting.**
  - the new triggers;
  - the rule builder;
  - frequency and priority;
  - quiet time;
  - the visitor facts call;
  - the checker and preview verdicts;
  - links from anywhere;
  - trigger analytics.
- **Part C: results, management and reach.**
  - the card list;
  - pause, duplicate and changing the link name;
  - the results page;
  - Test it;
  - teasers;
  - translations;
  - agent tools.

## Acceptance criteria

### Part A

- WHEN an admin opens New overlay THEN they SHALL see every starter rendered with the site's
  styles, filterable by goal and kind from the URL, and "Use this" SHALL open the editor with no
  form to fill first.
- WHEN an overlay is open in the editor THEN the canvas SHALL show it over the chosen page with
  its backdrop, at its kind's position and width, and switching to Phone SHALL show its phone
  behaviour (for example, a bottom sheet).
- WHEN an admin selects the overlay's frame THEN Style SHALL change its fill, border, radius,
  shadow and padding, and the Overlay tab SHALL change its kind, phone behaviour, backdrop,
  entrance and close button, all of which SHALL save, undo and publish with the content.
- WHEN a Form block in an overlay switches to its Thank you screen THEN the canvas SHALL show
  that screen inside the overlay. "New form" SHALL make and select a draft form named after the
  overlay.
- WHEN an admin publishes an overlay whose form is a draft THEN the dialog SHALL offer to publish
  both, and SHALL warn when nothing can open the overlay.
- WHEN a visitor meets a published corner overlay THEN it SHALL not lock scroll or take focus.
- WHEN a visitor meets a published full-screen overlay THEN it SHALL be a modal dialog with focus
  inside.

### Part B

- WHEN an overlay's rule is "device is phone AND source is search AND has not sent form X" THEN
  `overlayVerdict` SHALL show it only to visitors matching all three. The checker SHALL show the
  same verdict with a reason per rule.
- WHEN a phone visitor scrolls back up quickly after reading a third of a page with a "heading to
  leave" overlay THEN it SHALL open once, per its cap.
- WHEN two overlays are due on one page and quiet time is one per visit THEN only the
  higher-priority one SHALL show in that visit.
- WHEN a visitor follows `/pricing?overlay=newsletter` and Pricing doesn't carry it THEN the
  overlay SHALL load and open.
- WHEN an overlay is shown THEN `overlay_shown` SHALL carry its trigger and page.

### Part C

- WHEN an admin pauses a live overlay THEN its automatic triggers SHALL stop on the live site
  without a publish, and the action SHALL appear in the audit log.
- WHEN an admin opens an overlay's results THEN they SHALL see shows, closes, conversions and
  rate by day, trigger, page, device and source, matching Admin → Analytics' counts.
- WHEN an overlay has a French translation THEN a French page SHALL carry the French overlay.

## Implementation Notes

(Filled in as each part ships.)

**In production (part A, 2026-11-30)**

- Live in #97 (no migration). Server and web were deployed at 18:36Z.
- Checked as the read-only demo viewer:
  - `/admin/overlays/new` shows 16 rendered starters, filtered by For (Grow your list, Announce, Convert, Ask, Start blank) and Shows as (Modal, Slide-in, Banner, Full screen, Corner), with "Your role can look at these, but not make overlays".
  - Production has no overlays yet (`GET /api/admin/overlays` returns an empty list).
- Two gaps found, both fixed in part B:
  - the empty list gave viewers no link to the gallery;
  - the demo needs sample draft overlays so the editor can be seen.


**In production (part B, 2026-11-30)**

- Live in #102 (00d47d0, migration 0065; production has 66 migrations). Server and web were
  deployed at 22:50Z.
- `site_settings` has `time_zone` (`UTC`) and `overlay_rules` (`{"order": [], "quiet": "off",
  "minutes": 10}`).
- `GET /api/site/visitor` answers 200 with `Cache-Control: private, no-store`
  (`countryHeader: false`: production still has no country header, so country rules can't match
  and the publish warning says so).
- `GET /api/site/overlays/free-guide` answers 200; the drafts answer 404.
- The demo sample data was applied in production (bundled seed over `railway ssh`, dry run then
  `--apply`): 3 draft overlays and 2 draft forms, the rest already stored. Admin → Overlays lists
  four, in priority order, each with its trigger and its rules in words (for example "It's their
  2nd visit or later and they haven't sent a form").

**Part B (built on `autopilot/88b-overlay-targeting`)**

Migration `0065_overlay-rules.sql` adds two `site_settings` columns: `time_zone` (text, default
`UTC`) and `overlay_rules` (jsonb, default `{"quiet":"off","minutes":10,"order":[]}`).

What was built:

- Every trigger in the list: as the page opens, delay, scroll, an anchor in view, heading to
  leave (with the phone version), idle, the visit's Nth page, time on the site, after a form, a
  click on an `#overlay-` link or on a layer with a chosen anchor, `?overlay=<name>`,
  `window.site.overlays.open` and the `site:open-overlay` event.
- "Who sees it" is a rule builder: all or any, groups one level deep, "is not" on every
  condition, every condition type in the list, each read as a sentence, and the folded part
  read as one.
- `overlayVerdict` in contracts decides for the runtime, the editor's "Would it show?", the
  Preview on page bar and the tests, with a reason for each condition, phones, how often and
  quiet time. It answers `maybe` when only the server's facts can decide.
- How often adds a wait after a close, stopping after N closes, and when it stops for good.
  Admin → Overlays sets the priority by dragging (or Alt+Arrow) and the site-wide quiet time.
  Site settings → General sets the time zone.
- `GET /api/site/visitor` returns flags only (country, whether a country header is set, signed
  in, plan, trial), is `private, no-store`, and is asked only when a rule on the page needs it.
  `GET /api/site/overlays/<name>` serves a published overlay by name (`public, max-age=60`), so a
  link, address or call opens one the page doesn't carry. Focus goes back to the first visible
  link with that hash, or, from code, to what had it before.
- `overlay_shown` carries its trigger and the page's path; `overlay_closed` carries how.
- From the part A review: viewers get "Browse starters" on the list, and the demo script writes
  three draft sample overlays with rules (`--remove` takes them away).

Decisions:

- Overlays made in part A keep working with no change. Every new key has a default, so a missing
  rule means everyone, as before. `overlayUpgradeSettings` moves old page lists and countries
  into the rule when the editor, verdict or server reads them. `stopWhen` defaults to `sent`, the
  old rule, rather than `acted`. Tests cover the shape production's overlay is saved in.
- The rule is decided in the browser. Visit facts (`lib/visit.ts`) and each overlay's history
  stay in the visitor's storage and are never sent. The server decides only which pages carry an
  overlay, by its rule's page conditions, and a top banner keeps its room from the first paint
  only when its rule asks about nothing but the page and it opens only as the page opens.
- Priority and quiet time are site-wide settings, not page content: they take effect at once,
  with no publish. Both are audited (`overlay.reordered`, `overlay.rules_updated`).
- The site's cookie banner is a single yes or no, so the consent condition is "Accepted cookies".
- `GET /api/site/country` stays for pages loaded before the release. The site no longer calls it.

Finished before shipping (from the UX pass as an admin and as the demo viewer, on desktop and
phone):

- Quiet time's minutes saved twice (on Enter, then on blur). They now save once.
- Long labels in the rule builder and trigger toggles were cut off. They now fit, and the
  checker's fields are named after their conditions ("Visit", "Pages", "UTM source").
- Quiet time showed nothing when its settings failed to load. It now says why, with Try again.
- After a reorder failed and rolled back, focus was lost. It now stays on the moved overlay's
  handle.
- An empty UTM or query value read as `""` in the rule's sentence. It now reads as "…".

Fixed after code review:

- A top banner that makes room skipped priority and opened at once, whatever else was due, and
  kept room for delayed or scroll triggers it couldn't open with. Only one opened as the page
  opens, and by nothing else, keeps room now. It is armed like the rest and gives its room back
  when another opens first or its verdict says no.
- A click on a link or button inside an anchor layer opened the overlay too, and keyboards
  couldn't reach the layer. Clicks on controls inside are left alone, and the layer becomes a
  button (`role`, `tabindex`, Enter and Space).
- Focus went to the first link with the hash even when it was hidden, and was lost after
  `window.site.overlays.open` and the event. It now goes to a visible, reachable link, or back
  to what had focus.
- A country condition on a site with no country header could never match, silently. The rule,
  "Would it show?", its reason and publishing now say so.
- A visit was a tab (`sessionStorage`), so every new tab was a new visit, and "once per visit"
  and quiet time didn't hold across tabs. A visit is now shared in `localStorage` and ends after
  30 minutes without a page view.
- The first-paint room script ignored quiet time, so a banner quiet time held back still took
  room. It now reads quiet time and the visit.
- With quiet time in minutes, an overlay held back never got another try. The verdict says when
  quiet time is up (`quietUntil`) and the runtime tries once more then. An offer made while the
  queue was being worked through could be lost; the queue is checked again after.
- Closing an overlay after sending its form counted as a close, towards "stop after N closes".
  It counts as sent.
- An iPad (which says it's a Mac) read as a computer; it's a tablet. Tablets, like phones, now
  get "Heading to leave", and coming back to the tab only counts after more than ten seconds
  away.
- "The site that sent them" needed the exact host, so `google` didn't match `www.google.co.uk`.
  It now matches when the host contains the value.
- The checker's Device choice was cramped; it's a select.

**In production (part C, 2026-12-01)**

- Live in #107 (e6d13f5, no migration). Server and web were deployed at 09:13Z.
- Admin → Overlays shows the four overlays as cards with their thumbnails, status, when they open
  and who sees them in words, and the last 7 days ("Free guide": 1 show, 0.0% acted).
- The results page for "Free guide" over 30 days shows 1 show, 0 conversions and 0 closes, opened
  by scrolling on `/features/page-editor`. Admin → Analytics over the same 30 days counts
  `overlay_shown` 1, `overlay_closed` 0 and `overlay_converted` 0, so the two agree.
- `GET /api/site/overlays/free-guide` carries the new settings (`paused: false`,
  `pausedLinks: "open"`, `teaser: {on: false}`).
- Admin → Agents lists `list_overlays`, `create_overlay` and `update_overlay_settings`.
- Not exercised in production, and covered by the integration and e2e tests instead:
  - pause and resume, a write the read-only demo account can't make;
  - the teaser, because no overlay has it on;
  - the French overlay, because the production site has no other languages (0 translations).

**Part C (built on `autopilot/88c-overlay-results`)**

No migration. Pause, its link choice and the teaser live in the overlay's settings (the root
layer's `overlay` prop: `paused`, `pausedLinks`, `teaser { on, position }`); the teaser's
layers are the root's linked canvas `teaser`.

What was built:

- Admin → Overlays shows cards: a thumbnail of the draft, Live, Draft, Scheduled or Paused, what
  it is, when it opens and who sees it in words, and the last 7 days' shows and rate. Status
  chips, kind, goal, search and sort are all in the URL (`?status=&kind=&goal=&q=&sort=`).
- Pause and resume (`POST /api/admin/overlays/{id}/pause|resume`) set the draft and the live copy
  in one transaction without counting as an edit. A paused overlay's automatic triggers and
  teaser stop on the live site with no publish; the admin chooses whether its links still open
  it. Audited as `overlay.paused` and `overlay.resumed`.
- Duplicate (`/duplicate`) makes a draft copy, "(copy)" after its title, with a name and link
  of its own, not paused. Audited as `overlay.duplicated`.
- Change link name (`/name`) renames `#overlay-<name>` and rewrites the links in every page
  draft that used the old one, then lists the pages whose live copy still has the old link and
  need publishing. Audited as `overlay.renamed`.
- Results (`/admin/overlays/<id>`, `GET /results?days=7|30|90`): shows, closes, conversions and
  rate; each day; what opened it (including a link and its teaser); the top 25 pages; device;
  where visitors came from; how it was closed; and its form's answers, linking to the form's
  inbox filtered to the overlay (`?overlay=`). Export CSV (`/results/export`) has the same rows.
  The counts are Admin → Analytics' counts (`overlayCounts`, from the start of the window's first
  UTC day, consent-only events).
- Test it (`/test`) makes a draft two-arm block test whose goal is "Acted on this overlay" and
  opens the editor on it. Audited as `overlay.test_created`.
- The teaser: Show a teaser and its corner on the Overlay tab; an Overlay/Teaser switcher under
  the canvas (`?screen=teaser`) to design its tab. Live, an overlay closed without being acted on
  leaves its tab in the corner for the rest of the visit. The tab is one button that opens it
  again (named by its words, `aria-haspopup="dialog"` for a modal), with a Hide button that
  always shows on touch screens. Focus goes back to the tab when the overlay closes. It goes once
  they act, and while the overlay is paused. One tab at a time, the highest priority one.
  Reduced motion: it fades in without moving.
- Translations: a translated page carries the translated overlay (`overlaysInLanguage`, and
  `GET /api/site/overlays/<name>?language=fr`), with the translation's title and layers and the
  original's live settings.
- Agent tools: `list_overlays` (read), `create_overlay` and `update_overlay_settings` (writes,
  off until an admin turns them on).
- `overlay_shown` and `overlay_converted` carry the device and the source (from the visit's
  referrer and UTM tags), and
  `overlay_converted` the trigger, so results can split by them.

Decisions:

- Pause patches both copies rather than adding a column, so nothing new is stored and a publish
  can't undo it: the pages service keeps the stored pause when a stale editor saves
  (`keepOverlayPause`). The site's overlay answer is cached for 60 seconds
  (`public, max-age=60`), so a pause reaches visitors within a minute.
- A teaser lasts a visit (the frequency facts stay in the browser, as in part B). A paused
  overlay shows no teaser.
- A translation has no settings of its own: triggers, rules and pause follow the original, so
  pausing the original pauses every language. The Overlay tab isn't offered in translation mode.
- Agents can't pause or resume: that changes the live site at once, so a person does it.
- Viewers see the cards, results, CSV and the menu's read-only items (Open in the editor, See
  results, Copy link to open it). Every write is refused on the server (403) and its control
  isn't drawn.

Finished before shipping (from the UX pass as an admin and as the demo viewer, on desktop and
phone):

- The card filters stacked into a column beside the status chips at tablet widths. They now sit
  on one row that moves under the chips, a third of the width each on a phone.
- After Change link name, the result (the new link and the pages to publish) vanished as the
  list refreshed. The dialog now resets only when it opens.
- The results window's "30 days" and "90 days" wrapped onto two lines, and the daily chart had
  three lines with no legend. They stay on one line, and the chart has a legend.
- On a phone the results header cut the overlay's name to "Re…". Its name and link now have the
  first row, with the controls under them.
- On the editor's Teaser screen the tab was squeezed to its padding, one word per line, over a
  white box (the overlay's scroll area is a size container, which gives a shrink-to-fit box no
  width; `.site` paints white). The tab now takes its own width on a transparent root, as on the
  site, and a new tab has a faint ring so it shows on a dark page.
- The pause route's description said the draft wasn't changed; both copies are.

Fixed after code review:

- Change link name rewrote linking drafts without moving `updatedAt`, so a published page whose
  draft now differed didn't show unpublished changes, and an editor opened before the rename
  could save the old link back without the stale-save 409. The rewrite is now an edit by the
  admin (`updatedAt` and `updatedBy` on each page and translation), and the linking rows are
  locked (`for update`) inside the rename's transaction, so a save at the same moment waits and
  then meets the new `updatedAt`.
- Change link name missed links that visitors see with no publish step: page tests' variants
  (`experiment_variants.content` and `base`) and audiences' content (`page_rules.content`). It
  rewrites them in the same transaction, lists them in the dialog before and after ("Tests and
  audiences"), and records them in `overlay.renamed` (`relinked`, `relinkedItems`). Rewriting
  is the less surprising choice: blocking would leave the admin to edit each variant by hand,
  and a running test or audience left with the old name opens nothing, since the old name
  stops answering the moment the overlay is renamed. Variants are rewritten whatever the test's
  status, so applying a winner later can't bring the old name back, and `base` with `content`,
  so the new name isn't shown as the variant's own edit.
- The results CSV escaped formulas itself and missed a leading tab or carriage return, and
  didn't quote a carriage return. It now uses the shared `toCsv` (audience), which does both;
  unit tests cover `"ok\r=1+2"` and `"\t=HYPERLINK(...)"`.
- Applying a page test's winner wrote the variant's tree as it was, so a winner copied before a
  pause could unpause the draft. The experiments service's `saveDraft` keeps the stored pause
  (`keepOverlayPause`), as an editor's save does.
- `create_overlay` audited less than the route: an agent's draft form had no `form.created`
  entry, and the overlay wasn't marked "Drafted by an agent". Tool handlers now get `auditAlso`
  in their context (recorded by `auditAgentToolWrites` beside `agent_tool.called`), and the
  tool passes `byAgent` through the overlays service to the page.
