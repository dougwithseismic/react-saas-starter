/*
 * The store (PRD 93): products with options and variants, categories, and
 * the two system pages that show them. Part A is the catalogue: what an
 * admin sells and what a visitor browses. Money is always an integer in the
 * currency's smallest unit (pence for GBP), shown with Intl.NumberFormat.
 */
import { z } from "zod";
import { paidPlanIdSchema } from "./billing.js";
import { countryCodes, isCountryCode } from "./countries.js";
import { checkMarkdownLinks } from "./markdown.js";
import { mediaIdOf, mediaManifestSchema } from "./media.js";
import { currencyDecimals } from "./money.js";
import { pageReviewsSchema, reviewStructuredData } from "./reviews.js";
import { absoluteUrl, breadcrumbs, imageAddressSchema } from "./seo.js";

export const storeLimits = {
  /** Options a product has (Size, Colour, Material). */
  options: 3,
  /** Values one option has. */
  values: 30,
  /** Characters in an option's name or one of its values. */
  optionText: 40,
  /** Variants a product has: every combination of its options' values. */
  variants: 100,
  media: 20,
  tags: 20,
  tag: 40,
  title: 200,
  slug: 100,
  /** Characters of a product's or category's description (Markdown). */
  description: 20_000,
  seoTitle: 70,
  seoDescription: 300,
  sku: 64,
  /** The highest amount, in minor units: 1,000,000.00 in a two-decimal currency. */
  price: 100_000_000,
  stock: 1_000_000,
  /** Grams. */
  weight: 1_000_000,
  /** Categories a product is in. */
  productCategories: 50,
  /** Products a grid shows at a time, and how many a source holds at most. */
  pageSize: 48,
  source: 1000,
  /** Products hand-picked for a grid. */
  picked: 48,
  /** At or under this many left, the stock note says how many. */
  lowStock: 5,
  /** Items a bundle holds (part D1), and how many of one. */
  bundleItems: 20,
  bundleQuantity: 99,
  /** The longest prepaid plan term a bundle gives (part D2). */
  planMonths: 36,
  /** Characters of an order bump's line (PRD 126, part A1). */
  bumpText: 120,
  /** The most monthly payments a payment plan splits a price into (PRD 126). */
  instalments: 12,
} as const;

export const productStatuses = ["draft", "active", "archived"] as const;
export type ProductStatus = (typeof productStatuses)[number];
export const productStatusLabels: Record<ProductStatus, string> = {
  draft: "Draft",
  active: "Active",
  archived: "Archived",
};
/**
 * physical (shipped), digital (a file to download, part C), bundle (part
 * D1: several products and courses sold as one, at its own price), course
 * (PRD 99, part C1: one course, sold alone; made from the course's page)
 * or page (PRD 94, part C: "Unlock this page", made from the page's Access
 * settings and never listed in the shop), or ticket (PRD 147, part B: an
 * event's tickets, a variant per tier, made from its Tickets tab in Admin →
 * Events and sold from the event's page alone), or booking (PRD 153, part
 * A: a paid booking type's sessions, one variant whose id is the type's,
 * made from Admin → Bookings and sold from its booking page alone).
 */
export const productKinds = [
  "physical",
  "digital",
  "bundle",
  "course",
  "page",
  "ticket",
  "booking",
] as const;
export type ProductKind = (typeof productKinds)[number];
export const productKindLabels: Record<ProductKind, string> = {
  physical: "Physical",
  digital: "Digital",
  bundle: "Bundle",
  course: "Course",
  page: "Page",
  ticket: "Ticket",
  booking: "Booking",
};
/**
 * Kinds that go on the buyer's account and are bought once: a course, or
 * a page's unlock. Checkout asks them to sign in first; each one's order
 * line is its own grant, never shipped and never in a bundle.
 */
export const accountKinds = [
  "course",
  "page",
] as const satisfies readonly ProductKind[];
export type AccountKind = (typeof accountKinds)[number];
export const isAccountKind = (kind: string): kind is AccountKind =>
  (accountKinds as readonly string[]).includes(kind);
/**
 * Kinds whose order line is its own grant, which a refund takes back: a
 * course's, a page's unlock, and an event's tickets (PRD 147, part B),
 * which a line taken back voids, and a booked session (PRD 153), which a
 * line taken back cancels.
 */
export const selfGrantKinds = [
  ...accountKinds,
  "ticket",
  "booking",
] as const satisfies readonly ProductKind[];
export const isSelfGrantKind = (kind: string) =>
  (selfGrantKinds as readonly string[]).includes(kind);
/**
 * Kinds never listed in the shop (PRD 94, part C): a page's unlock is sold
 * from its page alone, and an event's tickets from the event's page (PRD
 * 147, part B), and a booked session from its booking page (PRD 153), with
 * no product page, feed entry or search result.
 */
export const unlistedKinds = [
  "page",
  "ticket",
  "booking",
] as const satisfies readonly ProductKind[];
export const isListedKind = (kind: string) =>
  !(unlistedKinds as readonly string[]).includes(kind);

/**
 * The course a course product sells (PRD 99, part C1), as the store shows
 * it: its page, and whether it's published (a draft course isn't sold).
 */
export const productCourseSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  published: z.boolean(),
});
export type ProductCourse = z.infer<typeof productCourseSchema>;
/** A page product's page (PRD 94, part C): its address, and whether it's published. */
export const productPageSchema = productCourseSchema;
export type ProductPage = ProductCourse;

export const categoryStatuses = ["draft", "active"] as const;
export type CategoryStatus = (typeof categoryStatuses)[number];

/**
 * How a list of products is ordered. "manual" is a category's own order (or
 * a hand-picked grid's); best selling waits for orders (part C).
 */
export const storeSorts = [
  "manual",
  "newest",
  "price-asc",
  "price-desc",
  "title",
] as const;
export type StoreSort = (typeof storeSorts)[number];
export const storeSortLabels: Record<StoreSort, string> = {
  manual: "Featured",
  newest: "Newest",
  "price-asc": "Price, low to high",
  "price-desc": "Price, high to low",
  title: "Name, A to Z",
};

/** Currencies the store can sell in: ones Stripe settles in, by ISO code. */
export const storeCurrencies = [
  "GBP",
  "EUR",
  "USD",
  "CAD",
  "AUD",
  "NZD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "PLN",
  "CZK",
  "JPY",
  "SGD",
  "HKD",
  "INR",
  "ZAR",
  "MXN",
  "BRL",
  "AED",
] as const;
export type StoreCurrency = (typeof storeCurrencies)[number];
export const defaultStoreCurrency: StoreCurrency = "GBP";

// The two system pages, designed in the editor like the not-found page.
// Under a reserved first segment, so neither has an address of its own.
export const storePageSlugs = {
  product: "store/product",
  category: "store/category",
} as const;
export type StorePageKind = keyof typeof storePageSlugs;
/**
 * Which of the store's system pages a page is, if one: the Product or the
 * Category page, or a product or category design under it (PRD 156, part
 * A2), none with an address of its own. Only Designs makes pages under
 * the two; any other page someone made at /store/… before the store
 * reserved it is theirs.
 */
export const storePageKindOf = (slug: string): StorePageKind | undefined =>
  (Object.keys(storePageSlugs) as StorePageKind[]).find(
    (kind) =>
      slug === storePageSlugs[kind] ||
      slug.startsWith(`${storePageSlugs[kind]}/`),
  );

/** Whether a page is one of the store's system pages, or a design of one. */
export const isStorePageSlug = (slug: string) => !!storePageKindOf(slug);

export const productPath = (slug: string) => `/products/${slug}`;
export const shopPath = "/shop";
export const categoryPath = (slug: string) => `${shopPath}/${slug}`;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const storeSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address")
  .max(storeLimits.slug)
  .regex(slugPattern, "Use lowercase letters, numbers and single hyphens");

/**
 * What a store address shows: a product, a category, or every product
 * (`/shop`, category null). Anything else is not the store's.
 */
export function storeAddress(
  path: string,
):
  | { kind: "product"; slug: string }
  | { kind: "category"; slug: string | null }
  | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (clean === shopPath) return { kind: "category", slug: null };
  const match = /^\/(products|shop)\/([^/]+)$/.exec(clean);
  if (!match?.[2] || !slugPattern.test(match[2])) return null;
  return match[1] === "products"
    ? { kind: "product", slug: match[2] }
    : { kind: "category", slug: match[2] };
}

// --- Money -----------------------------------------------------------------

export const moneySchema = z
  .number()
  .int("Use a whole number of the smallest unit")
  .min(0, "A price can't be negative")
  .max(storeLimits.price, "That price is too high");

// --- Payment plans (PRD 126) ----------------------------------------------

