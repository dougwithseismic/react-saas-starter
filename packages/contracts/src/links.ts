import { z } from "zod";
import { shortLinkPrefix } from "./affiliates.js";
import { type EventGoal, eventGoalSchema } from "./analytics.js";
import { contrastRatio } from "./email-design.js";
import { experimentStatusSchema, variantKeySchema } from "./experiments.js";
import { moneyTotalsSchema } from "./newsletter.js";
import { decodedPath, slugFromPath } from "./site.js";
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

/** Where an affiliate's link lives on the site (affiliates' `/r/`), part C2. */
export const affiliateLinkPrefix = shortLinkPrefix;

/**
 * The short link for a key: `https://<short domain>/<key>` once the site's
 * own short domain is live (part C), else `/go/<key>` on the site (or
 * `/r/<key>` for an affiliate's link, which the short domain sends there).
 */
export const shortLinkUrl = (
  origin: string,
  key: string,
  shortHost?: string | null,
  prefix: string = goPrefix,
) =>
  shortHost
    ? `https://${shortHost}/${encodeURIComponent(key)}`
    : `${origin}${prefix}${encodeURIComponent(key)}`;
/** What a link's QR code holds: the short link with the scan marker. */
export const qrContent = (
  origin: string,
  key: string,
  shortHost?: string | null,
  prefix: string = goPrefix,
) => `${shortLinkUrl(origin, key, shortHost, prefix)}?${qrMarker}`;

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

/* Sharing (part B) ---------------------------------------------------- */

/**
 * The things the Share button makes links for. A link made for one follows
 * it: when its address changes, the link goes to the new one.
 */
export const linkSubjectKinds = [
  "page",
  "post",
  "product",
  "course",
  "event",
] as const;
export type LinkSubjectKind = (typeof linkSubjectKinds)[number];
export const linkSubjectLabels: Record<LinkSubjectKind, string> = {
  page: "page",
  post: "post",
  product: "product",
  course: "course",
  event: "event",
};
export const linkSubjectSchema = z.object({
  kind: z.enum(linkSubjectKinds),
  id: z.string().min(1).max(200),
});
export type LinkSubject = z.infer<typeof linkSubjectSchema>;

/**
 * A thing's public address from its slug. A product with a page of its own
 * is that page, so the caller passes "page" for it.
 */
export function linkSubjectPath(kind: LinkSubjectKind, slug: string) {
  switch (kind) {
    case "page":
      return slug === "home" ? "/" : `/${slug}`;
    case "post":
      return `/newsletter/${slug}`;
    case "product":
      return `/products/${slug}`;
    case "course":
      return `/courses/${slug}`;
    case "event":
      return `/events/${slug}`;
  }
}

/** A thing a link follows, as the editor names it. */
export const linkFollowsSchema = z.object({
  kind: z.enum(linkSubjectKinds),
  id: z.string(),
  title: z.string(),
  /** Its address now; null once it's gone. */
  path: z.string().nullable(),
});
export type LinkFollows = z.infer<typeof linkFollowsSchema>;

/**
 * The tags a shared link starts with: the campaign named after the thing,
 * so Analytics reads "spring-menu" rather than a random key. Source and
 * medium stay empty, so a click and a scan still say which they were.
 */
export const shareUtm = (slug: string): LinkUtm => ({
  campaign: slug.slice(0, linkLimits.utm),
});

/**
 * A shared thing's key: its slug when that's a free, valid key (a long
 * one is cut at a dash), else none and a random one is made.
 */
export function shareKey(slug: string) {
  const last = slug.split("/").pop() ?? "";
  let key = last.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  if (key.length > 32) key = key.slice(0, 32).replace(/-[^-]*$/, "");
  key = key.replace(/^-+|-+$/g, "");
  return shortLinkKeySchema.safeParse(key).success ? key : "";
}

/** A link's share card: what social apps and chats show for it. */
export const linkPreviewLimits = { title: 100, description: 300 } as const;
const previewImage = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      value === "" ||
      /^\/(?![/\\])\S*$/.test(value) ||
      /^https:\/\/\S+$/.test(value),
    "Use an image from the library or an https:// address",
  );
