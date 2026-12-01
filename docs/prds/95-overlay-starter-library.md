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

(Filled in as each part ships.)