/**
 * A payment plan: the product paid for in this many monthly payments of
 * `price` each, the first at checkout. Stripe charges the rest and stops
 * after the last.
 */
export const instalmentPlanSchema = z.object({
  payments: z
    .number()
    .int()
    .min(2, "A plan has 2 payments at least")
    .max(
      storeLimits.instalments,
      `A plan has ${storeLimits.instalments} payments at most`,
    ),
  price: moneySchema.min(1, "Give each payment a price"),
});
export type InstalmentPlan = z.infer<typeof instalmentPlanSchema>;

/** The kinds a plan can be sold for: nothing to post, nothing to pick. */
export const instalmentKinds = ["digital", "course"] as const;

/** What a plan costs in all. */
export const instalmentTotal = (plan: InstalmentPlan) =>
  plan.payments * plan.price;

/**
 * Why a product can't be sold on this plan, or null when it can: a digital
 * product or a course with one variant, each payment less than its price,
 * and the payments adding up to at least the price (less a minor unit a
 * payment, for a price that doesn't divide evenly). The same check at the
 * price it sells for takes a plan off sale once that price rises past it.
 */
export function instalmentProblem(
  plan: InstalmentPlan | null,
  product: { kind: string; variants: number; price: number | null },
) {
  if (!plan) return null;
  if (!(instalmentKinds as readonly string[]).includes(product.kind))
    return "Only a digital product or a course can be paid for in instalments";
  if (product.variants > 1)
    return "A product with options can't be paid for in instalments";
  if (product.price !== null && plan.price >= product.price)
    return "Each payment costs less than the price: lower it, or sell it at its price";
  if (
    product.price !== null &&
    instalmentTotal(plan) < product.price - plan.payments
  )
    return "The payments add up to less than the price: raise each payment, or lower the price";
  return null;
}

/**
 * The locale every price is written in, on the server and in the browser
 * alike, so a server-rendered page hydrates without a mismatch. The site's
 * language isn't in what every store block renders from (a grid can sit on
 * any page, and the editor has none), so it's pinned, as the affiliate
 * program block pins its amounts.
 */
export const storeLocale = "en-GB";

// Where the symbol goes after the amount, as it's written at home: "12.50 kr".
const symbolAfter = new Set(["SEK", "NOK", "DKK", "PLN", "CZK"]);

