/*
 * Product feeds and the ad platforms' events (PRD 103, parts A, C1 and C2).
 * A feed is the store's catalogue as a file an ad platform fetches (Meta,
 * Google Merchant Center, Pinterest or TikTok): one row per variant, checked
 * against the destination's rules, with bad rows held back and their
 * reasons shown. Meta's feed can also send its changes to Meta's catalogue,
 * and Google's to the Merchant API. Meta's pixel and the server events sent
 * to Meta, Pinterest and TikTok use the same ids as the feeds, so an ad's
 * catalogue and its conversions match. Every platform's keys are
 * environment variables, never stored or shown; the settings here are the
 * test codes and Limited Data Use.
 */
import { z } from "zod";
import { consentModes } from "./consent.js";
import { storeLimits } from "./store.js";

export const feedLimits = {
  feeds: 20,
  name: 80,
  template: 300,
  /** Meta's: characters of an id, title, description, brand and label. */
  id: 100,
  title: 200,
  description: 9999,
  brand: 100,
  label: 100,
  /** A Google product category's name or number. */
  googleCategory: 250,
  /** A GTIN's digits: UPC 12, EAN 13, ITF 14 (and EAN-8). */
  gtin: 14,
  mpn: 70,
  ruleCategories: 50,
  ruleTags: 20,
  /** Price bands a label splits prices into. */
  bands: 5,
  /** Rows the builder's preview shows. */
  preview: 25,
  /** Fetches kept per feed, and events kept in the log. */
  fetches: 50,
  events: 50,
} as const;

/**
 * Where a feed goes (PRD 103, part C1 added Google, Pinterest and TikTok).
 * Each reads the same rows in its own field names and words, checked
 * against its own rules. Meta's and Google's can also take pushes (part
 * C2): see `feedPushes`.
 */
export const feedDestinations = [
  "meta",
  "google",
  "pinterest",
  "tiktok",
] as const;
export type FeedDestination = (typeof feedDestinations)[number];
export const feedDestinationLabels: Record<FeedDestination, string> = {
  meta: "Meta (Facebook and Instagram)",
  google: "Google Merchant Center",
  pinterest: "Pinterest",
  tiktok: "TikTok",
};
export const feedFormats = ["xml", "csv", "tsv"] as const;
export type FeedFormat = (typeof feedFormats)[number];
/**
 * The files each destination reads, the one to paste first. Google takes
 * XML or tab-separated text, not CSV; Pinterest's and TikTok's field
 * tables are for CSV, and how their XML names fields isn't documented.
 */
export const feedDestinationFormats: Record<
  FeedDestination,
  readonly FeedFormat[]
> = {
  meta: ["xml", "csv"],
  google: ["xml", "tsv"],
  pinterest: ["csv"],
  tiktok: ["csv"],
};
/** The column a destination keeps a row's id in: TikTok's is sku_id. */
export const feedIdField = (destination: FeedDestination) =>
  destination === "tiktok" ? "sku_id" : "id";
/**
 * Whether opted-in digital products can go to a destination. Google's
 * Shopping policy doesn't allow them, so they never go there.
 */
export const feedTakesDigital = (destination: FeedDestination) =>
  destination !== "google";
/** The characters of a title each destination takes; a longer one is cut. */
export const feedTitleLimits: Record<FeedDestination, number> = {
  meta: feedLimits.title,
  google: 150,
  pinterest: 500,
  // TikTok states none: Meta's is kept.
  tiktok: feedLimits.title,
};

/**
 * Whether a destination's feed can send its changes straight away: Meta's
 * to its catalogue (items_batch), Google's through the Merchant API. One
 * feed per destination at a time.
 */
export const feedPushes = (
  destination: FeedDestination,
): destination is "meta" | "google" =>
  destination === "meta" || destination === "google";

/** A feed's public address; the token is what keeps it private. */
export const feedPath = (id: string, token: string, format: FeedFormat) =>
  `/feeds/${id}/${token}.${format}`;

