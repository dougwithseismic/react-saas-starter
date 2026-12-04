# PRD 95 — A big library of marketing overlays, ready to use

## Goal

The user asked on 2026-12-01 to "further improve the overlays so that we can have more of them.
For example, some starters for NPS, or 'How did you find out about us today?' Just loads of
marketing starters that you might want."

Today Admin → Overlays → New offers eleven starters. A marketer opening it should instead find
the overlay they had in mind, and probably three they hadn't thought of, grouped by what they
want to achieve. Each should be ready to publish: it looks designed in the site's own look,
its form is already built, it opens at a sensible moment on the right pages, and its results
show the number that matters (an NPS score, not just a list of answers). OptinMonster, Hotjar
and Typeform each cover a slice of this with their own templates. We cover all of it natively,
with the answers landing in our own forms, audience and analytics.

## Locked decisions

### The gallery

- New overlay opens a gallery grouped by goal:
  - Grow your list
  - Ask your visitors
  - Convert
  - Announce
  - Engage

  It has search, a filter by kind (modal, drawer, corner, banner, full screen) and a filter by
  where it fits (any page, pricing, articles and docs, after sign-up). Each card is a live
  render in the site's look, as today, with a one-line "what it's for" and the trigger it
  starts with.
- Picking a starter makes a draft with its design, its form (built from a form template and
  named after the overlay), and its defaults: trigger, pages, audience rules, frequency and
  priority. All of them are editable, and none is published until the admin publishes.
- The goals stay the existing `overlayGoals` plus `engage`. Starters live in
  `packages/contracts/src/overlay-starters.ts` as data, one module per goal, so adding one is a
  data change with a test that renders it.

### The starters (part A, at least 32 including today's 11)

Each line is the starter, then its kind and default trigger.

**Grow your list:**
- Newsletter signup, Free guide and Discount for an email (all three exist).
- Content upgrade: an inline block offer on articles ("Get the checklist for this post"); in
  place on articles.
- Before you go: an exit-intent newsletter; modal on exit intent, desktop.
- Waitlist / early access: modal on a link.
- Webinar or event sign-up: modal, with a countdown.
- Two-step opt-in: a yes/no question first, then the email ("Want to cut your churn in half?");
  corner at 50% scroll.
- Sticky signup bar: bottom banner.

**Ask your visitors:**
- NPS: "How likely are you to recommend us?" 0–10, then "What would make it a 10?" for 0–8 and
  "What do you love most?" for 9–10. Corner, signed-in visitors or a returning visit, once every
  90 days.
- How did you hear about us? Search engine, A friend or colleague, Social media, A podcast or
  YouTube, An AI assistant (ChatGPT, Claude, Perplexity…), An article or newsletter, and Other,
  with its own box. Corner after sign-up or on the second page view.
- One-question feedback and What brings you here? (both exist).
- CSAT: "How satisfied are you with …?" 1–5 faces; corner after an action.
- Was this page helpful? Thumbs up or down, then "What was missing?" on a down. Corner at the end
  of articles and docs.
- What stopped you today? An exit survey on pricing: too expensive, missing a feature, just
  looking, need to ask my team, and other. Modal on exit intent from pricing.
- Pricing clarity: "Is anything unclear about our pricing?" Corner after 30 seconds on pricing.
- Which best describes you? Role or segment, saved to the visitor's audience record. Corner on the
  second visit.
- What should we build next? Corner, signed-in visitors.
- Product–market fit: "How would you feel if you could no longer use us?" Very, somewhat or not
  disappointed, then why. Signed-in visitors, once.

**Convert:**
- Book a demo, Pricing nudge and Exit offer (all three exist).
- Start free, no card: a corner on feature pages.
- Switching from another tool? "We'll move you over": a corner on comparison and alternatives
  pages, with a booking link.
- Questions? Talk to a human: a corner with booking and email.
- Limited-time offer: a modal with a live countdown and a code.
- Pick up where you left off: for visitors who started sign-up and didn't finish; banner.

**Announce:**
- Launch announcement, Top bar and Bottom bar (all three exist).
- New feature: a modal with the Video block (PRD 89) and a "See what's new" link.
- Event or webinar countdown bar.
- Scheduled maintenance heads-up: a top bar, with a date.
- Holiday hours or closure notice: a top bar.
- We're hiring: a bottom bar.
- Launch day: "We're live today, come say hi". Top bar, with a link and no third-party branding.

