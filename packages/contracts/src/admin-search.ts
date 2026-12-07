/*
 * Finding anything in the admin with ⌘K (PRD 139): the records half. The
 * bar searches screens, tabs, settings and actions in the browser; records
 * (pages, posts, products, courses, community posts, people, affiliates,
 * orders, forms and experiments) come from `GET /api/admin/search?q=`,
 * which asks each module with its own access rules.
 */
import { z } from "zod";

/** The kinds of record the bar finds, in the order it shows them. */
export const adminSearchKinds = [
  "pages",
  "posts",
  "products",
  "courses",
  "community",
  "people",
  "affiliates",
  "orders",
  "forms",
  "experiments",
] as const;
export const adminSearchKindSchema = z.enum(adminSearchKinds);
export type AdminSearchKind = z.infer<typeof adminSearchKindSchema>;

/** Each kind shows this many, with "See all in …" for the rest. */
export const adminSearchLimit = 5;

export const adminSearchLimits = {
  /** Shorter than this finds no records: one letter matches everything. */
  min: 2,
  max: 100,
} as const;

/** What each kind is called and where its whole list is. */
export const adminSearchKindInfo: Record<
  AdminSearchKind,
  { label: string; list: string; seeAll: (q: string) => string }
> = {
  pages: {
    label: "Pages",
    list: "Pages",
    seeAll: (q) => `/admin/pages?q=${encodeURIComponent(q)}`,
  },
  posts: {
    label: "Newsletter posts",
    list: "Newsletter",
    seeAll: (q) => `/admin/newsletter?q=${encodeURIComponent(q)}`,
  },
  products: {
    label: "Products",
    list: "Store",
    seeAll: (q) => `/admin/store?q=${encodeURIComponent(q)}`,
  },
  courses: {
    label: "Courses",
    list: "Courses",
    seeAll: (q) => `/admin/courses?q=${encodeURIComponent(q)}`,
  },
  community: {
    label: "Community posts",
    list: "Community",
    // The admin lists no posts: the server sends the community's own
    // search, under the address the community has.
    seeAll: () => "/admin/community",
  },
  people: {
    label: "People",
    list: "Users",
    seeAll: (q) => `/admin/users?q=${encodeURIComponent(q)}`,
  },
  affiliates: {
    label: "Affiliates",
    list: "Affiliates",
    seeAll: (q) =>
      `/admin/affiliates?tab=affiliates&q=${encodeURIComponent(q)}`,
  },
  orders: {
    label: "Orders",
    list: "Orders",
    seeAll: (q) => `/admin/store/orders?q=${encodeURIComponent(q)}`,
  },
  forms: {
    label: "Forms",
    list: "Forms",
    seeAll: (q) => `/admin/forms?q=${encodeURIComponent(q)}`,
  },
  experiments: {
    label: "Experiments",
    list: "Experiments",
    seeAll: (q) => `/admin/experiments?q=${encodeURIComponent(q)}`,
  },
};

/**
 * Kinds that name people. The bar keeps no recent place of these in the
 * browser, and the read-only demo finds only the sample rows of them.
 */
export const adminSearchPeopleKinds: readonly AdminSearchKind[] = [
  "community",
  "people",
  "affiliates",
  "orders",
];

/**
 * What a content editor's search finds (PRD 83): the pages they edit. Media
 * has no record kind; the bar finds the Media screen as a place.
 */
export const contentEditorSearchKinds: readonly AdminSearchKind[] = ["pages"];

export const adminSearchQuerySchema = z.object({
  q: z.string().trim().min(adminSearchLimits.min).max(adminSearchLimits.max),
});

export const adminSearchHitSchema = z.object({
  id: z.string(),
  kind: adminSearchKindSchema,
  /** The title, name or number. */
  title: z.string(),
  /** A second line: an address, an email, a status. */
  detail: z.string(),
  /** The record's own admin page. */
  href: z.string(),
});
export type AdminSearchHit = z.infer<typeof adminSearchHitSchema>;

export const adminSearchGroupSchema = z.object({
  kind: adminSearchKindSchema,
  hits: z.array(adminSearchHitSchema).max(adminSearchLimit),
  /** More matched than are shown. */
  more: z.boolean(),
  /** That kind's list, filtered by the search where it can be. */
  seeAll: z.string(),
});
export type AdminSearchGroup = z.infer<typeof adminSearchGroupSchema>;

export const adminSearchResultSchema = z.object({
  q: z.string(),
  /** Kinds with a match, in `adminSearchKinds` order. */
  groups: z.array(adminSearchGroupSchema),
});
export type AdminSearchResult = z.infer<typeof adminSearchResultSchema>;