/**
 * A variant's id in every feed and every Meta event: its SKU, or its own id
 * when it has none. Events and feeds share this, so they always match.
 */
export function feedItemId(variant: { sku: string; id: string }) {
  return variant.sku.trim() || variant.id;
}

// --- Rules, templates and labels -----------------------------------------

export const feedRulesSchema = z.object({
  /** In any of these categories (or one under them); none means every one. */
  categories: z
    .array(z.string().min(1).max(100))
    .max(feedLimits.ruleCategories)
    .default([]),
  /** Tagged with any of these; none means any. */
  tags: z
    .array(z.string().trim().min(1).max(storeLimits.tag))
    .max(feedLimits.ruleTags)
    .default([]),
  inStockOnly: z.boolean().default(false),
  /** Selling prices, in minor units. */
  minPrice: z
    .number()
    .int()
    .min(0)
    .max(storeLimits.price)
    .nullable()
    .default(null),
  maxPrice: z
    .number()
    .int()
    .min(0)
    .max(storeLimits.price)
    .nullable()
    .default(null),
  /** Digital products that opted in on the product; off leaves them all out. */
  digital: z.boolean().default(false),
});
export type FeedRules = z.output<typeof feedRulesSchema>;

/**
 * The placeholders a title or description template takes. Any option's
 * name works too ({fit}, {finish}); an empty one drops out with its comma.
 */
export const feedPlaceholders = [
  "product",
  "colour",
  "size",
  "material",
  "pattern",
  "brand",
  "category",
  "description",
] as const;

export const feedLabelSources = [
  "none",
  "text",
  "category",
  "tag",
  "price_band",
  "bestseller",
] as const;
export type FeedLabelSource = (typeof feedLabelSources)[number];
export const feedLabelSourceLabels: Record<FeedLabelSource, string> = {
  none: "Nothing",
  text: "The same text on every row",
  category: "The product's top category",
  tag: "A tag (by its prefix)",
  price_band: "A price band",
  bestseller: "Bestseller, from real sales",
};

export const feedLabelSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("none") }),
  z.object({
    source: z.literal("text"),
    text: z.string().trim().min(1).max(feedLimits.label),
  }),
  z.object({ source: z.literal("category") }),
  z.object({
    // The first tag starting with the prefix, less the prefix:
    // "season:" turns "season:summer" into "summer".
    source: z.literal("tag"),
    prefix: z.string().trim().max(storeLimits.tag).default(""),
  }),
  z.object({
    // Ascending prices in minor units splitting the bands: [2000, 5000]
    // makes "Under £20", "£20 to £50" and "£50 and over".
    source: z.literal("price_band"),
    bands: z
      .array(z.number().int().min(1).max(storeLimits.price))
      .min(1)
      .max(feedLimits.bands)
      .refine(
        (bands) =>
          bands.every((band, i) => i === 0 || band > (bands[i - 1] ?? 0)),
        "List the prices from lowest to highest",
      ),
  }),
  z.object({
    // "bestseller" on the top sellers by units in paid orders.
    source: z.literal("bestseller"),
    top: z.number().int().min(1).max(500).default(20),
    days: z.number().int().min(7).max(365).default(30),
  }),
]);
export type FeedLabel = z.output<typeof feedLabelSchema>;
export const feedLabelCount = 5;
const noLabel = { source: "none" } as const;
export const emptyFeedLabels: FeedLabel[] = Array.from(
  { length: feedLabelCount },
  () => noLabel,
);

