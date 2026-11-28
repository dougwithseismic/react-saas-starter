import { answerStatusSchema } from "@repo/contracts";
import { z } from "zod";

export const answersAdminTabs = ["answers", "authors", "topics"] as const;
export type AnswersAdminTab = (typeof answersAdminTabs)[number];

// Admin → Answers keeps its tab, search, status filter and the selected row
// in the URL.
export const adminAnswersSearch = z.object({
  tab: z.enum(answersAdminTabs).optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  status: answerStatusSchema.optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
});
export type AdminAnswersSearch = z.infer<typeof adminAnswersSearch>;
