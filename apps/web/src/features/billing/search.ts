import { billingIntervalSchema, paidPlanIdSchema } from "@repo/contracts";
import { z } from "zod";
export const billingSearch = z.object({
  // Stripe sends people back here from Checkout with the outcome.
  checkout: z.enum(["success", "cancelled"]).optional().catch(undefined),
  // Stripe sends people back here from a credit top-up checkout (PRD 169).
  topup: z.enum(["success", "cancelled"]).optional().catch(undefined),
  // The plans' prices shown (PRD 125), when not as the subscription is
  // paid (monthly without one).
  interval: billingIntervalSchema.optional().catch(undefined),
  // Set by Switch to yearly while Stripe's webhook confirms it.
  switch: z.enum(["yearly"]).optional().catch(undefined),
  // A plan whose checkout opens on arrival, at `interval` (the site's
  // pricing cards, plan-checkout.ts). Taken out of the address once read.
  plan: paidPlanIdSchema.optional().catch(undefined),
});
export type BillingSearch = z.infer<typeof billingSearch>;
