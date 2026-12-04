import {
  type CompareShareSlot,
  codeVariantSlugPattern,
  compareComponentIdSchema,
  comparePageSideSchema,
  compareShareFramePath,
  compareShareSlotSchema,
  variantIdPattern,
} from "@repo/contracts";
import { defaultStringifySearch } from "@tanstack/react-router";
import { z } from "zod";

/*
 * Compare's addresses (PRD 110, part A). Everything the view shows is in
 * its URL, so a reload or a shared link opens the same pair, mode, width,
 * state and slider position. Only validated ids, sides and enums come from
 * the URL; nothing in it is drawn as markup.
 */

/** The view: a pair drawn live, full window, like the page editor. */
export const comparePath = "/admin/design/compare";
/** What each of the view's two iframes draws: one side of the pair. */
export const compareFramePath = "/admin/design/compare/frame";

/** Side by side, a slider that wipes between them, or one over the other. */
const compareModes = ["side", "slider", "overlay"] as const;
export type CompareMode = (typeof compareModes)[number];

/** A phone's, a tablet's and a desktop's width; any other is custom. */
export const compareWidths = [390, 768, 1280] as const;
export const compareWidthRange = { min: 240, max: 2560 } as const;

/**
 * The state both sides draw in. A page's is the site's colour scheme: dark
 * shows the site's dark mode (PRD 77) where it has one. A component pair
 * (PRD 109) will name its workshop states here.
 */
const compareStates = ["light", "dark"] as const;
export type CompareState = (typeof compareStates)[number];

/** A page's id, as the pages API makes them. */
const pageId = z.string().regex(/^[\w-]{1,100}$/);
/** A reusable component's variant (PRD 109), as the workshop's URL names it. */
const componentVariant = z
  .string()
  .regex(variantIdPattern)
  .optional()
  .catch(undefined);
/** A code component's variant file (PRD 109, part B), by its slug. */
const codeVariantFile = z
  .string()
  .regex(codeVariantSlugPattern)
  .optional()
  .catch(undefined);
const percent = z.coerce.number().min(0).max(100);

export const designCompareSearch = z.object({
  // What's compared: a site page's two sides, or (on a local checkout
  // only, part B) a component on this branch against the same one on main,
  // by its workshop id. A reusable component (`component:<id>`) compares
  // one of its variants (PRD 109) against Current or another variant:
  // `variant` is the after side (its newest when left out), `base` the
  // before (Current when left out). PRD 111. A code component's variant
  // files (PRD 109, part B) compare the same way, by slug: `file` the
  // after side, `baseFile` the before (Current when left out). PRD 110,
  // part C.
  page: pageId.optional().catch(undefined),
  component: z
    .string()
    .regex(/^[\w:.@/-]{1,200}$/)
    .optional()
    .catch(undefined),
  variant: componentVariant,
  base: componentVariant,
  file: codeVariantFile,
  baseFile: codeVariantFile,
  before: comparePageSideSchema.optional().catch(undefined),
  after: comparePageSideSchema.optional().catch(undefined),
  mode: z.enum(compareModes).optional().catch(undefined),
  width: z.coerce
    .number()
    .int()
    .min(compareWidthRange.min)
    .max(compareWidthRange.max)
    .optional()
    .catch(undefined),
  state: z.enum(compareStates).optional().catch(undefined),
  // How far across the slider is, in percent of the frame.
  split: percent
    .transform((value) => Math.round(value * 10) / 10)
    .optional()
    .catch(undefined),
  // The after side's opacity over the before side, in percent.
  opacity: percent
    .transform((value) => Math.round(value))
    .optional()
    .catch(undefined),
  // Difference: unchanged pixels go black.
  diff: z.boolean().optional().catch(undefined),
  // A reusable component's notes (PRD 111): the panel, annotate mode and
  // the note open.
  notes: z.boolean().optional().catch(undefined),
  annotate: z.boolean().optional().catch(undefined),
  note: z.uuid().optional().catch(undefined),
});
export type CompareSearch = z.infer<typeof designCompareSearch>;

/**
 * A frame's address: one side of a page, in a state; or with `component`,
 * a reusable component's Current or one of its variants (PRD 111).
 */
export const compareFrameSearch = z.object({
  page: pageId.catch(""),
  side: comparePageSideSchema.catch("draft"),
  state: z.enum(compareStates).catch("light"),
  component: compareComponentIdSchema.optional().catch(undefined),
  variant: componentVariant,
  // The component's published main: a review board's before (PRD 112).
  live: z.boolean().optional().catch(undefined),
  // Drawn settled, without motion, for a review board (frame.tsx).
  still: z.boolean().optional().catch(undefined),
});
type CompareFrameSearch = z.infer<typeof compareFrameSearch>;

/** A frame's src, written the way the router writes its URLs. */
export function compareFrameSrc(search: Partial<CompareFrameSearch>) {
  return `${compareFramePath}${defaultStringifySearch(search)}`;
}

/* Share links (part B) ------------------------------------------------- */

/**
 * A shared compare, for anyone with the link: the token names the page and
 * its two sides, so the address holds only how they're shown.
 */
export const compareSharePagePath = "/preview/compare/$token";
/** What each of a shared compare's two frames draws: one slot of the link. */
export const compareShareFramePagePath = "/preview/compare/$token/frame";

export const compareShareSearch = designCompareSearch.pick({
  mode: true,
  width: true,
  state: true,
  split: true,
  opacity: true,
  diff: true,
});
export type CompareShareSearch = z.infer<typeof compareShareSearch>;

export const compareShareFrameSearch = z.object({
  slot: compareShareSlotSchema.catch("before"),
  state: z.enum(compareStates).catch("light"),
});

/** A shared compare's frame src. */
export function compareShareFrameSrc(
  token: string,
  slot: CompareShareSlot,
  state: CompareState,
) {
  return `${compareShareFramePath(token)}${defaultStringifySearch({ slot, state })}`;
}

/**
 * What a shared compare's address keeps of the admin's view: how the two
 * sides are shown, never which.
 */
export function shareViewSearch(search: CompareSearch): string {
  return defaultStringifySearch(compareShareSearch.parse(search));
}

/* What the frames and the view tell each other ------------------------ */

/**
 * What a frame tells the view: it has drawn its side, or couldn't (it says
 * why itself). Scrolling and the keyboard need no messages: the view
 * listens to its frames' windows directly, as they share its origin.
 */
export type CompareFrameMessage = {
  source: "compare";
  type: "ready" | "error";
};

/** What the view tells a frame: the state to draw in, without reloading. */
export type CompareViewMessage = {
  source: "compare";
  type: "view";
  state: CompareState;
};

/**
 * A review board's screenshots (PRD 112): the board asks a frame for an
 * image of what it draws, and the frame answers for that `id`, with null
 * when it couldn't.
 */
export type CompareCaptureMessage = {
  source: "compare";
  type: "capture";
  id: string;
};
export type CompareCapturedMessage = {
  source: "compare";
  type: "captured";
  id: string;
  image: Blob | null;
};

export function isCompareMessage<T extends { source: "compare" }>(
  data: unknown,
): data is T {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { source?: unknown }).source === "compare" &&
    typeof (data as { type?: unknown }).type === "string"
  );
}
