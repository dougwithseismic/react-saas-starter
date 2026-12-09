import { z } from "zod";
import { eventGoalShape, type GoalStep } from "./analytics.js";
import { countryCodes, countryName } from "./countries.js";
import { experimentTemplateInputSchema } from "./experiment-templates.js";
import {
  pageContentInputSchema,
  pageContentSchema,
  sitePaywallSchema,
} from "./pages.js";
import { sitePartSlugs } from "./site.js";

// A/B and multi-armed tests on site pages (PRD 22).

export const experimentLimits = {
  variants: 8,
  name: 120,
  hypothesis: 1000,
  // Visitors every arm needs before a winner is suggested or the bandit
  // starts favouring arms.
  minVisitors: 100,
  // Chance to be best a variant needs before it is suggested as the winner.
  winnerChance: 0.95,
  // Experiments a page can ask for at once.
  perPage: 10,
  // Past this share of a test's assignments, the visitors links pinned to
  // a variant (PRD 149) are called out on its results.
  pinnedNote: 0.1,
} as const;

// page: each variant is a whole page tree. block: a SplitTest block on the
// page holds one arm per variant.
export const experimentKindSchema = z.enum(["page", "block"]);
export type ExperimentKind = z.infer<typeof experimentKindSchema>;

export const experimentStatusSchema = z.enum([
  "draft",
  "running",
  "paused",
  "completed",
]);
export type ExperimentStatus = z.infer<typeof experimentStatusSchema>;

// split: by weight. bandit: Thompson sampling after a warm-up.
export const experimentAllocationSchema = z.enum(["split", "bandit"]);
export type ExperimentAllocation = z.infer<typeof experimentAllocationSchema>;

// Results split by who the visitors are (PRD 44). Device comes from the user
// agent when the visitor is assigned; source from where they first arrived
// (first-touch attribution); country from the proxy's country header named
// in Site settings (PRD 61). Visitors from before one was recorded, or
// without the header, show as unknown.
export const experimentSegmentSchema = z.enum(["device", "source", "country"]);
export type ExperimentSegment = z.infer<typeof experimentSegmentSchema>;

// What a bandit rewards (PRD 53): conversions of the goal, or revenue from
// the organisation's first paid invoice, net of tax. Split tests always
// count conversions.
export const experimentRewardSchema = z.enum(["conversions", "revenue"]);
export type ExperimentReward = z.infer<typeof experimentRewardSchema>;
// The audiences a bandit can learn per: the segments, or the short link or
// QR code that brought the visitor (PRD 149 part B).
export const experimentAudienceSchema = z.enum([
  ...experimentSegmentSchema.options,
  "link",
]);
export type ExperimentAudience = z.infer<typeof experimentAudienceSchema>;
// A bandit that learns a best arm per audience: one dimension at a time,
// or null for one best arm for everyone (PRD 53).
export const experimentContextSchema = experimentAudienceSchema.nullable();
export type ExperimentContext = z.infer<typeof experimentContextSchema>;

/** Reward and context are bandit settings; a split test keeps the defaults. */
export function banditOnlyProblem(value: {
  allocation: ExperimentAllocation;
  reward?: ExperimentReward;
  context?: ExperimentContext;
}): string | null {
  if (value.allocation === "bandit") return null;
  if (value.reward && value.reward !== "conversions")
    return "Only a multi-armed bandit can reward revenue";
  if (value.context) return "Only a multi-armed bandit can learn per audience";
  return null;
}

// click: a link whose address starts with value. visit: a page at the path.
// signup and subscribe are recorded by the server. events: registered events.
export const experimentGoalSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("click"),
    value: z.string().trim().min(1).max(300),
  }),
  z.object({
    type: z.literal("visit"),
    value: z.string().trim().regex(/^\//, "Start the path with /").max(300),
  }),
  z.object({ type: z.literal("signup") }),
  z.object({ type: z.literal("subscribe") }),
  // Registered events (PRD 32): one or more, any or all, counted on the
  // server from stored events. New tests use this; the four above stay so
  // older tests keep counting.
  z.object({ type: z.literal("events"), ...eventGoalShape }),
]);
export type ExperimentGoal = z.infer<typeof experimentGoalSchema>;
export type EventExperimentGoal = Extract<ExperimentGoal, { type: "events" }>;

