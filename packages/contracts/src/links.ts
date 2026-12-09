import { z } from "zod";
import { contrastRatio } from "./email-design.js";
import { moneyTotalsSchema } from "./newsletter.js";
import { hexColorPattern } from "./site-styles.js";

/*
 * Short links and QR codes (PRD 148, part A): `/go/<key>` on the site's own
 * domain, sent on to a page of the site or any https:// address that can be
 * changed at any time, with a QR code in the site's brand, every click and
 * scan counted (bots left out) and the sign-ups, orders and revenue they led
 * to.
 */

/** Where short links live on the site. */
export const goPrefix = "/go/";
/** The marker a QR code's address carries, so scans and clicks count apart. */
export const qrMarker = "qr";

export const linkLimits = {
  /** A random key's length. */
  keyLength: 6,
  title: 120,
  tags: 10,
  tag: 32,
  utm: 100,
  destination: 2000,
  /** Conversions within this many days of a click count for its link. */
  attributionDays: 30,
  /** Scheduled swaps a link may have waiting. */
  swaps: 20,
  /** Clicks one address can record a minute; more are sent on, not counted. */
  recordsPerMinute: 60,
  /** Rows in each of a stats page's tables. */
  top: 10,
} as const;

/** Letters and digits nobody mistakes for one another: no 0/o, 1/l/i. */
export const keyAlphabet = "abcdefghjkmnpqrstuvwxyz23456789";

/** A random key: six letters and digits with no look-alikes. */
export function randomLinkKey(random: () => number = Math.random) {
  let key = "";
  for (let index = 0; index < linkLimits.keyLength; index++)
    key += keyAlphabet[Math.floor(random() * keyAlphabet.length)];
  return key;
}

/** A key an admin types: 3 to 32 lowercase letters, digits or -. */
export const shortLinkKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/,
    "Use 3 to 32 lowercase letters, digits or -, starting and ending with a letter or digit",
  );

/** The short link for a key on a site. */
export const shortLinkUrl = (origin: string, key: string) =>
  `${origin}${goPrefix}${encodeURIComponent(key)}`;
/** What a link's QR code holds: the short link with the scan marker. */
export const qrContent = (origin: string, key: string) =>
  `${shortLinkUrl(origin, key)}?${qrMarker}`;

/* Destinations -------------------------------------------------------- */

/** Paths a link can't go to: another short link, an affiliate link, the API. */
const loopingPath = /^\/(go|r|api)(\/|\?|#|$)/i;

/** Whether a destination is a path on this site (else an https:// address). */
export const isOnSite = (destination: string) => destination.startsWith("/");

/**
 * Where a link goes: a path on this site ("/pricing", with a query or a
 * #fragment if needed) or any https:// address.
 */
export const linkDestinationSchema = z
  .string()
  .trim()
  .min(1, "Pick a page or paste an address")
  .max(linkLimits.destination, "Keep it under 2,000 characters")
  .refine((value) => {
    if (isOnSite(value))
      return /^\/(?![/\\])[^\s\\]*$/.test(value) && !loopingPath.test(value);
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !!url.hostname && !/\s/.test(value);
    } catch {
      return false;
    }
  }, "Use a page on this site (starting with /) or an https:// address, not another short link");

/** The UTM builder's tags, in the order it shows them. */
export const linkUtmKeys = [
  "source",
  "medium",
  "campaign",
  "term",
  "content",
] as const;
export type LinkUtmKey = (typeof linkUtmKeys)[number];
export const linkUtmLabels: Record<LinkUtmKey, string> = {
  source: "Source",
  medium: "Medium",
  campaign: "Campaign",
  term: "Term",
  content: "Content",
};
const utmValue = z
  .string()
  .trim()
  .max(linkLimits.utm, "Keep each tag under 100 characters")
  .refine((value) => !value.includes("@"), "Leave email addresses out of tags");
/** A link's UTM tags; empty ones are left out. */
export const linkUtmSchema = z
  .object({
    source: utmValue.optional(),
    medium: utmValue.optional(),
    campaign: utmValue.optional(),
    term: utmValue.optional(),
    content: utmValue.optional(),
  })
  .transform((utm) => {
    const kept: Partial<Record<LinkUtmKey, string>> = {};
    for (const key of linkUtmKeys) if (utm[key]) kept[key] = utm[key];
    return kept;
  });
export type LinkUtm = Partial<Record<LinkUtmKey, string>>;

/**
 * An address with UTM tags added: the site's origin before a path, tags
 * after any query the destination has, the #fragment kept last. Tags the
 * destination already carries are replaced.
 */
