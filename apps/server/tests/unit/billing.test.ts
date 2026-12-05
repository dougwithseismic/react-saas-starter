import assert from "node:assert/strict";
import test from "node:test";
import {
  entitlementsFor,
  hasFeature,
  isPaymentFailing,
  isPerSeat,
  labelAmount,
  plans,
  planYearlySaving,
  priceParts,
  resolvePlan,
  roomierPlan,
  seatCheckoutMessage,
  seatLimitMessage,
  withinLimit,
  yearlySaving,
} from "@repo/contracts";
import { createDatabase, type Database } from "@repo/db";
import type Stripe from "stripe";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  billedInterval,
  checkoutPrice,
  missingBillingSettings,
  missingStoreCheckoutSettings,
  planForPrice,
  planIntervals,
  planItem,
  planPrices,
  priceRole,
} from "../../src/modules/billing/config.js";
import type { SubscriptionRow } from "../../src/modules/billing/queries.js";
import { createSeats } from "../../src/modules/billing/seats.js";
import {
  type BillingGateway,
  createStripeGateway,
} from "../../src/modules/billing/stripe.js";
import { switchable } from "../../src/modules/billing/yearly.js";

const base = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  LOG_LEVEL: "silent",
};

test("plans resolve from the subscription status and grant shared entitlements", () => {
  assert.equal(resolvePlan(null), "free");
  assert.equal(resolvePlan({ plan: "pro", status: "active" }), "pro");
  assert.equal(resolvePlan({ plan: "team", status: "trialing" }), "team");
  // Stripe is still retrying the payment, so the plan stays.
  assert.equal(resolvePlan({ plan: "pro", status: "past_due" }), "pro");
  for (const status of ["unpaid", "canceled", "incomplete", "paused"])
    assert.equal(resolvePlan({ plan: "pro", status }), "free", status);
  assert.equal(resolvePlan({ plan: null, status: "active" }), "free");
  assert.equal(resolvePlan({ plan: "enterprise", status: "active" }), "free");
  const free = entitlementsFor("free");
  const team = entitlementsFor("team");
  assert.equal(hasFeature(free, "apiAccess"), false);
  assert.equal(hasFeature(team, "auditLog"), true);
  assert.equal(withinLimit(free, "seats", 2), false);
  assert.equal(withinLimit(team, "projects", 10_000), true);
  team.features.pop();
  assert.equal(hasFeature(entitlementsFor("team"), "auditLog"), true);
});

test("plans are flat or per seat, and a full plan points at a roomier one", () => {
  assert.equal(isPerSeat("pro"), false);
  assert.equal(isPerSeat("team"), true);
  assert.deepEqual(priceParts(plans.pro), { amount: "£15", unit: "/month" });
  assert.deepEqual(priceParts(plans.team), {
    amount: "£8",
    unit: "/seat/month",
  });
  // Yearly (PRD 125): the yearly label's, or monthly's for a plan without.
  assert.deepEqual(priceParts(plans.pro, "year"), {
    amount: "£150",
    unit: "/year",
  });
  assert.deepEqual(priceParts(plans.team, "year"), {
    amount: "£80",
    unit: "/seat/year",
  });
  assert.deepEqual(priceParts(plans.free, "year"), priceParts(plans.free));
  assert.equal(roomierPlan("free"), "pro");
  assert.equal(roomierPlan("pro"), "team");
  assert.equal(roomierPlan("team"), null);
  assert.equal(
    seatLimitMessage("pro"),
    "Pro includes 5 seats, and every one is taken by a member or an open invitation. Upgrade to Team in Billing to invite more people.",
  );
  assert.match(seatLimitMessage("team"), /Remove a member or cancel/);
  assert.equal(
    seatCheckoutMessage("team", 150),
    "Team bills up to 100 seats, and this organisation has 150 members. Remove members until there are 100 or fewer, then choose Team again.",
  );
});

