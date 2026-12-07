/*
 * The starter's own demo, starter.withseismic.com, is free and its code is
 * on GitHub (DECISIONS, 2026-12-07), so its plans in billing.ts are samples
 * of how a buyer's own product bills: sign-up, onboarding, Billing and
 * Stripe Checkout say so, and a new account's dashboard points to the code.
 *
 * A site is the demo when its server has DEMO_EMAIL set, the shared
 * read-only login only the demo offers. The server reads that itself (the
 * Checkout note) and tells the web app in `GET /api/billing/plans`
 * (`samples`). A copy without DEMO_EMAIL sells its plans as its own.
 */

/** What sign-up, onboarding and Stripe Checkout say of the plan picked. */
export const samplePlanNote =
  "Sample plan: this is how your customers would subscribe.";

/** What Billing says over its plans. */
export const samplePlansNote =
  "Sample plans: this is how your customers would subscribe.";