export function withUtm(destination: string, utm: LinkUtm, origin: string) {
  const url = new URL(destination, origin);
  for (const key of linkUtmKeys) {
    const value = utm[key];
    if (value) url.searchParams.set(`utm_${key}`, value);
  }
  return url.toString();
}

/**
 * The tags a visit carries. A page of the site gets the admin's tags and,
 * for the ones left empty, `utm_source` "qr" or "link", `utm_medium` "qr" or
 * "short-link" and `utm_campaign` the key, so Analytics shows the link as
 * where the visit came from. An address elsewhere gets only the admin's.
 */
export function linkVisitTags(
  link: { key: string; utm: LinkUtm },
  destination: string,
  kind: "click" | "scan",
): LinkUtm {
  if (!isOnSite(destination)) return link.utm;
  return {
    source: kind === "scan" ? "qr" : "link",
    medium: kind === "scan" ? "qr" : "short-link",
    campaign: link.key,
    ...link.utm,
  };
}

/** Where a click lands, tags and all, as the editor shows it. */
export const linkFinalUrl = (
  link: { key: string; utm: LinkUtm; destination: string },
  origin: string,
) =>
  withUtm(
    link.destination,
    linkVisitTags(link, link.destination, "click"),
    origin,
  );

/** A tag on a link: up to 32 letters, digits, spaces or -. */
export const linkTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(linkLimits.tag, "Keep tags under 32 characters")
  .regex(/^[\p{L}\p{N} _-]+$/u, "Use letters, digits, spaces or - in tags");
const linkTagsSchema = z
  .array(linkTagSchema)
  .max(linkLimits.tags, "Use up to 10 tags")
  .transform((tags) => {
    const seen = new Set<string>();
    return tags.filter((tag) => {
      const folded = tag.toLowerCase();
      if (seen.has(folded)) return false;
      seen.add(folded);
      return true;
    });
  });

/* QR codes ------------------------------------------------------------ */

export const qrDotStyles = ["square", "rounded", "dots"] as const;
export type QrDotStyle = (typeof qrDotStyles)[number];
export const qrDotLabels: Record<QrDotStyle, string> = {
  square: "Square",
  rounded: "Rounded",
  dots: "Dots",
};
export const qrEyeStyles = ["square", "rounded", "circle"] as const;
export type QrEyeStyle = (typeof qrEyeStyles)[number];
export const qrEyeLabels: Record<QrEyeStyle, string> = {
  square: "Square",
  rounded: "Rounded",
  circle: "Circle",
};
/** What sits in the middle: nothing, the site's mark (its app icon or favicon), or a picked image. */
export const qrLogoModes = ["none", "mark", "custom"] as const;
export type QrLogoMode = (typeof qrLogoModes)[number];
export const qrLogoLabels: Record<QrLogoMode, string> = {
  none: "None",
  mark: "Site's mark",
  custom: "An image",
};

const hexColor = z
  .string()
  .trim()
  .regex(hexColorPattern, "Use a hex colour such as #141b33");

/** How a link's QR code looks. An empty colour is the site's ink. */
export const qrDesignSchema = z.object({
  color: z.union([hexColor, z.literal("")]).default(""),
  background: hexColor.default("#ffffff"),
  dots: z.enum(qrDotStyles).default("square"),
  eyes: z.enum(qrEyeStyles).default("square"),
  logo: z.enum(qrLogoModes).default("mark"),
  /** A media library image, for `logo: "custom"`. */
  logoSrc: z.string().trim().max(500).default(""),
  /** A call to action in a frame under the code ("Scan to book"); empty for none. */
  frame: z.string().trim().max(32, "Keep it under 32 characters").default(""),
});
export type QrDesign = z.infer<typeof qrDesignSchema>;
export const defaultQrDesign: QrDesign = qrDesignSchema.parse({});

/** The weakest contrast between the code and its background phones read well. */
export const qrMinContrast = 4;

function luminanceOf(hex: string) {
  // contrastRatio against white and black places a colour on the scale.
  return contrastRatio(hex, "#000000");
}

/**
 * Why a design won't scan, in words for the designer; empty when it will.
 * `ink` is the site's ink, used when the design's colour is empty.
 */
export function qrDesignProblems(design: QrDesign, ink: string) {
  const problems: string[] = [];
  const color = design.color || ink;
  if (luminanceOf(color) > luminanceOf(design.background))
    problems.push(
      "Light codes on dark backgrounds don't scan on every phone. Use a dark colour on a light background.",
    );
  else if (contrastRatio(color, design.background) < qrMinContrast)
    problems.push(
      `The code and its background are too alike for phones to read (${contrastRatio(color, design.background)}:1; ${qrMinContrast}:1 at least). Pick a darker colour or a lighter background.`,
    );
  if (design.logo === "custom" && !design.logoSrc)
    problems.push("Pick an image for the middle, or choose another option.");
  return problems;
}

