/*
 * The store in the sitemap, llms files, the site's own search and the
 * addresses redirects never shadow (PRD 93, part A): every active product
 * and category, and /shop. Each only while the design that shows it is
 * published (its own, else its kind's default, else the store's page, PRD
 * 156 part A2; without one its address answers 404), and never one a page
 * made there before the store hides: the page is listed instead.
 */
import {
  categoryPath,
  pagePath,
  plainText,
  productPath,
  shopPath,
} from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { Store } from "./service.js";

type Snapshot = Awaited<ReturnType<Store["catalogue"]>> & {
  live: Awaited<ReturnType<Store["livePages"]>>;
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
        return products.flatMap(({ row, skus }) => {
          const flags = live.products.get(row.id);
          if (!flags || hidden.has(productPath(row.slug))) return [];
          return [
            {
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
              ...flags,
            },
          ];
        });
      },
    },
    {
      name: "categories",
      async entries(): Promise<SeoEntry[]> {
        const { categories: all, live, hidden } = await read();
        const categories = all.filter((row) => live.categories.has(row.id));
        const newest = categories.reduce(
          (latest, row) => (row.updatedAt > latest ? row.updatedAt : latest),
          new Date(0),
        );
        const entries: SeoEntry[] = [
          ...(live.shop
            ? [
                {
                  path: shopPath,
                  title: "Shop",
                  description: "Every product in the shop.",
                  lastmod: newest.toISOString(),
                  hub: true,
                  ...live.shop,
                },
              ]
            : []),
          ...categories.flatMap((row) => {
            const flags = live.categories.get(row.id);
            if (!flags) return [];
            return [
              {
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
                ...flags,
              },
            ];
          }),
        ];
        return entries.filter((entry) => !hidden.has(entry.path));
      },
    },
  ];
}
