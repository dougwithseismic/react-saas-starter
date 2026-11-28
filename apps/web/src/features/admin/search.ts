import {
  experimentStatusSchema,
  experimentTemplateIdSchema,
  monthSchema,
} from "@repo/contracts";
import { z } from "zod";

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
// The affiliate admin page keeps its tab, statement month, the affiliate it
// shows and the group it shows (or filters by) in the URL.
export const affiliateAdminSearch = z.object({
  tab: z.enum(adminTabs).optional().catch(undefined),
  month: monthSchema.optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
  group: z.string().max(200).optional().catch(undefined),
});

// Admin lists keep the search, the page and the selected row in the URL.
export const adminListSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
});
export type AdminListSearch = z.infer<typeof adminListSearch>;

// The experiments page also keeps its status tab in the URL.
export const experimentListSearch = adminListSearch.extend({
  status: experimentStatusSchema.optional().catch(undefined),
});

// Admin → Docs keeps its search in the URL, like the lists.
export const docsSearch = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
});

// New experiment: a template and page to start from, so other pages can link
// straight to a prepared test.
export const newExperimentSearch = z.object({
  template: experimentTemplateIdSchema.optional().catch(undefined),
  pageId: z.string().max(200).optional().catch(undefined),
});