test("Switch to yearly leaves a per-seat plan's older flat price alone", () => {
  const prices = {
    pro: { month: ["price_pro", "price_pro_old"], year: ["price_pro_year"] },
    team: {
      month: ["price_seat", "price_flat_old"],
      year: ["price_seat_year"],
    },
  };
  const row = (plan: string, stripePriceId: string) =>
    ({
      plan,
      stripePriceId,
      status: "active",
      priceInterval: "month",
      priceIntervalCount: 1,
      cancelAtPeriodEnd: false,
      cancelAt: null,
      paymentFailedAt: null,
    }) as unknown as SubscriptionRow;
  assert.deepEqual(switchable(prices, row("team", "price_seat")), {
    plan: "team",
    monthlyPriceId: "price_seat",
    yearlyPriceId: "price_seat_year",
  });
  // The flat Team price counts no seats: the per-seat year would bill every
  // member, so it isn't offered.
  assert.equal(switchable(prices, row("team", "price_flat_old")), null);
  // A flat plan's older price is flat either way.
  assert.equal(
    switchable(prices, row("pro", "price_pro_old"))?.yearlyPriceId,
    "price_pro_year",
  );
});

test("only a per-seat plan's first prices follow members, on their own item", async () => {
  const prices = {
    pro: { month: ["price_pro"], year: ["price_pro_year"] },
    team: {
      month: ["price_seat", "price_flat_old"],
      year: ["price_seat_year", "price_seat_year_old"],
    },
  };
  assert.equal(priceRole(prices, "price_seat"), "seat");
  // The first yearly price of a per-seat plan is per seat too (PRD 125).
  assert.equal(priceRole(prices, "price_seat_year"), "seat");
  assert.equal(priceRole(prices, "price_seat_year_old"), null);
  assert.equal(priceRole(prices, "price_flat_old"), null);
  assert.equal(priceRole(prices, "price_pro"), "flat");
  assert.equal(priceRole(prices, "price_pro_year"), "flat");
  assert.equal(priceRole(prices, "price_other"), null);
  assert.equal(priceRole(prices, null), null);
  const addOn = { id: "si_addon", price: { id: "price_addon" } };
  const seat = { id: "si_seat", price: { id: "price_seat" } };
  const old = { id: "si_old", price: { id: "price_flat_old" } };
  assert.equal(planItem(prices, [addOn, seat]), seat);
  assert.equal(planItem(prices, [addOn, old]), old);
  assert.equal(planItem(prices, [addOn]), addOn);
  assert.equal(planItem(prices, []), undefined);

  // Without an item id the gateway finds the plan price's item and changes
  // only that one.
  const updates: unknown[] = [];
  const stripe = {
    subscriptions: {
      async retrieve() {
        return { items: { data: [addOn, seat] } };
      },
      async update(...args: unknown[]) {
        updates.push(args);
      },
    },
  } as unknown as Stripe;
  await createStripeGateway(stripe).updateSeats?.({
    subscriptionId: "sub_1",
    itemId: null,
    priceId: "price_seat",
    quantity: 4,
    invoiceNow: false,
    idempotencyKey: "seats-1",
  });
  // Seats added to a yearly price are invoiced at once (PRD 125).
  await createStripeGateway(stripe).updateSeats?.({
    subscriptionId: "sub_1",
    itemId: "si_seat",
    priceId: "price_seat_year",
    quantity: 5,
    invoiceNow: true,
    idempotencyKey: "seats-2",
  });
  assert.deepEqual(updates, [
    [
      "sub_1",
      {
        items: [{ id: "si_seat", quantity: 4 }],
        proration_behavior: "create_prorations",
      },
      { idempotencyKey: "seats-1" },
    ],
    [
      "sub_1",
      {
        items: [{ id: "si_seat", quantity: 5 }],
        proration_behavior: "always_invoice",
      },
      { idempotencyKey: "seats-2" },
    ],
  ]);
  await assert.rejects(
    createStripeGateway(stripe).updateSeats?.({
      subscriptionId: "sub_1",
      itemId: null,
      priceId: "price_missing",
      quantity: 4,
      invoiceNow: false,
      idempotencyKey: "seats-3",
    }) ?? Promise.resolve(),
  );
});

