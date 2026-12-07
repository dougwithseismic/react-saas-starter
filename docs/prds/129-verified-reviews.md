# PRD 129: Verified reviews

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

Circle added review prompts on 2026-10-22, and Kajabi, Podia and Shopify stores show ratings.
`docs/MARKET.md`: "Ours should count only real members." Testimonials on our pages are typed in
by hand today.

## Locked decisions

- Only a buyer of the product, a student of the course or a member of the community for N days
  can review it, once, and the review says why it counts as verified.
- Moderators can hide a review, never edit it. Pages and `aggregateRating` show only verified,
  unhidden reviews with their real count.

## Acceptance criteria

1. WHEN a buyer or student finishes (a course's last lesson, N days after an order) THE SYSTEM
   SHALL ask once, by email and in the members' home, for a rating and a few words.
2. WHEN a product, course or the community has reviews THE SYSTEM SHALL show them with the
   rating, the count and a **Verified** reason, and a Reviews block can show them on any page.
3. WHEN a moderator hides a review THE SYSTEM SHALL keep it out of pages and the average, and the
   reviewer is told.
4. The read-only demo sees reviews with names as initials.

## Parts

- **Part A**: asking, showing, the block and moderation.

## Tasks

- After PRD 126 (the store lane). Read the `proof` module (PRD 95 B2), the store and courses
  modules, and the email listeners.

## Implementation Notes

### Part A (2026-12-07)

The handbook's [Verified reviews](../handbook/49-reviews.md) has the detail; the public page is
`docs/public/69-verified-reviews.md`.

**Where it lives.** Its own module, `apps/server/src/modules/reviews` (`standing.ts`,
`service.ts`, `routes.ts`, `mail.ts`, `privacy.ts`), not `proof`: `proof` is two cached,
rounded counts with no writes, no people and no moderation, and reviews are the opposite on each.
Contracts in `packages/contracts/src/reviews.ts`; tables `reviews`, `review_asks`,
`review_settings` and `review_email_settings` in migration `0142_verified-reviews` (drizzle-kit);
the web feature in `apps/web/src/features/reviews`; a new email kind, `review`.

**Definitions chosen.**

- **A buyer**: a paid order of theirs still holds the product, by the rule "Bought a product"
  locks already use (`store/owned.ts`): paid or partly refunded, not cancelled, not a payment
  plan paused for a missed payment, the line not taken back. On their account, or checked out
  as a guest with the address their account has confirmed. They can review as soon as it's
  paid; N is only when they're asked.
- **A student**: finished every lesson at least once (`first_completed_at`, which stays), and
  not a staff enrolment. A student who hasn't finished can't review the course.
- **A member**: the community is open to them now (its own access rules, not banned, let in
  where it asks for approval), their first visit to it (`community_visits.first_at`) was at
  least N days ago, and they aren't an admin. The review keeps the days ("Member for 3 months").
- **N**: two settings in Admin → Reviews → Settings (`review_settings`): `askAfterDays`, 7, and
  `memberDays`, 30; plus `askByEmail`, on.
- **A refund**: what verifies a review is read every time, not stored. A fully refunded,
  cancelled or taken-back order's review leaves every list, the count, the average and the
  structured data at once, is kept, shows in Admin → Reviews as "No longer verified" and to its
  reviewer with a note, and comes back by itself if the order counts again. A community ban does
  the same to a community review.
- **Deleting**: an account's reviews go with the account, a product's with the product, a
  course's with the course (`on delete cascade`).
- **A course sold in the store** (a product of kind `course`) is reviewed as its course, by
  whoever finished it; its product page shows the course's reviews and rating. A page's unlock
  (kind `page`) isn't reviewed.
- **Names**: pages carry "Sam R." (first name and initial), never a whole name, an address or an
  id; the read-only demo reads "S. R.".
- **Hidden**: the reviewer is told in members' home and `/account/reviews` (the reason, beside
  their review) and by one email on the next five-minute tick.
- **The community's ask** is in members' home only, never emailed.
- **Structured data**: `aggregateRating` and up to five `review`s on a product's and a course's
  own page only. A Reviews block on another page, and the community's, write none.

**What isn't done.**

