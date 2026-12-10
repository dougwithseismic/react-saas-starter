import { z } from "zod";

/**
 * Admin → Bookings keeps its tab (bookings, the types, the packages, the
 * hours), the list's upcoming or past, and the package whose buyers are
 * open in the URL.
 */
export const adminBookingsSearch = z.object({
  tab: z.enum(["types", "packages", "hours"]).optional().catch(undefined),
  when: z.enum(["past"]).optional().catch(undefined),
  package: z.string().min(1).max(100).optional().catch(undefined),
});
export type AdminBookingsSearch = z.infer<typeof adminBookingsSearch>;