function priceFormat(currency: string, decimals: number) {
  return new Intl.NumberFormat(storeLocale, {
    style: "currency",
    currency: currency.toUpperCase(),
    // "$12.50", not "US$12.50": a shop sells in its one currency.
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * An amount in minor units as the shop shows it: 1250 is "£12.50" in GBP,
 * "$12.50" in USD, "€12.50" in EUR and "12.50 kr" in SEK.
 */
export function formatPrice(amount: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const value = amount / 10 ** decimals;
  try {
    // The space beside a symbol is a no-break space in every ICU version,
    // so a browser with other locale data draws the same text.
    const parts = priceFormat(currency, decimals)
      .formatToParts(value)
      .map((part) =>
        part.type === "literal"
          ? { ...part, value: part.value.replace(/\s/g, "\u00a0") }
          : part,
      );
    if (!symbolAfter.has(currency.toUpperCase()))
      return parts.map((part) => part.value).join("");
    const symbol = parts.find((part) => part.type === "currency")?.value;
    const number = parts
      .filter((part) => part.type !== "currency" && part.type !== "literal")
      .map((part) => part.value)
      .join("");
    return `${number}\u00a0${symbol ?? currency.toUpperCase()}`;
  } catch {
    return `${value.toFixed(decimals)} ${currency.toUpperCase()}`;
  }
}

/** The currency's symbol on its own, as prices show it: "£" for GBP. */
export function currencySymbol(currency: string): string {
  try {
    return (
      priceFormat(currency, currencyDecimals(currency))
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ??
      currency.toUpperCase()
    );
  } catch {
    return currency.toUpperCase();
  }
}

/**
 * A currency by its code, with its symbol when it has its own: "GBP (£)",
 * "USD ($)", "CHF". Checkout says it this way because "$" alone is the
 * US, Canadian and Australian dollar alike.
 */
export function currencyWords(currency: string): string {
  const code = currency.toUpperCase();
  const symbol = currencySymbol(code);
  return symbol === code ? code : `${code} (${symbol})`;
}

/** An amount in minor units as an admin types it: 1250 is "12.50". */
export function moneyInput(amount: number | null, currency: string): string {
  if (amount === null) return "";
  const decimals = currencyDecimals(currency);
  return (amount / 10 ** decimals).toFixed(decimals);
}

// A minus of any kind, or brackets (an accountant's minus): never a price.
const negative = /[\p{Pd}\p{Ps}\p{Pe}\u2212\u2796\u207b\u208b\u00ad]/u;
// One dot or comma before exactly three digits: "1,250" is 1250 to some and
// 1.25 to others, and "1.250" the other way round.
const twoWays = /^([1-9]\d{0,2})[.,](\d{3})$/;

/** What was typed without a symbol or code either side ("£12.50", "12,50 €"). */
const amountText = (text: string) =>
  text
    .trim()
    .replace(/^[^\d.,]+|[^\d.,]+$/g, "")
    .replace(/\s+/g, " ");

/**
 * The whole and fractional digits of a typed amount, or null when it isn't
 * one or could be read two ways. With a dot and a comma, the last is the
 * decimal mark ("1.250,50", "1,250.50"). One dot or comma is the decimal
 * mark ("12.5", "12,50"), except before exactly three digits ("1,250",
 * "1.250"), which could be either, so it's refused rather than guessed.
 * The same mark more than once groups ("1,250,000"). Dots, commas or spaces
 * that group must group in threes.
 */
function amountParts(value: string): [whole: string, fraction: string] | null {
  if (!/^[\d., ]*$/.test(value) || twoWays.test(value)) return null;
  const marks = value.replace(/[\d ]/g, "");
  let decimal: string | null = null;
  if (marks.includes(".") && marks.includes(","))
    decimal = marks.at(-1) ?? null;
  else if (marks.length === 1) decimal = marks;
  const at = decimal ? value.indexOf(decimal) : -1;
  if (decimal && value.lastIndexOf(decimal) !== at) return null;
  const whole = at < 0 ? value : value.slice(0, at);
  const fraction = at < 0 ? "" : value.slice(at + 1);
  if (!/^\d*$/.test(fraction) || (whole === "" && fraction === "")) return null;
  const groups = new Set(whole.replace(/\d/g, ""));
  if (groups.size > 1) return null;
  const [group] = groups;
  if (group && !new RegExp(`^\\d{1,3}(?:\\${group}\\d{3})+$`).test(whole))
    return null;
  return [whole.replace(/\D/g, ""), fraction];
}

/**
 * What an admin or a visitor typed, in minor units: "12.5" and "12,50" are
 * 1250 in GBP, "1,250.00" is 125000, "" is null, and anything that isn't an
 * amount (a minus, too many decimals, or "1,250", which could be read two
 * ways) is undefined, for the field to say why with moneyProblem.
 */
export function parseMoney(
  text: string,
  currency: string,
): number | null | undefined {
  if (text.trim() === "") return null;
  if (negative.test(text)) return undefined;
  const parts = amountParts(amountText(text));
  if (!parts) return undefined;
  const [whole, fraction] = parts;
  const decimals = currencyDecimals(currency);
  if (fraction.length > decimals) return undefined;
  const amount =
    Number(whole || "0") * 10 ** decimals +
    Number(fraction.padEnd(decimals, "0") || "0");
  return Number.isSafeInteger(amount) && amount <= storeLimits.price
    ? amount
    : undefined;
}

/**
 * What a money field says when parseMoney refuses what's typed: the two
 * readings of an amount like "1,250", or what an amount looks like.
 */
export function moneyProblem(text: string, currency: string): string {
  const both = negative.test(text) ? null : twoWays.exec(amountText(text));
  if (both) {
    const [, whole, digits = ""] = both;
    const fraction = digits.replace(/0+$/, "");
    return `Could be ${whole}${digits} or ${whole}${fraction ? `.${fraction}` : ""}: check it`;
  }
  return `Enter an amount, like ${moneyInput(1250, currency)}`;
}

// --- Products --------------------------------------------------------------

export const productMediaSchema = z.object({
  src: imageAddressSchema.pipe(z.string().min(1, "Pick an image")),
  alt: z.string().trim().max(300).default(""),
});
export type ProductMedia = z.infer<typeof productMediaSchema>;

const optionText = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(storeLimits.optionText);
export const productOptionSchema = z
  .object({
    name: optionText,
    values: z
      .array(optionText)
      .min(1, "Add at least one value")
      .max(storeLimits.values),
  })
  .refine(
    (option) =>
      new Set(option.values.map((v) => v.toLowerCase())).size ===
      option.values.length,
    { message: "Each value can only be listed once", path: ["values"] },
  );
export type ProductOption = z.infer<typeof productOptionSchema>;

export const productVariantInputSchema = z.object({
  /** Left out for a new combination; the server gives it one. */
  id: z.string().max(100).optional(),
  /** One value per option, in the options' order. */
  options: z.array(optionText).max(storeLimits.options),
  sku: z.string().trim().max(storeLimits.sku).default(""),
  /** Null uses the product's price. */
  price: moneySchema.nullable().default(null),
  compareAtPrice: moneySchema.nullable().default(null),
  stock: z.number().int().min(0).max(storeLimits.stock).default(0),
  /**
   * The stock the editor loaded, for a variant that has an id. Sales may
   * have taken some since: the server applies the change from this (or
   * leaves the stock alone when it's unchanged), never the number itself.
   */
  baseStock: z.number().int().min(0).max(storeLimits.stock).optional(),
  weight: z
    .number()
    .int()
    .min(0)
    .max(storeLimits.weight)
    .nullable()
    .default(null),
  /** One of the product's images, shown when this variant is picked. */
  image: imageAddressSchema.nullable().default(null),
  /** Off: this combination isn't sold at all (greyed out, never bought). */
  available: z.boolean().default(true),
});
export type ProductVariantInput = z.output<typeof productVariantInputSchema>;

const tagSchema = z.string().trim().min(1).max(storeLimits.tag);

/** How many combinations the options' values make, without making them. */
export function combinationCount(options: { values: unknown[] }[]) {
  return options.reduce((total, option) => total * option.values.length, 1);
}

/**
 * Every combination of the options' values, in order; one (no values)
 * without options. Past `storeLimits.variants` it makes none, so a request
 * with too many values can't make it build millions of them.
 */
export function variantCombinations(
  options: { values: string[] }[],
): string[][] {
  if (combinationCount(options) > storeLimits.variants) return [];
  return options.reduce<string[][]>(
    (combos, option) =>
      combos.flatMap((combo) =>
        option.values.map((value) => [...combo, value]),
      ),
    [[]],
  );
}

/**
 * The `updatedAt` the editor loaded. A save is refused with 409 (code
 * CONFLICT) when it changed since, so one person's save never silently
 * overwrites another's; left out, the save always goes through.
 */
const baseUpdatedAt = z.string().datetime({ offset: true }).optional();

/** A media library file's address, or "" for none. */
export const productDownloadSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => value === "" || mediaIdOf(value) !== null,
    "Choose the file from the media library",
  );

/**
 * One item of a bundle (part D1), as the editor sends it: a product (the
 * buyer picks its variant when it has several), one variant of it, or a
 * course, with how many of it the bundle gives.
 */
export const bundleItemInputSchema = z
  .object({
    productId: z.string().min(1).max(100).nullable().default(null),
    variantId: z.string().min(1).max(100).nullable().default(null),
    courseId: z.string().min(1).max(100).nullable().default(null),
    /**
     * A plan (part D2): with `months`, that many months of it, prepaid;
     * without, buying the bundle starts its subscription.
     */
    plan: paidPlanIdSchema.nullable().default(null),
    months: z
      .number()
      .int()
      .min(1, "Give at least a month")
      .max(
        storeLimits.planMonths,
        `A bundle gives ${storeLimits.planMonths} months at most`,
      )
      .nullable()
      .default(null),
    quantity: z
      .number()
      .int()
      .min(1, "A bundle gives at least one of each item")
      .max(storeLimits.bundleQuantity)
      .default(1),
  })
  .refine(
    (item) =>
      [item.productId, item.courseId, item.plan].filter(Boolean).length === 1,
    { message: "Each item is a product, a course or a plan" },
  )
  .refine((item) => !item.variantId || !!item.productId, {
    message: "A variant needs its product",
  })
  .refine((item) => item.months === null || !!item.plan, {
    message: "Only a plan gives months",
  })
  .refine((item) => !item.plan || item.quantity === 1, {
    message: "A bundle gives one of its plan",
  });
export type BundleItemInput = z.input<typeof bundleItemInputSchema>;

/**
 * What an order bump can be (PRD 126, part A1): something that doesn't
 * ship, so ticking it never changes where or how the order goes. It has
 * one variant, so one tick adds one.
 */
export const bumpKinds = ["digital", "course"] as const;
export const isBumpKind = (kind: string) =>
  (bumpKinds as readonly string[]).includes(kind);
/** The tick box's words when the owner wrote none. */
export const bumpDefaultText = (title: string) => `Add ${title} to your order`;
/**
 * Why a bump price can't be saved, or null: ticking the box never costs
 * more than adding the product on its own (`regularPrice`).
 */
export function bumpPriceProblem(
  price: number | null,
  regularPrice: number | null,
) {
  if (price === null) return null;
  if (price <= 0)
    return "A bump can't be free: give it a price, or leave it empty for its own";
  if (regularPrice !== null && price >= regularPrice)
    return "A bump price is lower than its own price: leave it empty to sell it at its own";
  return null;
}

/**
 * An order bump (PRD 126, part A1): one more product, offered at checkout
 * with one tick box while the product offering it is in the cart, at its
 * own price or a lower one, in the same payment.
 */
export const bumpInputSchema = z.object({
  productId: z.string().trim().min(1, "Choose a product").max(100),
  /** Null: the product's own price. */
  price: moneySchema.nullable().default(null),
  /** The tick box's line; "" for "Add … to your order". */
  text: z.string().trim().max(storeLimits.bumpText).default(""),
});
export type BumpInput = z.input<typeof bumpInputSchema>;

export const productInputSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(storeLimits.title),
    slug: storeSlugSchema,
    description: z
      .string()
      .max(storeLimits.description)
      .superRefine(checkMarkdownLinks)
      .default(""),
    status: z.enum(productStatuses).default("draft"),
    kind: z.enum(productKinds).default("physical"),
    media: z.array(productMediaSchema).max(storeLimits.media).default([]),
    price: moneySchema.nullable().default(null),
    compareAtPrice: moneySchema.nullable().default(null),
    seoTitle: z.string().trim().max(storeLimits.seoTitle).default(""),
    seoDescription: z
      .string()
      .trim()
      .max(storeLimits.seoDescription)
      .default(""),
    shareImage: imageAddressSchema.default(""),
    tags: z.array(tagSchema).max(storeLimits.tags).default([]),
    options: z
      .array(productOptionSchema)
      .max(storeLimits.options, "A product has at most three options")
      .default([]),
    variants: z
      .array(productVariantInputSchema)
      .max(storeLimits.variants)
      .default([]),
    trackStock: z.boolean().default(false),
    sellWhenOut: z.boolean().default(false),
    categoryIds: z
      .array(z.string().max(100))
      .max(storeLimits.productCategories)
      .default([]),
    /**
     * A digital product's file (PRD 93, part C), from the media library;
     * "" for none. Left out, the file it has is kept.
     */
    download: productDownloadSchema.optional(),
    /**
     * A bundle's items (part D1), in order. Left out, the items it has are
     * kept; a product that isn't a bundle has none.
     */
    bundleItems: z
      .array(bundleItemInputSchema)
      .max(
        storeLimits.bundleItems,
        `A bundle holds ${storeLimits.bundleItems} items at most`,
      )
      .optional(),
    /**
     * A bundle's fair upgrade price (part D2): a signed-in buyer who owns
     * some of its items pays less what they paid for them, never below
     * this floor. Null turns it off; left out, it's kept.
     */
    upgradeFloor: moneySchema.nullable().optional(),
    /**
     * The order bump checkout offers while this product is in the cart
     * (PRD 126, part A1). Null takes it off; left out, it's kept.
     */
    bump: bumpInputSchema.nullable().optional(),
    /**
     * Its payment plan (PRD 126), or null for none. Left out, the plan it
     * has is kept.
     */
    instalments: instalmentPlanSchema.nullable().optional(),
    baseUpdatedAt,
  })
  .refine(
    (input) =>
      new Set(input.options.map((o) => o.name.toLowerCase())).size ===
      input.options.length,
    { message: "Each option needs its own name", path: ["options"] },
  )
  .refine(
    // Zod still runs this after too many options or values have failed
    // their own checks, so those are left to say so, and the count is
    // multiplied out rather than built.
    (input) =>
      input.options.length > storeLimits.options ||
      input.options.some(
        (option) => option.values.length > storeLimits.values,
      ) ||
      combinationCount(input.options) <= storeLimits.variants,
    {
      message: `That's more than ${storeLimits.variants} combinations: use fewer values`,
      path: ["options"],
    },
  );
