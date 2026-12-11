import {
  answerLibrarySchema,
  answerPagePreviewSchema,
  answerPageSchema,
  authorPageSchema,
  topicPageSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { preloadUncounted, uncountedAddress } from "../paywalls/preload";
import { ensureInPlaceAt } from "../site/overlays/in-place-queries";
import { ensureSiteChrome, preloadParts } from "../site/queries";

export const answersKey = ["answers"] as const;
/** Where an answers page's header and footer come from (PRD 60). */
export const chromePath = (language?: string | null) =>
  language ? `/${language}` : "/";
const slugPath = (base: string, slug: string) =>
  `/api/${base}/${encodeURIComponent(slug)}`;

export const libraryOptions = (search: {
  q?: string;
  topic?: string;
  limit?: number;
}) =>
  queryOptions({
    queryKey: [
      ...answersKey,
      "library",
      search.q ?? "",
      search.topic ?? "",
      search.limit ?? 0,
    ],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.q) params.set("q", search.q);
      if (search.topic) params.set("topic", search.topic);
      if (search.limit) params.set("limit", String(search.limit));
      const query = params.size ? `?${params}` : "";
      return api(`/api/answers${query}`, answerLibrarySchema, signal);
    },
    staleTime: 60_000,
    // Typing keeps the last results on screen until the next ones arrive.
    placeholderData: keepPreviousData,
  });

const answerAddress = (slug: string, language?: string | null) =>
  `${slugPath("answers", slug)}${language ? `?language=${encodeURIComponent(language)}` : ""}`;

/** An answer, or with a language its published translation (PRD 60). */
export const answerOptions = (slug: string, language?: string | null) =>
  queryOptions({
    queryKey: [...answersKey, "answer", slug, language ?? ""],
    queryFn: ({ signal }) =>
      api(answerAddress(slug, language), answerPageSchema, signal),
    staleTime: 60_000,
  });

/**
 * An answer for a link's preload: without the meter, and not kept when
 * sealed for a lock a free read could open (see paywalls/preload.ts).
 */
export const preloadAnswer = (slug: string, language?: string | null) =>
  preloadUncounted({
    queryKey: answerOptions(slug, language).queryKey,
    fetch: (signal) =>
      api(
        uncountedAddress(answerAddress(slug, language)),
        answerPageSchema,
        signal,
      ),
    uncounted: (data) => !!data.sealed?.meter && !data.meter,
    staleTime: 60_000,
  });

/** What the page editor previews the Answer page with (PRD 159, part A). */
export const answerPagePreviewOptions = (slug?: string) =>
  queryOptions({
    queryKey: [...answersKey, "page-preview", slug ?? ""],
    queryFn: ({ signal }) => {
      const query = slug ? `?${new URLSearchParams({ answer: slug })}` : "";
      return api(
        `/api/admin/answers/page-preview${query}`,
        answerPagePreviewSchema,
        signal,
      );
    },
    staleTime: 30_000,
  });

export const topicOptions = (slug: string) =>
  queryOptions({
    queryKey: [...answersKey, "topic", slug],
    queryFn: ({ signal }) =>
      api(slugPath("topics", slug), topicPageSchema, signal),
    staleTime: 60_000,
  });

export const authorOptions = (slug: string) =>
  queryOptions({
    queryKey: [...answersKey, "author", slug],
    queryFn: ({ signal }) =>
      api(slugPath("authors", slug), authorPageSchema, signal),
    staleTime: 60_000,
  });

/**
 * Loads a public answers page and the site's header and footer together. A
 * 404 becomes the route's not-found screen; the chrome failing never blocks
 * the page.
 */
export async function loadAnswers<T>(
  page: Promise<T>,
  /** A translation's language: its chrome is the home page's in it. */
  language: string | null = null,
  /** Its address, for the in-place overlays set for it (PRD 106). */
  inPlace?: string,
): Promise<T> {
  const chrome = ensureSiteChrome(chromePath(language))
    .then(preloadParts)
    .catch(() => null);
  const placed = inPlace ? ensureInPlaceAt(inPlace, language) : null;
  try {
    const data = await page;
    await Promise.all([chrome, placed]);
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound();
    throw error;
  }
}
