import {
  type MediaKind,
  type MediaUsedFilter,
  mediaAssetSchema,
  mediaListSchema,
  mediaManifestSchema,
  mediaSelectionSchema,
} from "@repo/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";

/** Everything the media library caches. */
export const mediaKey = [...adminKey, "media"] as const;
/** The library's lists, which a new file joins. */
export const mediaListsKey = [...mediaKey, "list"] as const;

/**
 * After a file changes: the lists and the editor's sizes and alt text. The
 * changed file's own entry is set from the response instead.
 */
export const refreshMedia = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: mediaListsKey }),
    queryClient.invalidateQueries({ queryKey: [...mediaKey, "manifest"] }),
  ]);

export type MediaFilters = {
  q?: string;
  kind?: MediaKind;
  /** One folder; "" is the files in no folder. Unset, every folder. */
  folder?: string;
  missingAlt?: boolean;
  /** Files something uses, or files nothing does (PRD 131). */
  used?: MediaUsedFilter;
  /** The bin instead of the library. */
  binned?: boolean;
  page?: number;
};

const filterParams = (filters: MediaFilters) => {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.folder !== undefined) params.set("folder", filters.folder);
  if (filters.missingAlt) params.set("missingAlt", "true");
  if (filters.used) params.set("used", filters.used);
  if (filters.binned) params.set("binned", "true");
  return params;
};

/** Every file the filters show, across pages, for "Select all". */
export const selectAllMedia = ({ page: _, ...filters }: MediaFilters) =>
  api(`/api/admin/media/ids?${filterParams(filters)}`, mediaSelectionSchema);

export const mediaListOptions = (filters: MediaFilters, pageSize?: number) =>
  queryOptions({
    queryKey: [...mediaListsKey, filters, pageSize ?? null],
    queryFn: ({ signal }) => {
      const params = filterParams(filters);
      if (filters.page) params.set("page", String(filters.page));
      if (pageSize) params.set("pageSize", String(pageSize));
      return api(`/api/admin/media?${params}`, mediaListSchema, signal);
    },
    placeholderData: (previous) => previous,
  });

export const mediaAssetOptions = (id: string) =>
  queryOptions({
    queryKey: [...mediaKey, "asset", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/media/${encodeURIComponent(id)}`,
        mediaAssetSchema,
        signal,
      ),
  });

/** The editor's sizes and placeholders for the assets its page points at. */
export const mediaManifestOptions = (ids: string[]) =>
  queryOptions({
    queryKey: [...mediaKey, "manifest", ids.join(",")],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/media/manifest?ids=${ids.join(",")}`,
        mediaManifestSchema,
        signal,
      ),
    enabled: ids.length > 0,
    placeholderData: (previous) => previous,
  });
