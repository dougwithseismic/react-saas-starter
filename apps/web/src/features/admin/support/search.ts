import { supportInboxFilters, supportReportDaysSchema } from "@repo/contracts";
import { z } from "zod";

/**
 * Admin → Support's address (PRD 140): which conversations the list shows
 * (Open unless set; Mine, Unassigned or a teammate's id; words to find),
 * the open conversation in the path (`/admin/support/$conversationId`),
 * and on a narrow screen whether the customer's panel is the view.
 */
export const adminSupportSearch = z.object({
  status: z.enum(supportInboxFilters).optional().catch(undefined),
  assignee: z.string().max(100).optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  panel: z.literal("customer").optional().catch(undefined),
});
export type AdminSupportSearch = z.infer<typeof adminSupportSearch>;

/** Support → Reports' range (PRD 143, part B1): 7, 30 or 90 days, else 30. */
export const adminSupportReportsSearch = z.object({
  days: supportReportDaysSchema,
});
export type AdminSupportReportsSearch = z.infer<
  typeof adminSupportReportsSearch
>;
