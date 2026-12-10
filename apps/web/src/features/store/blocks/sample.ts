/*
 * What the editor shows in a Product details block before the shop has a
 * product to show: a made-up product with two options, a sale price, a
 * combination that's sold out and one that isn't offered, so every state
 * of the design can be seen and styled. Visitors never see it.
 */
import type { PublicProduct, SiteStore, StorePageKind } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { sampleReviews, sampleSummary } from "../../reviews/sample";
import { productListOptions } from "../queries";

const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: `TOTE-${options.map((value) => value.slice(0, 3).toUpperCase()).join("-")}`,
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
  ...extra,
});

export const sampleProduct: PublicProduct = {
  id: "sample",
  slug: "sample",
  title: "Everyday tote",
  description:
    "A sample product, shown while the shop has none to show. Each product's page shows its own title, images, options and description here.\n\n- Heavy canvas with a lined pocket\n- Fits a 16-inch laptop",
  kind: "physical",
  status: "active",
  media: [
    { src: "/site/desk.webp", alt: "A tote bag on a desk" },
    { src: "/site/lounge.webp", alt: "The tote bag in a lounge" },
    { src: "/site/window-seat.webp", alt: "The tote bag by a window" },
  ],
  price: 3200,
  compareAtPrice: 4000,
  options: [
    { name: "Colour", values: ["Natural", "Black", "Olive"] },
    { name: "Size", values: ["Regular", "Large"] },
  ],
  variants: [
    variant("s1", ["Natural", "Regular"]),
    variant("s2", ["Natural", "Large"], { price: 3800, compareAtPrice: null }),
    variant("s3", ["Black", "Regular"], { left: 2 }),
    variant("s4", ["Black", "Large"], {
      price: 3800,
      compareAtPrice: null,
      inStock: false,
      left: 0,
    }),
    variant("s5", ["Olive", "Regular"], { image: "/site/lounge.webp" }),
    variant("s6", ["Olive", "Large"], { available: false }),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

/**
 * The made-up product as its page would show it, with made-up reviews: the
 * Product page's design is drawn with it (PRD 156) when there's no product
 * to show, or it's chosen.
 */
export const sampleProductStore: SiteStore = {
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  product: sampleProduct,
  reviews: { summary: sampleSummary, reviews: sampleReviews },
};

/** /shop: the Category page with no category. */
export const shopStore: SiteStore = {
  kind: "category",
  currency: "GBP",
  pricesIncludeTax: true,
  category: null,
};

/** What each store page's design is drawn with when there's nothing else. */
export const sampleStorePages: Record<StorePageKind, SiteStore> = {
  product: sampleProductStore,
  category: shopStore,
};

/** A store page's sample in the store's currency, once it's known. */
export function sampleStoreIn(
  kind: StorePageKind,
  currency: string | undefined,
): SiteStore {
  const store = sampleStorePages[kind];
  return currency && currency !== store.currency
    ? { ...store, currency }
    : store;
}

/**
 * The store's currency, as its product list says (the one Product details'
 * sample reads), so a sample's prices are in it.
 */
export function useStoreCurrency(enabled: boolean): string | undefined {
  return useQuery({
    ...productListOptions({ limit: 1 }),
    enabled,
    select: (list) => list.currency,
  }).data;
}
