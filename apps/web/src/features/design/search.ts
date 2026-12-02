import { designKinds } from "@repo/contracts";
import { z } from "zod";

export const designViews = ["components", "pages"] as const;
export type DesignView = (typeof designViews)[number];

/**
 * Admin → Design (PRD 107) keeps its view, the Components filter and search,
 * and the page the Pages view draws in the URL. `page` is `site:<slug>` for
 * a site page or a route's record id (`route:/admin/users`).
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
});
export type DesignSearch = z.infer<typeof designSearch>;

/** The workshop's frame (PRD 108): a component drawn alone, for its view. */
export const workshopFramePath = "/admin/design/frame";

const workshopTheme = z.enum(["light", "dark"]).optional().catch(undefined);
// A page background, as the Page block stores it.
const workshopBackground = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .optional()
  .catch(undefined);

/** The inspector's tabs (PRD 108, part B). */
export const workshopPanels = ["props", "tokens"] as const;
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
});
export type WorkshopSearch = z.infer<typeof workshopSearch>;

/** The frame's address: one state of `id`, or (with no `state`) every state. */
export const workshopFrameSearch = z.object({
  id: z.string().max(200).catch(""),
  state: z.string().max(60).optional().catch(undefined),
  theme: workshopTheme,
  bg: workshopBackground,
});
export type WorkshopFrameSearch = z.infer<typeof workshopFrameSearch>;