export type ProductInput = z.input<typeof productInputSchema>;
export type ProductData = z.output<typeof productInputSchema>;

/** A new product: its name and address; everything else is edited after. */
export const productCreateSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(storeLimits.title),
  slug: storeSlugSchema,
});

export const productVariantSchema = productVariantInputSchema.extend({
  id: z.string(),
});
export type ProductVariant = z.infer<typeof productVariantSchema>;

export const adminProductSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  description: z.string(),
  status: z.enum(productStatuses),
  kind: z.enum(productKinds),
  media: z.array(productMediaSchema),
  price: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  shareImage: z.string(),
  tags: z.array(z.string()),
  options: z.array(productOptionSchema),
  variants: z.array(productVariantSchema),
  trackStock: z.boolean(),
  sellWhenOut: z.boolean(),
  categoryIds: z.array(z.string()),
  /** A digital product's file to download, "" for none (part C). */
  download: z.string(),
  /** A description an agent drafted, waiting for a person (part C). */
  suggestion: z.object({ description: z.string(), at: z.string() }).nullable(),
  /** A bundle's items and what they cost on their own (part D1). */
  bundle: z.lazy(() => adminBundleSchema).optional(),
  /** A bundle's fair upgrade price floor, or null when it's off (part D2). */
  upgradeFloor: z.number().int().nullable().optional(),
  /** The order bump it offers at checkout, or null (PRD 126, part A1). */
  bump: z
    .lazy(() => adminBumpSchema)
    .nullable()
    .optional(),
  /** Its payment plan, or null for none (PRD 126). */
  instalments: instalmentPlanSchema.nullable().optional(),
  /** A course product's course (PRD 99, part C1). */
  course: productCourseSchema.optional(),
  /** A page product's page (PRD 94, part C). */
  page: productPageSchema.optional(),
  /**
   * The design its page is drawn with (PRD 156, part A2), or null (or
   * none) for the default. Chosen on its own, not saved with the product.
   */
  designId: z.string().nullable().optional(),
  /**
   * A split test of its own page is running or paused: its page is the
   * Product page until the test ends, whatever design it chose.
   */
  inPageTest: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
});
export type AdminProduct = z.infer<typeof adminProductSchema>;

export const adminProductRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  status: z.enum(productStatuses),
  kind: z.enum(productKinds),
  cover: z.string().nullable(),
  minPrice: z.number().int().nullable(),
  maxPrice: z.number().int().nullable(),
  variants: z.number().int(),
  /** Units across variants, or null when stock isn't tracked. */
  stock: z.number().int().nullable(),
  /** What it needs before it can go on sale (see activationIssues). */
  issues: z.array(z.string()),
  updatedAt: z.string(),
  /**
   * A sample from the site template nobody has edited (PRD 98), which
   * Remove sample products deletes.
   */
  sample: z.boolean().optional(),
});
export type AdminProductRow = z.infer<typeof adminProductRowSchema>;

export const adminProductPageSize = 25;
export const adminProductListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(productStatuses).optional(),
  category: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export const adminProductListSchema = z.object({
  items: z.array(adminProductRowSchema),
  total: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({
    all: z.number().int(),
    draft: z.number().int(),
    active: z.number().int(),
    archived: z.number().int(),
  }),
});
export type AdminProductList = z.infer<typeof adminProductListSchema>;

// --- A course sold alone (PRD 99, part C1) ----------------------------------

/**
 * A course's product, as its page in Admin → Courses shows it. The price is
 * the product's alone: Admin → Store edits the same row.
 */
export const courseSaleSchema = z.object({
  productId: z.string(),
  slug: z.string(),
  status: z.enum(productStatuses),
  price: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  /** Buyable now: the product is active and the course published. */
  onSale: z.boolean(),
});
export type CourseSale = z.infer<typeof courseSaleSchema>;
export const adminCourseSaleSchema = z.object({
  /** Null until the course is first put on sale. */
  sale: courseSaleSchema.nullable(),
  currency: z.string(),
  coursePublished: z.boolean(),
});
export type AdminCourseSale = z.infer<typeof adminCourseSaleSchema>;
/**
 * Puts a course on sale at a price, or takes it off (its product goes back
 * to a draft; orders and the price stay). The first time makes its product.
 */
export const courseSaleInputSchema = z.object({
  price: moneySchema,
  onSale: z.boolean(),
});
export type CourseSaleInput = z.infer<typeof courseSaleInputSchema>;
/** What a course's page needs to sell it: the product's one variant and its price. */
export const publicCourseSaleSchema = z.object({
  productId: z.string(),
  slug: z.string(),
  variantId: z.string(),
  price: z.number().int(),
  compareAtPrice: z.number().int().nullable(),
  currency: z.string(),
  /** How buying works, as a product's page has it (PRD 104). */
  checkout: z.boolean(),
  checkoutPreview: z.boolean(),
  /** Its payment plan (PRD 126), chosen in the cart. */
  instalments: instalmentPlanSchema.nullable().optional(),
});
export type PublicCourseSale = z.infer<typeof publicCourseSaleSchema>;
export const publicCourseSaleResponseSchema = z.object({
  sale: publicCourseSaleSchema.nullable(),
});

// --- Variants --------------------------------------------------------------

const comboKey = (values: string[]) =>
  values.map((v) => v.toLowerCase()).join("\u0000");

type OptionShape = { name: string; values: string[] };

/**
 * One variant per combination of the options' values, in order, keeping
 * what's known about each. A variant keeps the combination with the same
 * values. When an option is added or taken away (`previous` names the
 * options the variants were made for), each variant carries over to the
 * first combination it agrees with on every option both have, keeping its
 * id, SKU and stock; the other combinations it agrees with start from its
 * prices and weight.
 */
export function normaliseVariants<V extends ProductVariantInput>(
  options: OptionShape[],
  variants: V[],
  previous: OptionShape[] = options,
): ProductVariantInput[] {
  const blank = (combo: string[]): ProductVariantInput => ({
    options: combo,
    sku: "",
    price: null,
    compareAtPrice: null,
    stock: 0,
    weight: null,
    image: null,
    available: true,
  });
  const used = new Set<V>();
  const sameOptions =
    options.length === previous.length &&
    options.every(
      (option, index) =>
        option.name.toLowerCase() === previous[index]?.name.toLowerCase(),
    );
  if (sameOptions) {
    const exact = new Map<string, V>();
    for (const variant of variants)
      if (variant.options.length === options.length) {
        const key = comboKey(variant.options);
        if (!exact.has(key)) exact.set(key, variant);
      }
    return variantCombinations(options).map((combo) => {
      const found = exact.get(comboKey(combo));
      if (!found || used.has(found)) return blank(combo);
      used.add(found);
      return { ...found, options: combo };
    });
  }
  const named = (names: OptionShape[], values: string[]) =>
    new Map(
      names.map((option, index) => [
        option.name.toLowerCase(),
        (values[index] ?? "").toLowerCase(),
      ]),
    );
  const agrees = (a: Map<string, string>, b: Map<string, string>) => {
    for (const [name, value] of a)
      if (b.has(name) && b.get(name) !== value) return false;
    return true;
  };
  return variantCombinations(options).map((combo) => {
    const wanted = named(options, combo);
    const match = variants.find(
      (variant) =>
        variant.options.length === previous.length &&
        agrees(wanted, named(previous, variant.options)),
    );
    if (!match) return blank(combo);
    if (!used.has(match)) {
      used.add(match);
      return { ...match, options: combo };
    }
    return {
      ...blank(combo),
      price: match.price,
      compareAtPrice: match.compareAtPrice,
      weight: match.weight,
    };
  });
}

/**
 * The variants a save keeps: one per combination of `options`. What was
 * sent for a combination is kept as sent, with the stored variant's id when
 * it came without one. A combination nothing was sent for carries over from
 * the stored variants, as normaliseVariants carries them over from the
 * stored options: by name when the options are the stored ones in another
 * order, or one was added or taken away; by position when as many options
 * have new names, so renaming an option keeps its variants. So a client
 * that changes the options without sending every variant keeps their ids,
 * SKUs and stock. Each id is used once.
 */
