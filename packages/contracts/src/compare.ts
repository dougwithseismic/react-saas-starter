import { z } from "zod";
import { variantIdPattern } from "./components.js";
import { linkTermSchema } from "./link-term.js";
import { mediaManifestSchema } from "./media.js";
import {
  pagePreviewLinkCreatedSchema,
  pagePreviewLinkCreateSchema,
  previewFolder,
  previewTokenOf,
} from "./page-preview.js";
import { publicPageSchema, sitePaywallSchema } from "./pages.js";
import { siteStylesSchema } from "./site-styles.js";
import { siteStoreSchema } from "./store.js";

/*
 * Compare (PRD 110): two versions of something drawn live, side by side, as
 * a slider or as an overlay. A site page's sides are its draft, what's live
 * and any saved version (part A), an agent's suggested edit and an
 * experiment's variants (part B). A reusable component's main and its
 * variants (PRD 109) are another kind of pair (PRD 111, part A); each kind
 * names its own sides.
 */

/** A saved version's side: `v.<versionId>` (PRD 81). */
const versionSidePattern = /^v\.([\w-]{1,64})$/;
/** An agent's suggested edit's side: `e.<editId>` (PRD 58). */
const editSidePattern = /^e\.([\w-]{1,64})$/;
/** An experiment's variant's side: `x.<experimentId>.<key>` (PRD 22). */
const variantSidePattern = /^x\.([\w-]{1,64})\.([a-h])$/;

/**
 * A page's draft, what visitors see now, one saved version (`v.<id>`), an
 * agent's suggested edit applied to the draft (`e.<id>`), or one of an
 * experiment's variants on the page (`x.<experimentId>.<key>`).
 */
export const comparePageSideSchema = z.union([
  z.enum(["draft", "live"]),
  z.string().regex(versionSidePattern),
  z.string().regex(editSidePattern),
  z.string().regex(variantSidePattern),
]);
export type ComparePageSide = z.infer<typeof comparePageSideSchema>;

/** What a side draws. */
export const compareSideKinds = [
  "draft",
  "live",
  "version",
  "proposal",
  "variant",
] as const;
export type CompareSideKind = (typeof compareSideKinds)[number];

/** The kind of a side, read from its id. */
export function compareSideKind(side: ComparePageSide): CompareSideKind {
  if (side === "draft" || side === "live") return side;
  if (side.startsWith("v.")) return "version";
  if (side.startsWith("e.")) return "proposal";
  return "variant";
}

/** The side that draws a saved version (PRD 81). */
export const versionSide = (versionId: string): ComparePageSide =>
  `v.${versionId}`;

/** The version a side draws, or null for any other side. */
export function versionIdOf(side: ComparePageSide): string | null {
  return versionSidePattern.exec(side)?.[1] ?? null;
}

/** The side that draws an agent's suggested edit on the draft (PRD 58). */
export const editSide = (editId: string): ComparePageSide => `e.${editId}`;

/** The suggested edit a side draws, or null for any other side. */
export function editIdOf(side: ComparePageSide): string | null {
  return editSidePattern.exec(side)?.[1] ?? null;
}

/** The side that draws one of an experiment's variants (PRD 22). */
export const variantSide = (
  experimentId: string,
  key: string,
): ComparePageSide => `x.${experimentId}.${key}`;

/** The experiment and variant key a side draws, or null for any other side. */
export function variantOf(
  side: ComparePageSide,
): { experimentId: string; key: string } | null {
  const match = variantSidePattern.exec(side);
  return match?.[1] && match[2]
    ? { experimentId: match[1], key: match[2] }
    : null;
}

/**
 * One side of a page as the compare view draws it: the page between the
 * header and footer it shows with, in the site styles it shows with, with
 * the library images they use and the glossary terms the page mentions
 * (PRD 96).
 *
 * - The draft and a suggested edit draw between the header's and footer's
 *   drafts, in the draft styles, as a preview link opens the draft.
 * - Live, a saved version and an experiment's variant draw between the
 *   published header and footer, in the published styles, as visitors see
 *   them today: a version keeps only its page.
 * - `arms` names the arm a section test shows, by experiment id: a section
 *   test's variant is the live page with its arm picked. Every other split
 *   test shows its control.
 * - Through a share link, members-only content is sealed as a preview link
 *   seals it (PRD 94): `paywalled` and `paywalls` say so.
 */
