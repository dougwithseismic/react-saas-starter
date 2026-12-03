import {
  glossaryImportSourceSchema,
  glossaryLetters,
  glossaryLimits,
  glossaryStatusSchema,
  glossaryViewSchema,
} from "@repo/contracts";
import { z } from "zod";

// The index's search and topic live in the address, so a view can be shared.
export const glossarySearch = z.object({
  q: z.string().trim().max(glossaryLimits.search).optional().catch(undefined),
  topic: z.string().trim().max(100).optional().catch(undefined),
});
export type GlossarySearch = z.infer<typeof glossarySearch>;

// Admin → Glossary keeps its search, filters and selected row in the URL.
export const adminGlossarySearch = z.object({
  q: z.string().max(glossaryLimits.search).optional().catch(undefined),
  status: glossaryStatusSchema.optional().catch(undefined),
  show: glossaryViewSchema.optional().catch(undefined),
  letter: z.enum(glossaryLetters).optional().catch(undefined),
  selected: z.string().max(200).optional().catch(undefined),
});
export type AdminGlossarySearch = z.infer<typeof adminGlossarySearch>;

// Admin → Glossary → Import (part B): where the file comes from.
export const glossaryImportSearch = z.object({
  source: glossaryImportSourceSchema.optional().catch(undefined),
});
