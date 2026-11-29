import { z } from "zod";

/**
 * Admin → Setup (PRD 47): what a fresh deploy has working and what still
 * needs a variable or a step. Secrets are only ever reported as set or not.
 */
export const setupStatuses = ["done", "missing", "optional"] as const;
export const setupGroups = [
  "Basics",
  "Payments",
  "Email",
  "Sign-in",
  "Site",
  "Agents",
] as const;

export const setupItemSchema = z.object({
  id: z.string(),
  group: z.enum(setupGroups),
  title: z.string(),
  // done: working. missing: needed before real users. optional: an extra.
  status: z.enum(setupStatuses),
  // What's true now, in a few words ("Test mode", "3 of 4 templates set").
  detail: z.string(),
  // What users get once it's done.
  unlocks: z.string(),
  // The next step while it isn't done.
  step: z.string().nullable(),
  // The handbook page and heading that explain it.
  handbook: z
    .object({ slug: z.string(), heading: z.string().nullable() })
    .nullable(),
});
export type SetupItem = z.infer<typeof setupItemSchema>;

export const setupChecklistSchema = z.object({
  items: z.array(setupItemSchema),
  done: z.number().int(),
  missing: z.number().int(),
});
export type SetupChecklist = z.infer<typeof setupChecklistSchema>;
