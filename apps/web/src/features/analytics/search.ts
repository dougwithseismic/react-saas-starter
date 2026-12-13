/*
 * The analytics screen's address (its view, window and what it's narrowed
 * to). Apart from queries.ts: the router reads it for every page, and the
 * analytics queries load with the screen.
 */
import {
  aiCrawlerIntentSchema,
  aiCrawlerProviderSchema,
  analyticsWindowSchema,
  type RevenueWindow,
  revenueWindows,
  type SpeedWindow,
  speedWindows,
  videoKeySchema,
  vitalsDevices,
} from "@repo/contracts";
import { z } from "zod";

export const analyticsSearch = z.object({
  days: analyticsWindowSchema.optional(),
  // Traffic is the default view.
  view: z
    .enum([
      "ai",
      "content",
      "speed",
      "revenue",
      "store",
      "events",
      "ads",
      "newsletter",
      "community",
      "videos",
      "links",
    ])
    .optional()
    .catch(undefined),
  // AI agents view filters (PRD 186).
  aiIntent: aiCrawlerIntentSchema.optional().catch(undefined),
  aiProvider: aiCrawlerProviderSchema.optional().catch(undefined),
  aiBot: z.string().min(1).max(60).optional().catch(undefined),
  aiPath: z.string().startsWith("/").max(300).optional().catch(undefined),
  // The speed view's own window (PRD 69): 7 or 28 days, 28 by default.
  range: z.coerce
    .number()
    .refine((days) => (speedWindows as readonly number[]).includes(days))
    .transform((days) => days as SpeedWindow)
    .optional()
    .catch(undefined),
  device: z.enum(vitalsDevices).optional().catch(undefined),
  // The content view's funnel, narrowed to one landing page.
  page: z.string().startsWith("/").max(300).optional().catch(undefined),
  sort: z.enum(["new", "stale"]).optional().catch(undefined),
  // The newsletter view's credit (PRD 100, part B): last touch by default.
  touch: z.enum(["first"]).optional().catch(undefined),
  // The ads view's open campaign (PRD 103, part B): Meta's campaign id, or
  // "none" for the visits matched to no campaign.
  campaign: z.string().max(100).optional().catch(undefined),
  // The videos view's open video (PRD 132): its key, `youtube:<id>` etc.
  video: videoKeySchema.optional().catch(undefined),
  // That video's curves from one page's views: the page's path.
  videoPage: z.string().max(300).startsWith("/").optional().catch(undefined),
  // The revenue view (PRD 127): its window in months (12 by default), one
  // plan's MRR, and the currency when the site has sold in several.
  months: z.coerce
    .number()
    .refine((months) => (revenueWindows as readonly number[]).includes(months))
    .transform((months) => months as RevenueWindow)
    .optional()
    .catch(undefined),
  plan: z.string().max(60).optional().catch(undefined),
  currency: z.string().max(10).optional().catch(undefined),
});
