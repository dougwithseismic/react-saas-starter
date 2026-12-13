import {
  agentJobStatusSchema,
  analyticsWindowSchema,
  appEventNameSchema,
  auditActionSchema,
  auditTargetTypeSchema,
  automationRecipeSchema,
  commissionPageSizes,
  commissionSorts,
  commissionStatusSchema,
  docsCoverageKinds,
  eventAudiences,
  experimentSegmentSchema,
  experimentStatusSchema,
  experimentTemplateIdSchema,
  hookRunStatuses,
  jobRunStatuses,
  linkStatRanges,
  mcpRangeSchema,
  mediaKinds,
  mediaLimits,
  mediaUsedFilters,
  monthSchema,
  overlayFits,
  overlayGoals,
  overlayKinds,
  overlaySorts,
  overlayStatuses,
  shortLinkKinds,
  siteAuditGroupIds,
  variantKeySchema,
} from "@repo/contracts";
import { z } from "zod";
import { designCompareSearch } from "../design/compare/search";

export const adminTabs = [
  "overview",
  "applications",
  "affiliates",
  "groups",
  "invites",
  "commissions",
  "statement",
  "payouts",
] as const;
export type AdminTab = (typeof adminTabs)[number];
export const commissionRanges = [
  "this-month",
  "last-month",
  "90-days",
  "custom",
] as const;
export type CommissionRange = (typeof commissionRanges)[number];
const day = z.iso.date();
// The affiliate admin page keeps its tab, statement month, the affiliate it
// shows and the group it shows (or filters by) in the URL. On the
// commissions tab (PRD 86), `selected` is the commission in the drawer and
// the rest is the table's filter, sort and page.
export const affiliateAdminSearch = z.object({
  tab: z.enum(adminTabs).optional().catch(undefined),
  month: monthSchema.optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
  group: z.string().max(200).optional().catch(undefined),
  // One status, picked from the totals (the API takes several).
  status: commissionStatusSchema.optional().catch(undefined),
  affiliate: z.string().max(200).optional().catch(undefined),
  tag: z.string().max(100).optional().catch(undefined),
  range: z.enum(commissionRanges).optional().catch(undefined),
  from: day.optional().catch(undefined),
  to: day.optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  sort: z.enum(commissionSorts).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  size: z.coerce
    .number()
    .refine((size) => (commissionPageSizes as readonly number[]).includes(size))
    .optional()
    .catch(undefined),
});
export type AffiliateAdminSearch = z.infer<typeof affiliateAdminSearch>;

// Admin lists keep the search, the page and the selected row in the URL.
export const adminListSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
});
export type AdminListSearch = z.infer<typeof adminListSearch>;

// Admin → Subscriptions (PRD 165, PRD 176): list, Retention & Dunning, or Payment Providers tab.
export const adminSubscriptionsSearch = adminListSearch.extend({
  tab: z
    .enum(["subscriptions", "retention", "providers"])
    .optional()
    .catch(undefined),
});
export type AdminSubscriptionsSearch = z.infer<typeof adminSubscriptionsSearch>;

// Admin → Links (PRD 148): the search, one tag, the archived links instead
// of the live ones, and the QR grid instead of the table.
export const linksSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  tag: z.string().max(40).optional().catch(undefined),
  archived: z
    .union([z.literal(true), z.literal("true")])
    .transform(() => true as const)
    .optional()
    .catch(undefined),
  layout: z.enum(["grid"]).optional().catch(undefined),
  // The site's own links or affiliates' (PRD 148 part C2); both unless set.
  kind: z.enum(shortLinkKinds).optional().catch(undefined),
});
// A link's stats: the range, 30 days unless set.
export const linkStatsSearch = z.object({
  range: z.enum(linkStatRanges).optional().catch(undefined),
});

// Agents → Analytics (PRD 113): the view (Overview unless set; Intents and
// Missing are part B's), the range (7 days unless set), the harness it's
// filtered to, the tool in the drawer (or, on Sessions, the tool sessions
// called), the open session and the Tools table's order (most calls unless
// set).
export const agentAnalyticsViews = [
  "tools",
  "clients",
  "sessions",
  "intents",
  "missing",
] as const;
export const mcpToolSorts = ["errors", "p95", "name"] as const;
export type McpToolSort = (typeof mcpToolSorts)[number];
export const agentAnalyticsSearch = z.object({
  view: z.enum(agentAnalyticsViews).optional().catch(undefined),
  range: mcpRangeSchema.optional().catch(undefined),
  harness: z.string().max(120).optional().catch(undefined),
  tool: z.string().max(100).optional().catch(undefined),
  session: z.string().max(100).optional().catch(undefined),
  sort: z.enum(mcpToolSorts).optional().catch(undefined),
});
export type AgentAnalyticsSearch = z.infer<typeof agentAnalyticsSearch>;

