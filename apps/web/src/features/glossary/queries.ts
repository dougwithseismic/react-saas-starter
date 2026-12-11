/*
 * The glossary's reads (PRD 96). A public page comes with the terms it
 * mentions, so its links are in the first HTML and hydration matches; the
 * whole list of published terms is for the editors.
 */
import {
  glossaryIndexSchema,
  glossaryLinksSchema,
  glossaryPagePreviewSchema,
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
 * The whole index, or with a language the terms translated into it (part
 * B): a 404 when there are none. Search and topics filter it in the page.
 */
export const glossaryIndexOptions = (language?: string | null) =>
  queryOptions({
    queryKey: [...glossaryKey, "index", language ?? ""],
    queryFn: ({ signal }) => {
      const query = language ? `?${new URLSearchParams({ language })}` : "";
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

/** What the page editor previews the Glossary term page with (PRD 159, part A). */
export const glossaryPagePreviewOptions = (slug?: string) =>
  queryOptions({
    queryKey: [...glossaryKey, "page-preview", slug ?? ""],
    queryFn: ({ signal }) => {
      const query = slug ? `?${new URLSearchParams({ term: slug })}` : "";
      return api(
        `/api/admin/glossary/page-preview${query}`,
        glossaryPagePreviewSchema,
        signal,
      );
    },
    staleTime: 30_000,
  });

/**
 * Term of the day (part B), picked on the server in the site's time zone,
 * so the server's HTML and hydration show the same term. `topic` is a
 * topic's address; blank is every term.
 */
export const glossaryTodayOptions = (topic = "") => {
  const wanted = topic.trim();
  return queryOptions({
    queryKey: [...glossaryKey, "today", wanted],
    queryFn: ({ signal }) => {
      const query = wanted ? `?${new URLSearchParams({ topic: wanted })}` : "";
      return api(`/api/glossary-today${query}`, glossaryTodaySchema, signal);
    },
    staleTime: 5 * 60_000,
  });
};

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
