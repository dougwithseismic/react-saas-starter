import {
  designDraftSchema,
  designManifestSchema,
  designPagesResponseSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";

/**
 * The design manifest the server build wrote: it changes only with a
 * deploy, so it's kept for the session. In development the server rebuilds
 * it as the code changes, so it's read again after a minute.
 */
export const designManifestOptions = queryOptions({
  queryKey: [...adminKey, "design", "manifest"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/manifest", designManifestSchema, signal),
  staleTime: import.meta.env.DEV ? 60_000 : Number.POSITIVE_INFINITY,
});

/**
 * One page's draft between the header's and footer's (part B), as a frame
 * draws it. A frame reads it once: a new draft shows when it loads again.
 */
export const designDraftOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...adminKey, "design", "draft", pageId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/design/pages/${encodeURIComponent(pageId)}/draft`,
        designDraftSchema,
        signal,
      ),
    retry: false,
  });

/** The site's pages, their state and the blocks each one holds, as saved now. */
export const designPagesOptions = queryOptions({
  queryKey: [...adminKey, "design", "pages"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/pages", designPagesResponseSchema, signal),
});
