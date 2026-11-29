import {
  docPageSchema,
  docsIndexSchema,
  docsSearchSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

const docsKey = ["docs"] as const;
// The files change with a deploy, so a loaded doc stays fresh for a while.
const staleTime = 5 * 60_000;

export const docsIndexOptions = () =>
  queryOptions({
    queryKey: [...docsKey, "index"],
    queryFn: ({ signal }) => api("/api/docs", docsIndexSchema, signal),
    staleTime,
  });

export const docOptions = (slug: string) =>
  queryOptions({
    queryKey: [...docsKey, "doc", slug],
    queryFn: ({ signal }) =>
      api(`/api/docs/${encodeURIComponent(slug)}`, docPageSchema, signal),
    staleTime,
  });

export const docsSearchOptions = (q: string) =>
  queryOptions({
    queryKey: [...docsKey, "search", q],
    queryFn: ({ signal }) =>
      api(
        `/api/docs/search?${new URLSearchParams({ q })}`,
        docsSearchSchema,
        signal,
      ),
    staleTime,
    // Typing keeps the last results on screen until the next ones arrive.
    placeholderData: keepPreviousData,
  });
