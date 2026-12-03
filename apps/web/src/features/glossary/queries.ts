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

/**
 * The index, or with a language the terms translated into it (part B): a
 * 404 when there are none.
 */
export const glossaryIndexOptions = (
  search: { q?: string; topic?: string },
  language?: string | null,
) =>
  queryOptions({
    queryKey: [
      ...glossaryKey,
      "index",
      search.q ?? "",
      search.topic ?? "",
      language ?? "",
    ],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.q) params.set("q", search.q);
      if (search.topic) params.set("topic", search.topic);
      if (language) params.set("language", language);
      const query = params.size ? `?${params}` : "";
      return api(`/api/glossary${query}`, glossaryIndexSchema, signal);
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/** A term, or with a language its published translation: a 404 when none. */
export const glossaryTermOptions = (slug: string, language?: string | null) =>
  queryOptions({
    queryKey: [...glossaryKey, "term", slug, language ?? ""],
    queryFn: ({ signal }) => {
      const query = language ? `?${new URLSearchParams({ language })}` : "";
      return api(
        `/api/glossary/${encodeURIComponent(slug)}${query}`,
        glossaryTermPageSchema,
        signal,
      );
    },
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