const feedFields = {
  name: z.string().trim().min(1).max(feedLimits.name),
  template: z.string().trim().min(1).max(feedLimits.template),
  labels: z.array(feedLabelSchema).length(feedLabelCount),
};
export const feedInputSchema = z.object({
  name: feedFields.name,
  /** Which platform reads it: its field names, words and rules. */
  destination: z.enum(feedDestinations).default("meta"),
  rules: feedRulesSchema.default(feedRulesSchema.parse({})),
  titleTemplate: feedFields.template.default("{product}"),
  descriptionTemplate: feedFields.template.default("{description}"),
  labels: feedFields.labels.default(emptyFeedLabels),
  /**
   * Sends changed rows straight to Meta's catalogue or Google's Merchant
   * API (one feed per destination at a time; see `feedPushes`).
   */
  push: z.boolean().default(false),
});
export type FeedInput = z.input<typeof feedInputSchema>;
export type FeedData = z.output<typeof feedInputSchema>;
/** Only what's given changes: no defaults fill in what's left out. */
export const feedUpdateSchema = z.object({
  name: feedFields.name.optional(),
  /** The address stays: paste it into the new platform. */
  destination: z.enum(feedDestinations).optional(),
  rules: feedRulesSchema.optional(),
  titleTemplate: feedFields.template.optional(),
  descriptionTemplate: feedFields.template.optional(),
  labels: feedFields.labels.optional(),
  push: z.boolean().optional(),
});
export type FeedUpdate = z.input<typeof feedUpdateSchema>;

// --- A feed and its health --------------------------------------------------

export const feedFetchSchema = z.object({
  format: z.enum(feedFormats),
  userAgent: z.string(),
  at: z.string(),
});

/**
 * Why a feed stopped sending changes until an admin acts: the platform
 * refused them (its words), or the next push would archive (Meta) or remove
 * (Google) a large part of what the catalogue holds (how many, of how many
 * sent).
 */
export const feedPushHoldSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("refused"), message: z.string() }),
  z.object({
    kind: z.literal("archive"),
    archive: z.number().int(),
    of: z.number().int(),
  }),
]);
export type FeedPushHold = z.infer<typeof feedPushHoldSchema>;

/**
 * A push that would archive (or, for Google, remove) more than this share
 * of the rows the platform holds from the feed, and at least `min` of
 * them, waits for an admin.
 */
export const feedArchiveGuard = { share: 0.2, min: 10 } as const;

