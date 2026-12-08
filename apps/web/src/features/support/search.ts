import { supportRatingScoreSchema } from "@repo/contracts";
import { z } from "zod";

/**
 * The app's Support page's address (PRD 140, part B1): words searched in
 * the help. The open conversation is in the path
 * (`/account/support/$conversationId`), a new one at `/account/support/new`.
 * `rate` is a reply email's "How did we do?" answer (PRD 143), and
 * `rateFor` the conversation it's for: picked on arrival when that's the
 * conversation open, taken off the address, recorded only when sent.
 */
export const appSupportSearch = z.object({
  q: z.string().max(100).optional().catch(undefined),
  rate: supportRatingScoreSchema.optional().catch(undefined),
  rateFor: z.string().max(100).optional().catch(undefined),
});
export type AppSupportSearch = z.infer<typeof appSupportSearch>;