/** PNG sizes, in pixels. */
export const qrPngSizes = [512, 1024, 2048] as const;
export type QrPngSize = (typeof qrPngSizes)[number];
/** The print sheet's paper sizes, with the code's printed width. */
export const qrSheetSizes = {
  a6: { label: "A6", width: 105, height: 148, code: 70 },
  a5: { label: "A5", width: 148, height: 210, code: 100 },
  a4: { label: "A4", width: 210, height: 297, code: 140 },
} as const;
export type QrSheetSize = keyof typeof qrSheetSizes;
export const qrSheetSizeIds = Object.keys(qrSheetSizes) as [
  QrSheetSize,
  ...QrSheetSize[],
];

/* Links --------------------------------------------------------------- */

export const linkHealthStates = ["unchecked", "ok", "broken"] as const;
export type LinkHealthState = (typeof linkHealthStates)[number];
export const linkHealthSchema = z.object({
  state: z.enum(linkHealthStates),
  /** The destination's HTTP status when it was last checked, if it answered. */
  status: z.number().int().nullable(),
  /** Why it's flagged, in words: "Answers 404", "Not published". */
  reason: z.string().nullable(),
  checkedAt: z.string().nullable(),
});
export type LinkHealth = z.infer<typeof linkHealthSchema>;

/** A link's own fields, as a form sends them. */
const linkFieldsSchema = z.object({
  title: z.string().trim().max(linkLimits.title).default(""),
  destination: linkDestinationSchema,
  utm: linkUtmSchema.default({}),
  tags: linkTagsSchema.default([]),
  /** After this time the link goes to its fallback. */
  expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
  /** After this many clicks and scans the link goes to its fallback. */
  maxClicks: z
    .number()
    .int()
    .min(1)
    .max(1_000_000_000)
    .nullable()
    .default(null),
  /** Where an expired link goes; null for the home page. */
  fallback: linkDestinationSchema.nullable().default(null),
  qr: qrDesignSchema.default(defaultQrDesign),
});

/** A new link. Without a key, a random one is made. */
export const createShortLinkSchema = linkFieldsSchema.extend({
  key: z.union([shortLinkKeySchema, z.literal("")]).default(""),
});
export type CreateShortLink = z.input<typeof createShortLinkSchema>;

/** A change to a link: any of its fields, the key while nothing has used it, or archived. */
export const updateShortLinkSchema = z
  .object({
    key: shortLinkKeySchema,
    title: linkFieldsSchema.shape.title.unwrap(),
    destination: linkDestinationSchema,
    utm: linkUtmSchema,
    tags: linkTagsSchema,
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
    maxClicks: z.number().int().min(1).max(1_000_000_000).nullable(),
    fallback: linkDestinationSchema.nullable(),
    qr: qrDesignSchema,
    archived: z.boolean(),
  })
  .partial();
export type UpdateShortLink = z.input<typeof updateShortLinkSchema>;

/** A link's numbers over the last 30 days, for the list. */
export const linkRecentSchema = z.object({
  clicks: z.number().int(),
  scans: z.number().int(),
  revenue: moneyTotalsSchema,
});

