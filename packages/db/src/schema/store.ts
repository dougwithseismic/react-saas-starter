import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The store's catalogue (PRD 93, part A). Shapes are in
// packages/contracts/src/store.ts; the server parses them on the way in.
// Money is an integer in the store currency's smallest unit.

// A product: what's sold, its ordered images (the first is the cover, the
// second shows on hover) and its options. Draft and archived products have
// no public page; active ones are on sale.
export const storeProducts = pgTable(
  "store_products",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    // Markdown.
    description: text("description").notNull().default(""),
    // draft, active or archived.
    status: text("status").notNull().default("draft"),
    // physical or digital.
    kind: text("kind").notNull().default("physical"),
    media: jsonb("media")
      .$type<{ src: string; alt: string }[]>()
      .notNull()
      .default([]),
    // The price a variant without its own sells for, and its "was" price.
    price: integer("price"),
    compareAtPrice: integer("compare_at_price"),
    seoTitle: text("seo_title").notNull().default(""),
    seoDescription: text("seo_description").notNull().default(""),
    shareImage: text("share_image").notNull().default(""),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    // Up to three: [{ name: "Size", values: ["S", "M"] }].
    options: jsonb("options")
      .$type<{ name: string; values: string[] }[]>()
      .notNull()
      .default([]),
    // Whether stock is counted, and whether it still sells at none.
    trackStock: boolean("track_stock").notNull().default(false),
    sellWhenOut: boolean("sell_when_out").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    // When it first went on sale.
    publishedAt: at("published_at"),
  },
  (t) => [
    index("store_products_status_idx").on(t.status, t.updatedAt),
    index("store_products_created_idx").on(t.createdAt),
  ],
);

// One per combination of the product's option values (one for a product
// without options), in the combinations' order.
export const storeVariants = pgTable(
  "store_variants",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    // One value per option, in the options' order.
    options: jsonb("options").$type<string[]>().notNull().default([]),
    sku: text("sku").notNull().default(""),
    // Null: the product's.
    price: integer("price"),
    compareAtPrice: integer("compare_at_price"),
    stock: integer("stock").notNull().default(0),
    // Grams.
    weight: integer("weight"),
    image: text("image"),
    // Off: this combination isn't sold.
    available: boolean("available").notNull().default(true),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("store_variants_product_idx").on(t.productId, t.position)],
);

// Categories nest one level (Clothing → T-shirts), in the admins' order.
export const storeCategories = pgTable(
  "store_categories",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    image: text("image").notNull().default(""),
    parentId: text("parent_id"),
    position: integer("position").notNull().default(0),
    // draft or active: a draft category has no page and shows nowhere.
    status: text("status").notNull().default("active"),
    // How its products are ordered when a grid doesn't say.
    sort: text("sort").notNull().default("manual"),
    seoTitle: text("seo_title").notNull().default(""),
    seoDescription: text("seo_description").notNull().default(""),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("store_categories_parent_idx").on(t.parentId, t.position)],
);

// Which categories a product is in, and its place in each one's own order.
export const storeProductCategories = pgTable(
  "store_product_categories",
  {
    productId: text("product_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => storeCategories.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.categoryId] }),
    index("store_product_categories_category_idx").on(t.categoryId, t.position),
  ],
);

// The store's settings: one row, id "store".
export const storeSettings = pgTable("store_settings", {
  id: text("id").primaryKey(),
  currency: text("currency").notNull().default("GBP"),
  pricesIncludeTax: boolean("prices_include_tax").notNull().default(true),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
