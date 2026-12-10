import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";
import { storeOrderItems, storeOrders, storeProducts } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// PRD 150, part A: license keys. A digital or bundle product's setting,
// edited on its page in Admin → Store: whether it issues a key with each
// unit sold, how many activations a key allows (null: unlimited) and how
// long it lasts (null: forever, else days from the order). Unticking keeps
// the numbers, so ticking it again brings them back.
export const licenseProducts = pgTable("license_products", {
  productId: text("product_id")
    .primaryKey()
    .references(() => storeProducts.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(true),
  activationLimit: integer("activation_limit"),
  days: integer("days"),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// PRD 150, part B: a paid plan's setting, edited in Admin → Store →
// Licenses: whether a workspace subscribed to it gets a license key, and
// how many activations the key allows (null: unlimited). There's no
// expiry: the key lasts while the workspace's subscription gives a plan
// with the setting on. Unticking keeps the number.
export const licensePlans = pgTable("license_plans", {
  planId: text("plan_id").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  activationLimit: integer("activation_limit"),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// One key per unit sold, made by the store's order writer when Stripe's
// webhook marks the order paid (never by a checkout route). The key is
// stored as written (`K7QF2-9XHMA-…`): it isn't a password, and the buyer
// sees it again in Account → Orders. The product's title, limit and expiry
// are kept as they were sold, so editing the product later changes no key
// already out. A full refund of the order sets `revoked_at`; an admin's
// disable sets `disabled_at`. `checked_at` is the last time an app called
// about it.
//
// Part B: a workspace's key for its plan has `organization_id` and no
// order, one per workspace, made by billing's listeners when Stripe's
// webhook gives the workspace a plan with the setting. Its status, limit
// and end are read from the subscription each time it's read;
// `product_title` and `activation_limit` are the plan's when it was made.
export const licenseKeys = pgTable(
  "license_keys",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "set null",
    }),
    productTitle: text("product_title").notNull(),
    orderId: text("order_id").references(() => storeOrders.id, {
      onDelete: "cascade",
    }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    orderItemId: text("order_item_id").references(() => storeOrderItems.id, {
      onDelete: "set null",
    }),
    activationLimit: integer("activation_limit"),
    expiresAt: at("expires_at"),
    disabledAt: at("disabled_at"),
    disabledBy: text("disabled_by").references(() => user.id, {
      onDelete: "set null",
    }),
    revokedAt: at("revoked_at"),
    checkedAt: at("checked_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("license_keys_key_idx").on(t.key),
    index("license_keys_order_idx").on(t.orderId),
    // A workspace has one plan key at most.
    uniqueIndex("license_keys_organization_idx").on(t.organizationId),
    check(
      "license_keys_one_source",
      sql`(${t.orderId} is null) <> (${t.organizationId} is null)`,
    ),
    index("license_keys_product_idx").on(t.productId, t.createdAt),
    index("license_keys_created_idx").on(t.createdAt),
  ],
);

// An instance a key is active on: what `activate` returns, named by the
// seller's app ("Sam's MacBook"). Deactivating (by the app, or an admin
// removing it) keeps the row with `deactivated_at`, so the admin sees what
// happened; only rows without it count against the limit.
export const licenseActivations = pgTable(
  "license_activations",
  {
    id: text("id").primaryKey(),
    licenseId: text("license_id")
      .notNull()
      .references(() => licenseKeys.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    deactivatedAt: at("deactivated_at"),
    removedBy: text("removed_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("license_activations_license_idx").on(t.licenseId, t.createdAt),
    index("license_activations_active_idx")
      .on(t.licenseId)
      .where(sql`${t.deactivatedAt} is null`),
  ],
);
