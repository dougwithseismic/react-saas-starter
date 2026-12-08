import { z } from "zod";

/**
 * The app's Support page's address (PRD 140, part B1): words searched in
 * the help. The open conversation is in the path
 * (`/account/support/$conversationId`), a new one at `/account/support/new`.
 */
export const appSupportSearch = z.object({
  q: z.string().max(100).optional().catch(undefined),
});
export type AppSupportSearch = z.infer<typeof appSupportSearch>;