export const feedSchema = z.object({
  id: z.string(),
  name: z.string(),
  destination: z.enum(feedDestinations),
  rules: feedRulesSchema,
  titleTemplate: z.string(),
  descriptionTemplate: z.string(),
  labels: z.array(feedLabelSchema),
  push: z.boolean(),
  /**
   * The private addresses, one per file the destination reads
   * (`feedDestinationFormats`). For a viewer the token in them is masked
   * (`hidden`): only admins can read the feed's address.
   */
  urls: z.object({
    xml: z.string().optional(),
    csv: z.string().optional(),
    tsv: z.string().optional(),
    hidden: z.boolean(),
  }),
  builtAt: z.string().nullable(),
  rows: z.number().int(),
  held: z.number().int(),
  excluded: z.number().int(),
  pushedAt: z.string().nullable(),
  /** The last push's outcome, in words; null before the first. */
  pushStatus: z.string().nullable(),
  /** Pushing waits for an admin; null while it goes on its own. */
  pushHold: feedPushHoldSchema.nullable(),
  /** After the platform was busy, or a long push's next part: when it goes. */
  pushRetryAt: z.string().nullable(),
  lastFetchedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Feed = z.infer<typeof feedSchema>;

export const feedProductStatuses = ["in", "held", "excluded"] as const;
export type FeedProductStatus = (typeof feedProductStatuses)[number];
export const feedProductStatusLabels: Record<FeedProductStatus, string> = {
  in: "In the feed",
  held: "Held back",
  excluded: "Left out by a rule",
};

/** A product's place in a feed: in, held back (with why), or left out. */
export const feedProductReportSchema = z.object({
  productId: z.string(),
  title: z.string(),
  status: z.enum(feedProductStatuses),
  /** Rows (variants) in the feed. */
  rows: z.number().int(),
  reasons: z.array(z.string()),
  /** Fixable but sent anyway: a title cut to the limit. */
  warnings: z.array(z.string()),
});
export type FeedProductReport = z.infer<typeof feedProductReportSchema>;

/** A row as the destination sees it: its field names to their text. */
export const feedRowSchema = z.record(z.string(), z.string());
export type FeedRow = z.infer<typeof feedRowSchema>;

export const feedDetailSchema = z.object({
  feed: feedSchema,
  /** A build is running or queued here: the counts may be about to move. */
  building: z.boolean(),
  products: z.array(feedProductReportSchema),
  preview: z.array(feedRowSchema),
  fetches: z.array(feedFetchSchema),
});
export type FeedDetail = z.infer<typeof feedDetailSchema>;

// --- What feeds need from a product and a category ---------------------------

export const feedConditions = ["new", "refurbished", "used"] as const;
export const feedGenders = ["", "female", "male", "unisex"] as const;
export const feedAgeGroups = [
  "",
  "adult",
  "all ages",
  "teen",
  "kids",
  "toddler",
  "infant",
  "newborn",
] as const;

const gtinSchema = z
  .string()
  .trim()
  .regex(/^(\d{8}|\d{12,14})?$/, "A GTIN is 8, 12, 13 or 14 digits");

export const feedProductDetailsSchema = z.object({
  /** Empty sends the site's name. */
  brand: z.string().trim().max(feedLimits.brand).default(""),
  condition: z.enum(feedConditions).default("new"),
  gender: z.enum(feedGenders).default(""),
  ageGroup: z.enum(feedAgeGroups).default(""),
  /** Empty uses its category's. */
  googleCategory: z.string().trim().max(feedLimits.googleCategory).default(""),
  /**
   * A digital product's opt-in, for Meta's, Pinterest's and TikTok's feeds
   * (never Google's): their catalogue ads may refuse it.
   */
  allowDigital: z.boolean().default(false),
  /** Templates for this product alone; empty uses the feed's. */
  titleTemplate: z.string().trim().max(feedLimits.template).default(""),
  descriptionTemplate: z.string().trim().max(feedLimits.template).default(""),
  /** Per variant id. */
  identifiers: z
    .record(
      z.string().min(1).max(100),
      z.object({
        gtin: gtinSchema.default(""),
        mpn: z.string().trim().max(feedLimits.mpn).default(""),
      }),
    )
    .default({}),
});
export type FeedProductDetails = z.output<typeof feedProductDetailsSchema>;
export type FeedProductDetailsInput = z.input<typeof feedProductDetailsSchema>;

export const feedProductSchema = z.object({
  productId: z.string(),
  title: z.string(),
  kind: z.string(),
  variants: z.array(
    z.object({ id: z.string(), title: z.string(), feedId: z.string() }),
  ),
  /** The category's Google category it inherits, when it has none. */
  inherited: z.string(),
  details: feedProductDetailsSchema,
});
export type FeedProduct = z.infer<typeof feedProductSchema>;

export const feedCategoriesSchema = z.object({
  categories: z.array(
    z.object({
      categoryId: z.string(),
      title: z.string(),
      parentId: z.string().nullable(),
      googleCategory: z.string(),
    }),
  ),
});
export type FeedCategories = z.infer<typeof feedCategoriesSchema>;
export const feedCategoriesInputSchema = z.object({
  categories: z
    .array(
      z.object({
        categoryId: z.string().min(1).max(100),
        googleCategory: z.string().trim().max(feedLimits.googleCategory),
      }),
    )
    .max(500),
});

// --- Meta's pixel and Conversions API ---------------------------------------

export const metaEventNames = [
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "Subscribe",
  "StartTrial",
  "Lead",
  "CompleteRegistration",
  "Schedule",
  "Search",
] as const;
export type MetaEventName = (typeof metaEventNames)[number];
export const metaEventStatuses = ["queued", "sent", "failed"] as const;
export type MetaEventStatus = (typeof metaEventStatuses)[number];

/**
 * The platforms server events go to: Meta, Pinterest (Conversions API),
 * TikTok (Events API), Google Analytics 4 (Measurement Protocol), and
 * Server-Side GTM (PRD 103 & PRD 162).
 */
export const adPlatforms = [
  "meta",
  "pinterest",
  "tiktok",
  "ga4",
  "sgtm",
] as const;
export type AdPlatform = (typeof adPlatforms)[number];
export const eventPlatforms = ["pinterest", "tiktok", "ga4", "sgtm"] as const;
export type EventPlatform = (typeof eventPlatforms)[number];
export const adPlatformLabels: Record<AdPlatform, string> = {
  meta: "Meta",
  pinterest: "Pinterest",
  tiktok: "TikTok",
  ga4: "Google Analytics 4",
  sgtm: "Server-Side GTM",
};

const eventCountsSchema = z.object({
  queued: z.number().int(),
  sent: z.number().int(),
  failed: z.number().int(),
});
const pausedSchema = z
  .object({ until: z.string(), reason: z.string() })
  .nullable();

/** What's connected, from the server's environment; never the token. */
export const metaStatusSchema = z.object({
  pixel: z.boolean(),
  events: z.boolean(),
  catalog: z.boolean(),
  graphVersion: z.string(),
  /** The environment variables still to set, by name. */
  missing: z.array(z.string()),
  testEventCode: z.string(),
  limitedDataUse: z.boolean(),
  /**
   * The cookie banner's mode. Meta needs a visitor's yes, which only
   * opt-in asks for: with the banner off or on notice, Meta stays off.
   */
  consentMode: z.enum(consentModes),
  /** Meta refused the token: sending waits (events kept) until then. */
  paused: pausedSchema,
});
export type MetaStatus = z.infer<typeof metaStatusSchema>;

/**
 * Pinterest's or TikTok's server events: whether its keys are set (by
 * name, never their values), its test setting, a pause after it refused
 * the token, and its counts. They go behind the same consent as Meta's.
 */
export const eventPlatformStatusSchema = z.object({
  platform: z.enum(eventPlatforms),
  connected: z.boolean(),
  /** The environment variables still to set, by name. */
  missing: z.array(z.string()),
  /**
   * TikTok's test event code; for Pinterest, "test" while its test mode is
   * on (events are checked, not counted). Empty sends real events.
   */
  testEventCode: z.string(),
  paused: pausedSchema,
  counts: eventCountsSchema,
});
export type EventPlatformStatus = z.infer<typeof eventPlatformStatusSchema>;

export const eventPlatformSettingsInputSchema = z.object({
  testEventCode: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9_+=/-]{0,200}$/,
      "Paste the test event code or preview header",
    ),
});
export type EventPlatformSettingsInput = z.infer<
  typeof eventPlatformSettingsInputSchema
