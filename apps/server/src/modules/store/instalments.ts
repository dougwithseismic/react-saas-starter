/*
 * Payment plans (PRD 126): a digital product or a course paid for in a few
 * monthly payments. The buyer chooses it in the cart, while the cart is
 * that product alone; checkout opens a subscription-mode session for a new
 * Stripe customer (never the workspace's), whose subscription a schedule
 * ends after the last payment. What it bought opens with the first payment.
 * Stripe's webhook stays the only writer of the payments: billing routes a
 * plan's invoices and subscription to the order listeners in orders.ts,
 * whose totals, refunds and emails come from plan-orders.ts.
 */
import {
  type InstalmentPlan,
  instalmentProblem,
  instalmentTotal,
} from "@repo/contracts";
import type { schema } from "@repo/db";

type ProductRow = typeof schema.storeProducts.$inferSelect;

/** A product's plan as stored, or null for none. */
export function productPlan(
  product: Pick<ProductRow, "instalments" | "instalmentPrice">,
): InstalmentPlan | null {
  return product.instalments !== null && product.instalmentPrice !== null
    ? { payments: product.instalments, price: product.instalmentPrice }
    : null;
}

/**
 * The plan a product can be bought on now, at what it sells for (a sale
 * can take its price down to a payment's or below), or null.
 */
export function planOnSale(
  product: Pick<ProductRow, "instalments" | "instalmentPrice" | "kind">,
  price: number | null,
  variants = 1,
) {
  const plan = productPlan(product);
  if (!plan || price === null) return null;
  return instalmentProblem(plan, { kind: product.kind, variants, price })
    ? null
    : plan;
}

/** A plan as the cart offers it. */
export const cartPlan = (plan: InstalmentPlan, chosen: boolean) => ({
  payments: plan.payments,
  price: plan.price,
  total: instalmentTotal(plan),
  chosen,
});
