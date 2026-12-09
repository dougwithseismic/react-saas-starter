import { z } from "zod";
import { currencyDecimals } from "./money.js";
import { isModePageSlug } from "./site-status.js";
import { type VitalMetric, vitalMetrics, vitalThresholds } from "./vitals.js";

/**
 * Automations (PRD 82): ready-made recipes that run on a schedule or when
 * something happens, and send what they find to email, the Alerts Slack
 * channel or an outbound webhook. Each recipe is off until an admin turns it
 * on in Admin → Automations. Part A has the weekly report and the publish
 * notification; part B the site audit, with its stale-content nudge.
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
  "site-audit": {
    label: "Site audit",
    description:
      "Broken links, images without alt text, missing or long descriptions and slow pages on the live site, and the pages nobody has changed in a while.",
    trigger: "schedule",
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

/** `manual` is the site audit's Run now. */
export const automationTriggers = [
  "schedule",
  "event",
  "test",
  "manual",
] as const;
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
  /** Short links whose destination is broken (PRD 148); left out when none are. */
  brokenLinks: z
    .array(
      z.object({
        key: z.string(),
        destination: z.string(),
        reason: z.string(),
      }),
    )
    .optional(),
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
  // The site's status changed (PRD 92): `title` is the new status's name.
  "site-status",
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
    case "site-status":
      return `The site's status: ${item.title}`;
    default:
      // The coming soon and maintenance pages have no address (PRD 92).
      return isModePageSlug(item.slug)
        ? `“${item.title}” (shown while the site isn't live)`
        : `“${item.title}” (${item.slug === "home" ? "/" : `/${item.slug}`})`;
  }
}

/* The site audit (part B) ---------------------------------------------- */

export const siteAuditLimits = {
  /** Search results cut a description off after about this many characters. */
  descriptionMax: 160,
  /** The stale-content nudge's default: pages not changed in this many days. */
  staleDays: 180,
  staleDaysMin: 7,
  staleDaysMax: 1095,
  /** Problems a run keeps in full; the counts always cover every one. */
  issues: 500,
  /** Problems kept per page. */
  issuesPerPage: 50,
  /** Pages to refresh a run lists, oldest first. */
  stale: 100,
  /** The days of real-user speed a run reads (PRD 69). */
  speedDays: 28,
  /** Pages read from the database at a time, so a big site fits in memory. */
  batch: 50,
  /** A run that takes longer stops, saved as failed. */
  timeLimitMinutes: 10,
  /** A run still marked running after this long is given up as failed. */
  staleRunMinutes: 15,
  /** What `get_site_audit` returns at most: pages, problems, pages to refresh. */
  agentPages: 25,
  agentIssues: 150,
  agentStale: 25,
  /** Addresses on other sites a run checks, each once; the rest are counted. */
  externalLinks: 300,
  /** Seconds one address on another site has to answer. */
  externalTimeoutSeconds: 5,
  /** Addresses on other sites checked at once. */
  externalAtOnce: 4,
} as const;

/** The stale-content nudge's choices in Admin → Automations, in days. */
export const staleDayChoices = [30, 60, 90, 180, 270, 365, 730] as const;

/** "6 months (180 days)", "1 year (365 days)", "45 days". */
export function staleDaysText(days: number) {
  const months = days / 30;
  if (days >= 365 && days % 365 === 0) {
    const years = days / 365;
    return `${years} ${years === 1 ? "year" : "years"} (${days} days)`;
  }
  if (days >= 60 && Number.isInteger(months))
    return `${months} months (${days} days)`;
  return `${days} days`;
}

export const siteAuditIssueKinds = [
  "broken-link",
  "unpublished-link",
  "broken-anchor",
  "missing-alt",
  "missing-description",
  "long-description",
  "slow-page",
  "unreachable-link",
  "unchecked-page",
] as const;
export type SiteAuditIssueKind = (typeof siteAuditIssueKinds)[number];

