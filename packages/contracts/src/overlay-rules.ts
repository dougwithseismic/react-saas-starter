import { z } from "zod";
import { planIds } from "./billing.js";
import { isCountryCode } from "./countries.js";

/*
 * Who sees an overlay (PRD 88, part B): a rule built from conditions, each
 * a sentence that can be turned round ("is not"), joined by all or any, in
 * groups one level deep. Kept free of overlays.ts, which reads these
 * schemas for its settings; `overlayVerdict` (overlay-verdict.ts) decides.
 *
 * Also the site-wide rules every overlay follows (quiet time, priority, the
 * site's time zone) and the facts about a visitor the server knows
 * (`GET /api/site/visitor`).
 */

export const overlayRuleLimits = {
  /** Conditions in a rule, and in one group. */
  conditions: 30,
  groupConditions: 20,
  /** Values one condition lists (pages, countries, plans). */
  values: 50,
  text: 120,
  visits: 1000,
  pages: 100,
  /** Seconds on the site, at most a day. */
  seconds: 86_400,
  /** Seconds of no activity, and pages in a visit, for the triggers. */
  idle: { min: 3, max: 600 },
  visitPages: { min: 2, max: 50 },
  siteTime: { min: 5, max: 3600 },
  closes: { min: 1, max: 20 },
  closeWait: { min: 1, max: 365 },
  quietMinutes: { min: 1, max: 1440 },
  /** Days for "Sent a form" in the last N days, or more than N days ago. */
  formDays: 365,
  /** Items for "Items in the cart" (PRD 95, part C). */
  cartItems: 99,
} as const;

/** Where a visit came from (PRD 49's buckets, with email split out). */
export const overlaySources = [
  "search",
  "social",
  "email",
  "direct",
  "referral",
] as const;
export type OverlaySource = (typeof overlaySources)[number];
export const overlaySourceLabels: Record<OverlaySource, string> = {
  search: "search",
  social: "social",
  email: "email",
  direct: "direct",
  referral: "another site",
};

export const overlayDevices = ["desktop", "tablet", "phone"] as const;
export type OverlayDevice = (typeof overlayDevices)[number];

export const overlayWeekdays = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type OverlayWeekday = (typeof overlayWeekdays)[number];
export const overlayWeekdayLabels: Record<OverlayWeekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export const overlayUtmKeys = ["source", "medium", "campaign"] as const;
export type OverlayUtmKey = (typeof overlayUtmKeys)[number];

/** What a visitor can have done with another overlay. */
export const overlayDeeds = ["seen", "closed", "acted"] as const;
export type OverlayDeed = (typeof overlayDeeds)[number];

/**
 * When "Sent a form" counts (PRD 95, part B): ever, in the last `days`, or
 * only when the last time was more than `days` ago.
 */
export const overlayFormWhens = ["ever", "within", "before"] as const;
export type OverlayFormWhen = (typeof overlayFormWhens)[number];

/** When a "Sent a form" condition counts, and over how many days. */
export function overlayFormWindow(condition: {
  when?: OverlayFormWhen;
  days?: number;
}) {
  return { when: condition.when ?? "ever", days: condition.days ?? 90 };
}

/** An element's id, which a layer's Anchor id sets: "pricing", "faq-2". */
export const overlayAnchorRule = /^[A-Za-z][A-Za-z0-9_-]{0,59}$/;
export const overlayAnchorSchema = z
  .string()
  .trim()
  .regex(
    overlayAnchorRule,
    "Use the layer's anchor id: letters, digits, - and _, starting with a letter",
  );

