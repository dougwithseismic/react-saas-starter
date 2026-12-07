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
