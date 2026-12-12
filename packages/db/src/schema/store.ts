import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { communityEvents } from "./community.js";
import { courses } from "./courses.js";
import { pages } from "./pages.js";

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
    // physical, digital, bundle (part D1: its items are in
    // store_bundle_items), course (PRD 99, part C1: `course_id`), page
    // (PRD 94, part C: `page_id`) or ticket (PRD 147, part B: `event_id`).
    kind: text("kind").notNull().default("physical"),
    // Optional Stripe/MoR tax code (PRD 154), e.g. txcd_10501000 for courses.
    taxCode: text("tax_code"),
    // A course product's course: paying for it opens the course. One
    // product per course, made from the course's page in Admin → Courses;
    // the price is the product's alone.
    courseId: text("course_id")
      .unique()
      .references(() => courses.id, { onDelete: "cascade" }),
    // A page product's page (PRD 94, part C): paying for it unlocks the
    // page for good ("Unlock this page"). One per page, made from the
    // page's Access settings; it's never listed in the shop.
    pageId: text("page_id")
      .unique()
      .references(() => pages.id, { onDelete: "cascade" }),
    // A ticket product's event (PRD 147, part B): one per event, made from
    // its Tickets tab in Admin → Events, a variant per ticket tier (whose
    // rules are in event_ticket_tiers). Never listed in the shop.
    eventId: text("event_id")
      .unique()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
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
    // A digital product's file (PRD 93, part C): a media library address,
    // best kept private. Buyers get signed links that expire.
    download: text("download").notNull().default(""),
    // A description an agent drafted for a person to use or dismiss.
    suggestedDescription: text("suggested_description"),
    suggestedAt: at("suggested_at"),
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
    // A bundle's fair upgrade price (part D2): set, a signed-in buyer who
    // already owns some of its items pays its price less what they paid for
    // those, never below this floor (minor units). Null: off.
    upgradeFloor: integer("upgrade_floor"),
    // An order bump (PRD 126, part A1): one more product checkout offers
    // with a tick box while this one is in the cart, in the same payment.
    // A download or a course with one variant; its price here, or its own
    // when null, and a line saying why. Deleting it takes the offer away.
    bumpProductId: text("bump_product_id").references(
      (): AnyPgColumn => storeProducts.id,
      { onDelete: "set null" },
    ),
    bumpPrice: integer("bump_price"),
    bumpText: text("bump_text").notNull().default(""),
    // A payment plan (PRD 126): a buyer may pay in this many monthly
    // payments of `instalment_price` each (minor units). Null: no plan.
    instalments: integer("instalments"),
    instalmentPrice: integer("instalment_price"),
    // PRD 156, part A2: the design its page is drawn with (a product
    // design's page). Null is the default, whichever that is; deleting the
    // design moves it to the default.
    designId: text("design_id").references(() => pages.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("store_products_status_idx").on(t.status, t.updatedAt),
    index("store_products_created_idx").on(t.createdAt),
    // What offers a product as its bump, for deleting it (set null).
    index("store_products_bump_idx").on(t.bumpProductId),
    index("store_products_design_idx").on(t.designId),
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

// What a bundle (a product of kind bundle, PRD 93 part D1) holds, in order:
// a product (the buyer picks its variant when it has several), one variant
// of it, or a course. A product or course in a bundle can't be deleted
// until it's taken out (no action, so deleting the bundle and its items in
// one statement still works); a variant that goes leaves the whole product,
// for the buyer to pick. A bundle never holds a bundle (the service checks).
export const storeBundleItems = pgTable(
  "store_bundle_items",
  {
    id: text("id").primaryKey(),
    bundleId: text("bundle_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    productId: text("product_id").references(() => storeProducts.id),
    variantId: text("variant_id").references(() => storeVariants.id, {
      onDelete: "set null",
    }),
    courseId: text("course_id").references(() => courses.id),
    // A plan (part D2): a paid plan id from packages/contracts. With
    // `months`, that many months of it, prepaid and ending on their date;
    // without, "starts the subscription": checkout runs in subscription
    // mode with the bundle's price on the first invoice.
    plan: text("plan"),
    months: integer("months"),
    quantity: integer("quantity").notNull().default(1),
  },
  (t) => [
    index("store_bundle_items_bundle_idx").on(t.bundleId, t.position),
    index("store_bundle_items_product_idx").on(t.productId),
    index("store_bundle_items_course_idx").on(t.courseId),
  ],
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
    // PRD 156, part A2: the design its page is drawn with (a category
    // design's page), as a product's.
    designId: text("design_id").references(() => pages.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("store_categories_parent_idx").on(t.parentId, t.position),
    index("store_categories_design_idx").on(t.designId),
  ],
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
  // Checkout (PRD 93, part B): flat shipping rates by country group, tax,
  // discount codes and whether to ask for a phone number.
  shippingZones: jsonb("shipping_zones")
    .$type<
      {
        name: string;
        countries: string[];
        rates: { name: string; amount: number; freeOver: number | null }[];
      }[]
    >()
    .notNull()
    .default([]),
  // off, or stripe (Stripe Tax works it out at checkout).
  taxMode: text("tax_mode").notNull().default("off"),
  promotionCodes: boolean("promotion_codes").notNull().default(false),
  collectPhone: boolean("collect_phone").notNull().default(false),
  // While Stripe isn't connected (PRD 104): the basket and a labelled
  // checkout preview nobody can pay through, instead of no buying at all.
  checkoutPreview: boolean("checkout_preview").notNull().default(true),
  // Invoices (PRD 147, part C3): who sells, as printed on each invoice
  // (the site's name when empty), their VAT or tax number and a note at
  // the foot. And whether checkout asks a business buyer for its name and
  // tax ID (Stripe's tax ID collection, one-off payments only).
  invoiceName: text("invoice_name").notNull().default(""),
  invoiceAddress: text("invoice_address").notNull().default(""),
  taxNumber: text("tax_number").notNull().default(""),
  invoiceNote: text("invoice_note").notNull().default(""),
  collectTaxIds: boolean("collect_tax_ids").notNull().default(false),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// --- Cart and checkout (PRD 93, part B) --------------------------------

// A visitor's cart, found by a signed cookie, or a signed-in person's (one
// each). A visitor's cart joins theirs when they sign in. It lasts 30 days
// from its last change.
export const storeCarts = pgTable(
  "store_carts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    note: text("note").notNull().default(""),
    // The discount code typed into the cart: checked again whenever the
    // cart is read, and at checkout.
    discountId: text("discount_id").references(() => storeDiscounts.id, {
      onDelete: "set null",
    }),
    // The buyer chose to pay in instalments (PRD 126): checkout uses the
    // product's payment plan while the cart is that product alone.
    instalments: boolean("instalments").notNull().default(false),
    // Filled again from an abandoned checkout's resume link (PRD 151): the
    // order checkout makes from it carries the link, so it counts as
    // recovered once it's paid.
    recoveryLinkId: text("recovery_link_id"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [
    uniqueIndex("store_carts_user_key").on(t.userId),
    index("store_carts_expires_idx").on(t.expiresAt),
  ],
);

// What's in a cart. The price is never stored as what's charged: it's the
// price the visitor last saw, so the cart can say when it changed.
export const storeCartItems = pgTable(
  "store_cart_items",
  {
    cartId: text("cart_id")
      .notNull()
      .references(() => storeCarts.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => storeVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    seenPrice: integer("seen_price"),
    // A bundle's picks (part D1): its item's id → the variant chosen, for
    // items that are a whole product with several variants.
    choices: jsonb("choices")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    // Added with checkout's tick box (PRD 126, part A1): one, at the bump
    // price while what offers it is in the cart.
    bump: boolean("bump").notNull().default(false),
    addedAt: at("added_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.cartId, t.variantId] }),
    index("store_cart_items_variant_idx").on(t.variantId),
  ],
);

// An order: made pending when checkout opens (holding its stock for 30
// minutes), and from then on written only by Stripe's webhook. Statuses:
// pending, processing (paid by a method that settles later), paid,
// partially_refunded, refunded, expired and failed. The one exception is
// a ticket sold at an event's door (PRD 147, part C1): paid in cash or on
// the venue's card reader, never through Stripe, so it's made paid, with
// `door_payment`, and Stripe never writes it.
export const storeOrders = pgTable(
  "store_orders",
  {
    id: text("id").primaryKey(),
    // #1001, #1002…: a number people can say.
    number: integer("number")
      .generatedAlwaysAsIdentity({ startWith: 1001 })
      .notNull(),
    status: text("status").notNull().default("pending"),
    // The cart it came from (carts expire, so no reference).
    cartId: text("cart_id"),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // The visitor id experiments and analytics know them by, if any.
    visitorId: text("visitor_id"),
    stripeSessionId: text("stripe_session_id").unique(),
    // Sold at an event's door (PRD 147, part C1): `cash` or `card`.
    doorPayment: text("door_payment"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    currency: text("currency").notNull(),
    // Minor units. The subtotal is the lines'; the rest are Stripe's.
    subtotal: integer("subtotal").notNull(),
    shipping: integer("shipping").notNull().default(0),
    discount: integer("discount").notNull().default(0),
    tax: integer("tax").notNull().default(0),
    total: integer("total").notNull(),
    // What's come back: refunds and lost chargebacks, and of that what the
    // chargebacks took (Stripe counts refunds without them).
    amountRefunded: integer("amount_refunded").notNull().default(0),
    amountDisputed: integer("amount_disputed").notNull().default(0),
    // Paying took more of an item than was left (stock held by an order
    // that should have been ended): someone has to sort it out.
    oversold: boolean("oversold").notNull().default(false),
    email: text("email"),
    name: text("name"),
    phone: text("phone"),
    // The country checkout was opened for, and where it ships.
    country: text("country"),
    shippingAddress: jsonb("shipping_address").$type<{
      name: string;
      line1: string;
      line2: string | null;
      city: string;
      state: string | null;
      postalCode: string;
      country: string;
    } | null>(),
    shippingRate: text("shipping_rate"),
    // A business buyer's name, tax ID and billing address, as Stripe's
    // checkout collected them (PRD 147, part C3), for their invoice.
    buyerCompany: text("buyer_company"),
    buyerTaxId: jsonb("buyer_tax_id").$type<{
      type: string;
      value: string;
    } | null>(),
    billingAddress: jsonb("billing_address").$type<{
      line1: string;
      line2: string | null;
      city: string;
      state: string | null;
      postalCode: string;
      country: string;
    } | null>(),
    // The discount codes the order used, as typed (Stripe's promotion code
    // id, or "coupon:" and its coupon id, when it isn't one of the store's).
    promotionCodes: jsonb("promotion_codes")
      .$type<string[]>()
      .notNull()
      .default([]),
    // Its stock is held until then while it's pending.
    reservedUntil: at("reserved_until"),
    // The browser that opened checkout, for a server-side Purchase event
    // (PRD 103): Meta's fbp and fbc cookies, Pinterest's and TikTok's click
    // ids (part C2), IP, user agent, page and the cookie banner's answer,
    // and whether that answer allowed tracking (orders from before it was
    // kept send no Purchase).
    attribution: jsonb("attribution").$type<{
      fbp: string | null;
      fbc: string | null;
      epik?: string | null;
      ttclid?: string | null;
      ip: string | null;
      userAgent: string | null;
      pageUrl: string | null;
      consent: string | null;
      tracked?: boolean;
      // The paywall whose Buy started checkout (PRD 94, part C follow-up):
      // paid, its products count as that paywall's conversion.
      paywall?: {
        paywall?: string | null;
        path: string;
        device?: "desktop" | "tablet" | "phone";
        source?: string;
        products: string[];
      };
      // This visit's referrer and UTM tags, as the browser kept them (PRD
      // 147, part C3): where the buyer came from, for reports.
      visit?: { referrer: string | null; utm: Record<string, string> };
    }>(),
    // The affiliate link the browser that opened checkout came through (its
    // referral cookie), for a commission on the courses the order sells
    // (PRD 99, part C1). The affiliate is checked when it's paid.
    referral: jsonb("referral").$type<{
      code: string;
      tag: string | null;
    }>(),
    // The buyer's note from their cart.
    note: text("note").notNull().default(""),
    // A bundle with a plan (part D2): the workspace the plan goes to, and
    // for "starts the subscription" the subscription and first invoice
    // Stripe made (its payment intent is `stripe_payment_intent_id`).
    organizationId: text("organization_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripeInvoiceId: text("stripe_invoice_id"),
    // A payment plan (PRD 126): paid in `instalments` monthly payments of
    // `instalment_amount` (before tax), by the Stripe subscription above,
    // which a schedule ends after the last. Its totals are what the paid
    // payments add up to. Access is suspended while a payment's retries
    // have all failed; the plan ended when its subscription did.
    instalments: integer("instalments"),
    instalmentAmount: integer("instalment_amount"),
    instalmentsPaid: integer("instalments_paid").notNull().default(0),
    suspendedAt: at("suspended_at"),
    planEndedAt: at("plan_ended_at"),
    // Running the order (PRD 93, part C), which never touches its payment:
    // sent (with tracking), or cancelled before it was.
    fulfilledAt: at("fulfilled_at"),
    trackingNumber: text("tracking_number").notNull().default(""),
    trackingUrl: text("tracking_url").notNull().default(""),
    cancelledAt: at("cancelled_at"),
    // The resume link of an abandoned checkout this order came from (PRD
    // 151): paid, it's a recovered order.
    recoveryLinkId: text("recovery_link_id").references(
      (): AnyPgColumn => storeRecoveryLinks.id,
      { onDelete: "set null" },
    ),
    // Creation time of the last Stripe event applied.
    stripeEventAt: at("stripe_event_at"),
    paidAt: at("paid_at"),
    closedAt: at("closed_at"),
    refundedAt: at("refunded_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("store_orders_status_idx").on(t.status, t.reservedUntil),
    index("store_orders_created_idx").on(t.createdAt),
    index("store_orders_user_idx").on(t.userId),
    index("store_orders_cart_idx").on(t.cartId),
    index("store_orders_payment_idx").on(t.stripePaymentIntentId),
    index("store_orders_invoice_idx").on(t.stripeInvoiceId),
    // A guest's orders, matched to the account that verifies the address
    // later (PRD 94, part C: what they bought opens its locks).
    index("store_orders_email_idx").on(sql`lower(${t.email})`),
    check(
      "store_orders_door_payment",
      sql`${t.doorPayment} is null or ${t.doorPayment} in ('cash', 'card')`,
    ),
    index("store_orders_recovery_idx")
      .on(t.recoveryLinkId)
      .where(sql`${t.recoveryLinkId} is not null`),
  ],
);

// An order's invoice (PRD 147, part C3), issued the first time it's opened:
// its number (one sequence, never reused) and the seller and buyer as they
// stood then, so a later settings change doesn't rewrite it. The lines and
// money are the order's, which don't change once it's paid. An admin can
// correct the buyer's company, tax ID and address (`amended_at`).
export const storeInvoices = pgTable("store_invoices", {
  orderId: text("order_id")
    .primaryKey()
    .references(() => storeOrders.id, { onDelete: "cascade" }),
  number: integer("number").notNull().unique(),
  sellerName: text("seller_name").notNull(),
  sellerAddress: text("seller_address").notNull(),
  sellerTaxNumber: text("seller_tax_number").notNull(),
  note: text("note").notNull(),
  buyerName: text("buyer_name").notNull(),
  buyerEmail: text("buyer_email").notNull(),
  buyerCompany: text("buyer_company").notNull(),
  buyerTaxId: text("buyer_tax_id").notNull(),
  buyerAddress: text("buyer_address").notNull(),
  issuedAt: at("issued_at").defaultNow().notNull(),
  amendedAt: at("amended_at"),
});

// An order's lines as they were sold: titles and prices are copied, so
// later edits to the product never change an order.
export const storeOrderItems = pgTable(
  "store_order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "set null",
    }),
    variantId: text("variant_id").references(() => storeVariants.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    // The option values: "M / Sand".
    variantTitle: text("variant_title").notNull().default(""),
    sku: text("sku").notNull().default(""),
    image: text("image"),
    kind: text("kind").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    // Whether it counts stock: its product tracks it.
    tracked: boolean("tracked").notNull().default(false),
    // Whether it holds stock while pending: tracked, and not sold when out.
    holds: boolean("holds").notNull().default(false),
    // The stock paying actually took for this line (PRD 93, part C): less
    // than its quantity when the shelf ran short, since stock stops at
    // zero. Cancelling puts back this much. Null before part C recorded it.
    stockTaken: integer("stock_taken"),
    // A bundle's items (part D1) are lines of their own under the bundle's
    // line (its id here), priced at 0: each is what the bundle grants (a
    // product to ship or download, or a course, `course_id`). Only top-level
    // lines are charged.
    bundleLineId: text("bundle_line_id"),
    courseId: text("course_id").references(() => courses.id, {
      onDelete: "set null",
    }),
    // A bundle's plan (part D2, kind `plan`): the plan, and its months for
    // a prepaid term (its grant is in plan_grants), or null for the
    // subscription checkout started (the order's).
    plan: text("plan"),
    months: integer("months"),
    // Added at checkout as an order bump (PRD 126, part A1).
    bump: boolean("bump").notNull().default(false),
    // When an admin's refund or cancel took the grant back: its download
    // stops, its course closes (unless another grant opens it) and its stock
    // went back. Set once.
    revokedAt: at("revoked_at"),
  },
  (t) => [
    index("store_order_items_order_idx").on(t.orderId, t.position),
    index("store_order_items_variant_idx").on(t.variantId),
    index("store_order_items_course_idx").on(t.courseId),
    // Ownership reads a product's order lines (PRD 94, part C).
    index("store_order_items_product_idx").on(t.productId),
  ],
);

// An order's timeline (PRD 93, part C): paid and refunded as Stripe's
// webhook applied them, what admins did (fulfilled, cancelled, a refund
// asked of Stripe, notes) and the emails it sent.
export const storeOrderEvents = pgTable(
  "store_order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    // paid, refund_requested, refunded, fulfilled, cancelled, note, email.
    kind: text("kind").notNull(),
    message: text("message").notNull().default(""),
    // Who did it; null for the buyer, Stripe or the system.
    actorId: text("actor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // A refund asked of Stripe: Stripe's refund id (one entry per refund,
    // so a repeated request adds nothing), its amount, and what Stripe's
    // refunds on the payment add up to once it lands. Until Stripe's total
    // reaches that, the difference is pending.
    stripeRefundId: text("stripe_refund_id"),
    amount: integer("amount"),
    refundedAfter: integer("refunded_after"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("store_order_events_order_idx").on(t.orderId, t.createdAt),
    uniqueIndex("store_order_events_refund_idx").on(
      t.orderId,
      t.stripeRefundId,
    ),
  ],
);

// What Stripe has said came back from a store payment, by payment intent,
// whatever its order's state: a refund or lost chargeback that arrives
// before the payment does waits here, and paying the order applies it.
export const storePaymentRefunds = pgTable("store_payment_refunds", {
  paymentIntentId: text("payment_intent_id").primaryKey(),
  // Stripe's running total of refunds (it leaves chargebacks out), the
  // largest seen, and whether Stripe called the charge fully refunded.
  refunded: integer("refunded").notNull().default(0),
  fullyRefunded: boolean("fully_refunded").notNull().default(false),
  // Lost chargebacks.
  disputed: integer("disputed").notNull().default(0),
  currency: text("currency").notNull(),
  lastEventId: text("last_event_id").notNull(),
  refundedAt: at("refunded_at").notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A payment plan's payments (PRD 126), one per Stripe invoice of its
// subscription: paid, or failed (with the page Stripe hosts to pay it).
// The first is the checkout's. Refunds are kept by payment intent in
// store_payment_refunds, like any store payment.
export const storeOrderInstalments = pgTable(
  "store_order_instalments",
  {
    invoiceId: text("invoice_id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    paymentIntentId: text("payment_intent_id"),
    status: text("status").$type<"paid" | "failed">().notNull(),
    // What the invoice charged (any tax in it), its subtotal and its tax,
    // in minor units, as the order's own totals are kept.
    amount: integer("amount").notNull().default(0),
    subtotal: integer("subtotal").notNull().default(0),
    tax: integer("tax").notNull().default(0),
    hostedInvoiceUrl: text("hosted_invoice_url"),
    paidAt: at("paid_at"),
    failedAt: at("failed_at"),
    // Creation time of the last Stripe event applied.
    stripeEventAt: at("stripe_event_at").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("store_order_instalments_order_idx").on(t.orderId, t.createdAt),
    index("store_order_instalments_payment_idx").on(t.paymentIntentId),
  ],
);

// Discount codes, made in Admin → Store → Discounts: each a bare Stripe
// coupon, with no promotion code, so no Stripe form takes it (plan checkout
// only takes promotion codes). A shopper types the code into the cart; the
// server checks it here and hands Stripe the coupon.
export const storeDiscounts = pgTable("store_discounts", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  // One of the two.
  percentOff: integer("percent_off"),
  amountOff: integer("amount_off"),
  currency: text("currency").notNull(),
  // The order subtotal it needs, in minor units.
  minimum: integer("minimum"),
  maxRedemptions: integer("max_redemptions"),
  expiresAt: at("expires_at"),
  active: boolean("active").notNull().default(true),
  stripeCouponId: text("stripe_coupon_id").notNull(),
  // Only a discount made while they were promotion codes has one; the next
  // save switches it off at Stripe and clears it.
  stripePromotionCodeId: text("stripe_promotion_code_id").unique(),
  // PRD 147, part B2: a code limited to one event's tickets, and to some of
  // its tiers (their variant ids; empty: every tier). Such a code is taken
  // by that event's ticket checkout only, never the cart. It goes with its
  // event.
  eventId: text("event_id").references(() => communityEvents.id, {
    onDelete: "cascade",
  }),
  tierIds: jsonb("tier_ids").$type<string[]>().notNull().default([]),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Back in stock (PRD 95, part C): an address waiting for a sold-out product
// to come back, saved by a form's "Tell them when it's back" destination.
// When the product can be bought again each gets one email and the row
// goes; asking again after that starts a fresh wait.
export const storeStockAlerts = pgTable(
  "store_stock_alerts",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    // Set while its email is being sent, so two sends never both take it.
    sentAt: at("sent_at"),
  },
  (table) => [
    uniqueIndex("store_stock_alerts_product_email_idx").on(
      table.productId,
      table.email,
    ),
    index("store_stock_alerts_waiting_idx")
      .on(table.productId)
      .where(sql`${table.sentAt} is null`),
    index("store_stock_alerts_email_idx").on(table.email),
  ],
);

// Win back abandoned checkouts (PRD 151). A store checkout that expired
// unpaid, kept by billing's webhook once it has marked the order expired,
// only for someone who may be emailed about it: they ticked Stripe's
// promotional-email box (`checkout`), or they're a confirmed newsletter
// subscriber, who agreed to marketing (`subscriber`). Automations for
// people read these rows (the `checkout_abandoned` trigger).
export const storeAbandonedCheckouts = pgTable(
  "store_abandoned_checkouts",
  {
    orderId: text("order_id")
      .primaryKey()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    consent: text("consent").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("store_abandoned_checkouts_created_idx").on(t.createdAt),
    index("store_abandoned_checkouts_email_idx").on(sql`lower(${t.email})`),
  ],
);

// A resume link (PRD 151): one per automation email that carried it (the
// email's step row, so sending it again makes no second link), good once
// for 30 days. Opening it fills the visitor's cart from the order's lines;
// the code made for the email, if any, expires with it.
export const storeRecoveryLinks = pgTable(
  "store_recovery_links",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    // The automation email's step row (`automation_flow_steps`); no
    // reference, so the link outlives an automation that's deleted.
    stepRowId: text("step_row_id").unique(),
    discountId: text("discount_id").references(() => storeDiscounts.id, {
      onDelete: "set null",
    }),
    expiresAt: at("expires_at").notNull(),
    usedAt: at("used_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("store_recovery_links_order_idx").on(t.orderId)],
);