/** The same goal as registered events, for editing an older test's goal. */
export function toEventGoal(goal: ExperimentGoal): EventExperimentGoal {
  const step = (): GoalStep => {
    switch (goal.type) {
      case "click":
        return {
          name: "link_clicked",
          filter: { op: "starts_with", value: goal.value },
        };
      case "visit":
        return {
          name: "page_viewed",
          filter: { op: "equals", value: goal.value },
        };
      case "signup":
        return { name: "account.created" };
      default:
        return { name: "billing.subscribed" };
    }
  };
  return goal.type === "events"
    ? goal
    : { type: "events", match: "any", events: [step()] };
}

// Variants are a, b, c... in order; a is the control.
export const variantKeys = "abcdefgh";
export const variantKeySchema = z.string().regex(/^[a-h]$/);
export const controlKey = "a";

/** An even split over n variants; the control takes what's left over. */
export function evenWeights(n: number) {
  const base = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) =>
    i === 0 ? 100 - base * (n - 1) : base,
  );
}

// One edit a page variant makes to the page it was copied from, in words.
export const variantChangeSchema = z.object({
  kind: z.enum(["edited", "added", "removed", "moved", "hidden", "shown"]),
  // The block as the editor names it, e.g. "FAQ list".
  block: z.string(),
  // edited only: the setting, e.g. "Title" or "Items 2 › Answer".
  field: z.string().optional(),
  // edited only, when the setting is text, a number or a switch: before and
  // after, shortened. Left out when there was nothing before or after.
  from: z.string().optional(),
  to: z.string().optional(),
});
export type VariantChange = z.infer<typeof variantChangeSchema>;

// Changes listed per variant; changeCount says how many there are in all.
export const variantChangesShown = 40;

export const experimentVariantSchema = z.object({
  id: z.string(),
  key: variantKeySchema,
  name: z.string(),
  weight: z.number().int().min(0).max(100),
  // Page experiments only, and never for the control (the published page).
  content: pageContentSchema.nullable(),
  // The rest are for page experiments' variants after the control, and left
  // out otherwise.
  // Whether the variant has edits of its own: a new variant starts as a copy
  // of the page, so false means there is nothing to test yet.
  changed: z.boolean().optional(),
  // Those edits, in reading order, at most variantChangesShown.
  changes: z.array(variantChangeSchema).optional(),
  changeCount: z.number().int().optional(),
  // Drafts only: the page visitors see has changed since this variant was
  // copied from it, so the variant still shows the old page around its edits.
  stale: z.boolean().optional(),
});
export type ExperimentVariant = z.infer<typeof experimentVariantSchema>;

export const experimentVariantInputSchema = z.object({
  // Omitted for a new variant.
  id: z.string().max(100).optional(),
  key: variantKeySchema,
  name: z.string().trim().min(1).max(60),
  weight: z.number().int().min(0).max(100),
  content: pageContentInputSchema.nullable().optional(),
});
export type ExperimentVariantInput = z.infer<
  typeof experimentVariantInputSchema
>;

export const experimentVariantsInputSchema = z
  .array(experimentVariantInputSchema)
  .min(2, "An experiment needs at least two variants")
  .max(experimentLimits.variants)
  .superRefine((variants, ctx) => {
    variants.forEach((variant, index) => {
      if (variant.key !== variantKeys[index])
        ctx.addIssue({
          code: "custom",
          message: "Variants are keyed a, b, c… in order",
        });
    });
    const total = variants.reduce((sum, variant) => sum + variant.weight, 0);
    if (total !== 100)
      ctx.addIssue({ code: "custom", message: "Weights must add up to 100" });
  });

export const experimentSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: experimentKindSchema,
  status: experimentStatusSchema,
  allocation: experimentAllocationSchema,
  // Bandit settings (PRD 53); a response from before them reads as the
  // defaults.
  reward: experimentRewardSchema.default("conversions"),
  context: experimentContextSchema.default(null),
  goal: experimentGoalSchema,
  pageId: z.string(),
  pageSlug: z.string(),
  pageTitle: z.string(),
  /** A test of one product's store page (PRD 93, part D2), else null. */
  productId: z.string().nullable().optional(),
  variantCount: z.number().int(),
  visitors: z.number().int(),
  conversions: z.number().int(),
  winnerVariantId: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  /** When a draft starts by itself, and when a running test pauses (PRD 43). */
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExperimentSummary = z.infer<typeof experimentSummarySchema>;

export const experimentSchema = experimentSummarySchema.extend({
  hypothesis: z.string(),
  variants: z.array(experimentVariantSchema),
});
export type Experiment = z.infer<typeof experimentSchema>;

