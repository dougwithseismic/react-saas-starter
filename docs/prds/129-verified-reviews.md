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
