import { adminReviewStates, reviewKinds } from "@repo/contracts";
import { z } from "zod";

/**
 * Admin → Reviews' address (PRD 129): every review (unless set) or the
 * settings; with every review, what it's of (`kind` for every product or
 * course, `of` for one thing: `product:<id>`, `course:<id>` or
 * `community`), a state, words to find and the page.
 */
export const adminReviewsSearch = z.object({
  view: z.enum(["settings"]).optional().catch(undefined),
  kind: z.enum(reviewKinds).optional().catch(undefined),
  of: z.string().max(120).optional().catch(undefined),
  state: z.enum(adminReviewStates).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
export type AdminReviewsSearch = z.infer<typeof adminReviewsSearch>;
