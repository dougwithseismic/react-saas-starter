import assert from "node:assert/strict";
import test from "node:test";
import {
  affiliateApplicationSchema,
  affiliateCodeSchema,
  affiliateTerms,
  commissionBasisPoints,
  commissionFor,
  decimalAmount,
  monthBounds,
  monthOf,
  monthSchema,
  payoutMinimum,
} from "@repo/contracts";
import type Stripe from "stripe";
import { readEnvironment } from "../../src/config/env.js";
import {
  bearerToken,
  tokenMatches,
} from "../../src/modules/affiliates/access.js";
import { stripeInvoiceUrl } from "../../src/modules/affiliates/commission-table.js";
import {
  addMonths,
  remainingCommission,
  withinCommissionMonths,
} from "../../src/modules/affiliates/commissions.js";
import { referralCode } from "../../src/modules/affiliates/referrals.js";
import { csvCell } from "../../src/modules/affiliates/service.js";
import { invoiceTax } from "../../src/modules/billing/webhook.js";

const invoice = (fields: Record<string, unknown>) =>
  fields as unknown as Stripe.Invoice;

test("the commission is the rate on the amount paid net of tax", () => {
  assert.equal(commissionBasisPoints(affiliateTerms), 2000);
  assert.equal(
    commissionBasisPoints({ ...affiliateTerms, commissionPercent: 12.5 }),
    1250,
  );
  assert.equal(commissionFor(10000, 2000), 2000);
  assert.equal(commissionFor(999, 1250), 125);
  assert.equal(commissionFor(-500, 2000), 0);
  assert.equal(payoutMinimum(affiliateTerms, "USD"), 5000);
  assert.equal(payoutMinimum(affiliateTerms, "jpy"), 0);
});

test("invoice tax counts every tax, scaled to the part paid", () => {
  assert.equal(invoiceTax(invoice({ total: 1900, amount_paid: 1900 })), 0);
  assert.equal(
    invoiceTax(
      invoice({
        total: 12000,
        amount_paid: 12000,
        total_taxes: [{ amount: 1500 }, { amount: 500 }],
      }),
    ),
    2000,
  );
  // A credit balance paid half; half the tax is in what the customer paid.
  assert.equal(
    invoiceTax(
      invoice({
        total: 12000,
        amount_paid: 6000,
        total_taxes: [{ amount: 2000 }],
      }),
    ),
    1000,
  );
  // Older API versions list taxes in total_tax_amounts.
  assert.equal(
    invoiceTax(
      invoice({
        total: 1200,
        amount_paid: 1200,
        total_tax_amounts: [{ amount: 200 }],
      }),
    ),
    200,
  );
});

test("commission months count from the first payment and end a day early", () => {
  assert.equal(
    addMonths(new Date("2026-01-31T10:00:00Z"), 1).toISOString(),
    "2026-02-28T10:00:00.000Z",
  );
  assert.equal(
    addMonths(new Date("2026-11-15T00:00:00Z"), 3).toISOString(),
    "2027-02-15T00:00:00.000Z",
  );
  const first = new Date("2026-03-01T09:00:05Z");
  // The twelfth monthly payment earns; the thirteenth doesn't, even a few
  // seconds early.
  assert.ok(
    withinCommissionMonths(first, new Date("2027-02-01T09:00:00Z"), 12),
  );
  assert.ok(
    !withinCommissionMonths(first, new Date("2027-03-01T09:00:01Z"), 12),
  );
  // A yearly renewal doesn't earn on a twelve-month term.
  assert.ok(
    !withinCommissionMonths(first, new Date("2027-03-01T08:59:58Z"), 12),
  );
  // Switched to yearly in month four (PRD 125): that first yearly payment
  // earns, as any payment in the term does; its renewal a year on doesn't.
  assert.ok(
    withinCommissionMonths(first, new Date("2026-06-14T10:00:00Z"), 12),
  );
  assert.ok(
    !withinCommissionMonths(first, new Date("2027-06-14T10:00:00Z"), 12),
  );
  assert.ok(withinCommissionMonths(first, new Date("2040-01-01"), null));
});

test("a refund leaves the unrefunded share of the commission", () => {
  assert.equal(remainingCommission(2000, 12000, 0), 2000);
  assert.equal(remainingCommission(2000, 12000, 6000), 1000);
  assert.equal(remainingCommission(2000, 12000, 12000), 0);
  assert.equal(remainingCommission(2000, 12000, 15000), 0);
  assert.equal(remainingCommission(2000, 0, 0), 0);
});

