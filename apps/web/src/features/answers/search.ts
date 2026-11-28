import { answerLimits } from "@repo/contracts";
import { z } from "zod";

// The library's search lives in the address, so a search can be shared.
export const answersSearch = z.object({
  q: z.string().trim().max(answerLimits.search).optional().catch(undefined),
});
export type AnswersSearch = z.infer<typeof answersSearch>;
