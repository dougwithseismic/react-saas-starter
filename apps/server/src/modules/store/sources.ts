/*
 * The store in the sitemap, llms files, the site's own search and the
 * addresses redirects never shadow (PRD 93, part A): every active product
 * and category, and /shop. Only while the system page that shows them is
 * published (without it their addresses answer 404), and never one a page
 * made there before the store hides: the page is listed instead.
 */
import {
  categoryPath,
  pagePath,
  plainText,
  productPath,
  shopPath,
  storePageSlugs,
} from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { Store } from "./service.js";

type Snapshot = Awaited<ReturnType<Store["catalogue"]>> & {
  live: Set<string>;
  /** Store addresses a page made there first shows at instead. */
  hidden: Set<string>;
};

export function storeSources(
  store: Pick<Store, "catalogue" | "livePages" | "shadowingPages">,
): SeoSource[] {
  // Each build (a sitemap, the search index) asks both sources at once:
  // they share one read, dropped once it's done so the next build reads
  // afresh.
  let reading: Promise<Snapshot> | null = null;
  const read = () => {
    reading ??= Promise.all([
      store.catalogue(),
      store.livePages(),
      store.shadowingPages(),
    ])
      .then(([catalogue, live, shadowing]) => ({
        ...catalogue,
        live,
        hidden: new Set(shadowing.map((page) => pagePath(page.slug))),
      }))
      .finally(() => {
        reading = null;
      });
    return reading;
  };
  return [
    {
      name: "products",
      async entries(): Promise<SeoEntry[]> {
        const { products, live, hidden } = await read();
        if (!live.has(storePageSlugs.product)) return [];
        return products
          .filter(({ row }) => !hidden.has(productPath(row.slug)))
          .map(({ row, skus }) => ({
            path: productPath(row.slug),
            title: row.seoTitle || row.title,
            description:
              row.seoDescription ||
              plainText(row.description).slice(0, 160) ||
              row.title,
            lastmod: row.updatedAt.toISOString(),
            text: [
              plainText(row.description),
              row.tags.join(" "),
              row.options.flatMap((option) => option.values).join(" "),
              skus.join(" "),
            ]
              .filter(Boolean)
              .join("\n"),
          }));
      },
    },
    {
      name: "categories",
      async entries(): Promise<SeoEntry[]> {
        const { categories, live, hidden } = await read();
        if (!live.has(storePageSlugs.category)) return [];
        const newest = categories.reduce(
          (latest, row) => (row.updatedAt > latest ? row.updatedAt : latest),
          new Date(0),
        );
        const entries: SeoEntry[] = [
          {
            path: shopPath,
            title: "Shop",
            description: "Every product in the shop.",
            lastmod: newest.toISOString(),
            hub: true,
          },
          ...categories.map((row) => ({
            path: categoryPath(row.slug),
            title: row.seoTitle || row.title,
            description:
              row.seoDescription ||
              plainText(row.description).slice(0, 160) ||
              row.title,
            lastmod: row.updatedAt.toISOString(),
            text: plainText(row.description),
            // It lists products: found by its name, not theirs.
            hub: true,
          })),
        ];
        return entries.filter((entry) => !hidden.has(entry.path));
      },
    },
  ];
}