/** What the counts at the top group problems into. */
export const siteAuditGroups = {
  links: ["broken-link", "unpublished-link", "broken-anchor"],
  alt: ["missing-alt"],
  descriptions: ["missing-description", "long-description"],
  speed: ["slow-page"],
  /**
   * Links to other sites that timed out or answered with an error other
   * than "not found": worth a look, not proof they're broken. Shown only
   * when there are some.
   */
  unreachable: ["unreachable-link"],
  /** Pages whose saved copy couldn't be read: shown only when there are some. */
  unchecked: ["unchecked-page"],
} as const satisfies Record<string, readonly SiteAuditIssueKind[]>;
export type SiteAuditGroup = keyof typeof siteAuditGroups;
export const siteAuditGroupIds = Object.keys(siteAuditGroups) as [
  SiteAuditGroup,
  ...SiteAuditGroup[],
];
export const siteAuditGroupLabels: Record<SiteAuditGroup, string> = {
  links: "Broken links",
  alt: "Missing alt text",
  descriptions: "Descriptions",
  speed: "Slow pages",
  unreachable: "Couldn't reach",
  unchecked: "Couldn't check",
};
export function siteAuditGroupOf(kind: SiteAuditIssueKind): SiteAuditGroup {
  return (
    siteAuditGroupIds.find((group) =>
      (siteAuditGroups[group] as readonly string[]).includes(kind),
    ) ?? "links"
  );
}

export const siteAuditIssueSchema = z.object({
  kind: z.enum(siteAuditIssueKinds),
  /** The problem as a sentence: "The link to /pricing-old goes nowhere". */
  message: z.string(),
  /**
   * The block it's in, as the editor's Layers panel names it, with its id
   * and a few words of its text (a button's label) to find it by.
   */
  block: z
    .object({ id: z.string(), name: z.string(), text: z.string().nullable() })
    .nullable(),
  /** The link's address or the image's. */
  target: z.string().nullable(),
  /** A slow page's poor numbers, each a 75th percentile: one problem per page. */
  metrics: z
    .array(
      z.object({
        metric: z.enum(vitalMetrics),
        p75: z.number(),
        samples: z.number().int(),
      }),
    )
    .optional(),
  /** A long description's length. */
  length: z.number().int().optional(),
});
export type SiteAuditIssue = z.infer<typeof siteAuditIssueSchema>;

export const siteAuditPageKinds = [
  "page",
  "translation",
  "header",
  "footer",
  "not-found",
  "overlay",
  "answer",
  "other",
] as const;
export type SiteAuditPageKind = (typeof siteAuditPageKinds)[number];

/** One page's problems: a site page, a translation, an answer, a site part. */
export const siteAuditPageSchema = z.object({
  kind: z.enum(siteAuditPageKinds),
  /** The site page or answer's id; null for a code page (a tool). */
  pageId: z.string().nullable(),
  language: z.string().nullable(),
  title: z.string(),
  /** Its live address; null for the header, footer and overlays. */
  path: z.string().nullable(),
  /** Where to fix it in the app: the page editor or the answer editor. */
  editPath: z.string().nullable(),
  issues: z.array(siteAuditIssueSchema),
  /** Problems on this page left out past `siteAuditLimits.issuesPerPage`. */
  more: z.number().int(),
});
export type SiteAuditPage = z.infer<typeof siteAuditPageSchema>;

/** A published page nobody has changed in `staleDays`. */
export const siteAuditStaleSchema = z.object({
  pageId: z.string(),
  title: z.string(),
  path: z.string(),
  editPath: z.string(),
  /** When its live content last changed. */
  changedAt: z.string(),
  days: z.number().int(),
});
export type SiteAuditStale = z.infer<typeof siteAuditStaleSchema>;

export const siteAuditCountsSchema = z.object({
  links: z.number().int(),
  alt: z.number().int(),
  descriptions: z.number().int(),
  /** Slow pages, each counted once whatever its poor numbers. */
  speed: z.number().int(),
  /** Links to other sites that couldn't be reached. */
  unreachable: z.number().int().default(0),
  /** Pages that couldn't be checked. */
  unchecked: z.number().int(),
  /** Pages not changed in `staleDays`. */
  stale: z.number().int(),
});
export type SiteAuditCounts = z.infer<typeof siteAuditCountsSchema>;