export function mergeVariants(
  options: OptionShape[],
  sent: ProductVariantInput[],
  stored: { options: OptionShape[]; variants: ProductVariantInput[] },
): ProductVariantInput[] {
  const mine = new Map<string, ProductVariantInput>();
  for (const variant of sent)
    if (variant.options.length === options.length) {
      const key = comboKey(variant.options);
      if (!mine.has(key)) mine.set(key, variant);
    }
  const names = (list: OptionShape[]) =>
    list.map((option) => option.name.toLowerCase());
  const reordered =
    stored.options.length === options.length &&
    [...names(stored.options)].sort().join("\u0000") ===
      [...names(options)].sort().join("\u0000");
  const carried = normaliseVariants(
    options,
    stored.variants,
    // Renamed in place: the stored variants' values go by position.
    stored.options.length === options.length && !reordered
      ? options
      : stored.options,
  );
  const picked = carried.map((carry) => ({
    carry,
    sent: mine.get(comboKey(carry.options)),
  }));
  // An id sent for a combination is that combination's, whatever the
  // stored variants would have carried to it.
  const claimed = new Set(
    picked.map((each) => each.sent?.id).filter((id): id is string => !!id),
  );
  const used = new Set<string>();
  return picked.map(({ carry, sent: given }) => {
    const free = carry.id && !claimed.has(carry.id) ? carry.id : undefined;
    const variant: ProductVariantInput = given
      ? { ...given, options: carry.options, id: given.id ?? free }
      : free || !carry.id
        ? carry
        : {
            options: carry.options,
            sku: "",
            price: carry.price,
            compareAtPrice: carry.compareAtPrice,
            stock: 0,
            weight: carry.weight,
            image: null,
            available: true,
          };
    if (variant.id && used.has(variant.id))
      return { ...variant, id: undefined };
    if (variant.id) used.add(variant.id);
    return variant;
  });
}

type Priced = { price: number | null; compareAtPrice: number | null };
type Stocked = { trackStock: boolean; sellWhenOut: boolean };

/**
 * Whether a product ships nothing, so it's bought once and has no stock to
 * show: a download, a course, or a bundle of only those (PRD 99, part C1).
 */
export function shipsNothing(product: PublicProduct) {
  const bundle = product.kind === "bundle" ? product.bundle : undefined;
  return bundle
    ? !bundle.items.some((item) => item.productKind === "physical")
    : product.kind === "digital" || product.kind === "course";
}

/** What a variant sells for: its own price, else the product's. */
export function variantPrice(
  product: { price: number | null },
  variant: { price: number | null },
) {
  return variant.price ?? product.price;
}
/** The "was" price shown struck through, only when it's above the price. */
export function variantCompareAt(product: Priced, variant: Priced) {
  const price = variantPrice(product, variant);
  const was = variant.compareAtPrice ?? product.compareAtPrice;
  return price !== null && was !== null && was > price ? was : null;
}
/** Whether a variant can be bought now, as far as stock goes. */
export function variantInStock(product: Stocked, variant: { stock: number }) {
  return !product.trackStock || product.sellWhenOut || variant.stock > 0;
}

/** The lowest and highest prices across the combinations on sale. */
export function priceRange(
  product: { price: number | null },
  variants: { price: number | null; available: boolean }[],
) {
  const prices = variants
    .filter((variant) => variant.available)
    .map((variant) => variantPrice(product, variant))
    .filter((price): price is number => price !== null);
  if (prices.length === 0) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/**
 * What keeps a product from going on sale, in words an admin can act on:
 * a price for every combination offered, a cover image, and at least one
 * combination offered. Empty when it can be made active.
 */
export function activationIssues(product: {
  media: unknown[];
  price: number | null;
  variants: { price: number | null; available: boolean }[];
  /** A bundle's items (part D1); undefined for any other product. */
  bundleItems?: unknown[];
  /** A page's own product (PRD 94, part C) has no shop page, so no cover. */
  kind?: string;
}): string[] {
  const issues: string[] = [];
  const offered = product.variants.filter((variant) => variant.available);
  const unpriced = offered.filter(
    (variant) => variantPrice(product, variant) === null,
  ).length;
  if (product.variants.length === 0 && product.price === null)
    issues.push("a price");
  else if (unpriced > 0)
    issues.push(
      unpriced < offered.length
        ? `a price for ${unpriced} ${unpriced === 1 ? "combination" : "combinations"}`
        : "a price",
    );
  if (product.media.length === 0 && product.kind !== "page")
    issues.push("a cover image");
  if (product.variants.length > 0 && offered.length === 0)
    issues.push("at least one combination on sale");
  if (product.bundleItems && product.bundleItems.length === 0)
    issues.push("at least one item");
  return issues;
}
/** One sentence naming everything activationIssues found. */
export function activationMessage(issues: string[]) {
  if (issues.length === 0) return "";
  const list =
    issues.length === 1
      ? issues[0]
      : `${issues.slice(0, -1).join(", ")} and ${issues.at(-1)}`;
  return `Add ${list} before making this product active.`;
}

// --- Categories ------------------------------------------------------------

export const categoryInputSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(storeLimits.title),
  slug: storeSlugSchema,
  description: z
    .string()
    .max(storeLimits.description)
    .superRefine(checkMarkdownLinks)
    .default(""),
  image: imageAddressSchema.default(""),
  /** A top-level category, or one under it; never deeper. */
  parentId: z.string().max(100).nullable().default(null),
  status: z.enum(categoryStatuses).default("active"),
  sort: z.enum(storeSorts).default("manual"),
  seoTitle: z.string().trim().max(storeLimits.seoTitle).default(""),
  seoDescription: z.string().trim().max(storeLimits.seoDescription).default(""),
  /** The products in it, in their hand-made order. */
  productIds: z.array(z.string().max(100)).max(storeLimits.source).default([]),
  baseUpdatedAt,
});
export type CategoryInput = z.input<typeof categoryInputSchema>;

export const adminCategorySchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  description: z.string(),
  image: z.string(),
  parentId: z.string().nullable(),
  position: z.number().int(),
  status: z.enum(categoryStatuses),
  sort: z.enum(storeSorts),
  seoTitle: z.string(),
  seoDescription: z.string(),
  productIds: z.array(z.string()),
  /** The design its page is drawn with (PRD 156, part A2), as a product's. */
  designId: z.string().nullable().optional(),
  updatedAt: z.string(),
  /** A sample category nobody has edited (PRD 98); see AdminProductRow. */
  sample: z.boolean().optional(),
});
export type AdminCategory = z.infer<typeof adminCategorySchema>;
export const adminCategoryListSchema = z.object({
  categories: z.array(adminCategorySchema),
});
/**
 * One level's order: every top-level category, or every category under one
 * parent, each once. A list that leaves one out or mixes levels is refused.
 */
export const categoryOrderSchema = z.object({
  ids: z.array(z.string().max(100)).min(1).max(storeLimits.source),
});

// --- Settings --------------------------------------------------------------

/** Countries Stripe Checkout can't ship to (its `allowed_countries` refuses them). */
// biome-ignore format: a table of codes reads better in rows
export const unshippableCountries = new Set([
  "AS", "CC", "CU", "CX", "FM", "HM", "IR", "KP", "MH", "MP", "NF", "PW",
  "SY", "UM", "VI",
]);
/** Every country Stripe Checkout can ship to. */
export const shippableCountries = countryCodes.filter(
  (code) => !unshippableCountries.has(code),
);
const shippingCountrySchema = z
  .string()
  .refine(isCountryCode, "Use two-letter country codes")
  .refine((code) => !unshippableCountries.has(code), {
    message: "Stripe can't ship to one of those countries",
  });
/** A flat rate in a shipping zone: free once the subtotal reaches `freeOver`. */
export const shippingRateSchema = z.object({
  name: z.string().trim().min(1, "Name the rate").max(60),
  amount: moneySchema,
  freeOver: moneySchema.nullable().default(null),
});
export type ShippingRate = z.infer<typeof shippingRateSchema>;
/**
 * A group of countries that share shipping rates ("UK", "Europe"). Checkout
 * asks where to ship first and offers that zone's rates.
 */
export const shippingZoneSchema = z.object({
  name: z.string().trim().min(1, "Name the zone").max(60),
  countries: z
    .array(shippingCountrySchema)
    .min(1, "Add at least one country")
    .max(250),
  // Stripe Checkout shows five shipping options at most.
  rates: z.array(shippingRateSchema).min(1, "Add a rate").max(5),
});
export type ShippingZone = z.infer<typeof shippingZoneSchema>;
export const storeTaxModes = ["off", "stripe"] as const;
export type StoreTaxMode = (typeof storeTaxModes)[number];

/** The invoice's text settings (PRD 147, part C3). */
const invoiceText = {
  invoiceName: z.string().trim().max(200),
  invoiceAddress: z.string().trim().max(1000),
  taxNumber: z.string().trim().max(60),
  invoiceNote: z.string().trim().max(1000),
};

