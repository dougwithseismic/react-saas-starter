/*
 * The way back after paying (PRD 94, part C): a "Bought a product"
 * paywall remembers the page it was on before checkout, and checkout's
 * page offers to go back to it, once. It remembers the paywall too, with
 * the products it offered: checkout sends that with the order, so once
 * it's paid the sale counts as that paywall's conversion. Kept for this
 * browser tab only.
 */
import { type PaywallSale, paywallSaleSchema } from "@repo/contracts";
import { safeRedirect } from "../../auth/queries";

const key = "paywall-return";
export type PaywallReturn = { path: string; title: string };

function read(): (PaywallReturn & { sale?: unknown }) | null {
  try {
    const saved = sessionStorage.getItem(key);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Partial<PaywallReturn> & {
      sale?: unknown;
    };
    return typeof parsed.path === "string" &&
      safeRedirect(parsed.path) === parsed.path &&
      typeof parsed.title === "string"
      ? { path: parsed.path, title: parsed.title, sale: parsed.sale }
      : null;
  } catch {
    return null;
  }
}

/**
 * Remembers the page and the paywall's sale. Buying a second product on
 * the same paywall adds it to the products the first remembered.
 */
export function rememberPaywallReturn(back: PaywallReturn, sale?: PaywallSale) {
  const before = sale ? paywallSaleSchema.safeParse(read()?.sale) : null;
  const same =
    before?.success &&
    sale &&
    before.data.paywall === sale.paywall &&
    before.data.path === sale.path;
  const kept = same
    ? {
        ...sale,
        products: [
          ...new Set([...before.data.products, ...sale.products]),
        ].slice(0, 50),
      }
    : sale;
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...back, sale: kept }));
  } catch {
    // Private mode: checkout's page just has no way back.
  }
}

/** The paywall whose Buy sent them to checkout, if one did; kept for paying. */
export function paywallSale(): PaywallSale | null {
  const parsed = paywallSaleSchema.safeParse(read()?.sale);
  return parsed.success ? parsed.data : null;
}

/** The page a paywall sent the buyer from, once, if it's on this site. */
export function takePaywallReturn(): PaywallReturn | null {
  const back = read();
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing kept: nothing to take.
  }
  return back ? { path: back.path, title: back.title } : null;
}
