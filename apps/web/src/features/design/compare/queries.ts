import {
  type CompareComponentSide,
  type ComparePageSide,
  type CompareShareSlot,
  comparePageSideDataSchema,
  compareShareSchema,
  designMainBuildSchema,
  designMainPath,
  versionIdOf,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";

/** One side of a page, as a compare frame draws it (PRD 110, part A). */
export const compareSideOptions = (pageId: string, side: ComparePageSide) =>
  queryOptions({
    queryKey: ["admin", "compare", "pages", pageId, side],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/compare/pages/${encodeURIComponent(pageId)}/${encodeURIComponent(side)}`,
        comparePageSideDataSchema,
        signal,
      ),
    // A saved version never changes; the draft and the live page are read
    // fresh each time a frame opens, and not again while it's open.
    staleTime: versionIdOf(side) ? Number.POSITIVE_INFINITY : 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

/**
 * One side of a reusable component (PRD 111): Current as the draft has it,
 * or one of its variants (`c.<id>`).
 */
export const compareComponentSideOptions = (
  componentId: string,
  side: CompareComponentSide,
) =>
  queryOptions({
    queryKey: ["admin", "compare", "components", componentId, side],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/compare/components/${encodeURIComponent(componentId)}/${encodeURIComponent(side)}`,
        comparePageSideDataSchema,
        signal,
      ),
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

/** Where a page's compare share links are made (part B). */
export const compareLinksPath = (pageId: string) =>
  `/api/admin/compare/pages/${encodeURIComponent(pageId)}/links`;

const sharePath = (token: string) =>
  `/api/preview/compare/${encodeURIComponent(token)}`;

/** What a share link shows: its page's title and its two sides' names. */
export const compareShareOptions = (token: string) =>
  queryOptions({
    queryKey: ["preview", "compare", token],
    queryFn: ({ signal }) => api(sharePath(token), compareShareSchema, signal),
    refetchOnWindowFocus: false,
    retry: false,
  });

/** One of a share link's two sides, as its frame draws it. */
export const compareShareSideOptions = (
  token: string,
  slot: CompareShareSlot,
) =>
  queryOptions({
    queryKey: ["preview", "compare", token, slot],
    queryFn: ({ signal }) =>
      api(`${sharePath(token)}/${slot}`, comparePageSideDataSchema, signal),
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

/**
 * Which commit of main is built for compare with main, on a development
 * server; an error when it isn't built (or isn't a development server).
 */
export const designMainOptions = queryOptions({
  queryKey: ["admin", "design", "main"],
  queryFn: ({ signal }) => api(designMainPath, designMainBuildSchema, signal),
  retry: false,
  refetchOnWindowFocus: false,
});
