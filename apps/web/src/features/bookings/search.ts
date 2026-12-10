import { z } from "zod";

/**
 * Admin → Bookings keeps its tab (bookings, the types, the hours) and the
 * list's upcoming or past in the URL.
 */
export const adminBookingsSearch = z.object({
  tab: z.enum(["types", "hours"]).optional().catch(undefined),
  when: z.enum(["past"]).optional().catch(undefined),
});
export type AdminBookingsSearch = z.infer<typeof adminBookingsSearch>;
