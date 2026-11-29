# PRD 30: Affiliate groups, invites and short links

## Goal

The user asked: "some affiliates are going to be on one plan, and then other affiliates might be
on another … I should be able to set everything up, and there should be links as well and deep
links … It should basically just be parity with dub.co." PRD 27 gives one program rate plus a
per-affiliate override, and one `?ref=` link with tags. Dub Partners organises partners into
groups with their own rewards and application rules, invites partners, and gives each partner
short links to any page.

## Locked decisions

- Everything stays in `apps/server/src/modules/affiliates`, with DTOs in
  `packages/contracts/src/affiliates.ts`. Only billing's invoice listeners write commissions.
  Admin routes check `role` on the server. Tests never call Stripe.
- **Groups** hold a rate, a cookie length, an application mode (`review`, `auto`, `invite`), a
  landing path and a short-link allowance. null settings mean the program terms. Every affiliate
  is in one group; a seeded default group (id `default`) takes everyone without a join link or
  invite. One group is the default at a time.
- **Rates resolve per invoice at its paid time**: the affiliate's own rate, else their group's at
  that time, else the terms. Group rate changes and group moves are history rows, like
  per-affiliate rate changes, so earlier invoices keep their rate.
- **Join links** are `/affiliates?group=<slug>`; the form shows the group's terms from a public
  `GET /api/affiliates/program`.
- **Invites** are emailed links bound to one address, valid 30 days, that approve into a group
  (including invite-only ones). A new invite withdraws the previous unused one.
- **Short links** are `/r/<key>` on the API, outside `/api`. The key is the campaign tag, so a
  link's stats are its tag's stats. Destinations are site paths only (query and fragment
  allowed), never full URLs. `/r/<code>` is the main link to the group's landing page. Deleted
  keys stay reserved; keys share a namespace with affiliate codes. Bots are redirected but not
  counted.
- **Deep links in the admin**: every group, filter, affiliate and the invites list has its own
  URL under `/admin/affiliates`.

## Out of scope

- Per-group payout minimums or refund windows (they stay program-wide).
- Discount codes per partner, bounties and custom link domains.
- A partner-facing marketplace or a public partner directory.

## Done when

- An admin can make, edit, archive and switch the default group, move affiliates and approve
  into a group, and invite by email, all from Admin → Affiliates.
- Commissions follow the precedence above across rate changes and moves (integration tests).
- Affiliates see their group, main short link and a links panel with per-link numbers.
- `/r/<key>` sets the cookie for the group's cookie days and lands on the destination.
- The handbook page covers groups, invites, links, routes and checks; `pnpm verify` passes.

## Implementation Notes

Built in 3385337 (2026-11-28) and deployed with it; checked 2026-11-29.

- Tables `affiliate_groups`, `affiliate_group_memberships`, `affiliate_group_rate_changes`,
  `affiliate_links` and `affiliate_invites` are in production, with the default group "Everyone"
  seeded and not archived. No affiliates, links or invites yet, so there are no live numbers.
- `/r/<key>` answers in production: an unknown key redirects to `/` (302).
- The integration tests `affiliate-groups.test.ts` (rates, join links, invites, short links),
  `affiliates.test.ts` and `affiliates-growth.test.ts` pass against a test database (run them one
  at a time: the files share the database).
- The handbook page `docs/handbook/21-affiliates.md` covers groups, invites, links and routes.
- Not clicked through in production: Admin → Affiliates needs an admin sign-in.