- A reviewer can't edit or delete their own review, and can't reply to a hide. Deleting their
  account removes it.
- No owner's reply to a review, no photos, no "helpful" votes, no sorting or paging beyond the
  newest 50, no stars on product cards or in the course list, no reviews in product feeds.
- Guests who never make an account aren't asked and can't review.
- No agent tools for reviews, and no alert to admins when one is written.
- No feature page or demo clip in the catalogue (a live feature needs a recorded clip): the
  public doc is listed in the catalogue test's `docsSellingNone`.
- No sample reviews in the template or the demo: a sample review would be a made-up "verified"
  review on a real site, which is the thing this feature exists to stop. The blocks show samples
  in the editor only.
- The ask's words are in English only, and the email's "three days" window and five-minute tick
  are constants in `reviews/mail.ts`, not settings.

### Review fixes (2026-12-07)

From the review of PR #272, before it merged.

- **A refunded course.** A course bought in the store (enrolment `source` `purchase` or
  `bundle`) now counts for a review only while the order's line still opens the course, the
  same check as `courseGrants` (`studentEnrolment` in `standing.ts`). A full refund takes the
  student's review off every page and out of the average and the structured data, refuses a new
  one, and stops the ask (members' home and email).
- **A ban from the site** (Better Auth's `user.banned`) takes every review of theirs out, like a
  refund; Admin → Reviews lists them as "No longer verified".
- **Asked once.** A person's due asks are made in one statement under one email's id
  (`review_asks.email_group`), so two servers ticking at once can't split them into two emails.
  A retry sends that email again, the same asks under the same key (`review-ask-<group>`),
  after letting go (`skipped`) of any that no longer apply: reviewed since, "not now", refunded,
  requests turned off, banned.
- **One-click unsubscribe.** The ask's `List-Unsubscribe` is
  `POST /api/reviews/requests/one-click?token=`, with `List-Unsubscribe-Post`.
- **The rating only where it's shown.** The pages API adds a product's or course's reviews (and
  so its `aggregateRating`) only when the published page has a Reviews block for it
  (`reviewedPages`, `reviewsBlockShows`). Such a page is sent with `Vary: Cookie`, and the
  read-only account's answer, with initials, is `private, no-store`.
- **The audit log** keeps no hide reason (`routeDetails` on `review.hidden`).
- **Indexes** on `reviews.hidden_by`, `review_asks.product_id`, `review_asks.course_id` and
  `review_asks.email_group`; migration `0142_verified-reviews` regenerated.

**The verified check's plan.** `holdsProduct` was one `exists` with an `or` inside (the order
on their account, or a guest's order with their address), which Postgres can't drive from an
index: for every review it scanned every order line of the product. It is now two `exists`,
each from an index. EXPLAIN (ANALYZE) of a product's summary on a local database seeded with
20,000 accounts, 220,000 orders and lines (22,000 of one product), 3,000 reviews of that product
and 100 of another, `jit = off`:

| Reviews of the product | Before | After |
| --- | --- | --- |
| 100 | 70 ms: per review, a seq scan of the product's lines (190 a loop, 19,050 order lookups) | 2.0 ms: per review, `store_orders_user_idx`, then `store_order_items_order_idx` (the guest branch `user_pkey`, `store_orders_email_idx`) |
| 3,000 | didn't finish within the 10 s statement timeout | 212 ms: Postgres hashes every standing order line once (a hashed subplan) and probes it per review |

With the server's default `jit` the 3,000-review plan took 870 ms, most of it compiling; a
fence forcing the per-review plan there was tried (311 ms) and left out, as it grows with the
admin's counts over every review.

### Production (2026-12-07)

- Merged as #272 (f1e94882) and deployed; the server log says "Migrations up to date" after 0142.
  `/api/admin/reviews` answers 401 signed out; Admin → Reviews opens in the demo with the empty
  state ("No reviews yet").
- Site patch, template point 74: 4 pages replaced (`/customers/this-site`, `/courses/course`,
  `/account/members-home`, `/community/home`), 110 up to date, `/` and `/store/product` left
  alone because they hold unpublished changes. A second dry run is silent.
- No reviews exist on production yet, so the blocks draw nothing and no review JSON-LD is sent.