export const experimentListSchema = z.object({
  experiments: z.array(experimentSummarySchema),
});
export type ExperimentList = z.infer<typeof experimentListSchema>;

/**
 * A page's tests for the preview bar on the live site (PRD 84): running,
 * paused and draft ones on the page or in the header and footer, with each
 * variant's name and, for page tests, its content, so the bar can say what
 * a variant changes before it's shown.
 */
export const pageExperimentSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: experimentKindSchema,
  status: experimentStatusSchema,
  variants: z.array(
    z.object({
      key: variantKeySchema,
      name: z.string(),
      // Page tests' variants after the control; null otherwise.
      content: pageContentSchema.nullable(),
    }),
  ),
});
export type PageExperiment = z.infer<typeof pageExperimentSchema>;

export const pageExperimentListSchema = z.object({
  experiments: z.array(pageExperimentSchema),
});

// A scheduled start or stop (PRD 43): an instant with its offset, or null
// to clear it. The server runs the schedule every few minutes.
const experimentScheduleTime = z.iso.datetime({ offset: true }).nullable();

export const experimentCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(experimentLimits.name),
    hypothesis: z.string().trim().max(experimentLimits.hypothesis).default(""),
    kind: experimentKindSchema,
    pageId: z.string().min(1).max(200),
    /**
     * A page test of one product's store page (PRD 93, part D2): the
     * product page's tree as it shows this product only.
     */
    productId: z.string().min(1).max(100).nullable().optional(),
    goal: experimentGoalSchema,
    allocation: experimentAllocationSchema.default("split"),
    /** Bandits only (PRD 53). */
    reward: experimentRewardSchema.default("conversions"),
    context: experimentContextSchema.default(null),
    /** Start from a template: a page test whose Variant B is already changed. */
    template: experimentTemplateInputSchema.optional(),
    /**
     * The arms after the control, by name (PRD 52: one per written variant);
     * one-section tests only. Without it there is one, "Variant B". Traffic is
     * split evenly.
     */
    arms: z
      .array(z.string().trim().min(1).max(60))
      .min(1)
      .max(experimentLimits.variants - 1)
      .optional(),
    startsAt: experimentScheduleTime.optional(),
    endsAt: experimentScheduleTime.optional(),
  })
  .superRefine((value, ctx) => {
    const problem = banditOnlyProblem(value);
    if (problem)
      ctx.addIssue({
        code: "custom",
        message: problem,
        path: [value.context ? "context" : "reward"],
      });
  });
export type ExperimentCreate = z.input<typeof experimentCreateSchema>;

// Variants can change only while the experiment is a draft. The start can
// change only while it's a draft too; the stop until it's completed.
export const experimentUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(experimentLimits.name),
    hypothesis: z.string().trim().max(experimentLimits.hypothesis),
    goal: experimentGoalSchema,
    allocation: experimentAllocationSchema,
    reward: experimentRewardSchema,
    context: experimentContextSchema,
    variants: experimentVariantsInputSchema,
    startsAt: experimentScheduleTime,
    endsAt: experimentScheduleTime,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");
export type ExperimentUpdate = z.infer<typeof experimentUpdateSchema>;

// One page variant's tree, saved by the variant editor while the test is a
// draft.
export const experimentVariantContentSchema = z.object({
  content: pageContentInputSchema,
});
export type ExperimentVariantContent = z.infer<
  typeof experimentVariantContentSchema
>;

// Copies a draft page variant onto the page visitors see now. keepChanges
// replays the variant's own edits on top; false starts it over as a plain
// copy of the page.
export const experimentRebaseSchema = z.object({
  keepChanges: z.boolean(),
});
export type ExperimentRebase = z.infer<typeof experimentRebaseSchema>;

export const experimentRebaseResponseSchema = z.object({
  experiment: experimentSchema,
  // Edits the page and the variant both made differently; the variant's
  // version was kept for each.
  conflicts: z.number().int(),
});
export type ExperimentRebaseResponse = z.infer<
  typeof experimentRebaseResponseSchema
>;

export const experimentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({
    action: z.literal("complete"),
    winnerVariantId: z.string().max(100).nullable(),
  }),
]);
export type ExperimentAction = z.infer<typeof experimentActionSchema>;