// Agents → Jobs (PRD 152): the run log's status filter (every job unless
// set) and the job open in the inspector.
export const agentJobsSearch = z.object({
  status: agentJobStatusSchema.optional().catch(undefined),
  job: z.string().max(200).optional().catch(undefined),
});
export type AgentJobsSearch = z.infer<typeof agentJobsSearch>;

// A page's history (PRD 81, part A), in Admin → Pages and the editor: open,
// the version shown, what it's compared with (the draft, unless "live") and
// the width both are shown at (desktop, unless set).
export const pageHistorySearch = z.object({
  history: z.boolean().optional().catch(undefined),
  version: z.string().max(200).optional().catch(undefined),
  against: z.enum(["live"]).optional().catch(undefined),
  device: z.enum(["tablet", "phone"]).optional().catch(undefined),
});
export type PageHistorySearch = z.infer<typeof pageHistorySearch>;
/** Merged into the URL's search to close the history. */
export const closedHistory = {
  history: undefined,
  version: undefined,
  against: undefined,
  device: undefined,
} satisfies Record<keyof PageHistorySearch, undefined>;
/** How a list of pages shows them (PRD 107, part B): rows, or a grid of previews. */
export const pagesLayout = z.enum(["grid"]).optional().catch(undefined);
/** A folder of pages shown alone: "blog", "docs/guides". */
export const pagesFolder = z.string().max(300).optional().catch(undefined);
export const pagesSearch = adminListSearch.extend({
  ...pageHistorySearch.shape,
  layout: pagesLayout,
  folder: pagesFolder,
});
export type PagesSearch = z.infer<typeof pagesSearch>;

/** A list's Designs tab: the designs its items' pages use (PRD 155, 156). */
const designsTab = z.enum(["designs"]).optional().catch(undefined);

/** Admin → Courses: the search, or the Designs tab (PRD 156, part C2). */
export const adminCoursesSearch = adminListSearch.extend({ tab: designsTab });

/**
 * Admin → Events (PRD 147, part A): the search, rows or a grid of covers,
 * which events (upcoming, unless set) and who they're for.
 */
export const adminEventsShows = ["upcoming", "past", "drafts"] as const;
export type AdminEventsShow = (typeof adminEventsShows)[number];
export const adminEventsSearch = adminListSearch.extend({
  // The Designs tab (PRD 155, part C).
  tab: designsTab,
  layout: pagesLayout,
  show: z.enum(adminEventsShows).optional().catch(undefined),
  audience: z.enum(eventAudiences).optional().catch(undefined),
});
export type AdminEventsSearch = z.infer<typeof adminEventsSearch>;
/** An event's page in Admin → Events: editing it, or who registered. */
export const adminEventSearch = z.object({
  tab: z.enum(["people", "tickets", "report"]).optional().catch(undefined),
  // The People tab's filters (PRD 147, part C1), as its CSV takes them.
  q: z.string().max(200).optional().catch(undefined),
  tier: z.string().max(100).optional().catch(undefined),
  in: z.enum(["yes", "no"]).optional().catch(undefined),
});

/** The new-overlay gallery's filters: what it's for and how it shows. */
// In the order the gallery groups them (PRD 95), then the blanks.
export const overlayGalleryGoals = [
  "list",
  "ask",
  "convert",
  "announce",
  "engage",
  "shop",
  "blank",
] as const satisfies readonly ((typeof overlayGoals)[number] | "blank")[];
export const overlayGallerySearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  goal: z.enum(overlayGalleryGoals).optional().catch(undefined),
  kind: z.enum(overlayKinds).optional().catch(undefined),
  fit: z.enum(overlayFits).optional().catch(undefined),
});
export type OverlayGallerySearch = z.infer<typeof overlayGallerySearch>;

// Admin → Overlays' cards (PRD 88, part C): filtered by status, kind and
// goal, searched and sorted, all in the URL.
export const overlayListSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  status: z.enum(overlayStatuses).optional().catch(undefined),
  kind: z.enum(overlayKinds).optional().catch(undefined),
  goal: z.enum(overlayGoals).optional().catch(undefined),
  sort: z.enum(overlaySorts).optional().catch(undefined),
});
export type OverlayListSearch = z.infer<typeof overlayListSearch>;

// An overlay's results page: its window, 30 days by default.
export const overlayResultsSearch = z.object({
  days: analyticsWindowSchema.optional(),
});