**Engage:**
- Refer a friend: affiliates' terms from PRD 21, a link to join. Corner for signed-in visitors.
- Follow along: social links. Corner on articles.

Copy is plain and friendly, and every starter has sensible alt text and labels. Starters that
mention numbers use tokens or placeholders the admin fills in; they never invent claims.

### New building blocks the starters need

- **Rating styles** for the existing rating field: numbers (0–10 or 1–5), stars, faces (1–5) and
  thumbs (up or down), with low and high labels. Keyboard and screen-reader friendly, and big
  enough to tap on a phone.
- **"Other" with a box** for radio and checkbox fields: picking Other shows a short text box, and
  the answer is stored as Other plus the text.
- **Countdown block**: counts to a date and time in the site's time zone, in days, hours, minutes
  and seconds or a compact style. When it ends it hides, shows "Ended", or hides the whole overlay.
  It renders on the server without a hydration mismatch.
- **In place** for overlays that sit inside an article, the way PRD 94's paywall does. If PRD 94
  ships first, reuse its placement rather than building a second one.

### Results that mean something

- A form's results, and the overlay's results page, show the number the question is for:
  - **NPS** (% promoters minus % detractors, from -100 to 100), with promoters, passives and
    detractors, a trend by week, and the follow-up answers grouped by group;
  - **CSAT** (% satisfied, 4–5 of 5) and the average;
  - **PMF** (% "very disappointed", with the 40% line);
  - **Thumbs** (% helpful) by page;
  - **Choices** (each option's share, with Other's texts listed).
- A form's results find these from the field's settings (a 0–10 rating is NPS), and the admin can
  switch the score type or turn it off.
- How did you hear about us? also shows **what they said next to what we tracked**: the answers
  side by side with the visit's tracked source (referrer and UTM tags) from Analytics, so a
  "podcast" answer with a "direct" visit shows up as dark social.

### Audience and rules

- Answers to "Which best describes you?" and "How did you hear about us?" are saved on the
  visitor's audience record as properties (`role` and `heard_from`), and other fields can opt in
  to the same.
- Overlay rules gain "has answered form X" and "answered form X more than N days ago", so NPS can
  ask again every 90 days and the attribution question asks only once.

## Acceptance criteria

- WHEN an admin opens New overlay THEN they SHALL see at least 32 starters grouped by goal, with
  search and kind and fit filters, each rendered in the site's look.
- WHEN an admin picks NPS THEN a draft overlay and its form SHALL be created with the 0–10 scale,
  the two follow-ups shown by score, a corner placement, and a 90-day repeat rule, without
  anything going live.
- WHEN 10 visitors answer the NPS overlay (6 promoters, 2 passives, 2 detractors) THEN the form's
  results and the overlay's results SHALL show an NPS of 40.
- WHEN a visitor picks Other on How did you hear about us? THEN a text box SHALL appear, AND the
  answer SHALL be stored as Other with its text and shown in the results list.
- WHEN an admin opens How did you hear about us?'s results THEN they SHALL see each answer beside
  the tracked source for those visits.
- WHEN a Countdown block's date passes THEN it SHALL do what its "when it ends" setting says, and
  SSR and the client SHALL render the same markup.
- WHEN a visitor answers Which best describes you? THEN their audience record SHALL carry `role`.
- WHEN an overlay rule says "hasn't answered NPS in 90 days" THEN a visitor who answered 30 days
  ago SHALL not see it, and one who answered 100 days ago SHALL.
- WHEN any starter is rendered in the gallery on a phone THEN nothing SHALL overflow, and every
  control SHALL have an accessible name.

## Parts

