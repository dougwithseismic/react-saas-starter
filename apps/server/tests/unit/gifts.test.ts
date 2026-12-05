import assert from "node:assert/strict";
import test from "node:test";
import {
  deferredBillingMinMs,
  deferredBillingStart,
  giftAmount,
  giftCheckoutInputSchema,
  giftPlanIds,
  giftTitle,
  prepaidRenewable,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { loggedPath } from "../../src/middleware/request-log.js";
import { createGifts } from "../../src/modules/billing/gifts.js";

const day = 864e5;

test("a gift costs the plan's monthly price times its months", () => {
  assert.equal(giftAmount(1200, 1), 1200);
  assert.equal(giftAmount(1200, 3), 3600);
  assert.equal(giftAmount(1200, 12), 14400);
});

test("only flat plans are given, and titles read naturally", () => {
  assert.deepEqual(giftPlanIds, ["pro"]);
  assert.equal(giftTitle("pro", 1), "1 month of Pro");
  assert.equal(giftTitle("pro", 6), "6 months of Pro");
});

test("a gift's checkout input takes the four terms and an address", () => {
  const base = {
    plan: "pro",
    recipientEmail: "sam@example.com",
    fromName: "Ada",
  };
  assert.ok(giftCheckoutInputSchema.safeParse({ ...base, months: 3 }).success);
  assert.equal(
    giftCheckoutInputSchema.safeParse({ ...base, months: 2 }).success,
    false,
  );
  assert.equal(
    giftCheckoutInputSchema.safeParse({
      ...base,
      months: 1,
      recipientEmail: "sam",
    }).success,
    false,
  );
  assert.equal(
    giftCheckoutInputSchema.safeParse({ ...base, months: 1, fromName: " " })
      .success,
    false,
  );
});

test("a prepaid term can be renewed in its last week, first paid when it ends", () => {
  const at = new Date("2026-12-04T12:00:00Z");
  assert.equal(prepaidRenewable(new Date(at.getTime() + 8 * day), at), false);
  assert.equal(prepaidRenewable(new Date(at.getTime() + 7 * day), at), true);
  assert.equal(prepaidRenewable(new Date(at.getTime() + 60_000), at), true);
  assert.equal(prepaidRenewable(new Date(at.getTime() - 60_000), at), false);
  // Billing starts when the term ends, or 48 hours on at the soonest
  // (Stripe's least trial_end), so nothing is paid twice.
  const ends = new Date(at.getTime() + 5 * day);
  assert.equal(deferredBillingStart(ends, at).getTime(), ends.getTime());
  const soon = new Date(at.getTime() + day);
  assert.equal(
    deferredBillingStart(soon, at).getTime(),
    at.getTime() + deferredBillingMinMs,
  );
});

test("a gift's link is its id signed with the server's secret", () => {
  const options = {
    env: {
      APP_ORIGIN: "https://example.com",
      APP_NAME: "Starter",
      BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    },
    enabled: false,
    gateway: null,
    prices: { pro: { month: [], year: [] }, team: { month: [], year: [] } },
    logger: { warn() {}, error() {} },
    sendEmail: null,
    billingUrl: () => "",
    stripeCall: <T>(work: () => Promise<T>) => work(),
  };
  const gifts = createGifts(null as unknown as Database, options);
  const url = gifts.redeemUrl("gift-1");
  assert.match(url, /^https:\/\/example\.com\/gift\/gift-1\.[\w-]+$/);
  const token = url.split("/gift/")[1] ?? "";
  assert.equal(gifts.giftIdOf(token), "gift-1");
  assert.equal(gifts.giftIdOf(`gift-2.${token.split(".")[1]}`), null);
  assert.equal(gifts.giftIdOf("gift-1"), null);
  assert.equal(gifts.giftIdOf(`${token}.extra`), null);
  // Another secret signs differently.
  const other = createGifts(null as unknown as Database, {
    ...options,
    env: {
      ...options.env,
      BETTER_AUTH_SECRET: "another-secret-of-thirty-two-characters!",
    },
  });
  assert.equal(other.giftIdOf(token), null);
});

test("a gift's link is logged without its token", () => {
  const token = "gift_abc123.c2lnbmF0dXJl";
  assert.equal(loggedPath(`/gift/${token}`), "/gift/:token");
  assert.equal(
    loggedPath(`/api/gifts/redeem/${token}`),
    "/api/gifts/redeem/:token",
  );
  // Buying, the giver's gifts and redeeming by body are as they are.
  assert.equal(loggedPath("/gift"), "/gift");
  assert.equal(loggedPath("/gifts"), "/gifts");
  assert.equal(loggedPath("/api/gifts/redeem"), "/api/gifts/redeem");
  assert.equal(loggedPath("/api/gifts/mine"), "/api/gifts/mine");
});
