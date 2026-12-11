/*
 * The store's remote data (PRD 93, part A): the public lists its blocks
 * read, and Admin → Store's. A server render fetches what a page's store
 * blocks show before it draws (prefetchStore), so crawlers read the
 * products and the browser starts from the same data.
 */
import {
  adminCategoryListSchema,
  adminCourseSaleSchema,
  adminProductListSchema,
  adminProductSchema,
  bumpCandidatesSchema,
  bundleCandidatesSchema,
  bundleOwnedSchema,
  type CategoryDesign,
  type CourseSaleInput,
  categoryDesignDeletedSchema,
  categoryDesignListSchema,
  categoryListSchema,
  designChosenSchema,
  designSources,
  discountListSchema,
  isProductPieceBlock,
  lockOffersSchema,
  type ProductDesign,
  type ProductListQuery,
  productDesignDeletedSchema,
  productDesignListSchema,
  productListSchema,
  productResponseSchema,
  publicCourseSaleResponseSchema,
  type SiteStore,
  type StoreDesignUser,
  type StorePageKind,
  type StoreSort,
  stockAlertCountSchema,
  storeOverviewSchema,
  storePagePreviewSchema,
  storeSorts,
} from "@repo/contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { designsApi } from "../designs/queries";

/** A query string from the set values only; a list repeats its key. */
export function queryString(query: Record<string, unknown>) {
  const params = new URLSearchParams();
  const set = (value: unknown) =>
    value !== undefined && value !== null && value !== "";
  for (const [key, value] of Object.entries(query))
    if (Array.isArray(value))
      for (const each of value) {
        if (set(each)) params.append(key, String(each));
      }
    else if (set(value)) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
}

// --- Public ----------------------------------------------------------------

/** One page of a product list, for a block that doesn't load more. */
export const productListOptions = (query: ProductListQuery) =>
  queryOptions({
    queryKey: ["store-products", query],
    queryFn: ({ signal }) =>
      api(
        `/api/store/products${queryString(query)}`,
        productListSchema,
        signal,
      ),
    staleTime: 60_000,
  });

/** A product list that loads more on request, a page at a time. */
export const productPagesOptions = (query: Omit<ProductListQuery, "offset">) =>
  infiniteQueryOptions({
    queryKey: ["store-product-pages", query],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api(
        `/api/store/products${queryString({ ...query, offset: pageParam })}`,
        productListSchema,
        signal,
      ),
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 60_000,
  });

/** One active product, by id or address. */
export const productOptions = (ref: string) =>
  queryOptions({
    queryKey: ["store-product", ref],
    queryFn: ({ signal }) =>
      api(
        `/api/store/products/${encodeURIComponent(ref)}`,
        productResponseSchema,
        signal,
      ),
    staleTime: 60_000,
    retry: false,
  });

/** What a signed-in buyer already has of a bundle's items (part D1). */
export const bundleOwnedOptions = (ref: string) =>
  queryOptions({
    queryKey: ["store-bundle-owned", ref],
    queryFn: ({ signal }) =>
      api(
        `/api/store/products/${encodeURIComponent(ref)}/owned`,
        bundleOwnedSchema,
        signal,
      ),
    staleTime: 60_000,
    retry: false,
  });

/**
 * How a course is sold in the store (PRD 99, part C1): its product, price
 * and variant, or null when it isn't on sale.
 */
export const courseSaleOptions = (courseId: string) =>
  queryOptions({
    queryKey: ["store-course-sale", courseId],
    queryFn: ({ signal }) =>
      api(
        `/api/store/courses/${encodeURIComponent(courseId)}/sale`,
        publicCourseSaleResponseSchema,
        signal,
      ),
    staleTime: 60_000,
  });

/**
 * What a "Bought a product" paywall offers (PRD 94, part C): the lock's
 * products that are on sale, in its order, with the variant Buy adds.
 */
export const lockOffersOptions = (ids: readonly string[]) =>
  queryOptions({
    queryKey: ["store-lock-offers", ...ids],
    queryFn: ({ signal }) =>
      api(
        `/api/store/offers?products=${encodeURIComponent(ids.join(","))}`,
        lockOffersSchema,
        signal,
      ),
    staleTime: 60_000,
  });

/** Active categories: top-level ("top") or the ones under a category. */
export const categoryCardsOptions = (parent: string) =>
  queryOptions({
    queryKey: ["store-categories", parent],
    queryFn: ({ signal }) =>
      api(
        `/api/store/categories${queryString({ parent })}`,
        categoryListSchema,
        signal,
      ),
    staleTime: 60_000,
  });

// --- What a page's blocks need -----------------------------------------------

type Node = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
};

export type GridProps = {
  source?: "current" | "all" | "category" | "tags" | "picked";
  category?: string;
  tags?: string;
  products?: string[];
  sort?: string;
  limit?: number;
  filters?: boolean;
  loadMore?: boolean;
};

