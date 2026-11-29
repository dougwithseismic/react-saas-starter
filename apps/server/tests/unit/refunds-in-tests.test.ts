import assert from "node:assert/strict";
import test from "node:test";
import type { Database } from "@repo/db";
import type {
  BillingTransaction,
  InvoiceRefunded,
} from "../../src/modules/billing/hooks.js";
import {
  afterRefund,
  netAfterRefunds,
  nothingTaken,
} from "../../src/modules/experiments/refunds.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

// PRD 62: what refunds and lost chargebacks take back out of a booked first
// payment.

const refund = (amountRefunded: number, fullyRefunded = false) => ({
  reason: "refund" as const,
  amountRefunded,
  fullyRefunded,
});
const chargeback = (amountRefunded: number) => ({
  reason: "chargeback" as const,
  amountRefunded,
  fullyRefunded: false,
});

test("refunds keep Stripe's running total and chargebacks the disputed amount", () => {
  const first = afterRefund(nothingTaken, refund(500), 2000);
  assert.deepEqual(first, { refunded: 500, disputed: 0 });
  // A second partial refund grows the total; a late older one doesn't.
  const second = afterRefund(first, refund(1200), 2000);
  assert.deepEqual(second, { refunded: 1200, disputed: 0 });
  assert.deepEqual(afterRefund(second, refund(500), 2000), second);
  // Fully refunded counts as the whole payment, whatever the charge says.
  assert.deepEqual(afterRefund(second, refund(1900, true), 2000), {
    refunded: 2000,
    disputed: 0,
  });
  assert.deepEqual(afterRefund(second, chargeback(800), 2000), {
    refunded: 1200,
    disputed: 800,
  });
});

test("a test keeps the same share of the net amount, never below zero", () => {
  // $24 paid, $20 booked after tax.
  assert.equal(netAfterRefunds(2000, 2400, nothingTaken), 2000);
  assert.equal(
    netAfterRefunds(2000, 2400, { refunded: 1200, disputed: 0 }),
    1000,
  );
  assert.equal(netAfterRefunds(2000, 2400, { refunded: 2400, disputed: 0 }), 0);
  // More taken than paid: refunds and a chargeback together, or a refund
  // total above the amount paid.
  assert.equal(
    netAfterRefunds(2000, 2000, { refunded: 1500, disputed: 2000 }),
    0,
  );
  assert.equal(netAfterRefunds(1000, 1000, { refunded: 1400, disputed: 0 }), 0);
  assert.equal(netAfterRefunds(0, 0, nothingTaken), 0);
});

test("the refund listener never fails the webhook", async () => {
  const warnings: unknown[] = [];
  const experiments = createExperiments({} as Database, {
    logger: { warn: (fields: unknown) => warnings.push(fields) },
  });
  const listener = experiments.hooks.invoiceRefunded?.[0];
  assert.ok(listener);
  const tx = {
    async transaction() {
      throw new Error("database is down");
    },
  } as unknown as BillingTransaction;
  const event: InvoiceRefunded = {
    eventId: "evt_1",
    invoiceId: "in_1",
    organizationId: "org_1",
    reason: "refund",
    chargeId: "ch_1",
    amount: 1900,
    amountRefunded: 1900,
    currency: "usd",
    fullyRefunded: true,
    refundedAt: new Date(),
  };
  await listener(event, tx, { afterCommit() {} });
  assert.equal(warnings.length, 1);
});
