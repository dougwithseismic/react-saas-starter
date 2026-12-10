/*
 * The store's design kinds (PRD 156, part A2): what Store → Designs and a
 * product's or category's Page design card need of product and category
 * designs. Apart from the Designs page, so the product editor and the
 * categories page don't load the whole tab.
 */
import {
  type CategoryDesign,
  categoryPath,
  type ProductDesign,
  productPath,
  productStatusLabels,
  type StoreDesignUser,
  type StorePageKind,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { DesignFill, DesignKind } from "../../designs/queries";
import {
  categoryDesigns,
  chooseStoreDesign,
  productDesigns,
  refreshStoreDesigns,
  storePagePreviewOptions,
} from "../queries";

/**
 * What a store design is drawn with: this product or category as its page
 * shows it, else the latest changed product or the first category in the
 * admins' order (A1's page preview); a made-up product, or /shop, when
 * there's none.
 */
function useStoreFill(kind: StorePageKind, slug?: string): DesignFill {
  const asked = useQuery(storePagePreviewOptions(kind, slug)).data;
  // With none asked for, a category design shows the first category, not
  // /shop: that's the Category page's too.
  const first =
    kind === "category" && !slug ? asked?.items[0]?.slug : undefined;
  const firstShown = useQuery({
    ...storePagePreviewOptions(kind, first),
    enabled: !!first,
  }).data;
  const shown = (first ? firstShown?.shown : asked?.shown) ?? undefined;
  return useMemo(() => ({ store: shown }), [shown]);
}

/** A product's or a category's status, when it isn't on the site. */
const statusOf = (user: StoreDesignUser) =>
  user.status === "active" ? "" : productStatusLabels[user.status];

const storeKind = (kind: StorePageKind) =>
  ({
    source: kind,
    choose: (id: string, designId: string | null) =>
      chooseStoreDesign(kind, id, designId),
    detailOf: statusOf,
    useFill: (slug?: string) => useStoreFill(kind, slug),
    useRefreshItems: () => refreshStoreDesigns,
  }) as const;

export const productDesignKind: DesignKind<ProductDesign, StoreDesignUser> = {
  ...storeKind("product"),
  api: productDesigns,
  usersOf: (design) => design.products,
  previewing: (slug) => ({ product: slug }),
  pathOf: productPath,
  examples: "Big photo, Course",
};

export const categoryDesignKind: DesignKind<CategoryDesign, StoreDesignUser> = {
  ...storeKind("category"),
  api: categoryDesigns,
  usersOf: (design) => design.categories,
  previewing: (slug) => ({ category: slug }),
  pathOf: categoryPath,
  examples: "Lookbook, Big grid",
  also: "So does the shop's own page, /shop.",
};
