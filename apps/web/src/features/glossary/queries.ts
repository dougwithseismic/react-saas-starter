/*
 * The glossary's reads (PRD 96). A public page comes with the terms it
 * mentions, so its links are in the first HTML and hydration matches; the
 * whole list of published terms is for the editors.
 */
import {
  glossaryIndexSchema,
  glossaryLinksSchema,
  glossaryTermPageSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const glossaryKey = ["glossary"] as const;

/** Every published term, as the editors' linker and cards read it. */
export const glossaryLinksOptions = queryOptions({
  queryKey: [...glossaryKey, "links"],
  queryFn: ({ signal }) =>
    api("/api/glossary-links", glossaryLinksSchema, signal),
  staleTime: 60_000,
});

export const glossaryIndexOptions = (search: { q?: string; topic?: string }) =>
  queryOptions({
    queryKey: [...glossaryKey, "index", search.q ?? "", search.topic ?? ""],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.q) params.set("q", search.q);
      if (search.topic) params.set("topic", search.topic);
      const query = params.size ? `?${params}` : "";
      return api(`/api/glossary${query}`, glossaryIndexSchema, signal);
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const glossaryTermOptions = (slug: string) =>
  queryOptions({
    queryKey: [...glossaryKey, "term", slug],
    queryFn: ({ signal }) =>
      api(
        `/api/glossary/${encodeURIComponent(slug)}`,
        glossaryTermPageSchema,
        signal,
      ),
    staleTime: 60_000,
  });