/**
 * Empty fields are the destination's own: for a page of the site its
 * title, description and share card; elsewhere, whatever it says.
 */
export const linkPreviewSchema = z.object({
  title: z
    .string()
    .trim()
    .max(linkPreviewLimits.title, "Keep it under 100 characters")
    .default(""),
  description: z
    .string()
    .trim()
    .max(linkPreviewLimits.description, "Keep it under 300 characters")
    .default(""),
  image: previewImage.default(""),
});
export type LinkPreview = z.infer<typeof linkPreviewSchema>;
export const emptyLinkPreview: LinkPreview = linkPreviewSchema.parse({});
/** Whether a link has a card of its own (any field set). */
export const hasOwnPreview = (preview: LinkPreview) =>
  Boolean(preview.title || preview.description || preview.image);

/** Devices a link can send somewhere else. */
export const linkDevices = ["ios", "android", "desktop"] as const;
export type LinkDevice = (typeof linkDevices)[number];
export const linkDeviceLabels: Record<LinkDevice, string> = {
  ios: "iPhone and iPad",
  android: "Android",
  desktop: "Computers",
};
/** iPhone and iPad, Android, a computer, or none of those (another phone). */
export function linkDeviceOf(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios" as const;
  if (/android/i.test(ua)) return "android" as const;
  if (
    /mobi|tablet|kindle|silk|playbook|blackberry|opera mini|iemobile/i.test(ua)
  )
    return null;
  return "desktop" as const;
}
/** A destination per device; empty ones go where the link goes. */
export const linkTargetsSchema = z
  .object({
    ios: z.union([linkDestinationSchema, z.literal("")]).optional(),
    android: z.union([linkDestinationSchema, z.literal("")]).optional(),
    desktop: z.union([linkDestinationSchema, z.literal("")]).optional(),
  })
  .transform((targets) => {
    const kept: Partial<Record<LinkDevice, string>> = {};
    for (const device of linkDevices)
      if (targets[device]) kept[device] = targets[device];
    return kept;
  });
export type LinkTargets = Partial<Record<LinkDevice, string>>;

/*
 * Variants (PRD 149). A destination that's a page of the site with a test
 * on it can open one of the test's variants: the pin. People a pin sends
 * are kept out of the test's results and reported apart. /go/ hands the
 * site a signed token in `lt` naming the link (and the pin); the site
 * passes it to assign and takes it out of the address.
 */
export const linkTokenParam = "lt";
/** Which variant of its page's test a destination opens. */
export const linkPinSchema = z.object({
  experimentId: z.string().min(1).max(100),
  variantKey: variantKeySchema,
});
export type LinkPin = z.infer<typeof linkPinSchema>;
/** Each device destination's pin, by device. */
export const linkTargetPinsSchema = z.partialRecord(
  z.enum(linkDevices),
  linkPinSchema,
);
export type LinkTargetPins = Partial<Record<LinkDevice, LinkPin>>;
/** Why a pin no longer opens its variant: the test ended, or it's gone. */
export const linkPinProblems = ["ended", "gone"] as const;
export type LinkPinProblem = (typeof linkPinProblems)[number];
export const linkPinProblemText: Record<LinkPinProblem, string> = {
  ended: "The test ended, so this link opens the page as published",
  gone: "Its variant is gone, so this link opens the page as published",
};
/** A page's test a pin can name: any but a completed one. */
export const linkPageTestSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: experimentStatusSchema,
  /** The control first. */
  variants: z.array(z.object({ key: z.string(), name: z.string() })),
});
export type LinkPageTest = z.infer<typeof linkPageTestSchema>;
/** The page a destination opens, as tests name it: its slug, or null elsewhere. */
export function linkPageSlug(destination: string) {
  if (!isOnSite(destination)) return null;
  return slugFromPath(
    decodedPath(new URL(destination, "https://site.invalid").pathname),
  );
}
/** Whether two destinations open the same page (a pin stays with its page). */
export const samePage = (a: string, b: string) =>
  linkPageSlug(a) !== null && linkPageSlug(a) === linkPageSlug(b);

