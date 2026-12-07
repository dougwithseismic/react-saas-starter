import assert from "node:assert/strict";
import test from "node:test";
import {
  affiliateTermsSchema,
  capCommission,
  capCurrency,
  capsOrNull,
  createGroupSchema,
  planCurrency,
  updateGroupSchema,
} from "@repo/contracts";

// Commission caps (PRD 138): how a commission is cut to the room left.
test("no caps, or room enough, leaves a commission alone", () => {
  assert.deepEqual(capCommission(2_000, []), { earned: 2_000, cap: null });
  assert.deepEqual(
    capCommission(2_000, [
      { kind: "customer", limit: 5_000, used: 3_000 },
      { kind: "month", limit: 10_000, used: 0 },
    ]),
    { earned: 2_000, cap: null },
  );
});

test("a commission past a cap is cut to the room left", () => {
  assert.deepEqual(
    capCommission(2_000, [{ kind: "customer", limit: 5_000, used: 4_000 }]),
    {
      earned: 1_000,
      cap: { kind: "customer", limit: 5_000, uncapped: 2_000 },
    },
  );
  assert.deepEqual(
    capCommission(2_000, [{ kind: "month", limit: 50_000, used: 49_999 }]),
    { earned: 1, cap: { kind: "month", limit: 50_000, uncapped: 2_000 } },
  );
});

test("no room leaves 0, never less, even when the cap was passed", () => {
  for (const used of [5_000, 7_500])
    assert.deepEqual(
      capCommission(2_000, [{ kind: "month", limit: 5_000, used }]),
      { earned: 0, cap: { kind: "month", limit: 5_000, uncapped: 2_000 } },
    );
});

test("when both caps bind, the smaller room wins and is named", () => {
  assert.deepEqual(
    capCommission(3_000, [
      { kind: "customer", limit: 3_000, used: 1_000 },
      { kind: "month", limit: 4_000, used: 4_000 },
    ]).cap?.kind,
    "month",
  );
  assert.deepEqual(
    capCommission(3_000, [
      { kind: "customer", limit: 3_000, used: 3_000 },
      { kind: "month", limit: 4_000, used: 3_000 },
    ]),
    {
      earned: 0,
      cap: { kind: "customer", limit: 3_000, uncapped: 3_000 },
    },
  );
  // A tie names the customer's.
  assert.equal(
    capCommission(3_000, [
      { kind: "month", limit: 4_000, used: 3_000 },
      { kind: "customer", limit: 2_000, used: 1_000 },
    ]).cap?.kind,
    "customer",
  );
});

test("caps are in the program's currency, and empty caps are none", () => {
  assert.equal(capCurrency, planCurrency.toLowerCase());
  assert.equal(
    capsOrNull({ currency: "gbp", perCustomer: null, perMonth: null }),
    null,
  );
  assert.equal(capsOrNull(undefined), null);
  const caps = { currency: "gbp", perCustomer: 5_000, perMonth: null };
  assert.equal(capsOrNull(caps), caps);
});

test("a group's caps are whole amounts above 0, or none", () => {
  assert.ok(
    updateGroupSchema.safeParse({
      caps: { perCustomer: 50_000, perMonth: null },
    }).success,
  );
  assert.ok(updateGroupSchema.safeParse({ caps: null }).success);
  assert.ok(createGroupSchema.safeParse({ name: "A", slug: "ab" }).success);
  for (const perMonth of [0, -1, 12.5, 1e12])
    assert.equal(
      updateGroupSchema.safeParse({ caps: { perCustomer: null, perMonth } })
        .success,
      false,
      String(perMonth),
    );
  // Terms written before caps still read.
  assert.ok(
    affiliateTermsSchema.safeParse({
      commissionPercent: 20,
      commissionMonths: 12,
      cookieDays: 60,
      refundWindowDays: 30,
      payoutMinimums: {},
    }).success,
  );
});
