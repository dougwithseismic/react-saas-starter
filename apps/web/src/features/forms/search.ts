import { formScreenKinds } from "@repo/contracts";
import { z } from "zod";

export const formTabs = [
  "build",
  "settings",
  "connect",
  "submissions",
  "results",
] as const;
export type FormTab = (typeof formTabs)[number];

export const submissionFilters = [
  "inbox",
  "starred",
  "new",
  "archived",
  "spam",
  "all",
] as const;
export type SubmissionFilter = (typeof submissionFilters)[number];

export const submissionRanges = ["7", "30", "90"] as const;

/**
 * A form's page keeps its tab, the Build tab's screen (PRD 87, part A), the
 * inbox's filter, search, page, date range, overlay and open submission,
 * and the results window in the URL.
 */
export const formSearch = z.object({
  tab: z.enum(formTabs).optional().catch(undefined),
  screen: z.enum(formScreenKinds).optional().catch(undefined),
  status: z.enum(submissionFilters).optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  range: z.enum(submissionRanges).optional().catch(undefined),
  open: z.string().max(200).optional().catch(undefined),
  days: z
    .union([z.literal(7), z.literal(30), z.literal(90)])
    .optional()
    .catch(undefined),
  // Only the answers sent from inside this overlay, by its id (PRD 88, part C).
  overlay: z.string().max(200).optional().catch(undefined),
});
export type FormSearch = z.infer<typeof formSearch>;

export const newFormSearch = z.object({
  template: z.string().max(40).optional().catch(undefined),
});