- **Part A: the library.** The gallery's groups, search and filters, at least 32 starters with
  their defaults and forms, rating styles, Other with a box, the Countdown block, in-place
  placement (or PRD 94's), the scores in form and overlay results, and docs.
- **Part B: smarter answers.** Said versus tracked attribution, audience properties from answers,
  the "has answered" rules, a social proof block with real counts only (sign-ups or customers
  over a threshold, never made up), a What's new corner that reads the latest changelog entry, and
  a "Which plan is right for you?" quiz that recommends a plan from a few questions.
- **Part C: store starters** (after PRD 93 part B): free shipping over an amount, back in stock,
  cart reminder, and first-order discount wired to the store's discount codes.

Part A builds on PRD 88 (live) and PRD 73's forms (live). It starts after PRD 94 part A merges,
because both add to the overlay gallery and starters.

## Implementation Notes

### Part A (2026-12-01)

**What shipped.**
- The gallery has 49 starters (`overlayStarters`): 9 to grow a list, 11 questions, 9 to convert
  plus PRD 94's 4 paywalls, 8 announcements, 2 to engage, and a blank of each of the six kinds.
  They are grouped by goal, with search (`q`), kind and fit filters in the URL
  (`overlayGallerySearch`). Each card is a live render in the site's look, says what opens it,
  and draws only while it's near the screen.
- Starters are data, one module per goal in `packages/contracts/src/overlay-starters/`, built
  from `kit.ts`. `apps/server/tests/unit/overlay-starters.test.ts` checks every starter's
  settings, layers, form, copy and placeholders. `apps/web/tests/overlay-starters.test.tsx`
  renders every card as the gallery does and checks each control's name, alt text, field labels
  and that no braces show.
- Facts only the admin knows are words in braces (`{code}`, `{date}`, `{download}`…). The gallery
  shows samples (`withOverlaySamples`); drafts keep the braces; publishing warns with a
  `placeholder` problem. A paywall's `{page title}` and `{plan}` are filled in on the page and
  don't count. Links only the admin knows (social profiles, a contact address, an event or launch
  page) start empty and warn as `link-missing`; a Countdown starts with no time and warns as
  `countdown-unset`, while its gallery card counts to a week from now.
- Rating styles: numbers, stars, faces and thumbs, with end labels. Other with a box on radio
  and checkboxes, stored as `other:<text>`.
- The Countdown block, on the site's clock, with three endings: say it's over, hide, or stop the
  overlay. The server and the first client render match (dashes until the browser has its
  clock).
- In place (`inline`) overlays, drawn by the page in the server's HTML after the article or at
  the end, in the same box as PRD 94's in-place paywall. Saved `InPlaceOverlay` nodes are dropped
  before the server's are added, and one whose countdown stops it goes when the time passes.
- Scores (`form-scores.ts`): NPS, CSAT, PMF, thumbs and choices, found from the field's settings
  or set with its `score`. Each has its follow-ups grouped by answer and, for NPS, a weekly
  trend. They show on the form's Results tab and, for the answers sent from it, on the overlay's
  results page. They read the newest 5,000 answers (`formScoreLimit`) and say so when there are
  more; answers outside a question's current scale are left out and counted.

**Decisions.**
- The trigger, pages, rule and frequency a starter needs come from the existing overlay
  settings. NPS uses "signed in or returning" with a 90-day cap and never stops for good. The
  "has answered form X" rules are part B.
- A starter's form gets its Thank you designed at creation, without Send another: an overlay asks
  once, and a second send would count a second score from the same visitor.
- "After the article" finds an `Article`, `PostArticle` or `CustomerStory` block, or a layer drawn
  as `<article>` (a post laid out from primitives), and sits after its top-level section. In
  place overlays take page conditions only. A page shows up to 3.
- Scores leave out spam and answers an admin added by hand, as Results does. NPS rounds half away
  from zero, so the same split reads 13 or -13.
- "Pick up where you left off" was meant for visitors who started sign-up and didn't finish, but
  no rule knows that, so it shows to signed-out returning visitors (customers among them) and
  offers both Sign in and Create your account.
- "Preview on page" is greyed out for In place overlays, with a tooltip, since preview links don't
  draw them; the canvas shows one on the page behind.
- `list_form_submissions` marks its result untrusted: visitors wrote the answers.
- Clicking away from text being typed on the canvas now saves it (`EText` in
  `site/kit/editable.tsx`). Before, the selection moved before the blur that saves, and the
  typed words showed but were lost. This came up filling a starter's braces.

**Acceptance criteria.**
- Gallery with at least 32 starters grouped by goal, search, kind and fit filters, in the site's
  look: met (49).
- NPS draft with the 0–10 scale, follow-ups by score, corner and a 90-day repeat, nothing live:
  met. The 90 days is the frequency cap, not an "answered" rule (part B).
