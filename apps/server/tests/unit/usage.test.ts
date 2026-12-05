import assert from "node:assert/strict";
import test from "node:test";
import {
  liftingPlan,
  meterAllowance,
  overageCost,
  usageCrossed,
  usageLevel,
  usageLimitMessage,
} from "@repo/contracts";
import type Stripe from "stripe";
import { readEnvironment } from "../../src/config/env.js";
import { planItem, usagePrices } from "../../src/modules/billing/config.js";
import type { SubscriptionRow } from "../../src/modules/billing/queries.js";
import { createStripeGateway } from "../../src/modules/billing/stripe.js";
import { retryAfter, usagePeriod } from "../../src/modules/billing/usage.js";

const base = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  LOG_LEVEL: "silent",
};

test("a meter warns at 80%, is used up at 100%, and prices what's past it", () => {
  assert.equal(usageLevel(7_999, 10_000), "ok");
  assert.equal(usageLevel(8_000, 10_000), "warning");
  assert.equal(usageLevel(10_000, 10_000), "exhausted");
  assert.equal(usageLevel(5_000_000, null), "ok");
  assert.equal(usageCrossed(7_999, 8_000, 10_000), "warning");
  assert.equal(usageCrossed(8_000, 8_001, 10_000), null);
  assert.equal(usageCrossed(7_000, 12_000, 10_000), "exhausted");
  assert.equal(usageCrossed(0, 1, null), null);
  const team = meterAllowance("team", "apiCalls");
  assert.equal(overageCost(50_000, team), 2_500);
  assert.equal(overageCost(1, team), 0);
  assert.equal(overageCost(0, team), 0);
  assert.equal(overageCost(50_000, meterAllowance("pro", "apiCalls")), 0);
});

test("a capped meter's message names the plan that lifts it", () => {
  assert.equal(liftingPlan("free", "apiCalls"), "pro");
  assert.equal(liftingPlan("pro", "apiCalls"), "team");
  assert.equal(liftingPlan("team", "apiCalls"), null);
  assert.equal(
    usageLimitMessage("pro", "apiCalls"),
    "Pro includes 10,000 calls a billing period, and this organisation has used them. Upgrade to Team in Billing for 100,000 calls a period and more as you go.",
  );
  assert.match(
    usageLimitMessage("free", "apiCalls"),
    /^Free doesn't include api calls\. Upgrade to Pro in Billing for 10,000 calls a period\.$/,
  );
});

test("usage counts in the subscription's period, or the calendar month without one", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  assert.deepEqual(usagePeriod(null, now), {
    start: new Date("2026-12-01T00:00:00Z"),
    end: new Date("2027-01-01T00:00:00Z"),
  });
  const row = (status: string, start: string, end: string) =>
    ({
      status,
      currentPeriodStart: new Date(start),
      currentPeriodEnd: new Date(end),
    }) as SubscriptionRow;
  const live = row("active", "2026-11-20T09:00:00Z", "2026-12-20T09:00:00Z");
  assert.deepEqual(usagePeriod(live, now), {
    start: live.currentPeriodStart,
    end: live.currentPeriodEnd,
  });
  // The renewal's webhook hasn't arrived: the next period, as long as the
  // last one.
  const late = row("active", "2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z");
  assert.deepEqual(usagePeriod(late, now), {
    start: new Date("2026-12-01T00:00:00Z"),
    end: new Date("2026-12-31T00:00:00Z"),
  });
  // An ended subscription counts by the month.
  const ended = row("canceled", "2026-11-20T09:00:00Z", "2026-12-20T09:00:00Z");
  assert.deepEqual(usagePeriod(ended, now), usagePeriod(null, now));
});

