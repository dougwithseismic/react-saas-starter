import {
  designManifestSchema,
  designPagesResponseSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";

/** The design manifest the server build wrote: it changes with a deploy. */
export const designManifestOptions = queryOptions({
  queryKey: [...adminKey, "design", "manifest"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/manifest", designManifestSchema, signal),
  staleTime: 60_000,
});

/** The site's pages, their state and the blocks each one holds, as saved now. */
export const designPagesOptions = queryOptions({
  queryKey: [...adminKey, "design", "pages"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/pages", designPagesResponseSchema, signal),
});