export const shortLinkSchema = z.object({
  id: z.string(),
  key: z.string(),
  /** The full short link, ready to share. */
  url: z.string(),
  /** What its QR code holds. */
  qrUrl: z.string(),
  title: z.string(),
  destination: z.string(),
  utm: z.partialRecord(z.enum(linkUtmKeys), z.string()),
  /** The destination with its tags, as visitors land on it. */
  finalUrl: z.string(),
  tags: z.array(z.string()),
  expiresAt: z.string().nullable(),
  maxClicks: z.number().int().nullable(),
  fallback: z.string().nullable(),
  /** It goes to its fallback now. */
  expired: z.boolean(),
  archived: z.boolean(),
  qr: qrDesignSchema,
  health: linkHealthSchema,
  /** Clicks and scans ever; the key is fixed once there's one. */
  total: z.number().int(),
  /** Scheduled swaps waiting. */
  swaps: z.number().int(),
  recent: linkRecentSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ShortLink = z.infer<typeof shortLinkSchema>;

export const shortLinkListSchema = z.object({
  links: z.array(shortLinkSchema),
  /** Every tag in use, for the filter. */
  tags: z.array(z.string()),
  /** Live and archived links, for the filter's counts. */
  counts: z.object({ live: z.number().int(), archived: z.number().int() }),
});
export type ShortLinkList = z.infer<typeof shortLinkListSchema>;

const actorSchema = z
  .object({ name: z.string(), email: z.string() })
  .nullable();

export const linkChangeSources = [
  "created",
  "edit",
  "restore",
  "schedule",
] as const;
/** One change of where a link goes. */
export const linkChangeSchema = z.object({
  id: z.string(),
  from: z.string().nullable(),
  to: z.string(),
  source: z.enum(linkChangeSources),
  at: z.string(),
  by: actorSchema,
});
export type LinkChange = z.infer<typeof linkChangeSchema>;

/** A swap waiting for its time. */
export const linkSwapSchema = z.object({
  id: z.string(),
  at: z.string(),
  to: z.string(),
  createdAt: z.string(),
  by: actorSchema,
});
export type LinkSwap = z.infer<typeof linkSwapSchema>;
export const createSwapSchema = z.object({
  at: z.iso.datetime({ offset: true }),
  destination: linkDestinationSchema,
});

export const linkDetailSchema = z.object({
  link: shortLinkSchema,
  history: z.array(linkChangeSchema),
  swaps: z.array(linkSwapSchema),
});
export type LinkDetail = z.infer<typeof linkDetailSchema>;

/* Stats --------------------------------------------------------------- */

export const linkStatRanges = ["7d", "30d", "12m", "all"] as const;
export type LinkStatRange = (typeof linkStatRanges)[number];
export const linkStatRangeLabels: Record<LinkStatRange, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "12m": "12 months",
  all: "All time",
};

const countedSchema = z.array(
  z.object({ name: z.string(), count: z.number().int() }),
);
/** What a link (or every link) led to: last click within 30 days. */
export const linkConversionsSchema = z.object({
  signups: z.number().int(),
  subscriptions: z.number().int(),
  orders: z.number().int(),
  /** Paid, less tax and refunds. */
  revenue: moneyTotalsSchema,
});
export type LinkConversions = z.infer<typeof linkConversionsSchema>;

export const linkStatsSchema = z.object({
  range: z.enum(linkStatRanges),
  /** By day for 7 and 30 days, by month for longer. */
  bucket: z.enum(["day", "month"]),
  series: z.array(
    z.object({
      at: z.string(),
      clicks: z.number().int(),
      scans: z.number().int(),
    }),
  ),
  totals: z.object({
    clicks: z.number().int(),
    scans: z.number().int(),
    /** People through the link for the first time in the range. */
    unique: z.number().int(),
  }),
  referrers: countedSchema,
  countries: countedSchema,
  devices: countedSchema,
  systems: countedSchema,
  browsers: countedSchema,
  conversions: linkConversionsSchema,
});
export type LinkStats = z.infer<typeof linkStatsSchema>;

/** Analytics → Links: the top links in a window. */
export const linksReportSchema = z.object({
  days: z.number().int(),
  byClicks: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      title: z.string(),
      clicks: z.number().int(),
      scans: z.number().int(),
      unique: z.number().int(),
    }),
  ),
  byRevenue: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      title: z.string(),
      ...linkConversionsSchema.shape,
    }),
  ),
  totals: z.object({
    clicks: z.number().int(),
    scans: z.number().int(),
    ...linkConversionsSchema.shape,
  }),
});
export type LinksReport = z.infer<typeof linksReportSchema>;

/** Pages, posts, products, courses and events a link can point at. */
export const linkDestinationKinds = [
  "page",
  "post",
  "product",
  "course",
  "event",
  "other",
] as const;
export type LinkDestinationKind = (typeof linkDestinationKinds)[number];
export const linkDestinationKindLabels: Record<LinkDestinationKind, string> = {
  page: "Pages",
  post: "Posts",
  product: "Products",
  course: "Courses",
  event: "Events",
  other: "More on the site",
};
export const linkDestinationListSchema = z.object({
  destinations: z.array(
    z.object({
      path: z.string(),
      title: z.string(),
      kind: z.enum(linkDestinationKinds),
    }),
  ),
});
export type LinkDestinationList = z.infer<typeof linkDestinationListSchema>;

/** The QR designer's live preview: the code, and why it won't scan if it won't. */
export const qrPreviewSchema = z.object({
  svg: z.string(),
  problems: z.array(z.string()),
});
export type QrPreview = z.infer<typeof qrPreviewSchema>;

/* Visitors ------------------------------------------------------------ */

/** A browser's operating system, from its user agent. */
export function systemOf(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os x|macintosh/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Other";
}

/** A browser's name, from its user agent: the specific ones before Chrome and Safari. */
export function browserOf(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  if (/edg(e|a|ios)?\//i.test(ua)) return "Edge";
  if (/opr\/|opera/i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/chrome|crios|chromium/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return "Other";
}
