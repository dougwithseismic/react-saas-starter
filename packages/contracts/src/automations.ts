import { z } from "zod";
import { currencyDecimals } from "./money.js";

/**
 * Automations (PRD 82, part A): ready-made recipes that run on a schedule or
 * when something happens, and send what they find to email, the Alerts
 * Slack channel or an outbound webhook. Each recipe is off until an admin
 * turns it on in Admin → Automations.
 */
export const automationRecipes = {
  "weekly-report": {
    label: "Weekly report",
    description:
      "Visitors, top pages, form answers, sign-ups and revenue for the last 7 days, against the 7 before.",
    trigger: "schedule",
  },
  "publish-notification": {
    label: "Publish notification",
    description:
      "Who published which page, the header or the footer, with a link. Publishes in the same minute go as one message.",
    trigger: "event",
  },
} as const;
export type AutomationRecipe = keyof typeof automationRecipes;
export const automationRecipeIds = Object.keys(automationRecipes) as [
  AutomationRecipe,
  ...AutomationRecipe[],
];
export const automationRecipeSchema = z.enum(automationRecipeIds);

export const automationChannelIds = ["email", "slack", "webhook"] as const;
export type AutomationChannel = (typeof automationChannelIds)[number];
export const automationChannelLabels: Record<AutomationChannel, string> = {
  email: "Email",
  slack: "Slack",
  webhook: "Webhook",
};

export const automationLimits = {
  /** Runs kept per recipe; writing a run deletes older ones. */
  runsKept: 200,
  /** Runs Admin → Automations lists at first. */
  runsListed: 20,
  /** Admins one recipe can email. */
  recipients: 50,
  /** Pages the weekly report lists. */
  topPages: 5,
  /** Days the report covers, and the days it's compared with. */
  days: 7,
} as const;

/** Day names by `Date.getUTCDay()`: 0 is Sunday. */
export const weekdayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const automationScheduleSchema = z.object({
  /** 0 is Sunday, 1 Monday … 6 Saturday. */
  weekday: z.number().int().min(0).max(6),
  /** The hour in UTC: the site has no time zone setting. */
  hour: z.number().int().min(0).max(23),
});
export type AutomationSchedule = z.infer<typeof automationScheduleSchema>;
export const defaultAutomationSchedule: AutomationSchedule = {
  weekday: 1,
  hour: 8,
};

/**
 * Where a recipe sends. Each channel keeps who or which endpoint it was
 * while it's switched off.
 */
export const automationChannelsSchema = z.object({
  /** Admins by user id; only accounts that are still admins get it. */
  email: z.object({
    on: z.boolean(),
    adminIds: z
      .array(z.string().min(1).max(200))
      .max(automationLimits.recipients)
      .transform((ids) => [...new Set(ids)]),
  }),
  /** The channel saved in Admin → Alerts. */
  slack: z.object({ on: z.boolean() }),
  /** One endpoint from Admin → Integrations. */
  webhook: z.object({
    on: z.boolean(),
    endpointId: z.string().min(1).max(200).nullable(),
  }),
});
export type AutomationChannels = z.infer<typeof automationChannelsSchema>;
export const defaultAutomationChannels: AutomationChannels = {
  email: { on: false, adminIds: [] },
  slack: { on: false },
  webhook: { on: false, endpointId: null },
};

export const automationTriggers = ["schedule", "event", "test"] as const;
export type AutomationTrigger = (typeof automationTriggers)[number];
export const automationRunStatuses = [
  "sent",
  "partial",
  "failed",
  "skipped",
] as const;
export type AutomationRunStatus = (typeof automationRunStatuses)[number];
export const automationChannelStatuses = ["sent", "failed", "skipped"] as const;
export type AutomationChannelStatus =
  (typeof automationChannelStatuses)[number];

