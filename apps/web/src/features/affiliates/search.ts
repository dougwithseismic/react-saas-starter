import { z } from "zod";

// /affiliates?group=<slug> is a group's join link and ?invite=<token> an
// invite; both stay in the URL through sign-in, so the form knows which
// group someone is applying to.
export const affiliateJoinSearch = z.object({
  group: z.string().trim().toLowerCase().max(40).optional().catch(undefined),
  invite: z.string().trim().max(100).optional().catch(undefined),
});
export type AffiliateJoinSearch = z.infer<typeof affiliateJoinSearch>;
