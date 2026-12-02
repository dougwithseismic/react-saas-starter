import { z } from "zod";
import { linkTermSchema } from "./link-term.js";
import { mediaManifestSchema } from "./media.js";
import { publicPageSchema } from "./pages.js";
import { siteStylesSchema } from "./site-styles.js";

/*
 * Compare (PRD 110): two versions of something drawn live, side by side, as
 * a slider or as an overlay. Part A compares a site page's sides: its draft,
 * what's live and any saved version. A component's baseline and variants
 * (PRD 109) will be another kind of pair; each kind names its own sides.
 */

/** A page's draft, what visitors see now, or one saved version (`v.<id>`). */
export const comparePageSideSchema = z.union([
  z.enum(["draft", "live"]),
  z.string().regex(/^v\.[\w-]{1,64}$/),
]);
export type ComparePageSide = z.infer<typeof comparePageSideSchema>;

/** The side that draws a saved version (PRD 81). */
export const versionSide = (versionId: string): ComparePageSide =>
  `v.${versionId}`;

/** The version a side draws, or null for the draft and the live page. */
export function versionIdOf(side: ComparePageSide): string | null {
  return side.startsWith("v.") ? side.slice(2) : null;
}

/**
 * One side of a page as the compare view draws it: the page between the
 * header and footer it shows with, in the site styles it shows with, with
 * the library images they use and the glossary terms the page mentions
 * (PRD 96).
 *
 * - The draft draws between the header's and footer's drafts, in the draft
 *   styles, as a preview link opens it.
 * - Live and a saved version draw between the published header and footer,
 *   in the published styles, as visitors see them today: a version keeps
 *   only its page.
 */
export const comparePageSideDataSchema = z.object({
  kind: z.enum(["draft", "live", "version"]),
  page: publicPageSchema,
  header: publicPageSchema.nullable(),
  footer: publicPageSchema.nullable(),
  styles: siteStylesSchema,
  media: mediaManifestSchema.optional(),
  terms: z.array(linkTermSchema).optional(),
});
export type ComparePageSideData = z.infer<typeof comparePageSideDataSchema>;
