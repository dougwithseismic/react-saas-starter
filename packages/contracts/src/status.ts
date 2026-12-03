import { z } from "zod";

/**
 * The status page (PRD 72): what the server checks once a minute, how each
 * check reads to a visitor, and the incidents admins post. The public shape
 * carries states, dates and the notes admins wrote, nothing else: no error
 * text, no people.
 */
export const statusComponentInfo = {
  api: { name: "API", description: "The server that answers the app." },
  database: { name: "Database", description: "Where the data is kept." },
  web: { name: "Website", description: "The site and the app's pages." },
  email: { name: "Email", description: "Sign-in links, receipts and notices." },
  billing: { name: "Payments", description: "Checkout and subscriptions." },
} as const;
export type StatusComponentId = keyof typeof statusComponentInfo;
export const statusComponentIds = Object.keys(statusComponentInfo) as [
  StatusComponentId,
  ...StatusComponentId[],
];

export const statusLimits = {
  /** Failed checks in a row before a component shows as degraded. */
  failuresToDegrade: 2,
  /** Days of uptime bars per component. */
  days: 90,
  /** Days the per-minute checks are kept; the daily counts stay. */
  minuteRowDays: 7,
  /** Resolved incidents the page lists. */
  recentIncidents: 10,
  /** Incident updates in the feed. */
  feedItems: 50,
  title: 120,
  message: 2000,
} as const;

/** The incidents as RSS, served by the API at the site's own address. */
export const statusFeedPath = "/status/rss.xml";
/** The status page's address on the site. */
export const statusPagePath = "/status";
/** An incident's anchor on the status page: /status#incident-…. */
export const incidentAnchor = (id: string) => `incident-${id}`;

const statusStates = ["up", "degraded"] as const;
/**
 * A check's state in Admin → Status: "off" is email or payments with none
 * of their settings set, switched off on purpose, so it's left off the
 * public page rather than shown as broken.
 */
const statusCheckStates = ["up", "degraded", "off"] as const;
export type StatusCheckState = (typeof statusCheckStates)[number];

export const incidentImpacts = ["minor", "major"] as const;
export const incidentStatuses = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
] as const;
export type IncidentStatus = (typeof incidentStatuses)[number];
/** The statuses an update can set; resolving is its own action. */
export const openIncidentStatuses = [
  "investigating",
  "identified",
  "monitoring",
] as const;
export const incidentStatusLabels: Record<IncidentStatus, string> = {
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

const statusDaySchema = z.object({
  date: z.iso.date(),
  /** Share of the day's minutes that passed, 0 to 1; null before checks began. */
  uptime: z.number().min(0).max(1).nullable(),
});
export type StatusDay = z.infer<typeof statusDaySchema>;

const statusComponentSchema = z.object({
  id: z.enum(statusComponentIds),
  name: z.string(),
  description: z.string(),
  state: z.enum(statusStates),
  /** When it last changed state. */
  since: z.string().nullable(),
  /** Uptime over the days shown, 0 to 1; null before any check. */
  uptime: z.number().min(0).max(1).nullable(),
  /** Oldest first, ending today (UTC). */
  days: z.array(statusDaySchema),
});
export type StatusComponent = z.infer<typeof statusComponentSchema>;

const incidentUpdateSchema = z.object({
  id: z.string(),
  status: z.enum(incidentStatuses),
  message: z.string(),
  createdAt: z.string(),
});

export const incidentSchema = z.object({
  id: z.string(),
  title: z.string(),
  impact: z.enum(incidentImpacts),
  status: z.enum(incidentStatuses),
  components: z.array(z.enum(statusComponentIds)),
  createdAt: z.string(),
  updatedAt: z.string(),
  resolvedAt: z.string().nullable(),
  /** Newest first. */
  updates: z.array(incidentUpdateSchema),
});
export type Incident = z.infer<typeof incidentSchema>;

export const statusSchema = z.object({
  overall: z.object({
    state: z.enum(["operational", "degraded", "outage"]),
    text: z.string(),
  }),
  components: z.array(statusComponentSchema),
  incidents: z.object({
    open: z.array(incidentSchema),
    recent: z.array(incidentSchema),
  }),
  /** When the last check ran; null before the first. */
  checkedAt: z.string().nullable(),
});
export type Status = z.infer<typeof statusSchema>;

/** The overall line alone, for the site footer's dot. */
export const statusSummarySchema = statusSchema.shape.overall;
export type StatusSummary = z.infer<typeof statusSummarySchema>;

// Admin → Status: the public view plus why each check failed.
export const adminStatusSchema = statusSchema.extend({
  checks: z.array(
    z.object({
      id: z.enum(statusComponentIds),
      state: z.enum(statusCheckStates),
      failures: z.number().int(),
      detail: z.string().nullable(),
      lastCheckedAt: z.string().nullable(),
    }),
  ),
});
export type AdminStatus = z.infer<typeof adminStatusSchema>;

export const incidentIdSchema = z.string().min(1).max(200);

const message = z
  .string()
  .trim()
  .min(1, "Write what's happening")
  .max(statusLimits.message);

export const incidentInputSchema = z.object({
  title: z.string().trim().min(1, "Give it a title").max(statusLimits.title),
  impact: z.enum(incidentImpacts).default("minor"),
  components: z
    .array(z.enum(statusComponentIds))
    .max(statusComponentIds.length)
    .default([]),
  status: z.enum(openIncidentStatuses).default("investigating"),
  message,
});
export type IncidentInput = z.input<typeof incidentInputSchema>;

export const incidentUpdateInputSchema = z.object({
  status: z.enum(openIncidentStatuses),
  message,
});
export type IncidentUpdateInput = z.infer<typeof incidentUpdateInputSchema>;

export const incidentResolveInputSchema = z.object({ message });
export type IncidentResolveInput = z.infer<typeof incidentResolveInputSchema>;

/** Uptime as it reads on /status and in Admin → Status: 99.95%, or 100%. */
export function uptimeText(share: number) {
  const value = share * 100;
  return value >= 99.995 ? "100%" : `${value.toFixed(2)}%`;
}

/** The overall line from the components' states and the open incidents. */
export function overallStatus(
  components: Pick<StatusComponent, "state">[],
  open: Pick<Incident, "impact">[],
): Status["overall"] {
  const degraded = components.filter((c) => c.state === "degraded").length;
  if (open.some((incident) => incident.impact === "major"))
    return { state: "outage", text: "Major outage" };
  if (degraded > 0 || open.length > 0)
    return {
      state: "degraded",
      text:
        degraded > 1
          ? "Some systems are degraded"
          : degraded === 1
            ? "One system is degraded"
            : "We're looking into an issue",
    };
  return { state: "operational", text: "All systems operational" };
}