/** The filters a grid takes from the address: sort, options, price, stock. */
export function gridFilters(search: string) {
  const params = new URLSearchParams(search);
  const number = (key: string) => {
    const text = params.get(key);
    const value = text === null ? Number.NaN : Number(text);
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  };
  const sort = params.get("sort") ?? "";
  return {
    sort: (storeSorts as readonly string[]).includes(sort)
      ? (sort as StoreSort)
      : undefined,
    options: params.get("options")?.slice(0, 400) || undefined,
    min: number("min"),
    max: number("max"),
    stock: params.get("stock") === "in" ? ("in" as const) : undefined,
  };
}
export type GridFilters = ReturnType<typeof gridFilters>;

/**
 * What a Product grid asks for: its source (on a category page "current"
 * is that category, on a product page the product's first category without
 * it), its order and size, and the address's filters when it shows them.
 */
export function gridQuery(
  props: GridProps,
  store: SiteStore | undefined,
  filters: GridFilters | null,
): Omit<ProductListQuery, "offset"> {
  const limit = Math.min(48, Math.max(1, Math.round(props.limit ?? 12)));
  const sort = (props.sort || undefined) as ProductListQuery["sort"];
  const base = (() => {
    switch (props.source ?? "current") {
      case "category":
        return props.category
          ? { source: "category" as const, category: props.category }
          : { source: "category" as const };
      case "tags":
        return { source: "tags" as const, tags: props.tags?.trim() };
      case "picked":
        return {
          source: "picked" as const,
          ids: (props.products ?? []).join(","),
        };
      case "all":
        return { source: "all" as const };
      default: {
        if (store?.kind === "category" && store.category)
          return { source: "category" as const, category: store.category.id };
        const product = store?.kind === "product" ? store.product : undefined;
        const first = product?.categories[0];
        if (product)
          return first
            ? {
                source: "category" as const,
                category: first.id,
                exclude: product.id,
              }
            : { source: "all" as const, exclude: product.id };
        return { source: "all" as const };
      }
    }
  })();
  const query: Omit<ProductListQuery, "offset"> = { ...base, limit };
  if (sort) query.sort = sort;
  if (filters) {
    if (filters.sort) query.sort = filters.sort;
    if (filters.options) query.options = filters.options;
    if (filters.min !== undefined) query.min = filters.min;
    if (filters.max !== undefined) query.max = filters.max;
    if (filters.stock) query.stock = filters.stock;
  }
  return query;
}

/**
 * Loads what the page's store blocks show, for a server render and before a
 * navigation shows the page. A failure leaves the block to fetch it itself.
 */
export function prefetchStore(
  content: unknown,
  store: SiteStore | undefined,
  search: string,
) {
  if (!content || typeof content !== "object") return [];
  const jobs: Promise<unknown>[] = [];
  const soft = (job: Promise<unknown>) => jobs.push(job.catch(() => undefined));
  for (const node of Object.values(content as Record<string, Node>)) {
    const name = node?.type?.resolvedName;
    const props = node?.props ?? {};
    if (name === "ProductGrid") {
      const grid = props as GridProps;
      const query = gridQuery(
        grid,
        store,
        grid.filters ? gridFilters(search) : null,
      );
      soft(
        grid.loadMore
          ? queryClient.ensureInfiniteQueryData(productPagesOptions(query))
          : queryClient.ensureQueryData(productListOptions(query)),
      );
      // Its intro's category chips.
      if (props.intro && store?.kind === "category")
        soft(
          queryClient.ensureQueryData(
            categoryCardsOptions(categoryParent("current", store)),
          ),
        );
    } else if (
      name === "ProductCard" ||
      name === "ProductDetails" ||
      isProductPieceBlock(name)
    ) {
      // A product block picks its product (PRD 156). On the product's own
      // page, Product details and a product block picking that product
      // read it from the page; a Product card always fetches its own.
      const ref = typeof props.product === "string" ? props.product : "";
      const own =
        store?.product &&
        (name === "ProductDetails" ||
          (isProductPieceBlock(name) && ref === store.product.id));
      if (ref && !own) soft(queryClient.ensureQueryData(productOptions(ref)));
    } else if (name === "CategoryList") {
      soft(
        queryClient.ensureQueryData(
          categoryCardsOptions(listParent(props, store)),
        ),
      );
    }
  }
  return jobs;
}

/** A Category list's: the top level, the page's neighbours, or one's. */
export function listParent(
  props: { parent?: unknown; category?: unknown },
  store: SiteStore | undefined,
) {
  if (props.parent === "category")
    return typeof props.category === "string" && props.category
      ? props.category
      : "top";
  return categoryParent(props.parent ?? "top", store);
}

/** The categories a Category list shows: "top", or under a category's id. */
export function categoryParent(parent: unknown, store: SiteStore | undefined) {
  if (parent === "current") {
    const category = store?.kind === "category" ? store.category : null;
    // One with none under it lists its siblings: its parent's, or the top.
    if (!category) return "top";
    return category.children.length
      ? category.id
      : (category.parentId ?? "top");
  }
  return typeof parent === "string" && parent ? parent : "top";
}

