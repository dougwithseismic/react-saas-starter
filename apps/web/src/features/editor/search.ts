import { overlaySections, siteLanguageCodeSchema } from "@repo/contracts";
import type { useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { pageHistorySearch } from "../admin/search";

// The page editor opens a page's translation with `?language=fr` (PRD 54);
// without it, the page itself. The page's history (PRD 81) opens over it.
// `?node=<id>` opens it at that block, as the site audit's links do (PRD 82).
// An overlay (PRD 88) keeps its right panel's tab (Style or Overlay), the
// Overlay tab's open part, the page drawn behind it (a page's id, or
// "none" for a plain canvas) and, with `?screen=teaser`, its teaser's
// screen (PRD 88, part C). `?component=<id>` opens a reusable component's
// main over the page (PRD 78), at `?variant=<id>` when it's a variant.
// `?event=<slug>` previews the Event page with that event (PRD 155),
// `?product=<slug>` or `?category=<slug>` the store's pages (PRD 156),
// `?post=<slug>` the newsletter's Post page (part B), `?course=<slug>`
// the Course page (part C1) and `?type=<slug>` the Booking type page
// (part D).
export const pageEditorSearch = pageHistorySearch.extend({
  language: siteLanguageCodeSchema.optional().catch(undefined),
  // The comment thread open on the canvas (PRD 83).
  comment: z.string().max(200).optional().catch(undefined),
  node: z.string().max(100).optional().catch(undefined),
  panel: z.enum(["style", "overlay"]).optional().catch(undefined),
  section: z.enum(overlaySections).optional().catch(undefined),
  behind: z.string().max(100).optional().catch(undefined),
  screen: z.enum(["teaser"]).optional().catch(undefined),
  component: z.string().max(100).optional().catch(undefined),
  variant: z.string().max(100).optional().catch(undefined),
  // The event the Event page's design is previewed with (PRD 155), or
  // `_sample` for the made-up one (no slug starts with `_`).
  event: z.string().max(200).optional().catch(undefined),
  // The product the Product page is previewed with, or the category the
  // Category page is (PRD 156); `_sample` for the made-up product, `_shop`
  // for /shop.
  product: z.string().max(200).optional().catch(undefined),
  category: z.string().max(200).optional().catch(undefined),
  // The post the newsletter's Post page is previewed with (PRD 156, part
  // B), or `_sample` for the made-up one.
  post: z.string().max(200).optional().catch(undefined),
  // The course the Course page is previewed with (part C1); `_sample`
  // for the sample course.
  course: z.string().max(200).optional().catch(undefined),
  // The booking type the Booking type page is previewed with (PRD 156,
  // part D), or `_sample` for the made-up one.
  type: z.string().max(200).optional().catch(undefined),
  // The answer the Answer page is previewed with (PRD 159, part A), or
  // `_sample` for the made-up one.
  answer: z.string().max(200).optional().catch(undefined),
  // The glossary term the Glossary term page is previewed with (PRD 159,
  // part A), or `_sample` for the made-up one.
  term: z.string().max(200).optional().catch(undefined),
});
export type PageEditorSearch = z.infer<typeof pageEditorSearch>;

// A split test's variant editor opens a component's main the same way, over
// the variant (PRD 78).
export const variantEditorSearch = pageEditorSearch.pick({
  node: true,
  component: true,
  variant: true,
});

/**
 * Changes some of the editor's search and keeps its route: the page
 * editor's, or a split test variant's, which opens components the same way.
 */
export const patchEditorSearch = (
  navigate: ReturnType<typeof useNavigate>,
  patch: Partial<PageEditorSearch>,
) =>
  navigate({
    to: ".",
    search: (search: PageEditorSearch) => ({ ...search, ...patch }),
  } as never);
