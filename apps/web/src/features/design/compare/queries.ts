import {
  type ComparePageSide,
  comparePageSideDataSchema,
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
    // fresh each time a frame opens.
    staleTime: versionIdOf(side) ? Number.POSITIVE_INFINITY : 0,
    retry: false,
  });
