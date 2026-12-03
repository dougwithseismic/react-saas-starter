import { adminCommentStates, commentTargetKinds } from "@repo/contracts";
import { z } from "zod";

/**
 * Admin → Comments' address (PRD 101, part B): the queue (unless set),
 * every comment, or the settings; with every comment, a state, lessons or
 * posts, and words to find.
 */
export const adminCommentsSearch = z.object({
  view: z.enum(["queue", "all", "settings"]).optional().catch(undefined),
  state: z.enum(adminCommentStates).optional().catch(undefined),
  kind: z.enum(commentTargetKinds).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
});
export type AdminCommentsSearch = z.infer<typeof adminCommentsSearch>;
