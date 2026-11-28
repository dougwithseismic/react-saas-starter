---
title: Analytics
summary: Product analytics through PostHog from the server and the browser, which events are sent, how to add one, and how it behaves without a key.
area: Platform
order: 13
---

## What it does

The app reports what people do (sign-ups, organisations, invitations, checkouts, payments,
affiliate referrals) to [PostHog](https://posthog.com), so you can see funnels and retention.
Server events record facts the server is sure of; browser events record page views and
completed actions. Both use the same user id, so PostHog joins them.

Analytics is optional. With no project key nothing is sent and nothing breaks.

## How it works

### Server

`apps/server/src/modules/analytics/analytics.ts` defines the `AnalyticsSink` interface
(`capture`, `identify`, `shutdown`) and `createAnalytics(env, logger)`:

- No `POSTHOG_PROJECT_KEY`: it returns `noopAnalytics`, which does nothing.
- With a key: a `posthog-node` client on `POSTHOG_HOST` (default `https://us.i.posthog.com`),
  with GeoIP off and a 10-second timeout.
- `protectAnalytics` wraps every sink. It keeps only the properties declared in
  `AnalyticsProperties` (`organizationId`, `role`, `plan`, `affiliateId`, `currency`, integer
  `amount`) and turns any thrown error into a log warning. Analytics never fails a request.
- Event names are the `AnalyticsEvent` union, so a typo is a type error.

`apps/server/src/index.ts` creates one sink and passes it to auth, billing and affiliates. On
shutdown it calls `analytics.shutdown()` to flush. Billing and affiliate events are held until
the webhook transaction commits, so a rolled-back or redelivered Stripe event sends nothing.

| Event | Sent from | When |
| --- | --- | --- |
| `account.created` (and `identify`) | `modules/auth/auth.ts` | a user is created |
| `account.updated`, `account.deleted` | `modules/auth/auth.ts` | user row updated or deleted |
| `session.created`, `session.deleted` | `modules/auth/auth.ts` | sign-in, sign-out, revoke |
| `organization.created`, `.updated`, `.deleted` | `modules/organizations/plugin.ts` | organisation changes |
| `organization.member_added`, `.member_removed`, `.member_role_updated` | same | member changes |
| `organization.invitation_created`, `_accepted`, `_cancelled`, `_rejected` | same | invitation changes |
| `billing.checkout_started` | `modules/billing/service.ts` | Checkout session created |
| `billing.subscribed` | `modules/billing/webhook.ts` | `checkout.session.completed` |
| `billing.cancelled` | same | `customer.subscription.deleted` |
| `billing.payment_failed` | same | `invoice.payment_failed` |
| `affiliate.referred_signup` | `modules/affiliates/referrals.ts` | sign-up through an affiliate |
| `affiliate.referred_subscription` | `modules/affiliates/commissions.ts` | a referred organisation's first payment |
| `affiliate.commission_earned` | same | a commission above 0 is written |

Webhook events have no signed-in user. They are sent as the user who started checkout (from
Stripe metadata), or as `organization:<id>` when that isn't known.

### Browser

`apps/web/src/lib/analytics-core.ts` holds a provider-neutral `createClientAnalytics` with
plugins. `track` drops any property whose name matches
`password|token|secret|email|authorization|cookie`, and any non-scalar value. A failing plugin
never blocks the others. `analyticsPath` replaces invitation and organisation ids in paths with
`:id`.

`apps/web/src/lib/analytics.ts` exports the `analytics` singleton. When
`VITE_POSTHOG_PROJECT_KEY` is set it lazy-loads `posthog-js` with autocapture, automatic page
views, page-leave, session recording and performance capture off, and
`person_profiles: "identified_only"`. Its `before_send` strips sensitive keys and query strings
from URL properties. Each event gets `source: "client"`.

Identity: `Root` in `app/router.tsx` calls `analytics.identify(user.id)` when the session
loads. `analytics.reset()` runs on sign-out, account deletion, revoking the current session and
when another tab signs in or out (`lib/auth-events.ts`).

| Event | Sent from | When |
| --- | --- | --- |
| `$pageview` (`path`, `$current_url`) | `app/router.tsx` | each new pathname, after the session query resolves |
| `auth_flow_completed` (`action`) | `features/auth/forms.tsx` | sign-in, sign-up, reset request or reset done |
| `signed_out` | `app/router.tsx` | sign-out |
| `account_action_completed` | `features/account/page.tsx` | any account change succeeds |
| `organisation_action_completed` | `features/organisations/page.tsx` | any organisation change succeeds |
| `billing_plans_viewed` (`plan`) | `features/billing/page.tsx` | the billing page loads |
| `affiliate_referral_visit` | `app/router.tsx` via `captureReferral` | the server accepts a `?ref=` code |
| `affiliate_applied` | `features/affiliates/page.tsx` | an affiliate application is sent |

### Running without a key

| Unset | Effect |
| --- | --- |
| `POSTHOG_PROJECT_KEY` (server) | `noopAnalytics`; no server events, no warning |
| `VITE_POSTHOG_PROJECT_KEY` (web) | no plugin is added and `posthog-js` is never loaded |

Browser values are compiled into the build (`VITE_` prefix), so change them and rebuild. Use the
public project key only. `POSTHOG_HOST` and `VITE_POSTHOG_HOST` default to
`https://us.i.posthog.com`; point both at the same project's ingestion host.

## Where it lives

- `apps/server/src/modules/analytics/analytics.ts`: `AnalyticsEvent`, `AnalyticsProperties`,
  `AnalyticsSink`, `noopAnalytics`, `createAnalytics`, `protectAnalytics`.
- `apps/server/src/config/env.ts`: `POSTHOG_PROJECT_KEY`, `POSTHOG_HOST`.
- `apps/web/src/lib/analytics-core.ts`: `createClientAnalytics`, `sanitizeProperties`, `analyticsPath`.
- `apps/web/src/lib/analytics.ts`: the `analytics` singleton and the PostHog plugin.
- `apps/web/.env.example`: `VITE_POSTHOG_PROJECT_KEY`, `VITE_POSTHOG_HOST`.

## Change it

### Add a server event

1. Add the name to the `AnalyticsEvent` union in `modules/analytics/analytics.ts`. Follow the
   `area.past_tense` pattern, for example `project.created`.
2. If it needs a new property, add it to `AnalyticsProperties` and copy it through in
   `protectAnalytics`; anything not copied there is dropped.
3. Take an `AnalyticsSink` in your module's factory (default `noopAnalytics`) and pass the
   real one from `apps/server/src/index.ts`.
4. Call `analytics.capture("project.created", userId, { organizationId })` after the write
   succeeds. Inside a billing listener, use `context.afterCommit(() => ...)` instead.

### Add a browser event

1. Call `analytics.track("project_created", { plan })` from `apps/web/src/lib/analytics`
   in the mutation's `onSuccess`. Use `snake_case`.
2. Send scalar values only, never emails, tokens or raw URLs with ids.

### Use another provider

1. Server: return a different `AnalyticsSink` from `createAnalytics`; keep `protectAnalytics`.
2. Web: replace the PostHog block in `lib/analytics.ts` with another `analytics.use(...)`
   plugin. Feature code does not change.

## Rules

- No personal data in events: no emails, names, tokens or full URLs. The filters are a safety
  net, not a licence.
- Analytics never blocks or fails a user action.
- Events from Stripe webhooks go out after commit, once per Stripe event.
- Browser keys are public project keys, never a personal API key.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/providers.test.ts`: payload
  forwarding, provider failures and dropped properties.
- `pnpm --filter @repo/web exec vitest run tests/analytics.test.ts tests/posthog.test.ts`:
  property filtering, identity reset, plugin isolation, disabled without a key.
- With keys set, run `pnpm dev`, sign up and create an organisation, then look in PostHog's
  activity view for `account.created`, `organization.created` and `$pageview` on one person.
  Sign out and check the next events are anonymous.