/**
 * Rotation: people split between destinations by weight. The link's own
 * destination is arm "a"; up to four more are "b" to "e". A fixed split
 * keeps the weights; a bandit sends more people to the best arm as it
 * learns, by the goal (PRD 32's registered events) or by revenue.
 */
export const rotationArmKeys = ["b", "c", "d", "e"] as const;
export type RotationArmKey = "a" | (typeof rotationArmKeys)[number];
export const rotationAllocations = ["split", "bandit"] as const;
export const rotationRewards = ["conversions", "revenue"] as const;
export type RotationReward = (typeof rotationRewards)[number];
const weight = z.number().int().min(0).max(100);
export const defaultRotationGoal: EventGoal = {
  match: "any",
  events: [{ name: "account.created" }],
};
export const linkRotationSchema = z
  .object({
    on: z.boolean().default(false),
    allocation: z.enum(rotationAllocations).default("split"),
    /** The link's own destination's weight. */
    weight: weight.default(50),
    arms: z
      .array(
        z.object({
          key: z.enum(rotationArmKeys),
          destination: linkDestinationSchema,
          weight,
          /** The variant of its page's test it opens (PRD 149). */
          pin: linkPinSchema.nullable().default(null),
        }),
      )
      .max(rotationArmKeys.length, "Use up to five destinations")
      .default([]),
    reward: z.enum(rotationRewards).default("conversions"),
    goal: eventGoalSchema.default(defaultRotationGoal),
    /** Send everyone to the winner once one is clearly best. */
    autoPick: z.boolean().default(false),
  })
  .superRefine((rotation, context) => {
    const keys = new Set(rotation.arms.map((arm) => arm.key));
    if (keys.size !== rotation.arms.length)
      context.addIssue({
        code: "custom",
        path: ["arms"],
        message: "Each destination needs its own letter",
      });
    if (!rotation.on) return;
    if (rotation.arms.length === 0)
      context.addIssue({
        code: "custom",
        path: ["arms"],
        message: "Add a second destination to split people between",
      });
    else if (
      rotation.weight +
        rotation.arms.reduce((sum, arm) => sum + arm.weight, 0) <=
      0
    )
      context.addIssue({
        code: "custom",
        path: ["weight"],
        message: "Give at least one destination some of the traffic",
      });
  });
export type LinkRotation = z.infer<typeof linkRotationSchema>;
export const defaultLinkRotation: LinkRotation = linkRotationSchema.parse({});

/** A rotation as code passes it around: arms made before pins have none. */
export type RotationInput = Omit<LinkRotation, "arms"> & {
  arms: Array<
    Omit<LinkRotation["arms"][number], "pin"> & { pin?: LinkPin | null }
  >;
};

/** A rotating link's arms with their weights, its own destination first. */
export const rotationArms = (
  rotation: Pick<RotationInput, "weight" | "arms">,
  destination: string,
  pin: LinkPin | null = null,
) => [
  { key: "a" as RotationArmKey, destination, weight: rotation.weight, pin },
  ...rotation.arms.map((arm) => ({
    key: arm.key as RotationArmKey,
    destination: arm.destination,
    weight: arm.weight,
    pin: arm.pin ?? null,
  })),
];

