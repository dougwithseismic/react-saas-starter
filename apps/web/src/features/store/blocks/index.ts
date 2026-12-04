/*
 * The store's blocks (PRD 93, part A), by the names pages store
 * (siteBlockNames in packages/contracts), with free delivery for pages
 * and overlays, and a discount code for overlays (PRD 95, part C).
 */
import type { UserComponent } from "@craftjs/core";
import { CategoryList } from "./category-list";
import { ProductCard } from "./product-card";
import { ProductDetails } from "./product-details";
import { ProductGrid } from "./product-grid";
import { DiscountCode, FreeDelivery } from "./promos";

export const storeBlockNames = [
  "ProductDetails",
  "ProductGrid",
  "ProductCard",
  "CategoryList",
  "FreeDelivery",
  "DiscountCode",
] as const;

export const storeBlocks: Record<
  (typeof storeBlockNames)[number],
  UserComponent<never>
> = {
  ProductCard: ProductCard as UserComponent<never>,
  ProductGrid: ProductGrid as UserComponent<never>,
  ProductDetails: ProductDetails as UserComponent<never>,
  CategoryList: CategoryList as UserComponent<never>,
  FreeDelivery: FreeDelivery as UserComponent<never>,
  DiscountCode: DiscountCode as UserComponent<never>,
};
