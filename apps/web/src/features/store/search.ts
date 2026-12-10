import { orderFilters, productStatuses } from "@repo/contracts";
import { z } from "zod";

/** Admin → Store → Products keeps its search, status filter and page in the URL. */
export const storeProductsSearch = z.object({
  q: z.string().max(100).optional().catch(undefined),
  status: z.enum(productStatuses).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).optional().catch(undefined),
});
export type StoreProductsSearch = z.infer<typeof storeProductsSearch>;

/** Admin → Store → Orders keeps its search, filter and page in the URL. */
export const storeOrdersSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  status: z.enum(orderFilters).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).optional().catch(undefined),
});
export type StoreOrdersSearch = z.infer<typeof storeOrdersSearch>;

/** The category open in Admin → Store → Categories: an id, or "new". */
export const storeCategoriesSearch = z.object({
  category: z.string().max(200).optional().catch(undefined),
});

/** Admin → Store → Designs: the product designs, or `?kind=category`'s. */
export const storeDesignsSearch = z.object({
  kind: z.enum(["product", "category"]).optional().catch(undefined),
});
export type StoreDesignsSearch = z.infer<typeof storeDesignsSearch>;