test("a yearly price's allowance is a month at a time from the year's start", () => {
  const yearly = (start: string, end: string, interval = "year", count = 1) =>
    ({
      status: "active",
      currentPeriodStart: new Date(start),
      currentPeriodEnd: new Date(end),
      priceInterval: interval,
      priceIntervalCount: count,
    }) as SubscriptionRow;
  const year = yearly("2026-01-31T09:00:00Z", "2027-01-31T09:00:00Z");
  // The same day each month, or the month's last day when it's shorter.
  assert.deepEqual(usagePeriod(year, new Date("2026-02-10T00:00:00Z")), {
    start: new Date("2026-01-31T09:00:00Z"),
    end: new Date("2026-02-28T09:00:00Z"),
  });
  assert.deepEqual(usagePeriod(year, new Date("2026-03-01T00:00:00Z")), {
    start: new Date("2026-02-28T09:00:00Z"),
    end: new Date("2026-03-31T09:00:00Z"),
  });
  // The last month runs to the year's end.
  assert.deepEqual(usagePeriod(year, new Date("2027-01-15T00:00:00Z")), {
    start: new Date("2026-12-31T09:00:00Z"),
    end: new Date("2027-01-31T09:00:00Z"),
  });
  // Every three months is sliced too; a monthly price isn't.
  const quarter = yearly(
    "2026-11-01T00:00:00Z",
    "2027-02-01T00:00:00Z",
    "month",
    3,
  );
  assert.deepEqual(usagePeriod(quarter, new Date("2026-12-04T12:00:00Z")), {
    start: new Date("2026-12-01T00:00:00Z"),
    end: new Date("2027-01-01T00:00:00Z"),
  });
  const month = yearly("2026-11-20T00:00:00Z", "2026-12-20T00:00:00Z", "month");
  assert.deepEqual(usagePeriod(month, new Date("2026-12-04T12:00:00Z")), {
    start: month.currentPeriodStart,
    end: month.currentPeriodEnd,
  });
});

test("a failed report waits a minute, doubling, at most six hours", () => {
  assert.equal(retryAfter(1), 60_000);
  assert.equal(retryAfter(2), 120_000);
  assert.equal(retryAfter(4), 480_000);
  assert.equal(retryAfter(40), 6 * 60 * 60 * 1000);
});

test("usage reaches Stripe as a meter event, and checkout adds the plan's metered price", async () => {
  const env = readEnvironment({
    ...base,
    STRIPE_PRICE_PRO: "price_pro",
    STRIPE_USAGE_PRICE_PRO: "price_usage_pro",
    STRIPE_USAGE_PRICE_TEAM: "price_usage_team, price_usage_team_old",
  });
  const usage = usagePrices(env);
  assert.deepEqual(usage, {
    pro: ["price_usage_pro"],
    team: ["price_usage_team", "price_usage_team_old"],
  });
  // A metered item is never the plan's.
  const metered = { id: "si_usage", price: { id: "price_usage_pro" } };
  const plan = { id: "si_plan", price: { id: "price_pro" } };
  assert.equal(
    planItem(
      {
        pro: { month: ["price_pro"], year: [] },
        team: { month: [], year: [] },
      },
      [metered, plan],
    ),
    plan,
  );

  const calls: unknown[] = [];
  const stripe = {
    billing: {
      meterEvents: {
        async create(...args: unknown[]) {
          calls.push(["meterEvent", ...args]);
          return {};
        },
      },
    },
    checkout: {
      sessions: {
        async create(params: unknown) {
          calls.push(["checkout", params]);
          return { url: "https://checkout.stripe.com/c/pay/cs_test" };
        },
      },
    },
  } as unknown as Stripe;
  const gateway = createStripeGateway(stripe);
  await gateway.reportUsage?.({
    eventName: "api_calls",
    customerId: "cus_1",
    value: 25,
    identifier: "usage-event-1",
    timestamp: new Date("2026-12-04T12:00:00.900Z"),
  });
  assert.deepEqual(calls[0], [
    "meterEvent",
    {
      event_name: "api_calls",
      payload: { stripe_customer_id: "cus_1", value: "25" },
      identifier: "usage-event-1",
      timestamp: Math.floor(Date.parse("2026-12-04T12:00:00Z") / 1000),
    },
    { idempotencyKey: "usage-usage-event-1" },
  ]);
  await gateway.createCheckout({
    customerId: "cus_1",
    priceId: "price_pro",
    organizationId: "org_1",
    userId: "user_1",
    plan: "pro",
    quantity: 1,
    trialDays: 0,
    usagePriceIds: usage.pro,
    successUrl: "http://localhost:4300/ok",
    cancelUrl: "http://localhost:4300/no",
  });
  const [, params] = calls[1] as [string, { line_items: unknown }];
  assert.deepEqual(params.line_items, [
    { price: "price_pro", quantity: 1 },
    { price: "price_usage_pro" },
  ]);
});
