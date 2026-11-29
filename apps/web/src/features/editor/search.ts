import { siteLanguageCodeSchema } from "@repo/contracts";
import { z } from "zod";

// The page editor opens a page's translation with `?language=fr` (PRD 54);
// without it, the page itself.
export const pageEditorSearch = z.object({
  language: siteLanguageCodeSchema.optional().catch(undefined),
});