- 6 promoters, 2 passives and 2 detractors show an NPS of 40 in the form's and the overlay's
  results: met (`apps/server/tests/integration/form-scores.test.ts`).
- Other shows a box, is stored with its text and listed in results: met.
- Said beside tracked source: not met, part B.
- Countdown ending and matching SSR and client markup: met (`ssr-countdown.test.tsx`, the unit
  test for the endings).
- `role` on the audience record: not met, part B.
- "Hasn't answered NPS in 90 days" rule: not met, part B.
- No overflow and named controls for every starter on a phone: met (the web starter test, and
  the gallery checked at 390px).

**Left for later.**
- Preview links (`?overlay-preview=`) don't draw in-place overlays, so Preview on page is off for
  them.
- A "started sign-up and didn't finish" rule, for Pick up where you left off.
- A "hide" or "text" countdown that has ended shows dashes until hydration.
- The Design part's kind tiles don't switch a popup to In place or back; In place starts from the gallery.
- The only full-screen starter is the blank one.
- Filter chips with no matches stay clickable rather than dimmed.
- Forms made before this keep Send another on their Thank you.
- No migration.

### In production (2026-12-01)

- Merged as 91a7706 (#118) and live on server and web at 22:29Z. No migration, no site patch.
- Checked on starter.withseismic.com with the read-only account: Admin → Overlays → New overlay
  shows "Pick a starting point" with all 49 starters. Filters: For (Grow your list 9, Ask your
  visitors 11, Convert 13, Announce 8, Engage 2, Start blank 6), Shows as (Modal 13, Slide-in 3,
  Banner 10, Full screen 1, Corner 16, In place 2, Paywall 4), Fits (Any page 35, Pricing 9,
  Articles and docs 16, After sign-up 10). The read-only role sees "can look at these, but not
  make overlays".
- `/`, `/pricing` and the sample course still render after the page wrapper change.
- CI before the merge: 824 passed. The one failure was main's courses admin test, red on main
  since PRD 99 part A: its outline stub answered with the old order, so the first of two quick
  moves moved the lesson back under the open menu. Fixed on main in bd0d160. `site-code.spec.ts`
  flakes on desktop under load on every branch and passes on retry.

### Part B1 (2026-12-03)

Part B was split: B1 is said versus tracked, answers as audience properties and the "has answered"
rules; B2 is the social proof block, the What's new corner and the plan quiz.

**What shipped.**
- "Has answered" is the existing **Sent a form** condition with a window: `when` (`ever`,
  `within`, `before`) and `days` (1–365, `overlayRuleLimits.formDays`), both optional so old and
  hand-written rules still parse; `overlayFormWindow` reads them (ever and 90 days by default).
  Within counts a send in the last N days; before, only a last send more than N days ago; either
  turned round with `not`. The sentence and the verdict's reason say how long ago ("They sent it
  100 days ago."). The rule builder has When and Days, and Would it show? a "Days since they
  sent" field for each dated form.
- The browser keeps when each form was last sent (`site-forms-sent-at` in `lib/visit.ts`,
  `formsSentAt` in `OverlayFacts`). A send with no time counts as just now; sends from before
  this are dated at the next visit (`datePastForms`), so "in the last 90 days" starts counting
  them then rather than never.
- Starters name their own form before it exists (`overlayStarterOwnForm`, `unanswered(days?)` in
  `kit.ts`); `overlayStarterContent` swaps in the form it's given (`withStarterForm`), so create
  and the demo's sample overlays name the made or chosen form, or drop those conditions when
  there's no form. NPS: signed in or returning, and not answered in the last 90
  days (the 90-day cap stays). How did you hear about us? and Which best describes you?: until
  answered.
- Audience properties: `audience_properties` (migration `0107_audience-properties`), one row per
  visitor id with the account and address when known. A field with `audience: true` saves its
  answer under its key (`formAudienceProperty`, text, number, choice, rating and hidden fields
  only), the newest answer winning (`modules/audience/properties.ts`). It's opt-in rather than
  by key, so the job and lead templates' `role` questions aren't saved; the two starters set
  it. Forms tell it through `onSubmitted`, whose listeners now hear the visitor id beside the
  event (`FormSender`), never inside what gets sent on. An address sent later in the same
  browser links a row that has none: any form's email answer (the newsletter overlay), or the
  newsletter signup (`linkEmail`, once the address is a subscriber). Admin → Audience shows
  **What they told us** on a subscriber matched by address or account (`forEmails`, two indexed
  lookups with the addresses as one array parameter), the export adds a column per key,
  deleting a subscriber erases every row `forEmails` would show, and a read-only account sees
  what the form's inbox hides (`typedAnswer`) as "Hidden in the demo" (`propertiesShown`). The
  Inspector's Audience section has a **Remember** switch.
- Said versus tracked: a choice keyed `heard_from` (`formAsksWhereFrom`) gets `tracked` in its
  score: each answer's sources from `overlaySourceOf(context.referrer, context.utm)`, the count
  that came direct, and the count with no visit to read (forms that keep only their answers).
  Results shows it as a They said / We tracked table with a line on what came direct.
- Fixed: `rememberLanding` only ran when a form mounted, so a form first shown after the landing
  page (an overlay on page two) lost the visit's UTM tags, which a client-side navigation drops
  from the address, and after a full load its referrer. The site page now keeps the landing on
  every page view, next to `noteVisit`.

**Decisions.**
- Properties are keyed per browser (the `exp_vid` cookie forms already store), not per person: a
  visitor answers before they give an address. The consent gate strips that cookie for a browser
  that may not be tracked, so nothing is saved for it.
- Properties sit in their own table rather than on `subscribers`: answers arrive before any
  address, a visitor can be signed in without subscribing, and erasure has one place to delete.
- `typed` is stored with each property, so masking for the read-only account doesn't have to
  re-read the form.
- "Tracked" is the visit's landing source as overlay rules read it, so Results, rules and
  Analytics' sources agree. Answers from a form that keeps only its answers have no visit and are
  counted apart, not as direct.

**Acceptance criteria.**
- How did you hear about us?'s results show each answer beside the tracked source: met
  (`form-scores.test.ts`, `audience-properties` integration test, `form-scores-tracked.test.tsx`).
- Which best describes you? puts `role` on the audience record: met (integration test).
- "Hasn't answered NPS in 90 days": answered 30 days ago doesn't see it, 100 days ago does: met
  (`overlay-verdict.test.ts`, `overlay-targeting.spec.ts`).

**Left for later.**
- Properties show on subscribers only; an account's page in Admin → Users doesn't list them yet.
- A visitor who answers in two browsers has two rows; they merge on display when both carry the
  same address.
- No overlay rule reads a property yet ("role is Marketing").
- Migration `0107_audience-properties`; no site patch.

**In production (2026-12-03).** Live in #189 (c034d80d) with 188, 187 and 192 in one deploy.
Migration `0107_audience-properties` is applied (109 in all) and `audience_properties` exists,
empty until visitors answer. No site patch.

### Part B2 (2026-12-03)

**What shipped.**
- Three site blocks in the Insert panel's new Marketing group (`site/blocks/growth.tsx`), each
  laid out in the page's column between sections or in the box of the overlay or layer holding
  it, in that box's colour:
  - **Social proof** (`social-proof.ts`): the admin's line with `{count}`, for verified sign-ups
    who aren't banned, or customers (organisations with an active or past-due paid subscription,
    or a prepaid grant running now), never the sample workspace's. `GET /api/site/proof`
    (`modules/proof/`, public, five minutes in the server's cache and the browser's) rounds down
    to two figures and sends null below 100 people or 10 customers; the block's `minimum` can
    only raise that floor. The editor shows "Visitors see: …" or why they don't yet.
  - **What's new** (`latestChange` in `changelog.ts`): the newest entry's date, title, first
    point as plain text and a link to `/changelog#<date>` (each day's `<li>` now has that `id`),
    hidden once it's older than `within` (7, 14, 30 or 90 days, or 0 for always).
  - **Plan quiz** (`plan-quiz.ts`): people, projects and features, asked only where the plans
    differ, then the cheapest plan in `planIds` order that covers every answer, with its price,
    the reasons, a sign-up button naming the trial and a link to /pricing; past the biggest plan,
    "comes closest" and a link to /contact. Focus moves to the answer and Start again goes back
    to the first question. It runs in the browser and records nothing.
- Starters (54 now): `social-proof` "Join the others" (corner, signed-out visitors, at 30%
  scroll, once a session), `plan-quiz` "Which plan is right for you?" (modal on /pricing after
  20 seconds, a sheet on phones, once a week) and `whats-new` "What's new" (corner after 4
  seconds, once a fortnight).
- An overlay that would say nothing is left out on the server, as an ended countdown is: the
  pages service takes `siteFacts` (the changelog's newest date and the counts) and
  `withoutStaleFacts` drops a carried or in-place overlay whose What's new is past its window or
  whose Social proof has no count, reading either only when some overlay has that block. The
  blocks hide themselves for visitors too, for an overlay opened by link.
- `loadSite` fetches the counts and the changelog with the page when a block on it, or in an
  in-place overlay, shows them (so the server's HTML holds them), and in the browser for carried
  overlays.
- The gallery's cards set `samples` in `SiteContext`, so the growth cards show sample counts and
  a sample entry instead of asking the site. `{count}` isn't one of the placeholders the publish
  checks warn about.

**Decisions.**
- Floors and rounding are fixed in contracts rather than set per site: "never made up" includes
  never showing a number small enough to put visitors off, and rounding down keeps "1,200+" true
  as the count moves.
- The counts are worked out on the server and only the rounded figures leave it, cached for five
  minutes, so the route is cheap to hit and tells nobody exactly how many accounts there are.
- The quiz reads `billing.ts`, so a plan's new limit or feature changes the questions and the
  answer with it; it never asks a question every plan answers the same way.
- No migration. Template point 54, only because the home page's hero and this site's case study
  (`customers/this-site`) count the site blocks (94 to 97): the site patch gives an unedited copy
  the new number, and an edited home's hero keeps its words (new counts alone make no draft).
  Nothing else on an installed site changes until an admin adds a block or starter. Points 51
  to 53 came before it: #191's pricing page, #195's Slack page and #196's email wording.

**Acceptance criteria.**
- Social proof shows real counts only, over a threshold: met (`social-proof` integration test:
  unverified, banned and sample people and unpaid, cancelled and expired customers don't count;
  under the floor says nothing; `growth-blocks.test.ts`, `growth-blocks.test.tsx`).
- What's new reads the latest changelog entry: met (`growth-blocks.test.tsx`,
  `ssr-growth.test.tsx`, `growth-blocks.spec.ts`).
- The plan quiz recommends a plan from a few questions: met (`growth-blocks.test.ts`,
  `growth-blocks.test.tsx`, `growth-blocks.spec.ts`).

**Left for later.**
- The quiz doesn't record answers or show in Results; a quiz's choice as an audience property
  (part B1's `audience: true`) would need it to be a form.
- Social proof counts sign-ups and customers only; reviews or a star rating would need a source
  of real reviews first.
- A link to a growth overlay the page leaves out still opens it, by name from
  `GET /api/site/overlays/{name}`, which doesn't ask `withoutStaleFacts`: an empty card until
  there's news or a count. Passing the facts to the overlays service would close it. (Closed in
  part C.)

**In production (2026-12-04).** Live in #198 (41a14231); server and web deployed. No migration.
The site patch replaced the two unedited pages at template point 54 (`/` and
`/customers/this-site`), left `/store/product` alone for its unpublished changes, and the dry run
after it found 113 pages up to date. `GET /api/site/proof` answers `{"signups":null,"customers":null}`:
production has fewer real sign-ups and paying organisations than the floors, so a Social proof
overlay stays hidden until it does. `GET /api/changelog` leads with this part's entry.

### Part C (2026-12-04)

**What shipped.**
- A fifth goal, `shop` ("Sell in the store"), with four starters in `overlay-starters/shop.ts`,
  none on `/cart` or `/checkout/*`: **Free delivery bar** (a top banner for visitors a rate ships
  free, until closed), **Cart reminder** (a corner for returning visitors with items in the cart,
  once a visit, linking to `/cart`), **Back in stock** (a corner with an email form on a sold-out
  product's page, its form sending to the new `stock` destination) and **First-order discount**
  (a modal for visitors who haven't ordered, at most every 30 days, with a Discount code block).
- Four rules in a "Their shopping" group: `cart` (at least N items, from the browser's count
  hint, so no request), `ordered` and `freeDelivery` (server facts added to `GET
  /api/site/visitor`), and `soldOut` (the page's product, loaded only for an overlay whose rule
  needs it). Would it show? asks for each. A checkout paid in this browser (`store-ordered`)
  counts as ordered for a guest too.
- Two store blocks for overlays. **Free delivery** has a line per stage (offer, what's left
  with a bar, reached), with `{amount}` and `{left}` as its own words. **Discount code** has a
  code chosen from Store → Discounts, Copy and its terms. The server fills codes in
  (`withDiscountCodes`): each block gets its code's terms, `{code}` and `{discount}` are written
  into every layer, and an overlay whose code isn't chosen or doesn't work isn't sent.
- Back in stock: `store_stock_alerts` (migration `0114_stock-alerts`), one address per product,
  saved by the `stock` destination from a sold-out product's page. A product's save sends the
  emails at once, and a 5-minute sweep catches stock that came back any other way. Each row is
  claimed by one send, deleted once sent, and freed again if the send fails or stalls for an
  hour. The product editor's Inventory card shows how many are waiting. Erasing a subscriber
  erases their alerts.
- Publishing warns `code-unset` for a Discount code with no code, in place of the `{discount}`
  placeholder warning. Gallery cards show a sample store (£50.00 free over, WELCOME20).
- Part B2's open item: the overlays service takes the same `siteFacts` as the pages, so a link
  to a Social proof or What's new overlay with nothing to say opens nothing rather than an
  empty card (`social-proof` integration test).

**Decisions.**
- Codes reach the browser only inside an overlay the server sends, already checked, so there's
  no public endpoint to list codes. A code switched off disappears within the page answer's
  60-second cache. The minimum is stated, not checked, since the cart may grow to it.
- "Free delivery reaches them" with no country uses the highest zone's amount, and only when
  every zone has one, so the banner never promises free delivery somewhere it isn't.
- The back in stock email goes as an `order` email (PRD 116's order template, given the
  server's subject, text and HTML), with no new template. Saving works without email set
  up, so nothing is lost before it is.
- Addresses aren't kept after the one email, and aren't joined to the newsletter or audience
  properties.
- "Has ordered" uses the same orders as owned products: paid, partially refunded or refunded,
  theirs or a guest order to their verified address.
- Discount code goes in overlays only, since nothing fills it in elsewhere: a page's Insert tab
  and quick actions leave it out, and a component refuses it. Free delivery goes anywhere.

**Acceptance criteria.**
- Free delivery shows the amount where the visitor is, and nothing where no rate ships free:
  met (`store-promos` unit and integration tests, `store-promo-blocks.test.tsx`,
  `store-starters.spec.ts`).
- The first-order discount shows only with a working code, and stops when it's switched off,
  used up, or codes are off: met (integration test).
- Back in stock saves from a sold-out product's page only and sends one email when it's back,
  retrying a failed send: met (integration test).
- Cart reminder shows only with items in the cart: met (`overlay-verdict.test.ts`).

**Left for later.**
- The cart reminder reads this browser's cart only. A cart left on another device, or an email
  for an abandoned cart, isn't covered.
- Back in stock is per product, not per variant: a product with any variant on sale counts as
  back.
- No count of back in stock emails sent, beyond the server log.
- A back in stock email that keeps failing is tried again at every sweep, with no limit.
- Migration `0114_stock-alerts` and template point 56 (the home page's hero and
  `customers/this-site` count the site blocks, 97 to 99), both renumbered at merge. Production
  needs only the server's email set up (PRD 116) for the emails.

**Part C in production (2026-12-04).** Live in #202 (7636c64d); server and web deployed.
- Migration 0114_stock-alerts is applied (115 in all), and `store_stock_alerts` exists, empty
  until a visitor asks about a sold-out product.
- Template point 56: the site patch replaced `/` and `/customers/this-site` (the block count, now
  99), and the dry run after it found 113 pages up to date. `/store/product` was left alone
  because an admin's unpublished draft from 2026-12-01 is on it.
- `/api/admin/store/products/{productId}/stock-alerts` answers 401 signed out, and
  `/admin/overlays/new` loads.
- Back in stock emails go out once the email settings are set (BACKLOG, Needs you).
