# PRD 125: Monthly or yearly on every paid plan

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

Every paid plan has one price today, so a buyer can't offer the yearly discount that Substack
(annual-upgrade offers, 2026-10-30), Ghost, Kajabi and Circle all sell. Yearly plans bring cash
forward and cut churn.

## Locked decisions

- Stripe's webhook stays the only writer of subscription and payment state; tests use the event
  fixtures and signed payloads, never Stripe. Production has no Stripe keys yet (Needs you), so
  this is dormant there until they're set, and shown with test fixtures and the demo.
- A plan can carry a monthly and a yearly Stripe price; either can be missing. Entitlements are
  the plan's, whichever price is paid.
- Switching from monthly to yearly goes through Stripe (proration as Stripe works it out), never a
  local write.

## Acceptance criteria

1. WHEN a plan has both prices THE SYSTEM SHALL offer Monthly and Yearly on the pricing page,
   paywalls and checkout, with the saving worked out from the two prices.
2. WHEN a monthly subscriber chooses **Switch to yearly** in Billing THE SYSTEM SHALL change the
   subscription through Stripe and show the new state only once the webhook has written it.
3. WHEN a monthly subscriber's renewal is near THE SYSTEM MAY offer the yearly price once, in the
   renewal email and in Billing, never more than once a term.
4. Gifts, affiliates' commissions and usage allowances keep working on either price.

## Parts

- **Part A**: both prices, the toggle, the switch and the offer.

## Tasks

- Read handbook 20-billing ("Prices"), `packages/contracts/src/billing.ts`,
  `apps/server/src/modules/billing` (stripe.ts reads a price's interval already) and PRD 121's
  notes (gifts price from the monthly price).

## Implementation Notes

### Part A (2026-12-05)

Where things live (handbook 20's "Monthly or yearly" has the detail):

- **Contracts**: `billing.ts` (each plan's `yearlyPrice` label, `priceParts` for an interval,
  `yearlySaving`, `planYearlySaving`, `savingLabel`, `yearlyOfferDays`, `yearlyOfferGapDays`,
  the summary's `checkoutPrices`, `subscription.interval` and `yearly`); `interval` on the
  paywall checkout (`paywalls.ts`).
- **Database**: the plan price's interval, interval count, amount and currency on
  `subscriptions`, and `billing_yearly_offers` (one row per offered renewal). Migration
  `0135_monthly_or_yearly`, generated with drizzle-kit (0133 is #240's, and 0134 is #243's).
- **Server**: `billing/config.ts` (`PlanPrices` as `{ month, year }` per plan, `checkoutPrice`,
  `planIntervals`, `billedInterval`); `billing/yearly.ts` (`switchable`, what Billing shows, the
  offer's sweep and email); `switchToYearly` in `service.ts` and `switchPrice`/`planPrice`/
  `addPrices` in `stripe.ts`; the webhook's price columns and metered prices on yearly
  subscriptions; usage's month-of-term periods; gifts from the monthly price; Admin → Setup's
  "Yearly prices" item.
- **Web**: `site/kit/period.tsx` (`PeriodSwitch`, shared by the pricing page and paywalls),
  `pricing.tsx`'s yearly bindings, Billing's period choice in the URL (`?interval=year`), the
  yearly box, the switch dialog and `?switch=yearly`.

Decisions:

- Entitlements stay the plan's: a price only says how often it's paid. A price id is read from
  the plan's monthly or yearly list, so existing subscribers on either keep their plan.
- The switch only asks Stripe. Billing says "Switching to yearly" and polls until the webhook
  writes the yearly price, as the PRD asks. The idempotency key is per ten seconds, and the
  gateway checks Stripe's live subscription first, so a double click is one switch and a retry
  after updating a declined card isn't Stripe replaying its saved decline (a minute's key
  would replay it).
- A yearly checkout of a plan with no yearly price is a 400, never a monthly checkout in its
  place. Admin → Setup flags a plan whose `yearlyPrice` label shows without a yearly price.
- The offer is a row per renewal with a unique index, so it's made once across instances, and
  a 365-day gap keeps it to once a term. Offers aren't subscription state, so the app writes
  them.
- Usage allowances stay monthly on a yearly price; gifts never divide a yearly price down.

### Production (2026-12-05)

- Merged as #250 (64319c03); server and web deployed. Production has 137 migrations, the
  `billing_yearly_offers` table (0 rows) and the four price columns on `subscriptions`
  (no subscriptions yet).
- `GET /api/billing/plans` answers 200 with `{"yearly":[]}` and `Cache-Control: public,
  max-age=300`: production has no Stripe keys, so Billing is off and `/pricing` shows the
  monthly prices with no Yearly toggle, as the review's blocker fix intends.
- `/docs/plans-and-billing` and `/changelog` show the change.
- Open: the pricing card's button doesn't carry the Yearly choice into checkout (the buyer
  picks Yearly again in Billing); yearly prices exist only once the Stripe keys and
  `STRIPE_PRICE_PRO_YEARLY` / `STRIPE_PRICE_TEAM_YEARLY` are set.
