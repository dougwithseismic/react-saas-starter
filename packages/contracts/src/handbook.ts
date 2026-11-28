import { z } from "zod";

// The handbook: Markdown pages in `docs/handbook`, served to admins at
// Admin → Docs and read by coding agents straight from the repo.
export const handbookAreas = [
  "Start",
  "Platform",
  "Product",
  "Operate",
  "Reference",
] as const;
export const handbookAreaSchema = z.enum(handbookAreas);
export type HandbookArea = z.infer<typeof handbookAreaSchema>;

export const handbookSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a page slug such as billing")
  .max(80);

export const handbookHeadingSchema = z.object({
  depth: z.union([z.literal(2), z.literal(3)]),
  text: z.string(),
  id: z.string(),
});
export type HandbookHeading = z.infer<typeof handbookHeadingSchema>;

export const handbookPageSummarySchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  summary: z.string(),
  area: handbookAreaSchema,
  order: z.number(),
  // Generated pages are built from the code on each request.
  generated: z.boolean(),
  // The file in the repo, e.g. `docs/handbook/20-billing.md`; null when
  // generated.
  source: z.string().nullable(),
});
export type HandbookPageSummary = z.infer<typeof handbookPageSummarySchema>;

export const handbookPageSchema = handbookPageSummarySchema.extend({
  markdown: z.string(),
  headings: z.array(handbookHeadingSchema),
});
export type HandbookPage = z.infer<typeof handbookPageSchema>;

export const handbookListSchema = z.object({
  pages: z.array(handbookPageSummarySchema),
});
export type HandbookList = z.infer<typeof handbookListSchema>;

export const handbookSearchQuerySchema = z.object({
  q: z.string().trim().min(2, "Search for at least two characters").max(100),
});
export const handbookSearchResultSchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  area: handbookAreaSchema,
  // The nearest heading above the first match, for linking into the page.
  heading: handbookHeadingSchema.nullable(),
  // The first matching line, trimmed of Markdown syntax.
  excerpt: z.string(),
  matches: z.number().int().nonnegative(),
});
export const handbookSearchSchema = z.object({
  results: z.array(handbookSearchResultSchema),
});
export type HandbookSearchResult = z.infer<typeof handbookSearchResultSchema>;

// A heading's anchor, the same on the server (for the headings list) and in
// the browser (for the rendered page): lower case, punctuation dropped,
// spaces as hyphens. Repeats get -1, -2 … like GitHub's.
export function headingId(text: string, seen?: Map<string, number>) {
  const base =
    text
      .toLowerCase()
      .replace(/`/g, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "section";
  if (!seen) return base;
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}
