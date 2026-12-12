import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkManagedPaymentsEligibility,
  morWebhookProviderIds,
  paymentProviderIds,
  paymentProviderMeta,
  productTaxCategoryInfo,
} from "@repo/contracts";
import {
  isStripeManagedPaymentsEnabled,
  resolveStoreManagedPayments,
} from "../../src/modules/billing/providers/stripe-managed.js";

describe("PRD 154 + PRD 176: Payment Providers & Stripe Managed Payments", () => {
  it("exposes all 5 payment providers with accurate MoR metadata", () => {
    assert.deepEqual(paymentProviderIds, [
      "stripe",
      "stripe_managed",
      "paddle",
      "lemonsqueezy",
      "whop",
    ]);
    assert.deepEqual(morWebhookProviderIds, ["paddle", "lemonsqueezy", "whop"]);

    assert.equal(paymentProviderMeta.stripe.isMerchantOfRecord, false);
    assert.equal(paymentProviderMeta.stripe_managed.isMerchantOfRecord, true);
    assert.equal(paymentProviderMeta.paddle.isMerchantOfRecord, true);
    assert.equal(paymentProviderMeta.lemonsqueezy.isMerchantOfRecord, true);
    assert.equal(paymentProviderMeta.whop.isMerchantOfRecord, true);

    assert.equal(
      paymentProviderMeta.paddle.webhookPath,
      "/api/billing/webhooks/paddle",
    );
    assert.equal(
      paymentProviderMeta.lemonsqueezy.webhookPath,
      "/api/billing/webhooks/lemonsqueezy",
    );
    assert.equal(
      paymentProviderMeta.whop.webhookPath,
      "/api/billing/webhooks/whop",
    );
  });

  it("detects Stripe Managed Payments from either STRIPE_MANAGED_PAYMENTS or PAYMENT_PROVIDER=stripe_managed", () => {
    assert.equal(
      isStripeManagedPaymentsEnabled({
        PAYMENT_PROVIDER: "stripe",
        STRIPE_MANAGED_PAYMENTS: false,
      }),
      false,
    );
    assert.equal(
      isStripeManagedPaymentsEnabled({
        PAYMENT_PROVIDER: "stripe",
        STRIPE_MANAGED_PAYMENTS: true,
      }),
      true,
    );
    assert.equal(
      isStripeManagedPaymentsEnabled({
        PAYMENT_PROVIDER: "stripe_managed",
        STRIPE_MANAGED_PAYMENTS: false,
      }),
      true,
    );
  });

  it("allows Stripe Managed Payments for pure digital / course / license carts", () => {
    const res = checkManagedPaymentsEligibility([
      {
        kind: "digital",
        taxCode: productTaxCategoryInfo.digital_download.stripeTaxCode,
      },
      {
        kind: "course",
        taxCode: productTaxCategoryInfo.course.stripeTaxCode,
      },
      {
        kind: "plan",
        taxCode: productTaxCategoryInfo.saas.stripeTaxCode,
      },
    ]);
    assert.equal(res.eligible, true);
    assert.equal(res.reason, null);
  });

  it("falls back to standard Stripe for physical goods, mixed carts, tickets, coaching, or instalments", () => {
    const mixed = checkManagedPaymentsEligibility([
      { kind: "digital" },
      { kind: "physical" },
    ]);
    assert.equal(mixed.eligible, false);
    assert.match(mixed.reason ?? "", /Physical goods/i);

    const ticket = checkManagedPaymentsEligibility([{ kind: "ticket" }]);
    assert.equal(ticket.eligible, false);
    assert.match(ticket.reason ?? "", /Event tickets/i);

    const coaching = checkManagedPaymentsEligibility([
      {
        kind: "digital",
        taxCode: productTaxCategoryInfo.coaching.stripeTaxCode,
      },
    ]);
    assert.equal(coaching.eligible, false);
    assert.match(coaching.reason ?? "", /not eligible/i);

    const instalments = checkManagedPaymentsEligibility([
      { kind: "course", isInstalment: true },
    ]);
    assert.equal(instalments.eligible, false);
    assert.match(instalments.reason ?? "", /instalments/i);

    const empty = checkManagedPaymentsEligibility([]);
    assert.equal(empty.eligible, false);
  });

  it("resolveStoreManagedPayments respects env switch and mixed-cart fallback", () => {
    const off = resolveStoreManagedPayments(
      { PAYMENT_PROVIDER: "stripe", STRIPE_MANAGED_PAYMENTS: false },
      [{ kind: "digital" }],
    );
    assert.equal(off.enabled, false);

    const digitalOn = resolveStoreManagedPayments(
      { PAYMENT_PROVIDER: "stripe", STRIPE_MANAGED_PAYMENTS: true },
      [{ kind: "digital" }, { kind: "course" }],
    );
    assert.equal(digitalOn.enabled, true);
    assert.equal(digitalOn.eligible, true);

    const mixedOn = resolveStoreManagedPayments(
      { PAYMENT_PROVIDER: "stripe_managed", STRIPE_MANAGED_PAYMENTS: false },
      [{ kind: "digital" }, { kind: "physical" }],
    );
    assert.equal(mixedOn.enabled, false);
    assert.equal(mixedOn.eligible, false);
  });
});
