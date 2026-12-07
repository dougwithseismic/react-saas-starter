// The store's two system pages (PRD 93, part A): how every product and
// every category looks, designed once in the editor. Neither has an
// address of its own: the product page shows at /products/<slug>, the
// category page at /shop/<slug> and at /shop for every product.
import { storePageSlugs } from "../../store.js";
import type { TemplatePage } from "../build.js";

export const productPage: TemplatePage = {
  slug: storePageSlugs.product,
  title: "Product",
  description:
    "How every product's page looks: its gallery, options, price and what else to show beside it.",
  sections: [
    {
      block: "ProductDetails",
      name: "Product details",
      props: {
        gallery: "below",
        showBreadcrumbs: true,
        showSku: false,
        showQuantity: true,
        showDescription: true,
        sticky: true,
      },
    },
    // The product's verified reviews (PRD 129): nothing shows until a
    // buyer has written one.
    {
      block: "Reviews",
      name: "Reviews",
      props: {
        of: "current",
        heading: "Reviews",
        limit: 6,
        layout: "list",
        showSummary: true,
        allowWriting: true,
      },
    },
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
  ],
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
