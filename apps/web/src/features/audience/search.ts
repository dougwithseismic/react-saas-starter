import {
  enquiryStatusSchema,
  isToolResultPath,
  subscriberStatusSchema,
} from "@repo/contracts";
import { z } from "zod";
import { adminListSearch } from "../admin/search";

/** A path on this site, never another's ("//host", "/\\host"). */
const isSitePath = (path: string) => /^\/(?![/\\])[!-[\]-~]*$/.test(path);

// The emails' links carry their token in the query. A confirm link sent with
// a tool's result or from a paywall also says where to go next: only ever an
// address on this site. A paywall's carries the browser its confirmation
// opens for good (`open`, signed by the server).
export const emailLinkSearch = z.object({
  token: z.string().max(200).optional().catch(undefined),
  next: z
    .string()
    .max(700)
    .refine((path) => isToolResultPath(path) || isSitePath(path))
    .optional()
    .catch(undefined),
  open: z.string().min(16).max(200).optional().catch(undefined),
});

export const audienceTabs = ["subscribers", "enquiries", "downloads"] as const;
export type AudienceTab = (typeof audienceTabs)[number];

// Admin → Audience keeps its tab, filters, page and open row in the URL.
// `status` is a subscriber's or an enquiry's, by tab.
export const audienceSearch = adminListSearch.extend({
  tab: z.enum(audienceTabs).optional().catch(undefined),
  status: z
    .union([subscriberStatusSchema, enquiryStatusSchema])
    .optional()
    .catch(undefined),
  source: z.string().max(60).optional().catch(undefined),
});
export type AudienceSearch = z.infer<typeof audienceSearch>;