>;

/** Google's Merchant API, for a Google feed's pushes: set up or not. */
export const merchantStatusSchema = z.object({
  connected: z.boolean(),
  /** The environment variables still to set, by name. */
  missing: z.array(z.string()),
});
export type MerchantStatus = z.infer<typeof merchantStatusSchema>;

export const metaSettingsInputSchema = z.object({
  /** From Events Manager → Test events; empty sends real events. */
  testEventCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{0,40}$/, "Paste the code from Events Manager"),
  limitedDataUse: z.boolean(),
});
export type MetaSettingsInput = z.infer<typeof metaSettingsInputSchema>;

export const metaEventRowSchema = z.object({
  id: z.string(),
  /** Where it goes. The name is Meta's whatever the platform calls it. */
  platform: z.enum(adPlatforms),
  eventName: z.enum(metaEventNames),
  eventId: z.string(),
  status: z.enum(metaEventStatuses),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  test: z.boolean(),
  contentIds: z.array(z.string()),
  value: z.number().nullable(),
  currency: z.string().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});
export type MetaEventRow = z.infer<typeof metaEventRowSchema>;

/** Public first-party tracking proxy configuration read by the browser tag loader (PRD 162C). */
export const trackingConfigSchema = z.object({
  gtm: z.boolean(),
  ga4: z.boolean(),
  ga4Id: z.string().nullable(),
  gtmScriptUrl: z.string().nullable(),
  gtagScriptUrl: z.string().nullable(),
  posthogProxy: z.boolean(),
});
export type TrackingConfig = z.infer<typeof trackingConfigSchema>;

