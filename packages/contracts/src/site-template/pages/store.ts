// The store's two system pages (PRD 93, part A): how every product and
// every category looks, designed once in the editor; the product's made of
// layers bound to its fields (PRD 156, part A1). Neither has an
// address of its own: the product page shows at /products/<slug>, the
// category page at /shop/<slug> and at /shop for every product.
import { storePageSlugs } from "../../store.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import {
  button,
  grid,
  merge,
  section,
  stack,
  sx,
  text,
  wrap,
} from "../presets/kit.js";

const ink = "var(--ink)";
const muted = "var(--muted)";

/** The product's own blocks, with the words the template gives them. */
const block = (
  name: BlockSpec["block"],
  layer: string,
  props: Record<string, unknown> = {},
): BlockSpec => ({ block: name, name: layer, props });

/** "Sale", then the category, linked: each gone when the product has none. */
const chips = () =>
  stack(
    {
      name: "Sale and category",
      style: sx({
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
      }),
    },
    [
      text("{product.onSale}", {
        name: "On sale",
        tag: "p",
        preset: "tag",
        style: sx({
          paddingInline: 10,
          paddingBlock: 5,
          borderRadius: 999,
          background: "var(--accent)",
          color: ink,
        }),
      }),
      button(
        { label: "{product.category}", href: "{product.categoryUrl}" },
        {
          name: "Category",
          variant: "link",
          style: sx({ fontSize: 14, color: muted }),
        },
      ),
    ],
  );

/**
 * The template's Product page: the pictures beside the name, the rating,
 * the price, the summary, how many are left, a bundle's contents and the
 * buy box, kept in view on wide screens; then the description,
 * the reviews and more from the category.
 */
export function productPageSections(): BlockSpec[] {
  return [
    section(
      {
        name: "Product",
        style: merge(
          sx({ ...wrap, background: "#ffffff", gap: 40 }),
          sx({ paddingTop: 48, paddingBottom: "var(--section-gap)" }),
        ),
      },
      [
        grid(
          {
            name: "Columns",
            style: sx(
              {
                gridTemplateColumns: "minmax(0, 7fr) minmax(0, 5fr)",
                gap: 64,
                alignItems: "start",
                alignSelf: "stretch",
              },
              { gap: 40 },
              { gridTemplateColumns: "minmax(0, 1fr)", gap: 32 },
            ),
          },
          [
            block("ProductGallery", "Gallery", { layout: "below" }),
            stack(
              {
                name: "Info",
                style: sx(
                  {
                    gap: 24,
                    minWidth: 0,
                    position: "sticky",
                    top: "calc(var(--nav-space, 96px) + 16px)",
                  },
                  undefined,
                  { position: "static" },
                ),
              },
              [
                stack({ name: "Head", style: sx({ gap: 12 }) }, [
                  chips(),
                  text("{product.title}", {
                    name: "Name",
                    tag: "h1",
                    preset: "h2",
                    style: sx({ color: ink }),
                  }),
                  button(
                    { label: "★ {product.rating}", href: "#reviews" },
                    {
                      name: "Rating",
                      variant: "link",
                      style: sx({ fontSize: 14, color: ink }),
                    },
                  ),
                ]),
                block("ProductPrice", "Price", {
                  size: "medium",
                  showTax: true,
                }),
                text("{product.summary}", {
                  name: "Summary",
                  tag: "p",
                  preset: "body",
                  style: sx({ color: muted }),
                }),
                block("ProductStock", "Stock"),
                block("ProductBundle", "Bundle contents"),
                block("ProductBuyBox", "Buy box", {
                  showQuantity: true,
                  showSku: false,
                }),
              ],
            ),
          ],
        ),
      ],
    ),
    // The description, as written in Admin → Store: gone when there's none.
    {
      block: "Article",
      name: "Description",
      props: {
        markdown: "{product.description}",
        hero: false,
        contents: false,
        readingTime: false,
      },
    },
    // The product's verified reviews (PRD 129): nothing shows until a
    // buyer has written one, but a buyer who can write one sees the box.
    block("ProductReviews", "Reviews", {
      heading: "Reviews",
      limit: 6,
      layout: "list",
      showSummary: true,
      allowWriting: true,
    }),
    {
      block: "ProductGrid",
      name: "More from the category",
      props: {
        heading: "You might also like",
        intro: false,
        source: "current",
        columns: 4,
        columnsTablet: 3,
        columnsMobile: 2,
        limit: 4,
        filters: false,
        loadMore: false,
      },
    },
  ];
}

export const productPage: TemplatePage = {
  slug: storePageSlugs.product,
  title: "Product",
  description:
    "How every product's page looks: its pictures, name, price, options and buy box, its description and reviews, each a layer filled in from the product.",
  // Bound layers and the product's blocks (PRD 156, part A1), in place of
  // the one Product details block, which stays for pages that use it.
  sections: productPageSections(),
};

export const categoryPage: TemplatePage = {
  slug: storePageSlugs.category,
  title: "Category",
  description:
    "How every category's page looks, and the shop page with every product.",
  sections: [
    {
      block: "ProductGrid",
      name: "Category products",
      props: {
        heading: "",
        intro: true,
        source: "current",
        columns: 3,
        columnsTablet: 3,
        columnsMobile: 2,
        limit: 12,
        filters: true,
        loadMore: true,
      },
    },
  ],
};
