import assert from "node:assert/strict";
import test from "node:test";
import {
  bundleItemInputSchema,
  fairUpgradePrice,
  firstPeriodTitle,
  planItemTitle,
  planTermEnd,
} from "@repo/contracts";
import type Stripe from "stripe";
import { storeOneTimeOf } from "../../src/modules/billing/webhook.js";

// The fair upgrade price (PRD 93, part D2): the bundle's price less what
// the buyer paid for what they own, never below the floor, never above
// the price.
test("the fair upgrade price takes off what was paid, down to the floor", () => {
  // Owns nothing: the price.
  assert.equal(fairUpgradePrice(4000, 0, 0), 4000);
  // Owns some: the price less what they paid.
  assert.equal(fairUpgradePrice(4000, 900, 0), 3100);
  // Owns everything, paid more than the bundle: the floor.
  assert.equal(fairUpgradePrice(4000, 5200, 0), 0);
  assert.equal(fairUpgradePrice(4000, 5200, 1500), 1500);
  // The floor holds even when they paid little.
  assert.equal(fairUpgradePrice(4000, 900, 3500), 3500);
  // A floor above the price is the price.
  assert.equal(fairUpgradePrice(4000, 900, 9000), 4000);
  // A refund that left a negative amount paid takes nothing off.
  assert.equal(fairUpgradePrice(4000, -300, 0), 4000);
});

test("a plan item's names", () => {
  assert.equal(planItemTitle("pro", 1), "1 month of Pro");
  assert.equal(planItemTitle("team", 12), "12 months of Team");
  assert.equal(planItemTitle("pro", null), "Pro membership");
  assert.equal(firstPeriodTitle("pro"), "Pro, first period");
  assert.equal(firstPeriodTitle("gone"), "gone, first period");
});

test("a prepaid term ends the same day that many months on, or the month's last", () => {
  const at = (iso: string, months: number) =>
    planTermEnd(new Date(iso), months).toISOString();
  assert.equal(at("2026-12-02T10:30:00.000Z", 3), "2027-03-02T10:30:00.000Z");
  assert.equal(at("2026-01-31T00:00:00.000Z", 1), "2026-02-28T00:00:00.000Z");
  assert.equal(at("2027-12-31T08:00:00.000Z", 2), "2028-02-29T08:00:00.000Z");
  assert.equal(at("2026-05-15T00:00:00.000Z", 36), "2029-05-15T00:00:00.000Z");
  // Back to back, a term's end is the next one's start.
  const first = planTermEnd(new Date("2026-01-31T00:00:00.000Z"), 1);
  assert.equal(planTermEnd(first, 1).toISOString(), "2026-03-28T00:00:00.000Z");
});

test("a bundle's plan item: one plan, months only of a plan, 1 to 36", () => {
  const parse = (input: unknown) => bundleItemInputSchema.safeParse(input);
  assert.ok(parse({ plan: "pro", months: 3 }).success);
  assert.ok(parse({ plan: "team" }).success);
  assert.equal(parse({ plan: "pro", months: 0 }).success, false);
  assert.equal(parse({ plan: "pro", months: 37 }).success, false);
  assert.equal(parse({ plan: "free", months: 1 }).success, false);
  assert.equal(parse({ productId: "p", months: 2 }).success, false);
  assert.equal(parse({ plan: "pro", productId: "p" }).success, false);
  assert.equal(parse({ plan: "pro", quantity: 2 }).success, false);
});

// The share of a subscription's first invoice a bundle's one-time price
// paid, which the subscription commission leaves out.
test("the store's one-time part of a first invoice, net of tax", () => {
  const invoice = (
    changes: Partial<Stripe.Invoice>,
    metadata: Record<string, string> | null = {
      storeOrderId: "order-1",
      storeOneTime: "5000",
    },
  ) =>
    ({
      billing_reason: "subscription_create",
      subtotal: 6900,
      parent: metadata
        ? { subscription_details: { metadata } }
        : { subscription_details: null },
      ...changes,
    }) as Stripe.Invoice;
  // No tax: the one-time part as it is.
  assert.equal(storeOneTimeOf(invoice({}), 6900), 5000);
  // Net of tax: its share of what's left.
  assert.equal(
    storeOneTimeOf(invoice({}), 5750),
    Math.round(5750 * (5000 / 6900)),
  );
  // Never more than the net.
  assert.equal(storeOneTimeOf(invoice({ subtotal: 4000 }), 3000), 3000);
  // A renewal, a subscription without a bundle, nothing paid: none.
  assert.equal(
    storeOneTimeOf(invoice({ billing_reason: "subscription_cycle" }), 6900),
    0,
  );
  assert.equal(storeOneTimeOf(invoice({}, null), 6900), 0);
  assert.equal(storeOneTimeOf(invoice({}, { storeOneTime: "5000" }), 6900), 0);
  assert.equal(storeOneTimeOf(invoice({}), 0), 0);
});
