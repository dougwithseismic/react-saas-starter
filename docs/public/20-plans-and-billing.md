---
title: Plans and billing
summary: How plans, prices and entitlements are set, how Stripe Checkout and the webhook keep subscriptions in sync, and how to test payments in Stripe test mode.
section: Billing
covers-features: billing
covers-screens: /organisation/billing
covers-tools: get_my_subscription, get_pricing
covers-api: Billing
covers-env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PRO, STRIPE_PRICE_TEAM, STRIPE_PRICE_PRO_YEARLY, STRIPE_PRICE_TEAM_YEARLY, STRIPE_USAGE_PRICE_PRO, STRIPE_USAGE_PRICE_TEAM, STRIPE_AUTOMATIC_TAX, STRIPE_TAX_ID_COLLECTION
sources: apps/server/src/modules/billing/**, packages/contracts/src/billing.ts, apps/web/src/features/billing/**
---

Each organisation is on a plan, and organisations pay through Stripe. You define plans and what they unlock in one file; Stripe holds the prices charged. Owners and admins subscribe in Stripe Checkout and manage their card, plan and cancellation in Stripe's Customer Portal. Billing is optional: without Stripe keys every organisation is on Free.

::video{demo="billing" title="Stripe billing"}

## The example plans

The starter ships three plans as a starting point:

| Plan | Price shown | Trial | Seats | Projects | Features |
| --- | --- | --- | --- | --- | --- |
| Free | £0 | None | 1 | 3 | None |
| Pro | £15 a month, or £150 a year | 14 days | 5 | 25 | API access |
| Team | £8 a seat a month, or £80 a seat a year | 14 days | Up to 100, billed per seat | No limit | API access, priority support, audit log |

Plans, their descriptions, trial lengths and entitlements live in `packages/contracts/src/billing.ts`, which both the API and the web app read. The price there is a label for your pricing page. The amount actually charged comes from the Stripe price, and Checkout shows it. The trial applies to an organisation's first subscription.

A plan is either flat or priced per seat. A per-seat plan's Checkout charges for every member (and is refused if the team is already past the plan's cap), and adding or removing a member changes the subscription's quantity in Stripe, prorated. The quantity shown as paid is the one Stripe confirms through the webhook. Only the plan's current per-seat price follows the team: subscribers kept on an older flat price stay on it unchanged.

While billing is on, seats are enforced: members and open invitations each take one, and a new invitation past the plan's seats is refused with a message pointing to a plan with more. Invitations sent earlier can still be accepted, unless a move to a plan with fewer seats leaves no seat for them: then the newest open invitations are cancelled. Owners see seats used and paid on the billing page, and are told plainly if Stripe kept refusing a seat change. Without Stripe keys nothing is limited, and seat changes are recorded so they can reach Stripe later.

> The project limit and features are defined and served to your code, but the starter doesn't enforce them. Apply them where your app creates projects. Check them on the server.

## Monthly or yearly

A paid plan can have a monthly price, a yearly price, or both. Where a plan has both, the pricing page, paywalls and the billing page offer **Monthly** and **Yearly**, and show what a year saves against twelve monthly payments ("Save 16%"), worked out from the two prices and rounded down. A plan gives the same seats, projects and features whichever price is paid.

A pricing card's button keeps what the visitor picked. Choose **Yearly**, then **Start free trial** on Pro, and sign-up says "then checkout for Pro, billed yearly"; after naming their workspace they're at Stripe's checkout for Pro's yearly price. Someone already signed in goes straight there. Where checkout can't open (payments aren't connected yet, or the workspace is already on the plan), the billing page opens with the plan picked and says why. Checkout only opens by itself when the button was clicked in the same tab: a link to the billing page with a plan in it, from an email or a bookmark, shows the plan and the workspace with a **Continue to checkout** button instead.

On the starter's own demo the plans are samples of how your product would bill: the starter itself is free. Sign-up, onboarding, the billing page and Stripe's checkout each say "Sample plan: this is how your customers would subscribe." That's because the demo sets `DEMO_EMAIL` for its read-only login. Your own product leaves it unset, so the line never shows. The read-only demo account can't buy a plan: a pricing card sends it to sign-up instead.

Owners and admins of an organisation paying monthly can **Switch to yearly** on the billing page. The starter asks Stripe to make the change, and the page shows it once Stripe's webhook confirms it, usually within seconds. A paid month starts the year on the day of the switch: Stripe takes the unused part of the month off the first yearly payment and charges the rest to the card on file straight away, or changes nothing if the card is declined. A free trial carries on, and the first yearly payment is taken when it ends.

A week before a monthly renewal, the starter offers the yearly price, at most once a year: owners get an email if email is set up, and the billing page shows the offer until the renewal or until someone chooses **Not now**.

A store order paid for in monthly payments is a Stripe subscription too, but never an organisation's plan: the webhook hands its payments to the store, and they don't change anyone's plan or seats. See [Payment plans](/docs/the-store#payment-plans).

On Team paid yearly, a member who joins is charged straight away for the rest of the year, and one who leaves is credited on the next invoice. Usage allowances stay monthly on a yearly price: the year is counted a month at a time from its start. Gift memberships are priced from the monthly price, and affiliates earn on yearly payments within their commission months as on monthly ones.

## Usage-based billing

Plans can include usage of a meter each billing period, declared beside the plans in the same file. The example meter is API calls:

| Plan | API calls included | Past that |
| --- | --- | --- |
| Free | None | Refused |
| Pro | 10,000 a period | Refused until the next period |
| Team | 100,000 a period | £0.50 per 1,000, billed by Stripe |

Count usage on the server with `billing.recordUsage(organizationId, "apiCalls", quantity, key)`, or put `meterUsage("apiCalls")` on a route of your own. Each recording counts once per key and is stored before anything else happens; a timer then sends it to Stripe as a meter event, retrying until Stripe accepts it, so a slow or failing Stripe never holds up a request. A plan that caps a meter answers 402 once it's used up, with a message naming the plan that gives more.

Every member sees usage against what's included on the billing page, with any overage so far and where the period is heading at this rate. At 80% and 100%, owners and admins see a banner, and owners get an email if email is set up. To charge for overage, create a Stripe meter and a usage-based price for each plan that pays as it goes, and set `STRIPE_USAGE_PRICE_TEAM` (and `STRIPE_USAGE_PRICE_PRO` if Pro has one): Checkout adds it to new subscriptions. Without Stripe keys nothing is refused and usage stays local.

## Connect Stripe

Billing switches on when the server has both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Without both, the billing page says billing is switched off, checkout and the portal answer 503, and the server logs which keys are missing. Plans already stored keep resolving, so losing the keys never drops paying organisations to Free.

| Variable | Holds |
| --- | --- |
| `STRIPE_SECRET_KEY` | A secret or restricted key. `sk_test_...` until you go live. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of your webhook endpoint. |
| `STRIPE_PRICE_PRO` | The Stripe price id for Pro. |
| `STRIPE_PRICE_TEAM` | The Stripe price id for Team. |
| `STRIPE_PRICE_PRO_YEARLY` | Pro's yearly Stripe price id, if it's sold yearly. |
| `STRIPE_PRICE_TEAM_YEARLY` | Team's yearly Stripe price id, if it's sold yearly. |

A price variable can hold several ids separated by commas. Checkout offers the first; the others keep existing subscribers on older prices mapped to the plan. A plan with no price isn't offered. The yearly label shown on the pricing page is the plan's `yearlyPrice` in `billing.ts`; set it to `null` for a plan you don't sell yearly.

## Test it in Stripe test mode

1. In Stripe test mode, create a recurring price for Pro and one for Team, in GBP like the labels (or change `planCurrency` and the labels to yours). Put their ids in `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` in `apps/server/.env`. To sell them yearly too, create a yearly price for each in the same currency and put the ids in `STRIPE_PRICE_PRO_YEARLY` and `STRIPE_PRICE_TEAM_YEARLY`.
2. Set `STRIPE_SECRET_KEY` to your `sk_test_...` key.
3. Forward webhooks to your local API with the Stripe CLI:

   ```bash
   stripe listen --forward-to localhost:4301/api/billing/webhook
   ```

4. Set `STRIPE_WEBHOOK_SECRET` to the `whsec_...` it prints, and restart the server.
5. Open an organisation's billing page, choose a plan and pay with a Stripe test card. The plan turns active once the webhook arrives.

## What your customers see

Billing is a tab of organisation settings, at `/organisation/billing`. It shows the active organisation's current plan and whether it's paid yearly, the plan cards (with Monthly and Yearly where both are sold), **Switch to yearly** for a monthly subscription, **Manage billing** (the Customer Portal), recent invoices and alerts. Owners and admins see the tab and change the plan; everyone sees the plan at the top of organisation settings. Links to the old address, `/organisations/<id>/billing`, still work and switch to that organisation first.

If you give a license key with a plan (see [License keys](/docs/license-keys)), the page shows the workspace's key too, with **Copy** and the devices it's on.

After Checkout succeeds, the page checks every 2 seconds for up to a minute until the webhook has recorded the plan. If a payment fails, owners and admins of the organisation see a banner on other pages too. A subscription that is `past_due` keeps its plan while Stripe retries the card.

## The webhook is the source of truth

Only Stripe's webhook writes subscription state. No request from the browser can set a plan. Each event is verified against its signature, recorded once, and applied in one transaction, so a redelivered event changes nothing and an older event arriving late can't roll a subscription back. If anything fails, nothing is recorded, the webhook answers 500 and Stripe retries.

The webhook also keeps each change to a subscription's status, plan, price or seats, and the reason a subscriber picks when cancelling in Stripe's portal. Admin → Analytics → Revenue reads those for MRR, churn and revenue by plan; see [Analytics and the audience](/docs/analytics-and-the-audience#revenue).

When you go live, add a webhook endpoint in Stripe at `https://<your domain>/api/billing/webhook` on API version `2026-10-28.endive`, for exactly these events:

- `checkout.session.completed`
- `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- `invoice.paid`, `invoice.payment_failed`
- `charge.refunded`, `charge.dispute.closed`
- `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, for the store and gift memberships
- `payment_intent.succeeded`, `payment_intent.canceled`, for event tickets that need your yes (their card is authorised first and charged when you approve)

## Go live

1. In Stripe live mode, create the live prices and set `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` on `server`, and the yearly ones in `STRIPE_PRICE_PRO_YEARLY` and `STRIPE_PRICE_TEAM_YEARLY` if you sell them.
2. Add the webhook endpoint above and set its `STRIPE_WEBHOOK_SECRET`.
3. Set `STRIPE_SECRET_KEY` to your `sk_live_...` or `rk_live_...` key and redeploy.
4. In the Customer Portal settings, allow payment method updates, cancellation and switching between the paid prices.
5. Subscribe once and check the endpoint's delivery log shows 200s. The server warns if a live key is set outside production.

To change a price later, create the new price in Stripe, put its id first in the variable with the old id after a comma, update the label in `billing.ts`, and allow the new price in the Customer Portal.

Paid invoices also drive affiliate commissions. See [The affiliate programme](/docs/the-affiliate-program). A gift membership's payment has no invoice, so it earns no commission. See [Gift memberships](/docs/gift-memberships).

## Agents

Through [agents and the API](/docs/agents-and-the-api):

- anyone's agent, signed in or not, can read your plans (`get_pricing`): each plan's name, description, price label and yearly label, whether it's flat or per seat, its trial, and its seats, projects and features, with whether billing is on and which plans can be bought yearly. The prices are the labels in `billing.ts`, not the amounts Stripe charges;
- a signed-in member's agent can read an organisation's billing (`get_my_subscription`): its plan and entitlements, the subscription's status, whether it's paid monthly or yearly, trial end, period end and any cancellation, whether a payment failed, seats used and paid, usage this period, and the plans that can be bought. It reads the organisation they're working in, or their first, unless the agent names one, and it's refused for an organisation they aren't a member of.

Both only read. Choosing or changing a plan stays in Checkout and the Customer Portal.
