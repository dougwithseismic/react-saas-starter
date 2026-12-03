/*
 * The way back after paying (PRD 94, part C): a "Bought a product"
 * paywall remembers the page it was on before checkout, and checkout's
 * page offers to go back to it, once. Kept for this browser tab only.
 */
import { safeRedirect } from "../../auth/queries";

const key = "paywall-return";
export type PaywallReturn = { path: string; title: string };

export function rememberPaywallReturn(back: PaywallReturn) {
  try {
    sessionStorage.setItem(key, JSON.stringify(back));
  } catch {
    // Private mode: checkout's page just has no way back.
  }
}

/** The page a paywall sent the buyer from, once, if it's on this site. */
export function takePaywallReturn(): PaywallReturn | null {
  try {
    const saved = sessionStorage.getItem(key);
    if (!saved) return null;
    sessionStorage.removeItem(key);
    const parsed = JSON.parse(saved) as Partial<PaywallReturn>;
    return typeof parsed.path === "string" &&
      safeRedirect(parsed.path) === parsed.path &&
      typeof parsed.title === "string"
      ? { path: parsed.path, title: parsed.title }
      : null;
  } catch {
    return null;
  }
}