const storeSettingsFields = z.object({
  currency: z.enum(storeCurrencies),
  /** Whether prices already include tax (said at checkout). */
  pricesIncludeTax: z.boolean(),
  /** Checkout (part B): flat rates by country group; none ships free anywhere. */
  shippingZones: z.array(shippingZoneSchema).max(20).default([]),
  /** off, or stripe: Stripe Tax works tax out at checkout. */
  taxMode: z.enum(storeTaxModes).default("off"),
  /** Whether checkout takes discount codes (Admin → Store → Discounts). */
  promotionCodes: z.boolean().default(false),
  collectPhone: z.boolean().default(false),
  /**
   * While Stripe isn't connected (PRD 104): the basket works and checkout
   * opens in its layout, labelled as a preview, with a disabled card form
   * nobody can pay through. Off hides buying until Stripe is connected.
   */
  checkoutPreview: z.boolean().default(true),
  /**
   * Invoices (PRD 147, part C3): the seller as printed on each one (the
   * site's name when empty), their VAT or tax number, and a note at the
   * foot (payment terms, reverse-charge wording).
   */
  invoiceName: invoiceText.invoiceName.default(""),
  invoiceAddress: invoiceText.invoiceAddress.default(""),
  taxNumber: invoiceText.taxNumber.default(""),
  invoiceNote: invoiceText.invoiceNote.default(""),
  /**
   * Checkout asks a business buyer for its name and VAT number (Stripe's
   * tax ID collection), for one-off payments.
   */
  collectTaxIds: z.boolean().default(false),
});
/** By position, not name: two zones may share a name. */
function oneZonePerCountry(
  value: { shippingZones: ShippingZone[] },
  context: z.RefinementCtx,
) {
  const seen = new Map<string, { index: number; name: string }>();
  for (const [index, zone] of value.shippingZones.entries())
    for (const code of zone.countries) {
      const other = seen.get(code);
      if (other && other.index !== index)
        context.addIssue({
          code: "custom",
          path: ["shippingZones", index, "countries"],
          message: `A country can be in one zone only: ${code} is in ${other.name || `zone ${other.index + 1}`} too`,
        });
      else seen.set(code, { index, name: zone.name });
    }
}
export const storeSettingsSchema =
  storeSettingsFields.superRefine(oneZonePerCountry);
export type StoreSettings = z.output<typeof storeSettingsSchema>;
export type StoreSettingsInput = z.input<typeof storeSettingsSchema>;
/**
 * What Admin → Store saves. A client from before the checkout preview
 * (PRD 104) sends without it, and the store keeps what's stored rather
 * than switching the preview back on.
 */
export const storeSettingsUpdateSchema = storeSettingsFields
  .extend({
    checkoutPreview: z.boolean().optional(),
    // Invoices' settings (PRD 147, part C3), kept when a client from before
    // them leaves them out.
    invoiceName: invoiceText.invoiceName.optional(),
    invoiceAddress: invoiceText.invoiceAddress.optional(),
    taxNumber: invoiceText.taxNumber.optional(),
    invoiceNote: invoiceText.invoiceNote.optional(),
    collectTaxIds: z.boolean().optional(),
  })
  .superRefine(oneZonePerCountry);
export type StoreSettingsUpdate = z.output<typeof storeSettingsUpdateSchema>;
export const storeSettingsDefaults: StoreSettings = {
  currency: defaultStoreCurrency,
  pricesIncludeTax: true,
  shippingZones: [],
  taxMode: "off",
  promotionCodes: false,
  collectPhone: false,
  checkoutPreview: true,
  invoiceName: "",
  invoiceAddress: "",
  taxNumber: "",
  invoiceNote: "",
  collectTaxIds: false,
};

/** Admin → Store's overview: the settings, counts, and the system pages. */
export const storeOverviewSchema = z.object({
  settings: storeSettingsSchema,
  pages: z.array(
    z.object({
      kind: z.enum(["product", "category"]),
      slug: z.string(),
      id: z.string().nullable(),
      published: z.boolean(),
    }),
  ),
  counts: z.object({
    products: z.number().int(),
    active: z.number().int(),
    categories: z.number().int(),
  }),
  /**
   * Pages made at a store address (/shop, /shop/…, /products/…) before the
   * store reserved it. Each still shows there, in front of the store.
   */
  shadowingPages: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      path: z.string(),
    }),
  ),
  /**
   * The template's sample products and categories nobody has edited (PRD
   * 98): what Remove sample products deletes. None once they're all gone
   * or the admin's own.
   */
  samples: z
    .object({
      products: z.number().int(),
      categories: z.number().int(),
    })
    .optional(),
});
export type StoreOverview = z.infer<typeof storeOverviewSchema>;

/**
 * What Remove sample products did (PRD 98): the unedited samples it
 * deleted, and the edited ones it kept, which are the admin's now.
 */
export const storeSamplesRemovedSchema = z.object({
  removed: z.object({
    products: z.number().int(),
    categories: z.number().int(),
  }),
  kept: z.object({
    products: z.number().int(),
    categories: z.number().int(),
  }),
});
export type StoreSamplesRemoved = z.infer<typeof storeSamplesRemovedSchema>;

// --- What visitors get -----------------------------------------------------

export const publicVariantSchema = z.object({
  id: z.string(),
  options: z.array(z.string()),
  sku: z.string(),
  price: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  image: z.string().nullable(),
  available: z.boolean(),
  inStock: z.boolean(),
  /** How many are left, only when stock is tracked and running low. */
  left: z.number().int().nullable(),
});
export type PublicVariant = z.infer<typeof publicVariantSchema>;

const categoryRefSchema = z.object({ slug: z.string(), title: z.string() });

export const publicProductSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  kind: z.enum(productKinds),
  status: z.enum(productStatuses),
  media: z.array(productMediaSchema),
  price: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  options: z.array(productOptionSchema),
  variants: z.array(publicVariantSchema),
  tags: z.array(z.string()),
  seoTitle: z.string(),
  seoDescription: z.string(),
  shareImage: z.string(),
  sellWhenOut: z.boolean(),
  /** The active categories it's in; the first is its breadcrumb. */
  categories: z.array(
    categoryRefSchema.extend({
      id: z.string(),
      parent: categoryRefSchema.nullable(),
    }),
  ),
  /** A bundle's items (part D1), for its "What's included". */
  bundle: z.lazy(() => publicBundleSchema).optional(),
  /**
   * A course product's course (PRD 99, part C1): it goes on the buyer's
   * account, so checkout needs them signed in.
   */
  course: productCourseSchema.optional(),
  /**
   * Its payment plan (PRD 126), only while each payment costs less than
   * the price: "or 3 monthly payments of £40". Chosen in the cart.
   */
  instalments: instalmentPlanSchema.nullable().optional(),
  /** The bundles on sale that hold it, for "Get it in a bundle". */
  inBundles: z
    .array(
      z.object({
        slug: z.string(),
        title: z.string(),
        price: z.number().int().nullable(),
      }),
    )
    .optional(),
  updatedAt: z.string(),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;

/** A product as a card shows it. */
export const productSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  /** The cover and the image shown on hover. */
  images: z.array(productMediaSchema).max(2),
  price: z.number().int().nullable(),
  /** Above `price` when combinations cost different amounts ("From £10"). */
  maxPrice: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  soldOut: z.boolean(),
  /** The only variant, for quick add (part B); null with several. */
  variantId: z.string().nullable(),
});
export type ProductSummary = z.infer<typeof productSummarySchema>;

/**
 * A product as a card shows it, from the product and its variants (each
 * saying whether it's in stock): the server's lists and the Product card
 * block work it out the same way.
 */
export function productSummary(
  product: Pick<
    PublicProduct,
    "id" | "slug" | "title" | "media" | "price" | "compareAtPrice"
  >,
  variants: Pick<
    PublicVariant,
    "id" | "price" | "compareAtPrice" | "available" | "inStock"
  >[],
): ProductSummary {
  const offered = variants.filter((variant) => variant.available);
  const range = priceRange(product, offered);
  const cheapest = range
    ? offered.find((variant) => variantPrice(product, variant) === range.min)
    : undefined;
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    images: product.media.slice(0, 2),
    price: range?.min ?? product.price,
    maxPrice: range && range.max > range.min ? range.max : null,
    compareAtPrice: variantCompareAt(
      product,
      cheapest ?? { price: null, compareAtPrice: null },
    ),
    soldOut:
      offered.length === 0 || offered.every((variant) => !variant.inStock),
    variantId: variants.length === 1 ? (variants[0]?.id ?? null) : null,
  };
}