export const variantResultSchema = z.object({
  variantId: z.string(),
  key: variantKeySchema,
  name: z.string(),
  visitors: z.number().int(),
  conversions: z.number().int(),
  rate: z.number(),
  // 95% interval for the rate (Wilson).
  low: z.number(),
  high: z.number(),
  // Relative to the control; null for the control.
  uplift: z.number().nullable(),
  beatControl: z.number().nullable(),
  best: z.number(),
  // Share of new visitors this arm gets now (weights, or the bandit's).
  share: z.number(),
  // Revenue bandits only (PRD 53): first payments net of tax in the test's
  // currency, in its smallest unit, and that over visitors. best and
  // beatControl are then about revenue per visitor. payers: visitors with
  // revenue left after refunds (PRD 62).
  payers: z.number().int().optional(),
  revenue: z.number().int().optional(),
  revenuePerVisitor: z.number().optional(),
});
export type VariantResult = z.infer<typeof variantResultSchema>;

export const experimentDaySchema = z.object({
  date: z.string(), // YYYY-MM-DD, UTC
  variantId: z.string(),
  visitors: z.number().int(),
  conversions: z.number().int(),
});
export type ExperimentDay = z.infer<typeof experimentDaySchema>;

export const experimentResultsSchema = z.object({
  experimentId: z.string(),
  variants: z.array(variantResultSchema),
  daily: z.array(experimentDaySchema),
  // The variant to ship once past the thresholds; null until then.
  suggestedWinnerId: z.string().nullable(),
  // Revenue bandits: the currency most payers paid in, which revenue is
  // counted in (lowercase ISO code); null before anyone paid.
  currency: z.string().nullable().optional(),
  // Revenue bandits (PRD 62): what refunds and lost chargebacks took back
  // out of the booked payments in that currency, net of tax like revenue,
  // and how many payments they touched. Revenue is already net of it.
  refunds: z
    .object({ payments: z.number().int(), amount: z.number().int() })
    .optional(),
});
export type ExperimentResults = z.infer<typeof experimentResultsSchema>;

export const experimentSegmentValues = {
  device: ["desktop", "phone", "tablet", "unknown"],
  source: ["search", "social", "direct", "other", "unknown"],
  // Each country by its code; "other" adds up the small ones (PRD 61).
  country: [...countryCodes, "other", "unknown"],
} as const satisfies Record<ExperimentSegment, readonly string[]>;
export const experimentSegmentLabel: Record<string, string> = {
  desktop: "Desktop",
  phone: "Phone",
  tablet: "Tablet",
  search: "Search",
  social: "Social",
  direct: "Direct",
  other: "Other sites",
  unknown: "Not recorded",
};

/** A group's name: "Phone", "Search", "Germany", "Other countries". */
export function segmentValueLabel(segment: ExperimentSegment, value: string) {
  if (segment === "country" && value !== "unknown")
    return value === "other" ? "Other countries" : countryName(value);
  return experimentSegmentLabel[value] ?? value;
}

export type DeviceClass = "desktop" | "phone" | "tablet";
/** A device class from a user agent: tablets before phones, as iPads say Mobile. */
export function deviceClass(userAgent: string | null | undefined): DeviceClass {
  const ua = userAgent ?? "";
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua))
    return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua))
    return "phone";
  return "desktop";
}

const searchHosts =
  /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|startpage|qwant|kagi|naver|seznam)\.[a-z.]+$|^search\.brave\.com$/i;
const socialHosts =
  /(^|\.)(t\.co|twitter\.com|x\.com|facebook\.com|fb\.com|instagram\.com|linkedin\.com|lnkd\.in|reddit\.com|youtube\.com|youtu\.be|tiktok\.com|threads\.net|bsky\.app|pinterest\.[a-z.]+|news\.ycombinator\.com|mastodon\.[a-z.]+)$/i;

/** A host from a stored or sent referrer, which may be a whole address. */
export function referrerHostOf(referrer: string | null | undefined) {
  if (!referrer) return null;
  try {
    return referrer.includes("://") ? new URL(referrer).hostname : referrer;
  } catch {
    return null;
  }
}

/** Where a first visit came from, by the referring host. */
export function referrerSource(
  host: string | null | undefined,
): "search" | "social" | "direct" | "other" {
  if (!host) return "direct";
  if (searchHosts.test(host)) return "search";
  if (socialHosts.test(host)) return "social";
  return "other";
}

