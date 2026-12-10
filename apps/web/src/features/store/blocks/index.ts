/*
 * The store's blocks (PRD 93, part A), by the names pages store
 * (siteBlockNames in packages/contracts), with free delivery for pages
 * and overlays, and a discount code for overlays (PRD 95, part C); and a
 * product's page in pieces (PRD 156, part A1: ./pieces).
 */
import type { UserComponent } from "@craftjs/core";
import { productPieceBlockNames } from "@repo/contracts";
import { CategoryList } from "./category-list";
import {
  ProductBundle,
  ProductBuyBox,
  ProductGallery,
  ProductPrice,
  ProductReviews,
  ProductStock,
} from "./pieces";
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
  ...productPieceBlockNames,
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
  ProductGallery: ProductGallery as UserComponent<never>,
  ProductBuyBox: ProductBuyBox as UserComponent<never>,
  ProductPrice: ProductPrice as UserComponent<never>,
  ProductStock: ProductStock as UserComponent<never>,
  ProductReviews: ProductReviews as UserComponent<never>,
  ProductBundle: ProductBundle as UserComponent<never>,
};
