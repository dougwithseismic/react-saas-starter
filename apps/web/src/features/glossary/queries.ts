/*
 * The glossary's reads (PRD 96). A public page comes with the terms it
 * mentions, so its links are in the first HTML and hydration matches; the
 * whole list of published terms is for the editors.
 */
import {
  glossaryIndexSchema,
  glossaryLinksSchema,
  glossaryTermPageSchema,
  glossaryTodaySchema,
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

/**
 * Term of the day (part B), picked on the server in the site's time zone,
 * so the server's HTML and hydration show the same term. `topic` is a
 * topic's address; blank is every term.
 */
export const glossaryTodayOptions = (topic = "") =>
  queryOptions({
    queryKey: [...glossaryKey, "today", topic.trim()],
    queryFn: ({ signal }) => {
      const query = topic.trim()
        ? `?${new URLSearchParams({ topic: topic.trim() })}`
        : "";
      return api(`/api/glossary-today${query}`, glossaryTodaySchema, signal);
    },
    staleTime: 5 * 60_000,
  });

/** The topics a page's Term of the day blocks ask for, once each. */
export function todayTopicsIn(content: unknown): string[] {
  if (!content || typeof content !== "object") return [];
  const topics = new Set<string>();
  for (const node of Object.values(content as Record<string, unknown>)) {
    const block = node as {
      type?: { resolvedName?: string };
      props?: { topic?: unknown };
    } | null;
    if (block?.type?.resolvedName !== "TermOfTheDay") continue;
    const topic = block.props?.topic;
    topics.add(typeof topic === "string" ? topic.trim() : "");
  }
  return [...topics];
}