test("a seat sweep that can't get a connection lets the next one try", async () => {
  let connects = 0;
  const db = {
    $client: {
      async connect() {
        connects += 1;
        throw new Error("timeout exceeded when trying to connect");
      },
    },
  } as unknown as Database;
  const seats = createSeats(db, {
    enabled: true,
    gateway: { async updateSeats() {} } as unknown as BillingGateway,
    prices: {
      pro: { month: ["price_pro"], year: [] },
      team: { month: ["price_seat"], year: [] },
    },
  });
  await assert.rejects(seats.reconcile(), /timeout/);
  await assert.rejects(seats.reconcile(), /timeout/);
  assert.equal(connects, 2);
});

test("a failed payment counts until the subscription ends", () => {
  const failedAt = new Date();
  assert.equal(
    isPaymentFailing({ status: "active", paymentFailedAt: null }),
    false,
  );
  assert.equal(
    isPaymentFailing({ status: "past_due", paymentFailedAt: null }),
    true,
  );
  assert.equal(
    isPaymentFailing({ status: "active", paymentFailedAt: failedAt }),
    true,
  );
  assert.equal(
    isPaymentFailing({ status: "canceled", paymentFailedAt: failedAt }),
    false,
  );
});

test("billing settings are named when missing and prices map to plans", () => {
  const off = readEnvironment(base);
  assert.deepEqual(missingBillingSettings(off), [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
  ]);
  assert.deepEqual(planPrices(off), {
    pro: { month: [], year: [] },
    team: { month: [], year: [] },
  });
  const on = readEnvironment({
    ...base,
    STRIPE_SECRET_KEY: "sk_test_starter",
    STRIPE_WEBHOOK_SECRET: "whsec_starter",
    STRIPE_PRICE_PRO: "price_pro",
    STRIPE_PRICE_TEAM: "price_team_new, price_team_old",
    STRIPE_PRICE_TEAM_YEARLY: "price_team_year",
  });
  assert.deepEqual(missingBillingSettings(on), []);
  // The store's checkout needs the browser's key too.
  assert.deepEqual(missingStoreCheckoutSettings(off), [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PUBLISHABLE_KEY",
  ]);
  assert.deepEqual(missingStoreCheckoutSettings(on), [
    "STRIPE_PUBLISHABLE_KEY",
  ]);
  assert.deepEqual(
    missingStoreCheckoutSettings({
      ...on,
      STRIPE_WEBHOOK_SECRET: undefined,
      STRIPE_PUBLISHABLE_KEY: "pk_test_starter",
    }),
    ["STRIPE_WEBHOOK_SECRET"],
  );
  const prices = planPrices(on);
  assert.deepEqual(prices.team, {
    month: ["price_team_new", "price_team_old"],
    year: ["price_team_year"],
  });
  assert.equal(planForPrice(prices, "price_team_old"), "team");
  assert.equal(planForPrice(prices, "price_team_year"), "team");
  // What checkout offers (PRD 125): the first of each list, either missing.
  assert.equal(checkoutPrice(prices, "team", "year"), "price_team_year");
  assert.equal(checkoutPrice(prices, "pro", "year"), null);
  assert.deepEqual(planIntervals(prices, "team"), ["month", "year"]);
  assert.deepEqual(planIntervals(prices, "pro"), ["month"]);
  assert.deepEqual(planIntervals(planPrices(off), "pro"), []);
  // How a stored subscription bills: as the webhook wrote it, else by the
  // list its price is in.
  const row = {
    plan: "team",
    stripePriceId: "price_team_old",
    priceInterval: null,
    priceIntervalCount: null,
  };
  assert.equal(billedInterval(prices, row), "month");
  assert.equal(
    billedInterval(prices, { ...row, stripePriceId: "price_team_year" }),
    "year",
  );
  assert.equal(
    billedInterval(prices, {
      ...row,
      priceInterval: "year",
      priceIntervalCount: 1,
    }),
    "year",
  );
  assert.equal(
    billedInterval(prices, {
      ...row,
      priceInterval: "month",
      priceIntervalCount: 3,
    }),
    null,
  );
  assert.equal(
    billedInterval(prices, {
      ...row,
      priceInterval: "week",
      priceIntervalCount: 1,
    }),
    null,
  );
  assert.equal(
    billedInterval(prices, { ...row, stripePriceId: "price_x" }),
    null,
  );
  assert.equal(planForPrice(prices, "price_pro"), "pro");
  assert.equal(planForPrice(prices, "price_other"), null);
  assert.equal(planForPrice(prices, null), null);
  assert.throws(() =>
    readEnvironment({ ...base, STRIPE_SECRET_KEY: "pk_test_publishable" }),
  );
  assert.throws(() =>
    readEnvironment({ ...base, STRIPE_PRICE_PRO: "prod_not_a_price" }),
  );
  assert.equal(
    readEnvironment({ ...base, STRIPE_SECRET_KEY: "" }).STRIPE_SECRET_KEY,
    undefined,
  );
});