// --- Admin -----------------------------------------------------------------

export const storeOverviewOptions = queryOptions({
  queryKey: ["admin-store"],
  queryFn: ({ signal }) => api("/api/admin/store", storeOverviewSchema, signal),
});

/** Store → Discounts' codes; the Discount code block chooses from them too. */
export const adminDiscountsOptions = queryOptions({
  queryKey: ["admin-store-discounts"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/discounts", discountListSchema, signal),
});

export type AdminProductQuery = {
  q?: string;
  status?: "draft" | "active" | "archived";
  category?: string;
  page?: number;
};
export const adminProductsOptions = (query: AdminProductQuery) =>
  queryOptions({
    queryKey: ["admin-store-products", query],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/products${queryString(query)}`,
        adminProductListSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

export const adminProductOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin-store-product", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/products/${encodeURIComponent(id)}`,
        adminProductSchema,
        signal,
      ),
  });

/**
 * How many addresses wait for a product to come back in stock (PRD 95,
 * part C). Under the product's key, so a save refreshes it.
 */
export const adminStockAlertsOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin-store-product", id, "stock-alerts"],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/products/${encodeURIComponent(id)}/stock-alerts`,
        stockAlertCountSchema,
        signal,
      ),
  });

/** The bundle editor's search: products and courses to add (part D1). */
export const bundleCandidatesOptions = (q: string, exclude?: string) =>
  queryOptions({
    queryKey: ["admin-store-bundle-items", q, exclude ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/bundle-items${queryString({ q, exclude })}`,
        bundleCandidatesSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

/** The order bump picker's search: downloads and courses (PRD 126, part A1). */
export const bumpCandidatesOptions = (q: string, exclude?: string) =>
  queryOptions({
    queryKey: ["admin-store-bump-items", q, exclude ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/bump-items${queryString({ q, exclude })}`,
        bumpCandidatesSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

/** A course's sale in the store, for its page in Admin → Courses. */
export const adminCourseSaleOptions = (courseId: string) =>
  queryOptions({
    queryKey: ["admin-store-course-sale", courseId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/courses/${encodeURIComponent(courseId)}/sale`,
        adminCourseSaleSchema,
        signal,
      ),
  });

/** Puts a course on sale at a price, or takes it off. */
export const saveCourseSale = (courseId: string, input: CourseSaleInput) =>
  post(
    `/api/admin/store/courses/${encodeURIComponent(courseId)}/sale`,
    adminCourseSaleSchema,
    input,
    "PUT",
  );

export const adminCategoriesOptions = queryOptions({
  queryKey: ["admin-store-categories"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/categories", adminCategoryListSchema, signal),
});

/** After a write: every store list, public and admin, reads again. */
export function refreshStore() {
  for (const key of [
    "admin-store",
    "admin-store-products",
    "admin-store-product",
    "admin-store-categories",
    "admin-store-bundle-items",
    "admin-store-bump-items",
    "admin-store-course-sale",
    "store-course-sale",
    "store-lock-offers",
    "store-products",
    "store-product-pages",
    "store-product",
    "store-categories",
    "site-page",
  ])
    void queryClient.invalidateQueries({ queryKey: [key] });
}

/**
 * The product or category the page editor previews a store page with (PRD
 * 156): the list to pick from and the one shown, as its page shows it.
 */
export const storePagePreviewOptions = (
  kind: "product" | "category",
  slug?: string,
) =>
  queryOptions({
    queryKey: ["admin-store", "page-preview", kind, slug ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/page-preview${queryString({ kind, slug })}`,
        storePagePreviewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

/* Designs (PRD 156, part A2) ---------------------------------------------- */

// Under "admin-store", so a store write reads the use counts again.
export const productDesigns = designsApi<ProductDesign, StoreDesignUser>(
  "/api/admin/store/product-designs",
  ["admin-store", "product-designs"],
  { list: productDesignListSchema, deleted: productDesignDeletedSchema },
);
export const categoryDesigns = designsApi<CategoryDesign, StoreDesignUser>(
  "/api/admin/store/category-designs",
  ["admin-store", "category-designs"],
  { list: categoryDesignListSchema, deleted: categoryDesignDeletedSchema },
);

/**
 * After a design change: what reads a product's or category's design, and
 * the pages drawn with them. The designs' list is the caller's.
 */
export function refreshStoreDesigns() {
  for (const key of [
    "admin-store-product",
    "admin-store-categories",
    "site-page",
  ])
    void queryClient.invalidateQueries({ queryKey: [key] });
}

/** A product's or a category's design, or null for the default. */
export const chooseStoreDesign = (
  kind: StorePageKind,
  id: string,
  designId: string | null,
) =>
  post(
    `/api/admin/store/${designSources[kind].many}/${encodeURIComponent(id)}/design`,
    designChosenSchema,
    { designId },
    "PUT",
  );