/** How each destination of a rotating link is doing. */
export const rotationResultsSchema = z.object({
  on: z.boolean(),
  allocation: z.enum(rotationAllocations),
  reward: z.enum(rotationRewards),
  /** When this run of the rotation started; null when it's never run. */
  startedAt: z.string().nullable(),
  /** The currency revenue is compared in: the one most of it came in. */
  currency: z.string().nullable(),
  arms: z.array(
    z.object({
      key: z.string(),
      destination: z.string(),
      weight: z.number(),
      /** People who went there in this run. */
      visitors: z.number().int(),
      /** Of them, those who reached the goal afterwards. */
      conversions: z.number().int(),
      rate: z.number(),
      /** Sales (orders and subscriptions) it led to, last click winning. */
      payers: z.number().int(),
      /** In minor units of `currency`, net of tax and refunds. */
      revenue: z.number().int(),
      revenuePerVisitor: z.number(),
      /** The chance it's the best, by the reward. */
      best: z.number(),
      /** The share of new visitors it gets now. */
      share: z.number(),
    }),
  ),
  /** An arm clearly best with enough people through every arm. */
  winner: z.string().nullable(),
  /** People each arm needs before a winner is named. */
  minVisitors: z.number().int(),
});
export type RotationResults = z.infer<typeof rotationResultsSchema>;
export const pickWinnerSchema = z.object({ arm: z.string().regex(/^[a-e]$/) });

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
  preview: linkPreviewSchema.default(emptyLinkPreview),
  targets: linkTargetsSchema.default({}),
  rotation: linkRotationSchema.default(defaultLinkRotation),
  /** The variant of its page's test the destination opens (PRD 149). */
  pin: linkPinSchema.nullable().default(null),
  /** Each device destination's variant. */
  targetPins: linkTargetPinsSchema.default({}),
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
    preview: linkPreviewSchema,
    targets: linkTargetsSchema,
    rotation: linkRotationSchema,
    pin: linkPinSchema.nullable(),
    targetPins: linkTargetPinsSchema,
    archived: z.boolean(),
  })
  .partial();
export type UpdateShortLink = z.input<typeof updateShortLinkSchema>;

/**
 * Affiliates' links in Admin → Links (part C2): each affiliate's main link
 * (`/r/<code>`, kind `affiliate`) and the named links they or an admin
 * made (`/r/<key>`, kind `affiliate_link`) are kept as short links of these
 * subject kinds, so their clicks, scans and revenue count like any other
 * link's. They change only in Admin → Affiliates: here they're read-only.
 */
export const affiliateLinkKinds = ["affiliate", "affiliate_link"] as const;
export type AffiliateLinkKind = (typeof affiliateLinkKinds)[number];
export const isAffiliateLinkKind = (
  value: string | null | undefined,
): value is AffiliateLinkKind =>
  (affiliateLinkKinds as readonly string[]).includes(value ?? "");

/** Whose an affiliate's link is, and whether it's their main link. */
export const linkAffiliateSchema = z.object({
  /** The affiliate's id, for Admin → Affiliates. */
  id: z.string(),
  name: z.string(),
  /** Their main link (`/r/<code>`, to their group's landing page). */
  main: z.boolean(),
});
export type LinkAffiliate = z.infer<typeof linkAffiliateSchema>;