test("months and amounts are written plainly for statements", () => {
  assert.ok(monthSchema.safeParse("2026-10").success);
  for (const bad of ["2026-13", "2026-1", "26-10", "2026-10-01"])
    assert.ok(!monthSchema.safeParse(bad).success, bad);
  assert.deepEqual(monthBounds("2026-12"), {
    start: new Date("2026-12-01T00:00:00Z"),
    end: new Date("2027-01-01T00:00:00Z"),
  });
  assert.equal(monthOf(new Date("2026-10-31T23:59:59Z")), "2026-10");
  assert.equal(decimalAmount(8400, "usd"), "84.00");
  assert.equal(decimalAmount(8400, "JPY"), "8400");
  assert.equal(decimalAmount(5, "eur"), "0.05");
});

test("amounts use Stripe's decimals, not the currency's", () => {
  // Stripe writes ISK and UGX with two decimals that are always 00.
  assert.equal(decimalAmount(50000, "isk"), "500.00");
  assert.equal(decimalAmount(50000, "UGX"), "500.00");
  assert.equal(decimalAmount(50000, "krw"), "50000");
  assert.equal(decimalAmount(500, "xof"), "500");
  assert.equal(decimalAmount(5120, "kwd"), "5.120");
  assert.equal(decimalAmount(1045, "huf"), "10.45");
});

test("CSV cells are quoted and can't run as formulas", () => {
  assert.equal(csvCell("Ada"), "Ada");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(true), "true");
  assert.equal(csvCell(-12), "-12");
  assert.equal(csvCell('Ada "A" Lovelace'), '"Ada ""A"" Lovelace"');
  assert.equal(csvCell("Smith, Jo"), '"Smith, Jo"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("+1,2"), '"\'+1,2"');
  assert.equal(csvCell("@sum"), "'@sum");
});

test("only a Bearer header is read as the token", () => {
  assert.equal(bearerToken("Bearer abc"), "abc");
  assert.equal(bearerToken("bearer   abc "), "abc");
  assert.equal(bearerToken("Bearer "), "");
  // HTTP Basic auth in front of a staging site is not a token attempt.
  assert.equal(bearerToken("Basic dXNlcjpwYXNz"), null);
  assert.equal(bearerToken(undefined), null);
});

test("the read token matches exactly, and an unset token matches nothing", () => {
  const token = "affiliates-read-token-for-tests-0123456789";
  assert.ok(tokenMatches(token, token));
  assert.ok(!tokenMatches(`${token}x`, token));
  assert.ok(!tokenMatches("", token));
  assert.ok(!tokenMatches(token, undefined));
  assert.ok(!tokenMatches("", undefined));
  const base = {
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
  };
  assert.equal(
    readEnvironment({ ...base, AFFILIATES_READ_TOKEN: "" })
      .AFFILIATES_READ_TOKEN,
    undefined,
  );
  assert.throws(() =>
    readEnvironment({ ...base, AFFILIATES_READ_TOKEN: "too-short" }),
  );
});

test("referral codes are read from the cookie and applications are checked", () => {
  assert.equal(
    referralCode("a=1; affiliate_ref=Ada-1f2e3d; b=2"),
    "ada-1f2e3d",
  );
  assert.equal(referralCode("affiliate_ref=x"), null);
  assert.equal(referralCode("affiliate_ref=%3Cscript%3E"), null);
  assert.equal(referralCode(undefined), null);
  assert.ok(!affiliateCodeSchema.safeParse("no spaces").success);
  const application = {
    pitch: "A newsletter for bookkeepers.",
    payoutMethod: "paypal",
    payoutDetails: "payouts@example.com",
  };
  assert.ok(affiliateApplicationSchema.safeParse(application).success);
  assert.ok(
    affiliateApplicationSchema.safeParse({ ...application, website: "" })
      .success,
  );
  assert.ok(
    !affiliateApplicationSchema.safeParse({
      ...application,
      website: "javascript:alert(1)",
    }).success,
  );
  assert.ok(
    !affiliateApplicationSchema.safeParse({
      ...application,
      payoutMethod: "cash",
    }).success,
  );
});

test("a commission links to its invoice, or a course sale's payment, in Stripe", () => {
  assert.equal(
    stripeInvoiceUrl("sk_test_abc", "in_123"),
    "https://dashboard.stripe.com/test/invoices/in_123",
  );
  // A course sold alone (PRD 99, part C1) has its order's payment intent.
  assert.equal(
    stripeInvoiceUrl("sk_live_abc", "pi_456"),
    "https://dashboard.stripe.com/payments/pi_456",
  );
  assert.equal(stripeInvoiceUrl("sk_test_abc", "seed_invoice_1"), null);
  assert.equal(stripeInvoiceUrl(undefined, "in_123"), null);
});