export const experimentSegmentGroupSchema = z.object({
  value: z.string(),
  visitors: z.number().int(),
  conversions: z.number().int(),
  // Every arm taking traffic has at least experimentLimits.minVisitors.
  readable: z.boolean(),
  variants: z.array(variantResultSchema),
  // Revenue bandits: the group's revenue in the test's currency.
  revenue: z.number().int().optional(),
  // A readable group's arm most likely to be best: for a test that learns
  // per this audience, the arm the bandit steers the group to (PRD 53).
  leaderId: z.string().nullable().optional(),
  // By link: the link's name, as the group's value is its id.
  label: z.string().optional(),
});
export type ExperimentSegmentGroup = z.infer<
  typeof experimentSegmentGroupSchema
>;
export const experimentSegmentResultsSchema = z.object({
  experimentId: z.string(),
  // By link, each group is a link that brought visitors, most first, and
  // "unknown" those no link brought.
  segment: experimentAudienceSchema,
  groups: z.array(experimentSegmentGroupSchema),
  currency: z.string().nullable().optional(),
});
export type ExperimentSegmentResults = z.infer<
  typeof experimentSegmentResultsSchema
>;

/**
 * Results by link (PRD 149): for each short link that brought visitors
 * into the test, its visitors and conversions per variant; and apart, the
 * visitors links pinned to a variant, who are never in the test's results.
 */
export const experimentLinkResultsSchema = z.object({
  experimentId: z.string(),
  // Every assignment of the test, the pinned ones included.
  assignments: z.number().int(),
  // Of them, the ones a link pinned.
  pinned: z.number().int(),
  // Links whose visitors the test assigned, most visitors first.
  links: z.array(
    z.object({
      linkId: z.string(),
      key: z.string(),
      title: z.string(),
      visitors: z.number().int(),
      conversions: z.number().int(),
      variants: z.array(
        z.object({
          variantId: z.string(),
          key: z.string(),
          name: z.string(),
          visitors: z.number().int(),
          conversions: z.number().int(),
          rate: z.number(),
        }),
      ),
    }),
  ),
  // Pinned visitors by link and variant, most visitors first.
  pinnedLinks: z.array(
    z.object({
      linkId: z.string(),
      key: z.string(),
      title: z.string(),
      variantId: z.string(),
      variantKey: z.string(),
      variantName: z.string(),
      visitors: z.number().int(),
      conversions: z.number().int(),
    }),
  ),
});
export type ExperimentLinkResults = z.infer<typeof experimentLinkResultsSchema>;

// Promote one variant of a completed test (left out: the winner).
export const experimentApplyRequestSchema = z
  .object({ variantId: z.string().min(1).max(100).optional() })
  .strict();
export type ExperimentApplyRequest = z.infer<
  typeof experimentApplyRequestSchema
>;

export const experimentApplySchema = z.object({
  pageId: z.string(),
  pageSlug: z.string(),
});

// Public: the browser asks for its variants before rendering a page.
export const experimentAssignRequestSchema = z.object({
  experimentIds: z.array(z.string().max(100)).max(experimentLimits.perPage),
  // Admins only: show a variant without counting the visit.
  preview: z.record(z.string().max(100), variantKeySchema).optional(),
  // document.referrer's host, for a first visit with no first touch yet:
  // where the visitor came from, for tests that learn per source (PRD 53).
  referrer: z.string().max(253).nullable().optional(),
  // The signed token a short link adds (`lt`, PRD 149): which link brought
  // the visitor, and the variant it pins, if any. Ignored when it doesn't
  // verify.
  linkToken: z.string().max(500).optional(),
});
export type ExperimentAssignRequest = z.infer<
  typeof experimentAssignRequestSchema
>;

export const experimentAssignmentSchema = z.object({
  experimentId: z.string(),
  kind: experimentKindSchema,
  variantId: z.string(),
  key: variantKeySchema,
  // A page variant's tree; null for the control and for block experiments.
  content: pageContentSchema.nullable(),
  // The paywalls its sealed locks show (PRD 94), left out when none.
  paywalls: z.array(sitePaywallSchema).optional(),
  // Click and visit goals the browser reports; null for server-side goals
  // and for previews.
  goal: experimentGoalSchema.nullable(),
});
export type ExperimentAssignment = z.infer<typeof experimentAssignmentSchema>;

export const experimentAssignResponseSchema = z.object({
  assignments: z.array(experimentAssignmentSchema),
});

export const experimentConvertSchema = z.object({
  experimentId: z.string().max(100),
});
export const experimentConvertResponseSchema = z.object({
  counted: z.boolean(),
});

