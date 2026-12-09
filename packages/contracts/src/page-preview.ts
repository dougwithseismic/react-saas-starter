/*
 * Preview links and scheduled publishing (PRD 81, part B). A preview link
 * shows a page's draft to anyone who has it, until it expires or is
 * revoked; a schedule publishes or unpublishes a page at a time, as the
 * admin who set it.
 */
import { z } from "zod";
import { linkTermSchema } from "./link-term.js";
import { mediaManifestSchema } from "./media.js";
import { isPartSlug } from "./overlays.js";
import { publicPageSchema, sitePaywallSchema } from "./pages.js";
import { siteStylesSchema } from "./site-styles.js";

export const previewLinkLimits = {
  /** How long a new link lasts, in days. */
  expiryDays: [1, 7, 30] as const,
  defaultDays: 7,
  /** Live (unexpired, unrevoked) links per page. */
  livePerPage: 20,
  /** Random bytes in a token: 43 base64url characters. */
  tokenBytes: 32,
  /** Days an expired or revoked link is kept, answering 410, before it goes. */
  keepClosedDays: 30,
};
export type PreviewExpiryDays = (typeof previewLinkLimits.expiryDays)[number];

/** Where a preview link opens. */
export const previewFolder = "preview";
export const previewPath = (token: string) => `/${previewFolder}/${token}`;
export const previewTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "That isn't a preview link");
/** The token in a preview address, or null when the address isn't one. */
export function previewTokenOf(path: string) {
  const match = /^\/preview\/([^/?#]+)\/?$/.exec(path);
  return match?.[1] ?? null;
}

/**
 * How long a link has left, in words: "Expires in 6 days", "Expires in 3
 * hours", "Expires in under an hour", or "Expired". Rounded, so a link made
 * for 30 days says 30, not 29, a moment later.
 */
export function previewExpiryCopy(expiresAt: string, now = Date.now()) {
  const left = Date.parse(expiresAt) - now;
  if (!(left > 0)) return "Expired";
  const hour = 3_600_000;
  if (left < hour) return "Expires in under an hour";
  const hours = Math.round(left / hour);
  if (hours < 48) return `Expires in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `Expires in ${Math.round(left / (24 * hour))} days`;
}

/**
 * Pages a link can preview: not the header, footer or an overlay. Those
 * show inside every preview, or have no page of their own.
 */
export const isPreviewablePage = (slug: string) => !isPartSlug(slug);

const person = z.object({ id: z.string(), name: z.string() }).nullable();

export const pagePreviewLinkSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  // Who made it; null once their account is gone.
  createdBy: person,
  // A compare share link (PRD 110, part B): the two sides it shows, as
  // compare's side ids. It never opens the draft on its own.
  compare: z.object({ before: z.string(), after: z.string() }).optional(),
});
export type PagePreviewLink = z.infer<typeof pagePreviewLinkSchema>;

/** A page's live links, newest first. Expired and revoked ones are left out. */
export const pagePreviewLinkListSchema = z.object({
  links: z.array(pagePreviewLinkSchema),
  limit: z.number().int(),
});
export type PagePreviewLinkList = z.infer<typeof pagePreviewLinkListSchema>;

export const pagePreviewLinkCreateSchema = z.object({
  expiresInDays: z
    .union([z.literal(1), z.literal(7), z.literal(30)])
    .default(previewLinkLimits.defaultDays as PreviewExpiryDays),
});
export type PagePreviewLinkCreate = z.input<typeof pagePreviewLinkCreateSchema>;

/** A new link: the only time its token is ever sent. */
export const pagePreviewLinkCreatedSchema = z.object({
  link: pagePreviewLinkSchema,
  token: z.string(),
  // `/preview/<token>` (a compare's `/preview/compare/<token>`), on the
  // site's own origin.
  path: z.string(),
});
export type PagePreviewLinkCreated = z.infer<
  typeof pagePreviewLinkCreatedSchema
>;

/**
 * What a preview link opens: the page's draft between the header's and
 * footer's drafts, as the editor's canvas shows them. `publishedAt` holds
 * each draft's last save.
 */
export const pagePreviewSchema = z.object({
  page: publicPageSchema,
  header: publicPageSchema.nullable(),
  footer: publicPageSchema.nullable(),
  expiresAt: z.string(),
  media: mediaManifestSchema.optional(),
  // Members-only content (PRD 94), as a site page carries it.
  paywalled: z.boolean().optional(),
  paywalls: z.array(sitePaywallSchema).optional(),
  // The glossary terms the draft mentions or links (PRD 96).
  terms: z.array(linkTermSchema).optional(),
  // The draft site styles (PRD 77), the canvas's own, left out while they
  // are the template's. Visitors' pages carry the published ones only.
  styles: siteStylesSchema.optional(),
});
export type PagePreview = z.infer<typeof pagePreviewSchema>;

export const pageScheduleActions = ["publish", "unpublish"] as const;
export type PageScheduleAction = (typeof pageScheduleActions)[number];

export const pageScheduleLimits = {
  /** How far ahead a time must be. */
  leadMs: 60_000,
  /** How far ahead a time may be. */
  aheadDays: 365,
};

export const pageScheduleSchema = z.object({
  action: z.enum(pageScheduleActions),
  at: z.string(),
  // Who scheduled it, and so who it publishes as; null once they're gone.
  scheduledBy: person,
  // Set when it was due and refused; it isn't tried again.
  failedAt: z.string().nullable(),
  failure: z.string().nullable(),
  // A publish's components (PRD 78) to publish with it, as Publish asks.
  components: z.array(z.string()),
});
export type PageSchedule = z.infer<typeof pageScheduleSchema>;

export const pageSchedulesSchema = z.object({
  publish: pageScheduleSchema.nullable(),
  unpublish: pageScheduleSchema.nullable(),
});
export type PageSchedules = z.infer<typeof pageSchedulesSchema>;

export const pageScheduleInputSchema = z.object({
  action: z.enum(pageScheduleActions),
  at: z.string().datetime({ offset: true }),
  /**
   * For a publish: the components (PRD 78) its instances use to publish
   * with it when it runs, as Publish asks. One no longer on the page then,
   * or deleted, is left out. Left out, it publishes the page alone, even
   * when the schedule it moves had some.
   */
  components: z.array(z.string().min(1).max(200)).max(50).optional(),
});
export type PageScheduleInput = z.infer<typeof pageScheduleInputSchema>;

/**
 * Why a time can't be scheduled, or null when it can: the browser says it
 * before sending and the server refuses it. `live` is whether the page is
 * published now; `publishAt` and `unpublishAt` are what it has scheduled.
 */
export function scheduleProblem(
  { action, at }: PageScheduleInput,
  {
    now = Date.now(),
    live,
    publishAt = null,
    unpublishAt = null,
  }: {
    now?: number;
    live: boolean;
    publishAt?: string | null;
    unpublishAt?: string | null;
  },
) {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "Pick a date and time";
  if (time < now + pageScheduleLimits.leadMs)
    return "Pick a time at least a minute from now";
  if (time > now + pageScheduleLimits.aheadDays * 24 * 60 * 60_000)
    return "Pick a time within a year";
  if (action === "unpublish" && !live) {
    if (!publishAt)
      return "This page isn't live. Schedule a publish first, or publish it now.";
    if (Date.parse(publishAt) >= time)
      return "Pick a time after the page's scheduled publish";
  }
  // A draft page taken down before it goes up would stay down.
  if (
    action === "publish" &&
    !live &&
    unpublishAt &&
    Date.parse(unpublishAt) <= time
  )
    return "Pick a time before the page's scheduled unpublish, or cancel that first";
  return null;
}
