import { flowRunStatuses } from "@repo/contracts";
import { z } from "zod";

// An automation's editor keeps the People card's filter in the URL: who's
// in it now, done or left, and at which step. A step id typed as digits
// arrives as a number from the router's parser, so it's read back as text.
export const flowSearch = z.object({
  status: z.enum(flowRunStatuses).optional().catch(undefined),
  step: z
    .preprocess(
      (value) => (typeof value === "number" ? String(value) : value),
      z
        .string()
        .regex(/^[a-z0-9-]{1,40}$/)
        .optional(),
    )
    .catch(undefined),
});
export type FlowSearch = z.infer<typeof flowSearch>;