test("the webhook refuses unsigned, wrongly signed and unconfigured deliveries", async () => {
  const { db, pool } = createDatabase(base.DATABASE_URL);
  try {
    const off = readEnvironment(base);
    const disabled = createApp(db, createAuth(db, off), off);
    const response = await disabled.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=00" },
      body: "{}",
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error.message, /switched off/);
    const on = readEnvironment({
      ...base,
      STRIPE_SECRET_KEY: "sk_test_starter",
      STRIPE_WEBHOOK_SECRET: "whsec_starter",
    });
    const enabled = createApp(db, createAuth(db, on), on);
    const unsigned = await enabled.request("/api/billing/webhook", {
      method: "POST",
      body: "{}",
    });
    assert.equal(unsigned.status, 400);
    const forged = await enabled.request("/api/billing/webhook", {
      method: "POST",
      headers: {
        "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`,
      },
      body: JSON.stringify({ id: "evt_forged", type: "invoice.paid" }),
    });
    assert.equal(forged.status, 400);
    assert.match(
      (await forged.json()).error.message,
      /Invalid Stripe signature/,
    );
  } finally {
    await pool.end();
  }
});

test("a yearly price's saving is worked out from the two prices, never overstated", () => {
  // £150 a year against twelve £15 months is 16.67% less: 16%.
  assert.equal(yearlySaving(1500, 15000), 16);
  assert.equal(planYearlySaving(plans.pro), 16);
  assert.equal(planYearlySaving(plans.team), 16);
  assert.equal(planYearlySaving(plans.free), null);
  // Costing the same or more, or a price of nothing, saves nothing.
  assert.equal(yearlySaving(1000, 12000), null);
  assert.equal(yearlySaving(1000, 13000), null);
  assert.equal(yearlySaving(0, 1000), null);
  // Two months free.
  assert.equal(yearlySaving(1000, 10000), 16);
  assert.equal(yearlySaving(1000, 6000), 50);
  assert.equal(labelAmount("£1,250.50 a year"), 125050);
  assert.equal(labelAmount("€1.250,50 a year"), 125050);
  assert.equal(labelAmount("€15,50 a month"), 1550);
  assert.equal(labelAmount("£1,500 a year"), 150000);
  assert.equal(labelAmount("$9.5/mo"), 950);
  assert.equal(labelAmount("£8 a seat a month"), 800);
  assert.equal(labelAmount("Free"), null);
});