/** Option filters as a query: "Size:M,L;Colour:Red". */
export function parseOptionFilter(text: string | undefined) {
  const filters: { name: string; values: string[] }[] = [];
  for (const part of (text ?? "").split(";")) {
    const at = part.indexOf(":");
    if (at < 1) continue;
    const name = part.slice(0, at).trim();
    const values = part
      .slice(at + 1)
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (name && values.length) filters.push({ name, values });
  }
  return filters.slice(0, storeLimits.options * 2);
}
export function optionFilterText(
  filters: { name: string; values: string[] }[],
) {
  return filters
    .filter((filter) => filter.values.length > 0)
    .map((filter) => `${filter.name}:${filter.values.join(",")}`)
    .join(";");
}

export const productListSources = [
  "all",
  "category",
  "tags",
  "picked",
] as const;
export type ProductListSource = (typeof productListSources)[number];

export const productListQuerySchema = z.object({
  source: z.enum(productListSources).default("all"),
  /** A category's id, for the category source. */
  category: z.string().max(100).optional(),
  /** Comma-separated tags: products with any of them. */
  tags: z.string().max(800).optional(),
  /** Comma-separated product ids, in the order shown. */
  ids: z.string().max(4000).optional(),
  /** A product left out: the one a product page shows. */
  exclude: z.string().max(100).optional(),
  sort: z.enum(storeSorts).optional(),
  options: z.string().max(400).optional(),
  min: z.coerce.number().int().min(0).max(storeLimits.price).optional(),
  max: z.coerce.number().int().min(0).max(storeLimits.price).optional(),
  stock: z.enum(["in"]).optional(),
  offset: z.coerce.number().int().min(0).max(storeLimits.source).default(0),
  limit: z.coerce.number().int().min(1).max(storeLimits.pageSize).default(12),
});
export type ProductListQuery = z.input<typeof productListQuerySchema>;

export const productListSchema = z.object({
  currency: z.string(),
  items: z.array(productSummarySchema),
  total: z.number().int(),
  /** The offset of the next page, or null at the end. */
  next: z.number().int().nullable(),
  /** The order used: the one asked for, else the source's own. */
  sort: z.enum(storeSorts),
  /** What the source's products can be filtered by. */
  facets: z.object({
    options: z.array(
      z.object({ name: z.string(), values: z.array(z.string()) }),
    ),
    price: z
      .object({ min: z.number().int(), max: z.number().int() })
      .nullable(),
  }),
  media: mediaManifestSchema.optional(),
});
export type ProductList = z.infer<typeof productListSchema>;

export const categoryCardSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  image: z.string(),
  parentId: z.string().nullable(),
  /** Active products in it and in the categories under it. */
  count: z.number().int(),
});
export type CategoryCard = z.infer<typeof categoryCardSchema>;
export const categoryListQuerySchema = z.object({
  /** "top" for top-level categories, or a category's id for those under it. */
  parent: z.string().max(100).default("top"),
});
export const categoryListSchema = z.object({
  categories: z.array(categoryCardSchema),
  media: mediaManifestSchema.optional(),
});
export type CategoryList = z.infer<typeof categoryListSchema>;

export const publicCategorySchema = categoryCardSchema.extend({
  seoTitle: z.string(),
  seoDescription: z.string(),
  sort: z.enum(storeSorts),
  parent: categoryRefSchema.nullable(),
  children: z.array(categoryCardSchema),
});
export type PublicCategory = z.infer<typeof publicCategorySchema>;

/** One product, for the Product card and the editor's sample. */
export const productResponseSchema = z.object({
  currency: z.string(),
  product: publicProductSchema,
  media: mediaManifestSchema.optional(),
  /**
   * How buying works, as on a product's own page (`SiteStore`): checkout
   * on, or off and showing its preview (PRD 104). A Product details block
   * on another page draws its buttons from these in the first HTML.
   */
  checkout: z.boolean().optional(),
  checkoutPreview: z.boolean().optional(),
});
export type ProductResponse = z.infer<typeof productResponseSchema>;

/**
 * What a store page carries beside its designed layout: the product or
 * category it shows (category null on /shop, every product) and the
 * store's currency. `preview` marks a draft only an admin sees.
 */
export const siteStoreSchema = z.object({
  kind: z.enum(["product", "category"]),
  currency: z.string(),
  pricesIncludeTax: z.boolean(),
  /** Whether checkout is on (part B): Stripe's keys are set. */
  checkout: z.boolean().optional(),
  /**
   * Checkout is off but the store shows its preview (PRD 104): Add to cart,
   * the basket and checkout's layout, with nothing to pay through.
   */
  checkoutPreview: z.boolean().optional(),
  product: publicProductSchema.optional(),
  category: publicCategorySchema.nullable().optional(),
  preview: z.boolean().optional(),
  // On a product's page (PRD 129): its rating and newest reviews, counting
  // only verified reviews that aren't hidden. Left out with none.
  reviews: pageReviewsSchema.optional(),
});
export type SiteStore = z.infer<typeof siteStoreSchema>;

/**
 * What the page editor previews the Product or Category page with (PRD
 * 156, part A1): the products with a page (drafts too) or the categories,
 * newest first, and the one asked for as the site draws its page, reviews
 * and all. A product page with none asked for shows the newest on sale;
 * a category page, /shop.
 */
export const storePagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: z.enum(productStatuses),
      image: z.string().nullable(),
    }),
  ),
  /** The page shown: null with no product to show. */
  shown: siteStoreSchema.nullable(),
});
export type StorePagePreview = z.infer<typeof storePagePreviewSchema>;

// --- Bundles (part D1) ------------------------------------------------------

export const bundleItemKinds = ["product", "course", "plan"] as const;
export type BundleItemKind = (typeof bundleItemKinds)[number];

/** A bundle's item in its editor, with what the editor shows of it. */
export const adminBundleItemSchema = z.object({
  id: z.string(),
  kind: z.enum(bundleItemKinds),
  productId: z.string().nullable(),
  variantId: z.string().nullable(),
  courseId: z.string().nullable(),
  quantity: z.number().int(),
  title: z.string(),
  /** The fixed variant's options, "M / Blue"; empty for none. */
  variantTitle: z.string(),
  /** physical or digital for a product; null for a course. */
  productKind: z.enum(["physical", "digital"]).nullable(),
  /** The product's or course's status: one that isn't live stops the bundle selling. */
  status: z.string(),
  image: z.string().nullable(),
  /** What one costs on its own now: the variant's price, else the cheapest; null for a course. */
  price: z.number().int().nullable(),
  /** The buyer picks its variant: a whole product with several. */
  choice: z.boolean(),
  /** A product's variants, to fix one in the editor; none for a course. */
  variants: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      price: z.number().int().nullable(),
      available: z.boolean(),
    }),
  ),
  /** A plan item's plan and months (null: starts the subscription), part D2. */
  plan: paidPlanIdSchema.nullable().optional(),
  months: z.number().int().nullable().optional(),
});
export type AdminBundleItem = z.infer<typeof adminBundleItemSchema>;

export const adminBundleSchema = z.object({
  items: z.array(adminBundleItemSchema),
  /** What the items cost bought separately now (see bundleSeparately). */
  separately: z.number().int(),
});
export type AdminBundle = z.infer<typeof adminBundleSchema>;

/**
 * A product's order bump as its editor shows it (PRD 126, part A1): the
 * product offered, what it sells for on its own, the bump's price and line,
 * and why checkout won't offer it now (a draft, say), or null.
 */
export const adminBumpSchema = z.object({
  productId: z.string(),
  title: z.string(),
  slug: z.string(),
  kind: z.enum(productKinds),
  image: z.string().nullable(),
  /** Its own price. */
  regularPrice: z.number().int().nullable(),
  /** The bump's price; null for its own. */
  price: z.number().int().nullable(),
  text: z.string(),
  issue: z.string().nullable(),
});
export type AdminBump = z.infer<typeof adminBumpSchema>;

/** What the order bump picker finds: downloads and courses on one variant. */
export const bumpCandidatesSchema = z.object({
  products: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      slug: z.string(),
      kind: z.enum(productKinds),
      status: z.enum(productStatuses),
      image: z.string().nullable(),
      price: z.number().int().nullable(),
    }),
  ),
});
export type BumpCandidates = z.infer<typeof bumpCandidatesSchema>;
export const bumpCandidatesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  /** The product being edited: never its own bump. */
  exclude: z.string().max(200).optional(),
});

/** What the bundle editor's search finds to add: products and courses. */
export const bundleCandidatesSchema = z.object({
  products: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      slug: z.string(),
      kind: z.enum(["physical", "digital"]),
      status: z.enum(productStatuses),
      image: z.string().nullable(),
      price: z.number().int().nullable(),
      variants: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          price: z.number().int().nullable(),
          available: z.boolean(),
        }),
      ),
    }),
  ),
  courses: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      slug: z.string(),
      status: z.string(),
      image: z.string().nullable(),
    }),
  ),
});
export type BundleCandidates = z.infer<typeof bundleCandidatesSchema>;
export const bundleCandidatesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  /** The bundle being edited: never one of its own items. */
  exclude: z.string().max(200).optional(),
});

