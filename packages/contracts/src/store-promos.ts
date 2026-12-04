import { z } from "zod";
import type { PageContent } from "./pages.js";
import {
  formatPrice,
  type PublicProduct,
  productPath,
  type ShippingZone,
} from "./store.js";
import { type DiscountKind, zoneFor } from "./store-checkout.js";

/*
 * The store's overlay starters (PRD 95, part C): free delivery over an
 * amount, back in stock, a cart reminder and a first-order discount. What
 * they say comes from the store as it is: its shipping zones' free-over
 * amounts, the visitor's cart, the product page's stock, and a real code
 * from Store → Discounts. An overlay whose code can't be used is left out.
 */

// --- Free delivery -----------------------------------------------------------

/**
 * The order total that ships free in a zone: the lowest `freeOver` among
 * its rates (checkout offers that rate for nothing once it's reached), or
 * null when none of them is ever free.
 */
export function zoneFreeOver(zone: ShippingZone): number | null {
  const amounts = zone.rates.flatMap((rate) =>
    rate.freeOver === null ? [] : [rate.freeOver],
  );
  return amounts.length ? Math.min(...amounts) : null;
}

/**
 * The order total that ships free to a visitor: their country's zone's, or,
 * with no country (or one the store doesn't ship to), the highest of the
 * zones' when every zone has one, which holds wherever they are. Null for
 * none, and for a store without zones (it charges no delivery at all, so
 * there's no amount to reach).
 */
export function freeDeliveryFor(
  zones: ShippingZone[],
  country: string | null,
): number | null {
  if (!zones.length) return null;
  const zone = country ? zoneFor(zones, country) : null;
  if (zone) return zoneFreeOver(zone);
  const amounts = zones.map(zoneFreeOver);
  return amounts.every((amount) => amount !== null)
    ? Math.max(...(amounts as number[]))
    : null;
}

export const freeDeliveryBlockName = "FreeDelivery";

/**
 * The Free delivery block: what it says before the cart reaches the amount,
 * while it's on the way, and once it's there. `{amount}` is the total that
 * ships free and `{left}` what's still to spend.
 */
export type FreeDeliveryProps = {
  offer: string;
  away: string;
  reached: string;
  /** A bar that fills as the cart nears the amount. */
  bar: boolean;
};
export const freeDeliveryDefaults: FreeDeliveryProps = {
  offer: "Free delivery on orders over {amount}",
  away: "You're {left} away from free delivery",
  reached: "Your order ships free",
  bar: true,
};

/** The words the block fills in itself, so publishing doesn't warn. */
export const freeDeliveryTokens = ["{amount}", "{left}"] as const;

export type FreeDeliveryState =
  | { stage: "offer"; text: string }
  | { stage: "away"; text: string; progress: number }
  | { stage: "reached"; text: string };

/**
 * What the block says for a cart's subtotal (null before anything's in it):
 * the offer, how far is left, or that it's reached.
 */
export function freeDeliveryState(
  props: Pick<FreeDeliveryProps, "offer" | "away" | "reached">,
  { amount, currency }: { amount: number; currency: string },
  subtotal: number | null,
): FreeDeliveryState {
  const fill = (text: string, left = 0) =>
    text
      .replaceAll("{amount}", formatPrice(amount, currency))
      .replaceAll("{left}", formatPrice(left, currency));
  if (!subtotal || subtotal <= 0)
    return { stage: "offer", text: fill(props.offer) };
  if (subtotal >= amount)
    return { stage: "reached", text: fill(props.reached) };
  return {
    stage: "away",
    text: fill(props.away, amount - subtotal),
    progress: subtotal / amount,
  };
}

// --- Discount codes ----------------------------------------------------------

export const discountCodeBlockName = "DiscountCode";

/**
 * The Discount code block: a code from Store → Discounts, with a button
 * that copies it and a line saying what it takes off.
 */
