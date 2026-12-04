import {
  docPageSchema,
  docsChangesSchema,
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

/** Every change to the docs, newest first (PRD 117). */
export const docsChangesOptions = () =>
  queryOptions({
    queryKey: [...docsKey, "changes"],
    queryFn: ({ signal }) =>
      api("/api/docs/changes", docsChangesSchema, signal),
    staleTime,
  });

/** A doc, or with a language its translation (PRD 60). */
export const docOptions = (slug: string, language?: string | null) =>
  queryOptions({
    queryKey: [...docsKey, "doc", slug, language ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/docs/${encodeURIComponent(slug)}${language ? `?language=${encodeURIComponent(language)}` : ""}`,
        docPageSchema,
        signal,
      ),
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