/** One channel's outcome in a run. */
export const automationChannelResultSchema = z.object({
  channel: z.enum(automationChannelIds),
  status: z.enum(automationChannelStatuses),
  /** Where it went: the addresses, the masked channel or the endpoint. */
  target: z.string().nullable(),
  /** Why it failed or was skipped, or who it missed. */
  detail: z.string().nullable(),
});
export type AutomationChannelResult = z.infer<
  typeof automationChannelResultSchema
>;

/** The overall status from each channel's: skipped when none was tried. */
export function automationRunStatus(
  results: Pick<AutomationChannelResult, "status">[],
): AutomationRunStatus {
  const tried = results.filter((result) => result.status !== "skipped");
  if (!tried.length) return "skipped";
  const sent = tried.filter((result) => result.status === "sent").length;
  if (sent === tried.length) return "sent";
  return sent ? "partial" : "failed";
}

/* The weekly report ----------------------------------------------------- */

export const weeklyMetricKeys = ["visitors", "formAnswers", "signUps"] as const;
export type WeeklyMetricKey = (typeof weeklyMetricKeys)[number];
export const weeklyMetricLabels: Record<WeeklyMetricKey, string> = {
  visitors: "Visitors",
  formAnswers: "Form answers",
  signUps: "Sign-ups",
};

const changeSchema = z
  .number()
  .nullable()
  .describe(
    "(this week − the week before) ÷ the week before; null when the week before was 0",
  );

export const weeklyReportSchema = z.object({
  /** UTC days, inclusive: the report's week and the one before. */
  period: z.object({
    from: z.string(),
    to: z.string(),
    previousFrom: z.string(),
    previousTo: z.string(),
  }),
  metrics: z.array(
    z.object({
      key: z.enum(weeklyMetricKeys),
      label: z.string(),
      current: z.number().int(),
      previous: z.number().int(),
      change: changeSchema,
    }),
  ),
  /** Paid invoices less tax, before refunds, in each currency's smallest unit. */
  revenue: z.array(
    z.object({
      currency: z.string(),
      current: z.number().int(),
      previous: z.number().int(),
      change: changeSchema,
    }),
  ),
  topPages: z.array(
    z.object({
      path: z.string(),
      views: z.number().int(),
      previousViews: z.number().int(),
      change: changeSchema,
    }),
  ),
});
export type WeeklyReport = z.infer<typeof weeklyReportSchema>;

/** The change from `previous` to `current`, or null when there was none. */
export function weeklyChange(current: number, previous: number) {
  return previous === 0 ? null : (current - previous) / previous;
}

/** "+12%", "−5%", "No change", or "New" when the week before had none. */
export function formatChange(current: number, change: number | null) {
  if (change === null) return current > 0 ? "New" : "No change";
  const percent = Math.round(change * 100);
  if (percent === 0) return "No change";
  return `${percent > 0 ? "+" : "−"}${Math.abs(percent).toLocaleString("en")}%`;
}

/** An amount in the currency's smallest unit, as Stripe sends it. */
export function formatAmount(amount: number, currency: string) {
  const digits = currencyDecimals(currency);
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: digits === 3 ? 3 : undefined,
    }).format(amount / 10 ** digits);
  } catch {
    return `${(amount / 10 ** digits).toFixed(digits)} ${currency.toUpperCase()}`;
  }
}

/** "23 Nov" (or "23 Nov 2026" with the year). */
export function formatReportDay(day: string, withYear = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/* The publish notification ---------------------------------------------- */

export const publishedKinds = [
  "page",
  "header",
  "footer",
  "not-found",
  "overlay",
] as const;
export type PublishedKind = (typeof publishedKinds)[number];

export const publishedItemSchema = z.object({
  pageId: z.string(),
  slug: z.string(),
  title: z.string(),
  kind: z.enum(publishedKinds),
  /** The live address, the home page for the header and footer, or the editor. */
  url: z.string(),
  by: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string().nullable(),
  }),
  publishedAt: z.string(),
  /** How many times it was published in the batch. */
  times: z.number().int(),
});
export type PublishedItem = z.infer<typeof publishedItemSchema>;

