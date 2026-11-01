import { monthSchema } from "@repo/contracts";
import { z } from "zod";

export const adminTabs = [
  "applications",
  "affiliates",
  "commissions",
  "statement",
  "payouts",
] as const;
export type AdminTab = (typeof adminTabs)[number];
// The affiliate admin page keeps its tab and statement month in the URL.
export const affiliateAdminSearch = z.object({
  tab: z.enum(adminTabs).optional().catch(undefined),
  month: monthSchema.optional().catch(undefined),
});