/** What the run log keeps of an audit: when, what it read and the counts. */
export const siteAuditSummarySchema = z.object({
  checkedAt: z.string(),
  staleDays: z.number().int(),
  checked: z.object({
    /** Pages, translations, answers and site parts read. */
    pages: z.number().int(),
    links: z.number().int(),
    images: z.number().int(),
  }),
  counts: siteAuditCountsSchema,
  /** Links to other sites found, every one counted. */
  externalLinks: z.number().int(),
  /** Addresses on other sites checked, each once. */
  externalChecked: z.number().int().default(0),
  /**
   * Addresses on other sites left unchecked: past `siteAuditLimits.externalLinks`,
   * or when the run's time ran short.
   */
  externalSkipped: z.number().int().default(0),
});
export type SiteAuditSummary = z.infer<typeof siteAuditSummarySchema>;

export const siteAuditSchema = siteAuditSummarySchema.extend({
  /** Pages with problems, most first. */
  pages: z.array(siteAuditPageSchema),
  /** Pages to refresh, longest unchanged first. */
  stale: z.array(siteAuditStaleSchema),
  /** Some problems were left out past `siteAuditLimits.issues`. */
  truncated: z.boolean(),
  /** Pages with problems left out of `pages` once the limit was reached. */
  pagesLeftOut: z.number().int(),
});
export type SiteAudit = z.infer<typeof siteAuditSchema>;

/**
 * The first pages and problems of an audit, in its order, the rest counted
 * in `more` and `pagesLeftOut`: what an agent gets, so one tool call stays
 * small. The counts still cover everything.
 */
export function siteAuditExcerpt(
  audit: SiteAudit,
  limits: { pages: number; issues: number; stale: number },
): SiteAudit {
  let room = limits.issues;
  let leftOut = audit.pagesLeftOut;
  let cut = false;
  const pages: SiteAuditPage[] = [];
  for (const page of audit.pages) {
    const kept = page.issues.slice(0, Math.max(0, room));
    if (!kept.length || pages.length >= limits.pages) {
      leftOut++;
      cut = true;
      continue;
    }
    room -= kept.length;
    if (kept.length < page.issues.length) cut = true;
    pages.push({
      ...page,
      issues: kept,
      more: page.more + page.issues.length - kept.length,
    });
  }
  return {
    ...audit,
    pages,
    stale: audit.stale.slice(0, limits.stale),
    truncated: audit.truncated || cut,
    pagesLeftOut: leftOut,
  };
}

/** Problems to fix, the stale-content nudge aside. */
export function siteAuditProblems(counts: SiteAuditCounts) {
  return (
    counts.links +
    counts.alt +
    counts.descriptions +
    counts.speed +
    counts.unreachable +
    counts.unchecked
  );
}

const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** The counts as phrases, problems first: "3 broken links", "1 slow page". */
export function siteAuditPhrases(counts: SiteAuditCounts) {
  return [
    counts.links && counted(counts.links, "broken link"),
    counts.alt &&
      counted(counts.alt, "image without alt text", "images without alt text"),
    counts.descriptions &&
      counted(counts.descriptions, "description to fix", "descriptions to fix"),
    counts.speed && counted(counts.speed, "slow page"),
    counts.unreachable &&
      counted(
        counts.unreachable,
        "link that couldn't be reached",
        "links that couldn't be reached",
      ),
    counts.unchecked &&
      counted(
        counts.unchecked,
        "page that couldn't be checked",
        "pages that couldn't be checked",
      ),
  ].filter((phrase): phrase is string => Boolean(phrase));
}

/**
 * What a run says about the addresses on other sites it left unchecked:
 * past the limit, or when its time ran short. Null when it checked them all.
 */
export function siteAuditSkippedText(summary: SiteAuditSummary) {
  const skipped = summary.externalSkipped;
  if (!skipped) return null;
  const why =
    summary.externalChecked >= siteAuditLimits.externalLinks
      ? `a run checks the first ${siteAuditLimits.externalLinks.toLocaleString("en")}`
      : "the run's time ran short";
  return `${counted(skipped, "address", "addresses")} on other sites ${skipped === 1 ? "wasn't" : "weren't"} checked: ${why}.`;
}

/** One line: "3 broken links · 1 slow page · 2 pages to refresh · 42 pages checked". */
export function siteAuditSummaryText(summary: SiteAuditSummary) {
  const problems = siteAuditPhrases(summary.counts);
  return [
    ...(problems.length ? problems : ["All clear"]),
    ...(summary.counts.stale
      ? [counted(summary.counts.stale, "page to refresh", "pages to refresh")]
      : []),
    `${counted(summary.checked.pages, "page")} checked`,
  ].join(" · ");
}

