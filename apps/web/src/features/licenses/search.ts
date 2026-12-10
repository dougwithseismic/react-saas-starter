import { licenseStatuses } from "@repo/contracts";
import { z } from "zod";

/** Admin → Store → Licenses keeps its search, status filter and page in the URL. */
export const adminLicensesSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  status: z.enum(licenseStatuses).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).optional().catch(undefined),
});
export type AdminLicensesSearch = z.infer<typeof adminLicensesSearch>;
