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
      const lines = input.lines.map((line) => ({
        name: line.name,
        description: line.description,
        unitAmount: line.unitAmount,
        quantity: line.quantity,
      }));
      const amountMinor = lines.reduce(
        (sum, line) => sum + line.unitAmount * line.quantity,
        0,
      );
      const title =
        lines.length === 1
          ? (lines[0]?.name ?? `Order #${input.orderNumber}`)
          : `${lines[0]?.name ?? "Order"} (+${lines.length - 1} more)`;
      const description =
        lines.length === 1
          ? (lines[0]?.description ?? `Order #${input.orderNumber}`)
          : `Order #${input.orderNumber}`;

      const result = await adapter.createOneTimeCheckout({
        title,
        description,
        amountMinor,
        currency: input.currency,
        lines,
        customerEmail: input.email,
        successUrl: input.returnUrl,
        cancelUrl: input.returnUrl,
        metadata: {
          kind: "store_order",
          storeOrderId: input.orderId,
          storeOrderNumber: String(input.orderNumber),
          ...(input.subscription?.metadata ?? {}),
        },
      });

      const sessionId = result.providerSessionId
        ? `${adapter.id}:${result.providerSessionId}`
        : `${adapter.id}:ord_${input.orderId}`;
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
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
      });
    },
  };
}
