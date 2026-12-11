import { codeVariantPathPattern, designKinds } from "@repo/contracts";
import { z } from "zod";
import { isNamedPreviewFrame, previewFrameNames } from "../../lib/embed-frame";
import { pagesFolder, pagesLayout } from "../admin/search";

// Explore (PRD 109): the design tasks asked of agents, and a new one.
// Reviews (PRD 112): the review boards Ship made.
export const designViews = [
  "components",
  "pages",
  "map",
  "explore",
  "reviews",
] as const;
export type DesignView = (typeof designViews)[number];

/** What the Map draws (PRD 107, part C): everything, the site's or the app's. */
export const mapScopes = ["site", "app"] as const;
export type MapScope = (typeof mapScopes)[number];
/** Which of the Map's edges it draws: both kinds by default. */
export const mapEdgeKinds = ["renders", "links", "none"] as const;
export type MapEdgeKind = (typeof mapEdgeKinds)[number];

/**
 * Admin → Design (PRD 107) keeps its view, the Components filter and search,
 * and the page the Pages view draws in the URL. `page` is `site:<slug>` for
 * a site page or a route's record id (`route:/admin/users`): with one, Pages
 * draws its map (part B), `node` being the block selected on it. Without
 * one, Pages is the pages table, with `layout` and `folder` as in Admin →
 * Pages, and `uses` a record id whose pages are marked ("Show usage").
 *
 * The Map (part C) keeps its `scope`, which `edges` it draws, the search
 * (`q`), the node selected on it (`node`: a record id or `site:<slug>`),
 * annotate mode and the note a link opened (PRD 111, part B).
 * Where nodes were moved and the zoom are a preference per admin
 * (map-store.ts), not the address.
 */
export const designSearch = z.object({
  view: z.enum(designViews).optional().catch(undefined),
  kind: z.enum(designKinds).optional().catch(undefined),
  // A longer search is cut to the box's 100 characters, not dropped.
  q: z
    .string()
    .transform((value) => value.slice(0, 100))
    .optional()
    .catch(undefined),
  page: z.string().max(300).optional().catch(undefined),
  node: z.string().max(300).optional().catch(undefined),
  layout: pagesLayout,
  folder: pagesFolder,
  uses: z.string().max(200).optional().catch(undefined),
  scope: z.enum(mapScopes).optional().catch(undefined),
  edges: z.enum(mapEdgeKinds).optional().catch(undefined),
  // PRD 111, part B: annotate mode on the Map, and the note a link opened.
  annotate: z.boolean().optional().catch(undefined),
  note: z.uuid().optional().catch(undefined),
});
export type DesignSearch = z.infer<typeof designSearch>;

/** The workshop's frame (PRD 108): a component drawn alone, for its view. */
export const workshopFramePath = "/admin/design/frame";

/**
 * The window name of an app screen's live preview (PRD 107, part B): the
 * route as the admin sees it, which the root route leaves untracked and
 * draws without the app's overlays.
 */
export const screenFrameName = previewFrameNames.designScreen;
/** Whether this window is an app screen's preview. */
export const inScreenFrame = isNamedPreviewFrame(
  previewFrameNames.designScreen,
);

const workshopTheme = z.enum(["light", "dark"]).optional().catch(undefined);
// A page background, as the Page block stores it.
const workshopBackground = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .optional()
  .catch(undefined);

/** The inspector's tabs (PRD 108, part B; Explore, PRD 109; Notes, PRD 111). */
export const workshopPanels = ["props", "tokens", "explore", "notes"] as const;
export type WorkshopPanel = (typeof workshopPanels)[number];

/**
 * Edits kept in the address, compactly encoded (live-edits.ts), up to this
 * many characters each: longer ones are shown but not kept.
 */
export const workshopEditLimit = 4000;
const workshopEdits = z
  .string()
  .max(workshopEditLimit)
  .regex(/^[\w-]+$/)
  .optional()
  .catch(undefined);

/**
 * A component's view (PRD 108, part A): `/admin/design/c/<id>`. No `state`
 * draws every state; one focuses it. `width` is "all" (the default: a
 * phone's, a tablet's and a desktop's) or one width in CSS pixels.
 */
export const workshopSearch = z.object({
  state: z.string().max(60).optional().catch(undefined),
  width: z
    .union([z.literal("all"), z.coerce.number().int().min(240).max(2560)])
    .optional()
    .catch(undefined),
  theme: workshopTheme,
  bg: workshopBackground,
  // Part B: the inspector's tab (on a phone, the sheet that's open), the
  // code dock, and the props and tokens edited, until Reset.
  panel: z.enum(workshopPanels).optional().catch(undefined),
  code: z.boolean().optional().catch(undefined),
  props: workshopEdits,
  tokens: workshopEdits,
  // PRD 109: a reusable component's view (`component:<id>`) selects one of
  // its variants in the row; a code component's (part B), one of its
  // variant files by its slug (up to 60 characters), which the whole view
  // then draws.
  variant: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,60}$/)
    .optional()
    .catch(undefined),
  // PRD 111: annotate mode (A), and the note open in the Notes panel.
  annotate: z.boolean().optional().catch(undefined),
  note: z.uuid().optional().catch(undefined),
});
export type WorkshopSearch = z.infer<typeof workshopSearch>;

/**
 * The frame's address: one state of `id`, or (with no `state`) every state.
 * With `page` (a page's id, PRD 107 part B) it draws that page's draft
 * between the header's and footer's instead, and with `node` as well, only
 * that block of it: an instance, with the props the page gives it. With
 * `variant` (PRD 109, part B), a code variant file's repo path, it draws
 * that file's component in place of the original, in the same states.
 */
export const workshopFrameSearch = z.object({
  id: z.string().max(200).catch(""),
  state: z.string().max(60).optional().catch(undefined),
  variant: z
    .string()
    .max(300)
    .regex(codeVariantPathPattern)
    .optional()
    .catch(undefined),
  theme: workshopTheme,
  bg: workshopBackground,
  page: z.string().max(100).optional().catch(undefined),
  node: z.string().max(100).optional().catch(undefined),
  /** The snapshot renderer (snapshots.ts): draws what it's sent, one at a time. */
  render: z.literal("1").optional().catch(undefined),
});
export type WorkshopFrameSearch = z.infer<typeof workshopFrameSearch>;

/**
 * The UI kit's public frame (PRD 108, part C2): the workshop's frame for a
 * UI kit component (`ui:<name>`) only, which the site's /ui-kit page draws
 * in. A first path segment of its own, so no page can take it. Any other
 * id is dropped, so the frame draws "no workshop", and so are a page and a
 * background.
 */
export const uiKitFramePath = "/ui-kit-frame";
export const uiKitFrameSearch = workshopFrameSearch
  .pick({ state: true, theme: true })
  .extend({ id: z.string().max(200).startsWith("ui:").catch("") });
