import { HTTPException } from "hono/http-exception";
import type { StoreCheckoutGateway, StoreSessionInput } from "../stripe.js";
import type { PaymentProviderAdapter } from "./types.js";

/**
 * Adapts any Merchant of Record `PaymentProviderAdapter` (Paddle, Lemon Squeezy,
 * Whop) into a `StoreCheckoutGateway` so Store checkout, Paid 1:1 Bookings,
 * Session Packages, discounts, and refunds work with ZERO Stripe keys
 * (PRD 180 + PRD 181).
 */
export function createMorStoreCheckoutGateway(
  adapter: PaymentProviderAdapter,
): StoreCheckoutGateway {
  return {
    async createSession(input: StoreSessionInput) {
      if (!adapter.createOneTimeCheckout) {
        throw new HTTPException(503, {
          message: `${adapter.id} does not support one-time hosted checkout.`,
        });
      }
      if (input.instalments) {
        throw new HTTPException(409, {
          message:
            "Payment plans (instalments) aren't supported on hosted Merchant of Record checkouts. Pay in full instead.",
        });
      }
      if (input.captureLater) {
        throw new HTTPException(409, {
          message:
            "Manual card authorization holds for approval-gated tickets aren't supported on hosted Merchant of Record checkouts.",
        });
      }
      const lines = input.lines.map((line) => ({
        name: line.name,
        description: line.description,
        unitAmount: line.unitAmount,
        quantity: line.quantity,
      }));
      // Include the default/cheapest shipping rate when physical goods require
      // shipping so hosted MoR totals include shipping accurately.
      const defaultRate =
        input.shipping && input.shipping.rates.length > 0
          ? [...input.shipping.rates].sort((a, b) => a.amount - b.amount)[0]
          : null;
      if (defaultRate && defaultRate.amount > 0) {
        lines.push({
          name: `Shipping (${defaultRate.name})`,
          description: defaultRate.name,
          unitAmount: defaultRate.amount,
          quantity: 1,
        });
      }
      const amountMinor = lines.reduce(
        (sum, line) => sum + line.unitAmount * line.quantity,
        0,
      );
      if (amountMinor <= 0) {
        throw new HTTPException(400, {
          message:
            "Checkout total must be greater than zero for hosted payment providers.",
        });
      }
      const title =
        lines.length === 1
          ? (lines[0]?.name ?? `Order #${input.orderNumber}`)
          : `${lines[0]?.name ?? "Order"} (+${lines.length - 1} more)`;
      const description =
        lines.length === 1
          ? (lines[0]?.description ?? `Order #${input.orderNumber}`)
          : `Order #${input.orderNumber}`;

      // Deterministic session ID generated BEFORE creating checkout so we can
      // replace Stripe's `{CHECKOUT_SESSION_ID}` placeholder in `returnUrl`
      // and keep `orders.stripeSessionId` consistent across redirect & webhook.
      const sessionId = `${adapter.id}:ord_${input.orderId}`;
      const resolvedReturnUrl = input.returnUrl.includes(
        "{CHECKOUT_SESSION_ID}",
      )
        ? input.returnUrl.replaceAll(
            "{CHECKOUT_SESSION_ID}",
            encodeURIComponent(sessionId),
          )
        : input.returnUrl;

      const result = await adapter.createOneTimeCheckout({
        title,
        description,
        amountMinor,
        currency: input.currency,
        lines,
        customerEmail: input.email,
        successUrl: resolvedReturnUrl,
        cancelUrl: resolvedReturnUrl,
        metadata: {
          kind: "store_order",
          storeOrderId: input.orderId,
          storeOrderNumber: String(input.orderNumber),
          storeSessionId: sessionId,
          ...(input.discountCode
            ? { storeDiscountCode: input.discountCode }
            : {}),
          ...(input.discountAmount && input.discountAmount > 0
            ? { storeDiscountAmount: String(Math.round(input.discountAmount)) }
            : {}),
          ...(defaultRate && defaultRate.amount > 0
            ? {
                storeShippingAmount: String(Math.round(defaultRate.amount)),
                storeShippingRate: defaultRate.name,
              }
            : {}),
          ...(input.subscription?.metadata ?? {}),
        },
      });

      return {
        id: sessionId,
        clientSecret: "",
        checkoutUrl: result.url,
      };
    },

    async expireSession() {
      // Hosted MoR checkouts expire naturally without requiring an API call.
      return "expired";
    },

    async createDiscount(input) {
      // Discounts are validated and applied server-side before creating the hosted checkout.
      return { couponId: `${adapter.id}:discount:${input.discountId}` };
    },

    async retirePromotionCode() {
      // No external Stripe promotion code to retire when running on an MoR.
    },

    async refund(input) {
      if (!adapter.refundPayment) {
        throw new HTTPException(503, {
          message: `Refunds for ${adapter.id} must be issued from the ${adapter.id} dashboard.`,
        });
      }
      return adapter.refundPayment({
        providerPaymentId: input.paymentIntentId,
        amountMinor: input.amount,
        currency: input.currency,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
      });
    },
  };
}
