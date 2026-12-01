/*
 * The store's blocks (PRD 93, part A), by the names pages store
 * (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { CategoryList } from "./category-list";
import { ProductCard } from "./product-card";
import { ProductDetails } from "./product-details";
import { ProductGrid } from "./product-grid";

export const storeBlockNames = [
  "ProductDetails",
  "ProductGrid",
  "ProductCard",
  "CategoryList",
] as const;

export const storeBlocks: Record<
  (typeof storeBlockNames)[number],
  UserComponent<never>
> = {
  ProductCard: ProductCard as UserComponent<never>,
  ProductGrid: ProductGrid as UserComponent<never>,
  ProductDetails: ProductDetails as UserComponent<never>,
  CategoryList: CategoryList as UserComponent<never>,
};
