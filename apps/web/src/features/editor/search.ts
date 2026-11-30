import { siteLanguageCodeSchema } from "@repo/contracts";
import { pageHistorySearch } from "../admin/search";

// The page editor opens a page's translation with `?language=fr` (PRD 54);
// without it, the page itself. The page's history (PRD 81) opens over it.
export const pageEditorSearch = pageHistorySearch.extend({
  language: siteLanguageCodeSchema.optional().catch(undefined),
});