// Admin → Audit filters by action, by what was changed and by who changed
// it, so a user's inspector can link straight to their history.
export const auditSearch = adminListSearch.extend({
  action: auditActionSchema.optional().catch(undefined),
  targetType: auditTargetTypeSchema.optional().catch(undefined),
  targetId: z.string().max(200).optional().catch(undefined),
  actorId: z.string().max(200).optional().catch(undefined),
});
export type AuditSearch = z.infer<typeof auditSearch>;

export const experimentSortKeys = [
  "name",
  "page",
  "status",
  "best",
  "visitors",
  "rate",
  "duration",
  "updated",
] as const;
export type ExperimentSortKey = (typeof experimentSortKeys)[number];

// The experiments page also keeps its status tab and sort in the URL. No
// sort means the most recently changed first.
export const experimentListSearch = adminListSearch.extend({
  status: experimentStatusSchema.optional().catch(undefined),
  sort: z.enum(experimentSortKeys).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
});

// Admin → Docs keeps its search in the URL, like the lists.
export const docsSearch = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
});

// Admin → Docs → Coverage (PRD 117): the kind whose gaps are on show.
export const docsCoverageSearch = z.object({
  kind: z.enum(docsCoverageKinds).optional().catch(undefined),
});

// Admin → Media (PRD 75): the filters, grid or list, and the open file.
export const mediaSearch = adminListSearch.extend({
  kind: z.enum(mediaKinds).optional().catch(undefined),
  /** "" is the files in no folder. */
  folder: z.string().max(mediaLimits.folder).optional().catch(undefined),
  missingAlt: z.boolean().optional().catch(undefined),
  /** In use somewhere, or not (PRD 131). */
  used: z.enum(mediaUsedFilters).optional().catch(undefined),
  /** The bin instead of the library. */
  bin: z.boolean().optional().catch(undefined),
  view: z.enum(["grid", "list"]).optional().catch(undefined),
});
export type MediaSearch = z.infer<typeof mediaSearch>;

// Admin → Automations (PRD 82): the recipe that's open, and which of the
// site audit's findings show (part B).
export const automationsSearch = z.object({
  recipe: automationRecipeSchema.optional().catch(undefined),
  issues: z
    .enum([...siteAuditGroupIds, "stale"])
    .optional()
    .catch(undefined),
});

// Admin → Integrations (PRD 67): the endpoint whose deliveries are open.
export const integrationsSearch = z.object({
  endpoint: z.string().max(200).optional().catch(undefined),
});

export const developerTabs = [
  "hooks",
  "jobs",
  "workers",
  "delivery",
  "guards",
  "extensions",
  "api-keys",
  "security",
  "platform",
] as const;
export type DeveloperTab = (typeof developerTabs)[number];

// Admin → Developers (PRD 105, PRD 157): active tab, the hook run that's
// open, and the runs' filters; the job runs' filters and the outbox's.
export const developersSearch = z.object({
  tab: z.enum(developerTabs).optional().catch(undefined),
  run: z.string().max(200).optional().catch(undefined),
  event: appEventNameSchema.optional().catch(undefined),
  status: z.enum(hookRunStatuses).optional().catch(undefined),
  job: z.string().max(100).optional().catch(undefined),
  jobStatus: z.enum(jobRunStatuses).optional().catch(undefined),
  outbox: appEventNameSchema.optional().catch(undefined),
  /** The event open in the delivery log. */
  log: z.string().max(200).optional().catch(undefined),
});

// New experiment: a template and page to start from, so other pages can link
// straight to a prepared test.
export const newExperimentSearch = z.object({
  template: experimentTemplateIdSchema.optional().catch(undefined),
  pageId: z.string().max(200).optional().catch(undefined),
  /** A test of one product's store page (PRD 93, part D2), and its slug. */
  productId: z.string().max(100).optional().catch(undefined),
  product: z.string().max(200).optional().catch(undefined),
});

/**
 * An experiment's page: which audience split the results show (PRD 44), or
 * the short links its visitors came by (PRD 149).
 */
export const experimentSearch = z.object({
  segment: z
    .enum([...experimentSegmentSchema.options, "link"])
    .optional()
    .catch(undefined),
});

// Compare variants: the variant on each side and the width they're shown at,
// as Compare (PRD 110) names widths. Left out, the control is on the left,
// the next variant on the right, at a desktop width. `device` is what older
// links said instead of a width.
export const compareSearch = z.object({
  left: variantKeySchema.optional().catch(undefined),
  right: variantKeySchema.optional().catch(undefined),
  width: designCompareSearch.shape.width,
  device: z.enum(["mobile"]).optional().catch(undefined),
});
