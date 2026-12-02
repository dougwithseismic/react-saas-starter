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