/** "4.6 s", "620 ms", "0.31": a 75th percentile as people read it. */
export function vitalValueText(metric: VitalMetric, value: number) {
  if (metric === "CLS") return value.toFixed(2);
  if (metric === "INP" || value < 1000)
    return `${Math.round(value).toLocaleString("en")} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

/** A slow page's number as a sentence a person can act on. */
export function slowMetricText(metric: VitalMetric, p75: number) {
  const poor = vitalValueText(metric, vitalThresholds[metric].poor);
  const value = vitalValueText(metric, p75);
  switch (metric) {
    case "LCP":
      return `A quarter of visits wait ${value} or more for the main content (poor is over ${poor})`;
    case "INP":
      return `A quarter of visits wait ${value} or more for a tap or click to answer (poor is over ${poor})`;
    case "CLS":
      return `A quarter of visits see the page jump around by ${value} or more (poor is over ${poor})`;
    default:
      return `A quarter of visits wait ${value} or more for the server (poor is over ${poor})`;
  }
}

/** How long ago, in words: "7 months", "1 year and 2 months". */
export function ageText(days: number) {
  if (days < 60) return counted(days, "day");
  const months = Math.floor(days / 30.44);
  if (months < 12) return counted(months, "month");
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest
    ? `${counted(years, "year")} and ${counted(rest, "month")}`
    : counted(years, "year");
}

/** An audit in progress: pages checked so far of all it will check. */
export const siteAuditProgressSchema = z.object({
  startedAt: z.string(),
  checked: z.number().int(),
  total: z.number().int(),
  /** The admin who pressed Run now; null for the schedule. */
  startedBy: z.string().nullable(),
  trigger: z.enum(automationTriggers),
  /** Once the pages are read: links to other sites checked of those to check. */
  links: z
    .object({ checked: z.number().int(), total: z.number().int() })
    .optional(),
});
export type SiteAuditProgress = z.infer<typeof siteAuditProgressSchema>;

/* The API ---------------------------------------------------------------- */

export const automationRunSchema = z.object({
  id: z.string(),
  recipe: automationRecipeSchema,
  trigger: z.enum(automationTriggers),
  status: z.enum(automationRunStatuses),
  /** One line: "Visitors 1,240 (+12%) …" or "3 pages published". */
  summary: z.string(),
  channels: z.array(automationChannelResultSchema),
  /**
   * The report's numbers, the publishes, or the audit's counts (its
   * problems come from the latest-audit route) or why it couldn't finish.
   */
  output: z.object({
    report: weeklyReportSchema.optional(),
    published: z.array(publishedItemSchema).optional(),
    audit: siteAuditSummarySchema.optional(),
    error: z.string().optional(),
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
  /** The weekly report's or the audit's day and hour; null for event recipes. */
  schedule: automationScheduleSchema.nullable(),
  /** The site audit's stale-content nudge, in days; null for the others. */
  staleDays: z.number().int().nullable(),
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
    /** The site audit only: pages not changed in this many days are listed. */
    staleDays: z
      .number()
      .int()
      .min(siteAuditLimits.staleDaysMin)
      .max(siteAuditLimits.staleDaysMax)
      .optional(),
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
      value.staleDays !== undefined ||
      value.channels !== undefined,
    { message: "Nothing to change" },
  );
export type AutomationUpdate = z.input<typeof automationUpdateSchema>;

/**
 * Admin → Automations' site audit: the latest audit that finished (with its
 * run), the one in progress on any server, and the latest run's failure
 * when it couldn't finish.
 */
export const siteAuditStateSchema = z.object({
  audit: siteAuditSchema.nullable(),
  run: automationRunSchema.nullable(),
  running: siteAuditProgressSchema.nullable(),
  failed: z.object({ at: z.string(), message: z.string() }).nullable(),
});
export type SiteAuditState = z.infer<typeof siteAuditStateSchema>;

/** Run now's answer: the state, and whether an audit was already running. */
export const siteAuditStartSchema = siteAuditStateSchema.extend({
  alreadyRunning: z.boolean(),
});
export type SiteAuditStart = z.infer<typeof siteAuditStartSchema>;