/** Admin → Links' kind filter: the site's own links, or affiliates'. */
export const shortLinkKinds = ["links", "affiliates"] as const;
export type ShortLinkKind = (typeof shortLinkKinds)[number];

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
  /** Its share card; empty fields are the destination's own. */
  preview: linkPreviewSchema,
  targets: z.partialRecord(z.enum(linkDevices), z.string()),
  rotation: linkRotationSchema,
  /** The variant of its page's test the destination opens (PRD 149). */
  pin: linkPinSchema.nullable(),
  targetPins: linkTargetPinsSchema,
  /** A pin anywhere on the link whose test ended or whose variant is gone. */
  pinProblem: z.enum(linkPinProblems).nullable(),
  /** The page, post, product, course or event it follows, if it was shared from one. */
  follows: linkFollowsSchema.nullable(),
  /** Its address in the tool it was imported from ("bit.ly/AbC12"), part C. */
  importedFrom: z.string().nullable().optional(),
  /** An affiliate's link (part C2), read-only here; null for the site's own. */
  affiliate: linkAffiliateSchema.nullable().optional(),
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
  /** Live and archived links of the kind asked for, for the filter's counts. */
  counts: z.object({
    live: z.number().int(),
    archived: z.number().int(),
    /** Affiliates' links, live or archived as asked (part C2), for the kind filter. */
    affiliates: z.number().int().optional(),
  }),
  /** The live short domain new links go on (part C); null for /go/ on the site. */
  shortDomain: z.string().nullable().optional(),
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
  // Its page moved and the link followed (part B).
  "follow",
  // A rotation's winner took all the traffic (part B).
  "winner",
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
  /** The variant it opens once applied (PRD 149). */
  pin: linkPinSchema.nullable(),
  createdAt: z.string(),
  by: actorSchema,
});
export type LinkSwap = z.infer<typeof linkSwapSchema>;
export const createSwapSchema = z.object({
  at: z.iso.datetime({ offset: true }),
  destination: linkDestinationSchema,
  pin: linkPinSchema.nullable().default(null),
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

/**
 * A link's visitors to tests on its pages (PRD 149), by variant: everyone
 * the link brought into each test, how many converted, and how many of
 * them it pinned.
 */
export const linkVariantResultsSchema = z.object({
  tests: z.array(
    z.object({
      experimentId: z.string(),
      name: z.string(),
      status: experimentStatusSchema,
      pageSlug: z.string(),
      /** The variant the link opens now, if it pins one of this test's. */
      pinned: z.string().nullable(),
      variants: z.array(
        z.object({
          key: z.string(),
          name: z.string(),
          visitors: z.number().int(),
          conversions: z.number().int(),
          /** Of the visitors, those the link pinned (not in the test). */
          pinnedVisitors: z.number().int(),
        }),
      ),
    }),
  ),
});
export type LinkVariantResults = z.infer<typeof linkVariantResultsSchema>;

/** Analytics → Links: the top links in a window. */
export const linksReportSchema = z.object({
  days: z.number().int(),
  byClicks: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      title: z.string(),
      /** An affiliate's link (part C2). */
      affiliate: linkAffiliateSchema.nullable().optional(),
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
      affiliate: linkAffiliateSchema.nullable().optional(),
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
      /** What its share card says, the default for a link's own. */
      description: z.string().default(""),
      kind: z.enum(linkDestinationKinds),
      /** Its tests that aren't completed, for the Variant field (PRD 149). */
      tests: z.array(linkPageTestSchema).default([]),
    }),
  ),
});
export type LinkDestinationList = z.infer<typeof linkDestinationListSchema>;

/** What the Share button finds or makes for a thing: its link, if it has one. */
export const shareLinkSchema = z.object({
  subject: linkFollowsSchema,
  link: shortLinkSchema.nullable(),
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

/* Links for each variant (PRD 149 part B) ----------------------------- */

/**
 * A variant link's key: the page's share key and the variant's letter
 * ("menu-b"), or none when that isn't a valid key, and a random one is made.
 */
export function variantLinkKey(slug: string, variantKey: string) {
  let base = shareKey(slug);
  if (base.length > 30) base = base.slice(0, 30).replace(/-[^-]*$/, "");
  const key = `${base.replace(/-+$/, "")}-${variantKey}`;
  return base && shortLinkKeySchema.safeParse(key).success ? key : "";
}

/** A variant link's tags: the page's campaign, and the variant as content. */
export const variantLinkUtm = (slug: string, variantKey: string): LinkUtm => ({
  ...shareUtm(slug),
  content: `variant-${variantKey}`,
});

/**
 * One pinned link and QR code per variant of a page's test: print one per
 * flyer and see which works. A variant's link is the oldest live one to
 * the test's page that pins it, however it was made.
 */
export const variantLinksSchema = z.object({
  experimentId: z.string(),
  /** The test's page, where each link goes. */
  destination: z.string(),
  /** Why links can't be made for this test now, or null when they can. */
  problem: z.string().nullable(),
  variants: z.array(
    z.object({
      variantId: z.string(),
      key: z.string(),
      name: z.string(),
      link: shortLinkSchema.nullable(),
      /** People the link sent to this variant, and how many reached the goal. */
      visitors: z.number().int(),
      conversions: z.number().int(),
    }),
  ),
});
export type VariantLinks = z.infer<typeof variantLinksSchema>;
export const variantLinksRequestSchema = z.object({
  experimentId: z.string().min(1).max(100),
});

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