/** How a published page reads in a sentence: "“Pricing” (/pricing)", "The header". */
export function publishedName(
  item: Pick<PublishedItem, "kind" | "title" | "slug">,
) {
  switch (item.kind) {
    case "header":
      return "The header";
    case "footer":
      return "The footer";
    case "not-found":
      return "The not-found page";
    case "overlay":
      return `Overlay “${item.title}”`;
    default:
      return `“${item.title}” (${item.slug === "home" ? "/" : `/${item.slug}`})`;
  }
}

/* The API ---------------------------------------------------------------- */

export const automationRunSchema = z.object({
  id: z.string(),
  recipe: automationRecipeSchema,
  trigger: z.enum(automationTriggers),
  status: z.enum(automationRunStatuses),
  /** One line: "Visitors 1,240 (+12%) …" or "3 pages published". */
  summary: z.string(),
  channels: z.array(automationChannelResultSchema),
  /** The report's numbers, or the publishes. */
  output: z.object({
    report: weeklyReportSchema.optional(),
    published: z.array(publishedItemSchema).optional(),
  }),
  /** The admin who sent a test. */
  actorEmail: z.string().nullable(),
  createdAt: z.string(),
});
export type AutomationRun = z.infer<typeof automationRunSchema>;

export const automationRunListSchema = z.object({
  runs: z.array(automationRunSchema),
  /** Runs kept for the recipe, of at most `automationLimits.runsKept`. */
  total: z.number().int(),
});
export type AutomationRunList = z.infer<typeof automationRunListSchema>;

export const automationRunsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(automationLimits.runsKept)
    .default(automationLimits.runsListed),
});

export const automationSchema = z.object({
  id: automationRecipeSchema,
  label: z.string(),
  description: z.string(),
  trigger: z.enum(["schedule", "event"]),
  enabled: z.boolean(),
  /** The weekly report's day and hour; null for event recipes. */
  schedule: automationScheduleSchema.nullable(),
  channels: automationChannelsSchema,
  /** When a scheduled recipe goes next, while it's on. */
  nextRunAt: z.string().nullable(),
  lastRun: automationRunSchema.nullable(),
  updatedAt: z.string().nullable(),
});
export type Automation = z.infer<typeof automationSchema>;

/** What the channels can point at, for the pickers. */
export const automationOptionsSchema = z.object({
  admins: z.array(
    z.object({ id: z.string(), name: z.string(), email: z.string() }),
  ),
  email: z.object({
    ready: z.boolean(),
    /** What's missing on the server, when it isn't ready. */
    missing: z.string().nullable(),
  }),
  slack: z.object({
    /** The Alerts channel, masked, or null when none is saved. */
    masked: z.string().nullable(),
    kind: z.enum(["slack", "webhook"]).nullable(),
  }),
  webhooks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      url: z.string(),
      enabled: z.boolean(),
    }),
  ),
});
export type AutomationOptions = z.infer<typeof automationOptionsSchema>;

export const automationListSchema = z.object({
  automations: z.array(automationSchema),
  options: automationOptionsSchema,
});
export type AutomationList = z.infer<typeof automationListSchema>;

export const automationUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    schedule: automationScheduleSchema.optional(),
    channels: z
      .object({
        email: automationChannelsSchema.shape.email.partial().optional(),
        slack: automationChannelsSchema.shape.slack.partial().optional(),
        webhook: automationChannelsSchema.shape.webhook.partial().optional(),
      })
      .optional(),
  })
  .refine(
    (value) =>
      value.enabled !== undefined ||
      value.schedule !== undefined ||
      value.channels !== undefined,
    { message: "Nothing to change" },
  );
export type AutomationUpdate = z.input<typeof automationUpdateSchema>;
