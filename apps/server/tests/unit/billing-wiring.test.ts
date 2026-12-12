import assert from "node:assert/strict";
import test from "node:test";
import type { Database } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { createLogger } from "../../src/lib/logger.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
  PlanChanged,
} from "../../src/modules/billing/hooks.js";
import {
  type BillingWiringDeps,
  buildBillingHooks,
} from "../../src/modules/billing/wiring.js";

test("buildBillingHooks preserves lock-safe order (affiliates last) and wires paidWelcomeHooks", async () => {
  const env = readEnvironment({
    DATABASE_URL: "postgresql://starter:starter@127.0.0.1:5433/starter_test",
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const logger = createLogger(env);
  const order: string[] = [];

  const mark = (label: string) => async () => {
    order.push(label);
  };

  const hooksOf = (label: string): BillingHooks => ({
    invoicePaid: [mark(`${label}:invoicePaid`)],
    planChanged: [mark(`${label}:planChanged`)],
  });

  const deps = {
    logger,
    experiments: { hooks: hooksOf("experiments") },
    attribution: { hooks: hooksOf("attribution") },
    alerts: { hooks: hooksOf("alerts") },
    automations: { hooks: hooksOf("automations") },
    audit: { record: async () => {} },
    events: { record: async () => {} },
    appEvents: {
      hooks: hooksOf("appEvents"),
      orderPaid: async () => {},
      orderRefunded: async () => {},
      orderFulfilled: async () => {},
      courseMoment: async () => {},
    },
    licenses: {
      hooks: hooksOf("licenses"),
      orderSide: { paid: async () => {}, refunded: async () => {} },
    },
    bookings: {
      orderSide: { paid: async () => {}, expired: async () => {} },
    },
    meta: { hooks: hooksOf("meta") },
    affiliates: {
      hooks: hooksOf("affiliates"),
      orderHooks: hooksOf("affiliatesOrder"),
    },
    welcome: () => ({ hooks: hooksOf("paidWelcome") }),
    extraHooks: [hooksOf("extra")],
  } as unknown as BillingWiringDeps;

  const hooks = buildBillingHooks({} as Database, env, deps, () => null);
  const tx = {} as BillingTransaction;
  const ctx: BillingHookContext = { afterCommit() {} };

  for (const listener of hooks.planChanged ?? []) {
    await listener(
      {
        eventId: "evt_1",
        organizationId: "org_1",
        from: { plan: "free", seats: null },
        to: { plan: "pro", seats: null },
      } satisfies PlanChanged,
      tx,
      ctx,
    );
  }

  // Paid welcome hooks must run, and affiliates must be strictly last (PRD 138).
  assert.ok(
    order.includes("paidWelcome:planChanged"),
    "paidWelcomeHooks must be wired on planChanged",
  );
  assert.ok(
    order.includes("extra:planChanged"),
    "extraHooks must be wired on planChanged",
  );
  assert.equal(order.at(-2), "affiliates:planChanged");
  assert.equal(order.at(-1), "affiliatesOrder:planChanged");
  assert.ok(
    order.indexOf("paidWelcome:planChanged") <
      order.indexOf("affiliates:planChanged"),
  );
  assert.ok(
    order.indexOf("extra:planChanged") <
      order.indexOf("affiliates:planChanged"),
  );

  order.length = 0;
  for (const listener of hooks.invoicePaid ?? []) {
    await listener(
      {
        eventId: "evt_2",
        invoiceId: "in_1",
        organizationId: "org_1",
        stripeCustomerId: "cus_1",
        subscriptionId: "sub_1",
        plan: "pro",
        amountPaid: 1500,
        tax: 0,
        currency: "gbp",
        billingReason: "subscription_create",
        paidAt: new Date(),
      } satisfies InvoicePaid,
      tx,
      ctx,
    );
  }

  assert.equal(order.at(-2), "affiliates:invoicePaid");
  assert.equal(order.at(-1), "affiliatesOrder:invoicePaid");
});