// The portfolio of tests for the admin dashboard (PRD 26).

export const dashboardLimits = {
  // Days of activity the dashboard shows.
  days: 30,
  // Days a test can run without a suggested winner before it is flagged.
  staleDays: 28,
  // Days a draft can sit unchanged before it is flagged.
  idleDraftDays: 14,
  // Sample ratio mismatch: flagged below this p-value, from this many visitors.
  srmPValue: 0.001,
  srmMinVisitors: 200,
} as const;

// winner: a variant is ready to call. srm: traffic doesn't match the
// weights. stale: no winner after staleDays. idle: a draft untouched for
// idleDraftDays.
export const experimentFlagSchema = z.enum([
  "winner",
  "srm",
  "stale",
  "idle",
  "ended",
  "late",
]);
export type ExperimentFlag = z.infer<typeof experimentFlagSchema>;
/** Most urgent first: a broken split makes every other number suspect. */
export const experimentFlagOrder: ExperimentFlag[] = [
  "srm",
  "late",
  "winner",
  "ended",
  "stale",
  "idle",
];
export const experimentFlagTitle: Record<ExperimentFlag, string> = {
  srm: "Traffic split is off",
  late: "Scheduled start didn't happen",
  winner: "Ready to call",
  ended: "Stopped on schedule",
  stale: "No clear winner",
  idle: "Idle draft",
};

/**
 * The daily email to admins about tests that need a decision (PRD 26 part B),
 * or null when none do. One line per flagged test, most urgent flag first.
 */
export function experimentFlagDigest(
  tests: { name: string; flags: ExperimentFlag[] }[],
): { subject: string; body: string } | null {
  const flagged = tests
    .map((test) => ({
      name: test.name,
      flags: experimentFlagOrder.filter((flag) => test.flags.includes(flag)),
    }))
    .filter((test) => test.flags.length > 0)
    .sort(
      (a, b) =>
        experimentFlagOrder.indexOf(a.flags[0] as ExperimentFlag) -
        experimentFlagOrder.indexOf(b.flags[0] as ExperimentFlag),
    );
  if (flagged.length === 0) return null;
  const count = flagged.length;
  return {
    subject:
      count === 1
        ? `“${flagged[0]?.name}” needs a decision`
        : `${count} tests need a decision`,
    body: flagged
      .map(
        (test) =>
          `${test.name}: ${test.flags.map((flag) => experimentFlagTitle[flag]).join(", ")}`,
      )
      .join("\n"),
  };
}

export const experimentInsightSchema = experimentSummarySchema.extend({
  // The winner once completed; otherwise the arm taking traffic most likely
  // to be best, or null until every such arm has a visitor.
  leader: z
    .object({
      variantId: z.string(),
      key: variantKeySchema,
      name: z.string(),
      rate: z.number(),
      // Relative to the control; null when the leader is the control.
      uplift: z.number().nullable(),
      best: z.number(),
    })
    .nullable(),
  controlRate: z.number(),
  suggestedWinnerId: z.string().nullable(),
  // Visitors in the smallest arm taking traffic, over the minimum sample,
  // capped at 1.
  progress: z.number(),
  // Chi-square p-value of the split against the weights; null when not
  // checked (bandits, drafts, too few visitors).
  srmPValue: z.number().nullable(),
  flags: z.array(experimentFlagSchema),
  // Visitors entering the test per day over the window, oldest first.
  trend: z.array(z.number().int()),
});
export type ExperimentInsight = z.infer<typeof experimentInsightSchema>;

export const experimentDashboardSchema = z.object({
  // UTC days, oldest first.
  days: z.array(z.string()),
  activity: z.array(
    z.object({
      date: z.string(),
      visitors: z.number().int(),
      conversions: z.number().int(),
    }),
  ),
  counts: z.record(experimentStatusSchema, z.number().int()),
  // Completed tests, and how many shipped a variant other than the control.
  record: z.object({
    completed: z.number().int(),
    shipped: z.number().int(),
  }),
  experiments: z.array(experimentInsightSchema),
});
export type ExperimentDashboard = z.infer<typeof experimentDashboardSchema>;

/**
 * Whether a test runs on every page: a section test in the header or
 * footer, which are on all of them. Compare draws it on any page (PRD 110).
 */
export function runsOnEveryPage(test: { kind: string; pageSlug: string }) {
  return test.kind === "block" && sitePartSlugs.includes(test.pageSlug);
}