export type DiscountCodeProps = {
  /** A code from Store → Discounts; empty until one is chosen. */
  code: string;
  copyLabel: string;
  /** What the code takes off, as the site gets it: the server adds it. */
  discount?: PublicDiscount;
};
export const discountCodeDefaults: DiscountCodeProps = {
  code: "",
  copyLabel: "Copy code",
};

/** A code that works, as a visitor may see it: on its Discount code block. */
export const publicDiscountSchema = z.object({
  code: z.string(),
  kind: z.enum(["percent", "amount"]),
  value: z.number().int(),
  currency: z.string(),
  minimum: z.number().int().nullable(),
  expiresAt: z.string().nullable(),
});
export type PublicDiscount = z.infer<typeof publicDiscountSchema>;

/** What a code takes off, as `{discount}` says it: "20%" or "£10.00". */
export function discountValueText(discount: {
  kind: DiscountKind;
  value: number;
  currency: string;
}) {
  return discount.kind === "percent"
    ? `${discount.value}%`
    : formatPrice(discount.value, discount.currency);
}

/** "20% off orders over £30.00, until 31 December 2026". */
export function discountTerms(discount: PublicDiscount) {
  const parts = [`${discountValueText(discount)} off`];
  if (discount.minimum !== null)
    parts.push(
      `orders over ${formatPrice(discount.minimum, discount.currency)}`,
    );
  let text = parts.join(" ");
  if (discount.expiresAt)
    text += `, until ${new Date(discount.expiresAt).toLocaleDateString(
      "en-GB",
      { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" },
    )}`;
  return text;
}

/** Codes are kept upper case (Store → Discounts). */
export const discountCodeRule = /^[A-Z0-9_-]{3,40}$/;

/** The codes an overlay's Discount code blocks show, each once. */
export function discountCodesIn(content: unknown): string[] {
  const codes = new Set<string>();
  for (const node of Object.values((content ?? {}) as PageContent)) {
    if (node?.type?.resolvedName !== discountCodeBlockName) continue;
    const code = (node.props as { code?: unknown }).code;
    if (typeof code === "string" && discountCodeRule.test(code))
      codes.add(code);
  }
  return [...codes];
}

/** Whether an overlay holds a Discount code block with no code chosen. */
export function hasUnchosenDiscountCode(content: unknown) {
  return Object.values((content ?? {}) as PageContent).some(
    (node) =>
      node?.type?.resolvedName === discountCodeBlockName &&
      !discountCodeRule.test(String((node.props as { code?: unknown }).code)),
  );
}

/**
 * The words a chosen code fills in across an overlay's layers: `{code}`
 * and `{discount}` (PRD 95's placeholders), from its first code.
 */
export function discountWords(discount: PublicDiscount) {
  return {
    "{code}": discount.code,
    "{discount}": discountValueText(discount),
  };
}

/** The words a Discount code block fills in, so publishing doesn't warn. */
export const discountCodeTokens = ["{code}", "{discount}"] as const;

// --- Products ----------------------------------------------------------------

const productPrefix = productPath("");

/** The product's slug from a product page's address; null for another page. */
export function productSlugFromPath(path: string): string | null {
  if (!path.startsWith(productPrefix)) return null;
  const slug = path.slice(productPrefix.length).replace(/\/$/, "");
  return slug && !slug.includes("/") ? slug : null;
}

/** Whether nothing of a product can be bought now: every variant sold out. */
export const productSoldOut = (product: Pick<PublicProduct, "variants">) =>
  !product.variants.some((variant) => variant.available && variant.inStock);

// --- Back in stock -----------------------------------------------------------

/** Who's waiting for a product to come back, as its editor shows it. */
export const stockAlertCountSchema = z.object({
  /** Addresses waiting for it to come back; never who they are. */
  waiting: z.number().int(),
});
export type StockAlertCount = z.infer<typeof stockAlertCountSchema>;
