/*
 * Product and category designs (PRD 156, part A2): the general designs
 * (`../pages/designs.ts`) for the store. The Product page (`store/product`)
 * and the Category page (`store/category`) are the first of each; the
 * defaults are `design_defaults.product` and `.category`. A product sold
 * from a page of its own (a page's, a ticket, a booking) has no product
 * page, so no design either. The shop's own page (/shop, no category) is
 * drawn with the category default. A product in a split test of the
 * Product page's own (PRD 93, part D2) is drawn with the Product page until
 * the test ends, so the test keeps the page it's of.
 */
import {
  type CategoryDesignList,
  type ProductDesignList,
  type StoreDesignUser,
  unlistedKinds,
} from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  asc,
  type Database,
  eq,
  exists,
  inArray,
  notInArray,
  schema,
} from "@repo/db";
import { createDesigns, type TitleOf } from "../pages/designs.js";

const {
  storeProducts: products,
  storeCategories: categories,
  experiments,
} = schema;

type StoreUserRow = {
  id: string;
  title: string;
  status: StoreDesignUser["status"];
  designId: string | null;
};
const userOf = (row: StoreUserRow, title: string): StoreDesignUser => ({
  id: row.id,
  title,
  status: row.status,
});
/** What New design says when there's nothing to copy. */
const nothingToCopy = (page: string) =>
  `Your site has no ${page} to start from. Add the store's pages in Admin → Store first.`;

/**
 * A running or paused test of the Product page for this one product: its
 * page stays the Product page until the test ends.
 */
export const productPageTest = (productId: AnyPgColumn | string) =>
  and(
    eq(experiments.productId, productId),
    eq(experiments.kind, "page"),
    inArray(experiments.status, ["running", "paused"]),
  );

export function createStoreDesigns(db: Database) {
  const inProductTest = exists(
    db
      .select({ id: experiments.id })
      .from(experiments)
      .where(productPageTest(products.id)),
  );
  const product = createDesigns<StoreUserRow, StoreDesignUser>(db, {
    id: "product",
    key: "products",
    items: products,
    item: { id: products.id, slug: products.slug, designId: products.designId },
    withPage: notInArray(products.kind, [...unlistedKinds]),
    pinned: inProductTest,
    users: {
      id: products.id,
      title: products.title,
      status: products.status,
      designId: products.designId,
    },
    order: [asc(products.title), asc(products.id)],
    lockOrder: [products.id],
    userOf,
    says: {
      firstStays:
        "The Product page can't be deleted: products show it when no other design is live.",
      nothingToCopy: nothingToCopy("Product page"),
      itemGone: "That product doesn't exist any more.",
    },
  });
  const category = createDesigns<StoreUserRow, StoreDesignUser>(db, {
    id: "category",
    key: "categories",
    items: categories,
    item: {
      id: categories.id,
      slug: categories.slug,
      designId: categories.designId,
    },
    users: {
      id: categories.id,
      title: categories.title,
      status: categories.status,
      designId: categories.designId,
    },
    // As Admin → Store → Categories lists them.
    order: [
      asc(categories.position),
      asc(categories.title),
      asc(categories.id),
    ],
    lockOrder: [categories.id],
    userOf,
    says: {
      firstStays:
        "The Category page can't be deleted: categories and the shop show it when no other design is live.",
      nothingToCopy: nothingToCopy("Category page"),
      itemGone: "That category doesn't exist any more.",
    },
  });
  type Options = { titleOf?: TitleOf<StoreUserRow> };
  return {
    product: {
      ...product,
      list: product.list as (options?: Options) => Promise<ProductDesignList>,
    },
    category: {
      ...category,
      list: category.list as (options?: Options) => Promise<CategoryDesignList>,
    },
  };
}