export const comparePageSideDataSchema = z.object({
  kind: z.enum(compareSideKinds),
  page: publicPageSchema,
  header: publicPageSchema.nullable(),
  footer: publicPageSchema.nullable(),
  styles: siteStylesSchema,
  media: mediaManifestSchema.optional(),
  terms: z.array(linkTermSchema).optional(),
  arms: z.record(z.string(), z.string()).optional(),
  paywalled: z.boolean().optional(),
  paywalls: z.array(sitePaywallSchema).optional(),
  // A test of one product's page (PRD 93, part D2): the store's Product
  // page shows that product, as visitors see it (PRD 110, part C).
  store: siteStoreSchema.optional(),
});
export type ComparePageSideData = z.infer<typeof comparePageSideDataSchema>;

/* A reusable component's sides (PRD 109's variants) ---------------------- */

/*
 * A reusable component (PRD 78) against one of its variants, which an
 * agent saved for a design task (PRD 109) or an admin made: where a note's
 * Ready to review leads (PRD 111). Its main as the draft has it
 * ("Current"), or one of its variants on that main, read through the
 * admin API and drawn by the same frame a page's side is, as a page whose
 * content is the component: no header or footer, in the draft styles.
 * Admins only; a share link names a page's sides, never a component's.
 */

/** A reusable component's id, as the components API makes them. */
export const compareComponentIdSchema = z.string().regex(/^[\w-]{1,100}$/);
/** A variant's side: `c.<variantId>`, the id as components keep it. */
const componentVariantSidePattern = new RegExp(
  `^c\\.${variantIdPattern.source.slice(1)}`,
);

/**
 * The component's main as the draft has it, one of its variants, or (for
 * Ship's review boards, PRD 112) its main as live pages show it.
 */
export const compareComponentSideSchema = z.union([
  z.enum(["main", "live"]),
  z.string().regex(componentVariantSidePattern),
]);
export type CompareComponentSide = z.infer<typeof compareComponentSideSchema>;

/** The side that draws one of a component's variants. */
export const componentVariantSide = (variantId: string): CompareComponentSide =>
  `c.${variantId}`;

/** The variant a component's side draws, or null for its main. */
export function componentVariantOf(side: CompareComponentSide): string | null {
  return componentVariantSidePattern.test(side) ? side.slice(2) : null;
}

/* Share links (PRD 110, part B) ------------------------------------------- */

/*
 * A compare can be shared with someone signed out through a preview link
 * (PRD 81, part B): the same random token, kept only as its hash, with the
 * same expiry, limits, revoking and pruning. The link names the page and
 * its two sides; its address names only the token, so nothing in it can
 * widen what it shows. The mode, width, scheme, slider and opacity ride in
 * the address, as in the admin's view.
 */

/** Where a compare share link opens, inside the preview folder. */
export const compareSharePath = (token: string) =>
  `/${previewFolder}/compare/${token}`;
/** What each of a shared compare's two frames draws: one slot. */
export const compareShareFramePath = (token: string) =>
  `${compareSharePath(token)}/frame`;

/** The token in a shared compare's address (the view or a frame), or null. */
export function compareShareTokenOf(path: string) {
  const match = /^\/preview\/compare\/([^/?#]+)(?:\/frame)?\/?$/.exec(path);
  return match?.[1] ?? null;
}

/** One of a shared compare's frames. */
export const isCompareShareFrame = (path: string) =>
  /^\/preview\/compare\/[^/?#]+\/frame\/?$/.test(path);

/**
 * Any preview link's address: a draft's (PRD 81) or a shared compare's,
 * its view or a frame. Nothing on one is tracked or counts towards a test.
 */
export const isPreviewLinkPath = (path: string) =>
  previewTokenOf(path) !== null || compareShareTokenOf(path) !== null;

/** The two halves a share link shows; the link decides what's in each. */
export const compareShareSlotSchema = z.enum(["before", "after"]);
export type CompareShareSlot = z.infer<typeof compareShareSlotSchema>;

/** A new compare share link: the page's two sides, and how long it lasts. */
export const compareLinkCreateSchema = pagePreviewLinkCreateSchema.extend({
  before: comparePageSideSchema,
  after: comparePageSideSchema,
});
export type CompareLinkCreate = z.input<typeof compareLinkCreateSchema>;

/** A new link: the only time its token is sent. `path` is the share's. */
export const compareLinkCreatedSchema = pagePreviewLinkCreatedSchema;
export type CompareLinkCreated = z.infer<typeof compareLinkCreatedSchema>;

const sharedSideSchema = z.object({
  kind: z.enum(compareSideKinds),
  label: z.string(),
});

/**
 * What a share link opens, before its sides: the page's title, what each
 * side is called, when the link stops opening and whether the site has a
 * dark mode to switch to.
 */
export const compareShareSchema = z.object({
  title: z.string(),
  before: sharedSideSchema,
  after: sharedSideSchema,
  expiresAt: z.string(),
  dark: z.boolean(),
});
export type CompareShare = z.infer<typeof compareShareSchema>;
