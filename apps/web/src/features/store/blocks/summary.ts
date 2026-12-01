/*
 * Choosing a product's options on its page: which variant the choices
 * make, how each value stands, and where the choices start.
 */
import type { PublicProduct, PublicVariant } from "@repo/contracts";

/** The variant with exactly these values, if the product sells it. */
export function variantFor(
  product: Pick<PublicProduct, "variants">,
  chosen: (string | undefined)[],
): PublicVariant | undefined {
  return product.variants.find(
    (variant) =>
      variant.options.length === chosen.length &&
      variant.options.every((value, index) => value === chosen[index]),
  );
}

/**
 * How a value of option `index` stands with the other choices kept: on sale
 * and in stock, sold out, or a combination the product doesn't offer.
 * "none" when no combination with it is offered at all.
 */
export function valueState(
  product: Pick<PublicProduct, "variants">,
  chosen: (string | undefined)[],
  index: number,
  value: string,
): "ok" | "soldout" | "unavailable" | "none" {
  const offered = product.variants.filter(
    (variant) => variant.available && variant.options[index] === value,
  );
  if (offered.length === 0) return "none";
  const exact = variantFor(
    product,
    chosen.map((each, at) => (at === index ? value : each)),
  );
  if (!exact?.available) return "unavailable";
  return exact.inStock ? "ok" : "soldout";
}

/**
 * The choices after picking `value` for option `index`: the others stay if
 * that combination is offered; otherwise the closest offered combination
 * with the value (in stock first) takes over.
 */
export function choose(
  product: Pick<PublicProduct, "variants">,
  chosen: (string | undefined)[],
  index: number,
  value: string,
): string[] {
  const next = chosen.map((each, at) => (at === index ? value : each));
  const exact = variantFor(product, next);
  if (exact?.available) return exact.options;
  const candidates = product.variants.filter(
    (variant) => variant.available && variant.options[index] === value,
  );
  const score = (variant: PublicVariant) =>
    variant.options.filter((each, at) => each === next[at]).length * 2 +
    (variant.inStock ? 1 : 0);
  const best = [...candidates].sort((a, b) => score(b) - score(a))[0];
  return best ? best.options : next.map((each) => each ?? "");
}

/** Where a product page starts: the variant asked for, else the first in stock. */
export function firstChoice(
  product: Pick<PublicProduct, "variants">,
  asked?: string | null,
): string[] {
  const offered = product.variants.filter((variant) => variant.available);
  const start =
    (asked && offered.find((variant) => variant.id === asked)) ||
    offered.find((variant) => variant.inStock) ||
    offered[0] ||
    product.variants[0];
  return start ? [...start.options] : [];
}
