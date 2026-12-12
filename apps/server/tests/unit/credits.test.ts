import assert from "node:assert/strict";
import test from "node:test";
import {
  adminCreditAdjustInputSchema,
  creditLedgerKindSchema,
  creditLedgerKinds,
  creditPackById,
  creditPlanAllowances,
  creditTopUpCheckoutInputSchema,
  creditTopUpPackIds,
  creditTopUpPackList,
  creditTopUpPacks,
  formatCredits,
  monthlyAllowanceFor,
  planCurrency,
} from "@repo/contracts";

test("creditPlanAllowances defines expected monthly allowances and rollover flags", () => {
  assert.deepEqual(monthlyAllowanceFor("free"), {
    monthly: 100,
    rollover: false,
  });
  assert.deepEqual(monthlyAllowanceFor("pro"), {
    monthly: 2_500,
    rollover: false,
  });
  assert.deepEqual(monthlyAllowanceFor("team"), {
    monthly: 10_000,
    rollover: true,
  });
  assert.equal(creditPlanAllowances.free.monthly, 100);
  assert.equal(creditPlanAllowances.pro.monthly, 2_500);
  assert.equal(creditPlanAllowances.team.monthly, 10_000);
});

test("creditTopUpPacks defines three GBP prepaid packs with expected pricing", () => {
  assert.deepEqual(creditTopUpPackIds, ["pack_500", "pack_2500", "pack_10000"]);
  assert.equal(creditTopUpPackList.length, 3);
  for (const pack of creditTopUpPackList) {
    assert.equal(pack.currency, planCurrency);
    assert.ok(pack.priceLabel.startsWith("£"));
  }
  assert.equal(creditPackById("pack_500").credits, 500);
  assert.equal(creditPackById("pack_500").pricePence, 1_000);
  assert.equal(creditPackById("pack_2500").credits, 2_500);
  assert.equal(creditPackById("pack_2500").pricePence, 4_000);
  assert.equal(creditPackById("pack_10000").credits, 10_000);
  assert.equal(creditPackById("pack_10000").pricePence, 12_000);
  assert.equal(creditTopUpPacks.pack_2500.popular, true);
});

test("formatCredits formats singular, plural, zero, and negative amounts", () => {
  assert.equal(formatCredits(0), "0 credits");
  assert.equal(formatCredits(1), "1 credit");
  assert.equal(formatCredits(-1), "-1 credit");
  assert.equal(formatCredits(2_500), "2,500 credits");
  assert.equal(formatCredits(10_000), "10,000 credits");
});

test("credit ledger kinds and Zod input schemas validate expected bounds", () => {
  assert.deepEqual(creditLedgerKinds, [
    "grant",
    "topup",
    "debit",
    "refund",
    "adjustment",
    "expire",
  ]);
  for (const kind of creditLedgerKinds) {
    assert.equal(creditLedgerKindSchema.parse(kind), kind);
  }

  assert.equal(
    creditTopUpCheckoutInputSchema.safeParse({ packId: "pack_500" }).success,
    true,
  );
  assert.equal(
    creditTopUpCheckoutInputSchema.safeParse({ packId: "pack_unknown" })
      .success,
    false,
  );
  assert.equal(
    creditTopUpCheckoutInputSchema.safeParse({
      packId: "pack_500",
      returnPath: "https://evil.example/phish",
    }).success,
    false,
  );

  assert.equal(
    adminCreditAdjustInputSchema.safeParse({
      organizationId: "org_1",
      delta: 0,
      reason: "Invalid zero delta",
    }).success,
    false,
  );
  assert.equal(
    adminCreditAdjustInputSchema.safeParse({
      organizationId: "org_1",
      delta: 250,
      reason: "Goodwill credit",
    }).success,
    true,
  );
  assert.equal(
    adminCreditAdjustInputSchema.safeParse({
      organizationId: "org_1",
      delta: -50,
      reason: "Chargeback clawback",
    }).success,
    true,
  );
  assert.equal(
    adminCreditAdjustInputSchema.safeParse({
      organizationId: "org_1",
      delta: 10.5,
      reason: "Fractional disallowed",
    }).success,
    false,
  );
});
