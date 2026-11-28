import { joinQuerySchema } from "@repo/contracts";

// /affiliates?group=<slug> is a group's join link and ?invite=<token> an
// invite; both stay in the URL through sign-in, so the form knows which
// group someone is applying to. A malformed one is dropped.
export const affiliateJoinSearch = joinQuerySchema.extend({
  group: joinQuerySchema.shape.group.catch(undefined),
  invite: joinQuerySchema.shape.invite.catch(undefined),
});