/** Server-side status of the first-party tracking proxies shown in Admin → Store → Feeds → Events. */
export const trackingProxyStatusSchema = z.object({
  collectPath: z.string(),
  posthog: z.boolean(),
  posthogHost: z.string().nullable(),
  gtm: z.boolean(),
  ga4: z.boolean(),
  sgtmScriptProxy: z.boolean(),
});
export type TrackingProxyStatus = z.infer<typeof trackingProxyStatusSchema>;

export const metaEventsSchema = z.object({
  status: metaStatusSchema,
  /** Meta's events. */
  counts: eventCountsSchema,
  /** Pinterest, TikTok, GA4 and Server-Side GTM. */
  platforms: z.array(eventPlatformStatusSchema),
  /** The last 50, every platform's. */
  events: z.array(metaEventRowSchema),
  /** First-party proxy endpoints status (PRD 162C). */
  proxy: trackingProxyStatusSchema.optional(),
});
export type MetaEvents = z.infer<typeof metaEventsSchema>;

/**
 * The browser's pixel: its id (public by nature) and Limited Data Use, and
 * whether the browser should report what it sees for Pinterest's or
 * TikTok's server events even without Meta's pixel.
 */
export const metaPixelSchema = z.object({
  pixelId: z.string().nullable(),
  limitedDataUse: z.boolean(),
  serverEvents: z.boolean(),
});
export type MetaPixel = z.infer<typeof metaPixelSchema>;

const eventIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const pageUrlSchema = z.string().max(2000);

/**
 * What the browser tells the server it saw. The server works out the
 * contents, prices and ids itself and answers with what the pixel sends,
 * so both carry the same event id. Purchase is never asked for here: only
 * Stripe's webhook raises it.
 */
export const metaTrackSchema = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("PageView"),
    eventId: eventIdSchema,
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("ViewContent"),
    eventId: eventIdSchema,
    productId: z.string().min(1).max(100).optional(),
    variantId: z.string().min(1).max(100).optional(),
    contentName: z.string().max(200).optional(),
    contentCategory: z.string().max(100).optional(),
    value: z.number().nonnegative().optional(),
    currency: z.string().max(10).optional(),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("AddToCart"),
    eventId: eventIdSchema,
    variantId: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(99),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("InitiateCheckout"),
    orderId: z.string().min(1).max(100),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("Lead"),
    eventId: eventIdSchema,
    contentName: z.string().max(200).optional(),
    contentCategory: z.string().max(100).optional(),
    value: z.number().nonnegative().optional(),
    currency: z.string().max(10).optional(),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("CompleteRegistration"),
    eventId: eventIdSchema,
    contentName: z.string().max(200).optional(),
    status: z.string().max(60).optional(),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("Schedule"),
    eventId: eventIdSchema,
    contentName: z.string().max(200).optional(),
    pageUrl: pageUrlSchema,
  }),
  z.object({
    name: z.literal("Search"),
    eventId: eventIdSchema,
    searchString: z.string().max(200),
    pageUrl: pageUrlSchema,
  }),
]);
export type MetaTrack = z.infer<typeof metaTrackSchema>;

export const metaCustomDataSchema = z.object({
  content_ids: z.array(z.string()),
  content_type: z.enum(["product", "product_group"]).optional(),
  content_name: z.string().optional(),
  content_category: z.string().optional(),
  search_string: z.string().optional(),
  status: z.string().optional(),
  contents: z
    .array(
      z.object({
        id: z.string(),
        quantity: z.number().int(),
        item_price: z.number().optional(),
      }),
    )
    .optional(),
  value: z.number().optional(),
  currency: z.string().optional(),
  num_items: z.number().int().optional(),
  order_id: z.string().optional(),
});
export type MetaCustomData = z.infer<typeof metaCustomDataSchema>;

/** What the pixel sends, or null when there's nothing to send. */
export const metaPixelEventSchema = z
  .object({
    name: z.enum(metaEventNames),
    eventId: z.string(),
    data: metaCustomDataSchema,
  })
  .nullable();
export type MetaPixelEvent = z.infer<typeof metaPixelEventSchema>;
