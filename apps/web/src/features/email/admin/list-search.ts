/**
 * Admin → Emails' address (PRD 146, part B): the search, the stream shown
 * alone (Campaigns and Templates are two of them) and rows or a grid of
 * live previews, as Admin → Pages keeps its own.
 */
import { emailListStreams } from "@repo/contracts";
import { z } from "zod";
import { pagesLayout } from "../../admin/search";

export const emailListSearch = z.object({
  q: z.string().max(200).optional().catch(undefined),
  view: z.enum(emailListStreams).optional().catch(undefined),
  layout: pagesLayout,
});
export type EmailListSearch = z.infer<typeof emailListSearch>;

/**
 * The list's address as last shown, kept for the visit (not stored): an
 * account email's Back returns to it, search, view and layout as they were.
 */
let lastShown: EmailListSearch = {};
export const keepListSearch = (search: EmailListSearch) => {
  lastShown = search;
};
export const shownListSearch = () => lastShown;