const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
/** A page ("/pricing", "/" for home) or a folder and everything in it ("/blog/*"). */
export const overlayTargetRule = new RegExp(
  `^(?:/|(?:/${segment})+(?:/\\*)?)$`,
);
const text = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Type ${what}`)
    .max(
      overlayRuleLimits.text,
      `Keep ${what} under ${overlayRuleLimits.text} characters`,
    );
const count = (min: number, max: number, what: string) =>
  z
    .number()
    .int(`Use a whole number of ${what}`)
    .min(min, `Choose ${min} to ${max} ${what}`)
    .max(max, `Choose ${min} to ${max} ${what}`);
const some = <T extends z.ZodType>(item: T, what: string) =>
  z
    .array(item)
    .min(1, `Choose at least one ${what}`)
    .max(overlayRuleLimits.values, `Choose up to ${overlayRuleLimits.values}`);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
  .nullable()
  .default(null);

const base = {
  /** Set by the editor, for its list; optional for agents and the API. */
  id: z.string().max(40).optional(),
  /** Turned round: "is not". */
  not: z.boolean().default(false),
};

/** How a page condition reads its addresses. */
export const overlayPageOps = ["is", "folder", "starts", "contains"] as const;
export type OverlayPageOp = (typeof overlayPageOps)[number];
export const overlayPageOpLabels: Record<OverlayPageOp, string> = {
  is: "is",
  folder: "is in the folder",
  starts: "starts with",
  contains: "contains",
};
const folderRule = new RegExp(`^(?:/${segment})+$`);

const pageCondition = z
  .object({
    ...base,
    type: z.literal("page"),
    op: z.enum(overlayPageOps).default("is"),
    values: some(z.string().trim().max(220), "page"),
  })
  .superRefine((condition, ctx) => {
    const bad = condition.values.find((value) =>
      condition.op === "is"
        ? !overlayTargetRule.test(value)
        : condition.op === "folder"
          ? !folderRule.test(value)
          : condition.op === "starts"
            ? !value.startsWith("/")
            : !value,
    );
    if (bad !== undefined)
      ctx.addIssue({
        code: "custom",
        path: ["values"],
        message:
          condition.op === "is"
            ? "Pages start with /, like /pricing, and folders end in /*"
            : condition.op === "folder"
              ? "A folder starts with /, like /blog"
              : condition.op === "starts"
                ? "An address starts with /, like /blog"
                : "Type part of the address",
      });
  });

const datesCondition = z
  .object({ ...base, type: z.literal("dates"), from: day, to: day })
  .superRefine((condition, ctx) => {
    if (!condition.from && !condition.to)
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "Choose a start or an end date",
      });
    else if (condition.from && condition.to && condition.from > condition.to)
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "The end comes before the start",
      });
  });

const hoursCondition = z
  .object({
    ...base,
    type: z.literal("hours"),
    from: count(0, 23, "o'clock"),
    to: count(1, 24, "o'clock"),
  })
  .superRefine((condition, ctx) => {
    if (condition.from === condition.to % 24)
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "Choose an end that isn't the start",
      });
  });

export const overlayConditionSchema = z.discriminatedUnion("type", [
  // The page: "is" takes pages and folders ("/blog/*"); "starts" and
  // "contains" take parts of the address.
  pageCondition,
  z.object({
    ...base,
    type: z.literal("language"),
    // A site language's code ("fr", "en-gb"). Not the languages list:
    // languages.ts reads pages.ts, which reads these schemas.
    values: some(
      z.string().regex(/^[a-z]{2}(?:-[a-z]{2})?$/, "Choose a language"),
      "language",
    ),
  }),
  z.object({
    ...base,
    type: z.literal("device"),
    values: some(z.enum(overlayDevices), "device"),
  }),
  z.object({
    ...base,
    type: z.literal("country"),
    values: some(
      z.string().refine(isCountryCode, "Choose a country"),
      "country",
    ),
  }),
  z.object({
    ...base,
    type: z.literal("source"),
    values: some(z.enum(overlaySources), "source"),
  }),
  z.object({
    ...base,
    type: z.literal("referrer"),
    value: text("part of the site's address"),
  }),
  z.object({
    ...base,
    type: z.literal("utm"),
    key: z.enum(overlayUtmKeys).default("campaign"),
    op: z.enum(["is", "contains"]).default("is"),
    value: text("the tag's value"),
  }),
  z.object({
    ...base,
    type: z.literal("query"),
    key: z
      .string()
      .trim()
      .min(1, "Type the parameter's name")
      .max(60)
      .regex(/^[A-Za-z0-9_.-]+$/, "Use letters, digits, - _ and ."),
    op: z.enum(["present", "is"]).default("present"),
    value: z.string().trim().max(overlayRuleLimits.text).default(""),
  }),
  z.object({
    ...base,
    type: z.literal("visitor"),
    value: z.enum(["new", "returning"]).default("new"),
  }),
  z.object({
    ...base,
    type: z.literal("visits"),
    min: count(1, overlayRuleLimits.visits, "visits"),
  }),
  z.object({
    ...base,
    type: z.literal("pages"),
    min: count(1, overlayRuleLimits.pages, "pages"),
  }),
  z.object({
    ...base,
    type: z.literal("time"),
    min: count(1, overlayRuleLimits.seconds, "seconds"),
  }),
  z.object({ ...base, type: z.literal("signedIn") }),
  z.object({
    ...base,
    type: z.literal("plan"),
    values: some(z.enum(planIds), "plan"),
  }),
  z.object({ ...base, type: z.literal("trial") }),
  // The store (PRD 95, part C): what's in their cart, whether they've
  // ordered, the product page's stock, and free delivery where they are.
  z.object({
    ...base,
    type: z.literal("cart"),
    min: count(1, overlayRuleLimits.cartItems, "items"),
  }),
  z.object({ ...base, type: z.literal("ordered") }),
  z.object({ ...base, type: z.literal("soldOut") }),
  z.object({ ...base, type: z.literal("freeDelivery") }),
  z.object({
    ...base,
    type: z.literal("form"),
    formId: z.string().min(1, "Choose a form").max(200),
    // Unset: ever, and 90 days once one is chosen.
    when: z.enum(overlayFormWhens).optional(),
    days: count(1, overlayRuleLimits.formDays, "days").optional(),
  }),
  z.object({
    ...base,
    type: z.literal("overlay"),
    overlayId: z.string().min(1, "Choose an overlay").max(200),
    did: z.enum(overlayDeeds).default("seen"),
  }),
  z.object({
    ...base,
    type: z.literal("variant"),
    experimentId: z.string().min(1, "Choose a test").max(200),
    key: z.string().regex(/^[a-h]$/, "Choose a variant"),
  }),
  datesCondition,
  z.object({
    ...base,
    type: z.literal("days"),
    values: some(z.enum(overlayWeekdays), "day"),
  }),
  hoursCondition,
  z.object({
    ...base,
    type: z.literal("share"),
    percent: count(1, 99, "percent"),
  }),
  z.object({ ...base, type: z.literal("consent") }),
]);
export type OverlayCondition = z.infer<typeof overlayConditionSchema>;
export type OverlayConditionType = OverlayCondition["type"];
export type OverlayConditionOf<T extends OverlayConditionType> = Extract<
  OverlayCondition,
  { type: T }
>;

export const overlayGroupSchema = z.object({
  id: z.string().max(40).optional(),
  type: z.literal("group"),
  match: z.enum(["all", "any"]).default("any"),
  conditions: z
    .array(overlayConditionSchema)
    .min(1, "A group needs a condition")
    .max(
      overlayRuleLimits.groupConditions,
      `Use up to ${overlayRuleLimits.groupConditions} conditions in a group`,
    ),
});
export type OverlayGroup = z.infer<typeof overlayGroupSchema>;
export type OverlayRuleItem = OverlayCondition | OverlayGroup;

export const overlayAudienceSchema = z.object({
  match: z.enum(["all", "any"]).default("all"),
  conditions: z
    .array(z.union([overlayGroupSchema, overlayConditionSchema]))
    .max(
      overlayRuleLimits.conditions,
      `Use up to ${overlayRuleLimits.conditions} conditions`,
    )
    .default([]),
});
export type OverlayAudience = z.infer<typeof overlayAudienceSchema>;
export const emptyOverlayAudience: OverlayAudience = {
  match: "all",
  conditions: [],
};

/** Every condition in a rule, groups opened. */
export function overlayConditionsOf(audience: OverlayAudience) {
  return audience.conditions.flatMap((item) =>
    item.type === "group" ? item.conditions : [item],
  );
}

/* Deciding ------------------------------------------------------------- */

/**
 * A condition's result: true, false, or null when it isn't known yet (a
 * fact only the server has, not asked for yet).
 */
export type OverlayTruth = boolean | null;

/** All (or any) of some results; null when the unknown ones decide. */
export function overlayCombine(
  match: "all" | "any",
  results: readonly OverlayTruth[],
): OverlayTruth {
  if (results.length === 0) return true;
  if (match === "all") {
    if (results.includes(false)) return false;
    return results.includes(null) ? null : true;
  }
  if (results.includes(true)) return true;
  return results.includes(null) ? null : false;
}

/**
 * A rule's result, given each condition's (turned round already when it
 * says "is not"). `test` returns null for what isn't known.
 */
export function overlayRuleResult(
  audience: OverlayAudience,
  test: (condition: OverlayCondition) => OverlayTruth,
): OverlayTruth {
  return overlayCombine(
    audience.match,
    audience.conditions.map((item) =>
      item.type === "group"
        ? overlayCombine(item.match, item.conditions.map(test))
        : test(item),
    ),
  );
}

/** A result turned round for "is not"; unknown stays unknown. */
export const overlayTurn = (not: boolean, result: OverlayTruth) =>
  result === null || !not ? result : !result;

/** Whether a page ("/pricing") or folder ("/blog/*") target covers a page's path. */
export function overlayPathCovers(target: string, path: string) {
  if (!target.endsWith("/*")) return path === target;
  const folder = target.slice(0, -2);
  return path === folder || path.startsWith(`${folder}/`);
}

/** Whether a page condition matches a page's path ("/" for home), before "not". */
export function overlayPageMatches(
  condition: OverlayConditionOf<"page">,
  path: string,
) {
  const lower = path.toLowerCase();
  return condition.values.some((value) => {
    const want = value.toLowerCase();
    switch (condition.op) {
      case "is":
        return overlayPathCovers(want, lower);
      case "folder":
        return lower === want || lower.startsWith(`${want}/`);
      case "starts":
        return lower.startsWith(want);
      default: // contains
        return lower.includes(want);
    }
  });
}

/**
 * What a rule says on a page from its address alone: false when no visitor
 * could pass it there, true when every visitor would, null when other
 * facts decide. The server carries an overlay to a page unless it's false.
 */
export function overlayRuleOnPage(
  audience: OverlayAudience,
  path: string,
): OverlayTruth {
  return overlayRuleResult(audience, (condition) =>
    condition.type === "page"
      ? overlayTurn(condition.not, overlayPageMatches(condition, path))
      : null,
  );
}

/** Which conditions read facts only the server knows. */
export const overlayServerConditions: readonly OverlayConditionType[] = [
  "country",
  "signedIn",
  "plan",
  "trial",
  "ordered",
  "freeDelivery",
];

/** The conditions as the builder offers them, by kind. */
export const overlayConditionGroups = [
  { label: "Page", types: ["page", "language"] },
  { label: "Device", types: ["device"] },
  {
    label: "Where they're from",
    types: ["country", "source", "referrer", "utm", "query"],
  },
  { label: "The visitor", types: ["visitor", "visits", "pages", "time"] },
  { label: "Their account", types: ["signedIn", "plan", "trial"] },
  {
    label: "Their shopping",
    types: ["cart", "ordered", "soldOut", "freeDelivery"],
  },
  { label: "What they've done", types: ["form", "overlay", "variant"] },
  { label: "When", types: ["dates", "days", "hours"] },
  { label: "Other", types: ["share", "consent"] },
] as const satisfies readonly {
  label: string;
  types: readonly OverlayConditionType[];
}[];
export const overlayConditionLabels: Record<OverlayConditionType, string> = {
  page: "Page address",
  language: "Page language",
  device: "Device",
  country: "Country",
  source: "Source",
  referrer: "Referrer domain",
  utm: "UTM tag",
  query: "Query parameter",
  visitor: "New or returning",
  visits: "Visit number",
  pages: "Pages this visit",
  time: "Time on the site",
  signedIn: "Signed in",
  plan: "Plan",
  trial: "On a trial",
  cart: "Items in the cart",
  ordered: "Has ordered",
  soldOut: "Product sold out",
  freeDelivery: "Free delivery reaches them",
  form: "Sent a form",
  overlay: "Another overlay",
  variant: "Split-test variant",
  dates: "Dates",
  days: "Days of the week",
  hours: "Hours of the day",
  share: "Share of visitors",
  consent: "Accepted cookies",
};

/** A new condition of a type, as the builder adds it. */
export function newOverlayCondition(
  type: OverlayConditionType,
  id?: string,
): OverlayCondition {
  const at = { ...(id ? { id } : {}), not: false };
  switch (type) {
    case "page":
      return { ...at, type, op: "is", values: [] };
    case "language":
      return { ...at, type, values: [] };
    case "device":
      return { ...at, type, values: ["phone"] };
    case "country":
      return { ...at, type, values: [] };
    case "source":
      return { ...at, type, values: ["search"] };
    case "referrer":
      return { ...at, type, value: "" };
    case "utm":
      return { ...at, type, key: "campaign", op: "is", value: "" };
    case "query":
      return { ...at, type, key: "", op: "present", value: "" };
    case "visitor":
      return { ...at, type, value: "new" };
    case "visits":
      return { ...at, type, min: 2 };
    case "pages":
      return { ...at, type, min: 2 };
    case "time":
      return { ...at, type, min: 30 };
    case "signedIn":
    case "trial":
    case "consent":
    case "ordered":
    case "soldOut":
    case "freeDelivery":
      return { ...at, type };
    case "cart":
      return { ...at, type, min: 1 };
    case "plan":
      return { ...at, type, values: ["free"] };
    case "form":
      return { ...at, type, formId: "" };
    case "overlay":
      return { ...at, type, overlayId: "", did: "seen" };
    case "variant":
      return { ...at, type, experimentId: "", key: "b" };
    case "dates":
      return { ...at, type, from: null, to: null };
    case "days":
      return { ...at, type, values: ["sat", "sun"] };
    case "hours":
      return { ...at, type, from: 9, to: 17 };
    case "share":
      return { ...at, type, percent: 50 };
  }
}

/* Site-wide rules ------------------------------------------------------ */

/**
 * Quiet time: at most one overlay that opens by itself per visit, or one
 * every few minutes. Links always open theirs.
 */
export const overlayQuietModes = ["off", "visit", "minutes"] as const;
export type OverlayQuietMode = (typeof overlayQuietModes)[number];

export const overlaySiteRulesInputSchema = z.object({
  quiet: z.enum(overlayQuietModes).default("off"),
  minutes: count(
    overlayRuleLimits.quietMinutes.min,
    overlayRuleLimits.quietMinutes.max,
    "minutes",
  ).default(10),
});
export type OverlaySiteRulesInput = z.infer<typeof overlaySiteRulesInputSchema>;
export const defaultOverlaySiteRules: OverlaySiteRulesInput = {
  quiet: "off",
  minutes: 10,
};

/** What the live runtime needs of the site-wide rules. */
export const overlaySiteRulesSchema = overlaySiteRulesInputSchema.extend({
  /** The site's time zone, for "When" conditions. */
  timeZone: z.string().default("UTC"),
});
export type OverlaySiteRules = z.infer<typeof overlaySiteRulesSchema>;

/** Admin → Overlays' site-wide rules and priority order. */
export const overlayRulesSchema = overlaySiteRulesSchema.extend({
  /** Overlay ids, highest priority first; others follow, oldest first. */
  order: z.array(z.string()),
  updatedAt: z.string().nullable(),
});
export type OverlayRules = z.infer<typeof overlayRulesSchema>;
export const overlayOrderInputSchema = z.object({
  order: z.array(z.string().min(1).max(200)).max(500),
});
export type OverlayOrderInput = z.infer<typeof overlayOrderInputSchema>;

/** Whether the runtime knows a time zone (an IANA name, like Europe/Berlin). */
export function isTimeZone(zone: string) {
  if (!zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
export const timeZoneSchema = z
  .string()
  .trim()
  .max(64)
  .refine(isTimeZone, "Choose a time zone from the list");

/** The time zones to choose from: every one the runtime knows, UTC first. */
export function timeZoneOptions(): string[] {
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  const zones = intl.supportedValuesOf?.("timeZone") ?? [];
  return ["UTC", ...zones.filter((zone) => zone !== "UTC")];
}

/* What the server knows ------------------------------------------------- */

/**
 * The visitor facts only the server knows, for overlay rules: flags, never
 * anything personal. Asked only when a rule needs one (`private, no-store`).
 */
export const siteVisitorSchema = z.object({
  /** From the proxy's header (PRD 61); null when it isn't known. */
  country: z.string().nullable(),
  /** Whether the site reads a country header at all (Site settings → Countries). */
  countryHeader: z.boolean(),
  signedIn: z.boolean(),
  /** The active organisation's plan; null when signed out or without one. */
  plan: z.enum(planIds).nullable(),
  trial: z.boolean(),
  /**
   * The store (PRD 95, part C): whether their account has a paid order,
   * and the order total that ships free where they are (their country's
   * zone; with no country, the highest of the zones', when every zone has
   * one), in the store's currency's smallest unit. Null for none.
   */
  ordered: z.boolean().default(false),
  freeDelivery: z
    .object({ amount: z.number().int(), currency: z.string() })
    .nullable()
    .default(null),
});
export type SiteVisitor = z.infer<typeof siteVisitorSchema>;