/** One of a bundle's items on its page: what it is, and the variants to pick from. */
export const publicBundleItemSchema = z.object({
  id: z.string(),
  kind: z.enum(bundleItemKinds),
  title: z.string(),
  quantity: z.number().int(),
  image: z.string().nullable(),
  /** Its own page (a product or course on the site), or null. */
  path: z.string().nullable(),
  productKind: z.enum(["physical", "digital"]).nullable(),
  /** The product's options, when the buyer picks a variant; else none. */
  options: z.array(productOptionSchema),
  /** The variants it can be: the one fixed, or every one on sale. */
  variants: z.array(publicVariantSchema),
  /**
   * The product's own price, for variants without one; a course's price
   * sold alone (PRD 99, part C1), or null when it isn't.
   */
  price: z.number().int().nullable(),
  /** A plan item's plan and months (null: starts the subscription), part D2. */
  plan: paidPlanIdSchema.nullable().optional(),
  months: z.number().int().nullable().optional(),
});
export type PublicBundleItem = z.infer<typeof publicBundleItemSchema>;

export const publicBundleSchema = z.object({
  items: z.array(publicBundleItemSchema),
  /** It grants a course or a plan, so buying it needs an account. */
  needsAccount: z.boolean(),
  /**
   * Its plan starts a subscription (part D2): checkout charges the bundle
   * with the plan's first period, and the plan renews after.
   */
  startsSubscription: z.boolean().optional(),
});
export type PublicBundle = z.infer<typeof publicBundleSchema>;

type BundleItemLike = Pick<
  PublicBundleItem,
  "kind" | "variants" | "options" | "price" | "quantity"
>;

/**
 * The variant a bundle's item comes as: the one fixed or the only one, else
 * the buyer's pick when it's one of the item's (null until they pick).
 */
export function bundleVariantFor(
  item: Pick<PublicBundleItem, "kind" | "variants" | "options">,
  chosen: string | undefined,
) {
  if (item.kind !== "product") return null;
  if (item.options.length === 0 || item.variants.length === 1)
    return item.variants[0] ?? null;
  return item.variants.find((variant) => variant.id === chosen) ?? null;
}

/**
 * What a bundle's items cost bought separately: each product's variant
 * (picked, fixed or, before a pick, its cheapest on sale) at today's price,
 * times how many the bundle gives. A course adds its own price while it's
 * on sale alone (PRD 99, part C1), and nothing when it isn't. Always worked
 * out, never typed.
 */
export function bundleSeparately(
  items: (BundleItemLike & { id: string })[],
  choices: Record<string, string> = {},
) {
  let total = 0;
  for (const item of items) {
    if (item.kind !== "product") {
      total += item.price ?? 0;
      continue;
    }
    const chosen = bundleVariantFor(item, choices[item.id]);
    const prices = (chosen ? [chosen] : item.variants)
      .map((variant) => variant.price ?? item.price)
      .filter((price): price is number => price !== null);
    if (prices.length) total += Math.min(...prices) * item.quantity;
  }
  return total;
}

/**
 * A bundle's fair upgrade price (part D2): its price less what the buyer
 * paid for the items they own, never below the floor (nor above the price).
 */
export function fairUpgradePrice(price: number, paid: number, floor: number) {
  return Math.max(Math.min(floor, price), price - Math.max(paid, 0));
}

/** "If bought separately" shows only when it's more than the bundle's price. */
export const bundleSaving = (price: number | null, separately: number) =>
  price !== null && separately > price ? separately : null;

/**
 * Whether a bundle can be bought with these picks: every product item has
 * its variant, on sale and in stock for as many as the bundle gives.
 */
export function bundleReady(
  items: (BundleItemLike & { id: string })[],
  choices: Record<string, string>,
) {
  return items.every((item) => {
    if (item.kind !== "product") return true;
    const variant = bundleVariantFor(item, choices[item.id]);
    if (!variant?.available || !variant.inStock) return false;
    return variant.left === null || variant.left >= item.quantity;
  });
}

// --- Structured data and heads ---------------------------------------------

/** The trail to a product or category: Home, Shop, then its categories. */
export function storeTrail(store: SiteStore): { name: string; path: string }[] {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Shop", path: shopPath },
  ];
  const category =
    store.kind === "product"
      ? store.product?.categories[0]
      : (store.category ?? undefined);
  if (category?.parent)
    trail.push({
      name: category.parent.title,
      path: categoryPath(category.parent.slug),
    });
  if (category)
    trail.push({ name: category.title, path: categoryPath(category.slug) });
  if (store.kind === "product" && store.product)
    trail.push({
      name: store.product.title,
      path: productPath(store.product.slug),
    });
  return trail;
}

/** The address a store page answers at. */
export function storePagePath(store: SiteStore) {
  if (store.kind === "product" && store.product)
    return productPath(store.product.slug);
  return store.category ? categoryPath(store.category.slug) : shopPath;
}

/** Schema.org Product for a product page: its offers, images and SKUs. */
export function productStructuredData(input: {
  origin: string;
  product: PublicProduct;
  currency: string;
  /** Its verified reviews (PRD 129): no rating is written with none. */
  reviews?: z.infer<typeof pageReviewsSchema>;
}): Record<string, unknown> {
  const { origin, product, currency } = input;
  const decimals = currencyDecimals(currency);
  const amount = (value: number) => (value / 10 ** decimals).toFixed(decimals);
  const url = absoluteUrl(origin, productPath(product.slug));
  const offered = product.variants.filter(
    (variant) => variant.available && variantPrice(product, variant) !== null,
  );
  const offer = (variant: PublicVariant) => ({
    "@type": "Offer",
    url,
    priceCurrency: currency.toUpperCase(),
    price: amount(variantPrice(product, variant) ?? 0),
    availability: variant.inStock
      ? variant.left === 0
        ? "https://schema.org/BackOrder"
        : "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
    itemCondition: "https://schema.org/NewCondition",
    ...(variant.sku ? { sku: variant.sku } : {}),
  });
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    url,
    description:
      product.seoDescription ||
      plainText(product.description).slice(0, storeLimits.seoDescription) ||
      product.title,
    image: product.media.map((item) => absoluteUrl(origin, item.src)),
  };
  const only = offered.length === 1 ? offered[0] : undefined;
  if (only?.sku) data.sku = only.sku;
  const category = product.categories[0];
  if (category) data.category = category.title;
  const range = priceRange(product, offered);
  if (only) data.offers = offer(only);
  else if (offered.length > 1 && range)
    data.offers = {
      "@type": "AggregateOffer",
      priceCurrency: currency.toUpperCase(),
      lowPrice: amount(range.min),
      highPrice: amount(range.max),
      offerCount: offered.length,
      offers: offered.map(offer),
    };
  return { ...data, ...reviewStructuredData(input.reviews) };
}

/** Product (on a product page) and BreadcrumbList structured data. */
export function storeStructuredData(input: {
  origin: string;
  store: SiteStore;
}): Record<string, unknown>[] {
  const { origin, store } = input;
  const data = [breadcrumbs(origin, storeTrail(store))];
  if (store.kind === "product" && store.product)
    data.unshift(
      productStructuredData({
        origin,
        product: store.product,
        currency: store.currency,
        reviews: store.reviews,
      }),
    );
  return data;
}

/** What a store page's head says: its title, description and share image. */
export function storeHead(store: SiteStore): {
  title: string;
  description: string;
  image?: string;
} {
  if (store.kind === "product" && store.product) {
    const product = store.product;
    return {
      title: product.seoTitle || product.title,
      description:
        product.seoDescription ||
        plainText(product.description).slice(0, 160) ||
        product.title,
      image: product.shareImage || product.media[0]?.src || undefined,
    };
  }
  const category = store.category;
  if (!category)
    return { title: "Shop", description: "Every product in the shop." };
  return {
    title: category.seoTitle || category.title,
    description:
      category.seoDescription ||
      plainText(category.description).slice(0, 160) ||
      category.title,
    image: category.image || undefined,
  };
}

/** Markdown as plain words, for descriptions and the search index. */
export function plainText(markdown: string) {
  return (
    markdown
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Emphasis and code keep their words, without a gap before a comma.
      .replace(/(\*\*|\*|~~|`)(\S(?:.*?\S)?)\1/g, "$2")
      .replace(/(?<!\w)(__|_)(\S(?:.*?\S)?)\1(?!\w)/g, "$2")
      .replace(/[`*_>#~|]+/g, " ")
      .replace(/^\s*[-+]\s+/gm, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}
