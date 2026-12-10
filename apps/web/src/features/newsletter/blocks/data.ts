/*
 * What the newsletter's site blocks (PRD 100, part A) read besides the page:
 * the archive's pages for search, topics and Load more, kept in the address
 * as `q` and `topic`; the loader's prefetch, so a server render draws a
 * filtered archive and a post's comments; and the paywall break as a sealed lock, so the page's
 * paywall return (back from checkout) knows the post has one.
 */
import {
  type AccessRule,
  type Archive,
  archiveSchema,
  inLanguage,
  lockCheckSchema,
  newsletterLimits,
  newsletterPath,
  publicRecommendationListSchema,
  type SiteNewsletter,
  splitLanguage,
} from "@repo/contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api, post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { ssrContext } from "../../../lib/ssr";
import { commentsOptions } from "../../comments/queries";

/** The archive's search and topic, as the address keeps them. */
export type ArchiveFilters = { q?: string; topic?: string };

/**
 * The language an address is in (part C2): `fr` for /fr/newsletter, where
 * the page API answered in French; null for the default language's.
 */
export function addressLanguage(
  pathname: string,
  language: string | null | undefined,
) {
  return splitLanguage(pathname, language ? [language] : []).language;
}

/** The archive in a language: /fr/newsletter, or /newsletter. */
export const archivePath = (language: string | null) =>
  inLanguage(language, newsletterPath);

const clip = (value: string | null) => {
  const text = value?.trim().slice(0, newsletterLimits.search) ?? "";
  return text || undefined;
};

/** `?q=` and `?topic=` from a search string. */
export function archiveFilters(search: string): ArchiveFilters {
  const params = new URLSearchParams(search);
  const q = clip(params.get("q"));
  const topic = clip(params.get("topic"));
  return { ...(q ? { q } : {}), ...(topic ? { topic } : {}) };
}

export const filtered = (filters: ArchiveFilters) =>
  Boolean(filters.q || filters.topic);

/** The posts loaded across the archive's pages. */
export const loadedPosts = (pages: readonly Archive[]) =>
  pages.reduce((count, page) => count + page.posts.length, 0);

/**
 * Published posts by search and topic, a page at a time, for Load more; in
 * one of the site's other languages, with translated posts' cards in it.
 */
export const archivePagesOptions = (
  filters: ArchiveFilters,
  language: string | null = null,
) =>
  infiniteQueryOptions({
    queryKey: ["newsletter-site", "archive", filters, language],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.topic) params.set("topic", filters.topic);
      if (pageParam) params.set("offset", String(pageParam));
      const query = params.toString();
      const base = language
        ? `/api/newsletter/archive/${encodeURIComponent(language)}`
        : "/api/newsletter/archive";
      return api(`${base}${query ? `?${query}` : ""}`, archiveSchema, signal);
    },
    getNextPageParam: (last, pages) => {
      const loaded = loadedPosts(pages);
      return last.posts.length > 0 && loaded < last.matching
        ? loaded
        : undefined;
    },
    staleTime: 60_000,
  });

/** The newsletters the creator recommends (part C2), in their order. */
export const recommendationsOptions = queryOptions({
  queryKey: ["newsletter-site", "recommendations"],
  queryFn: ({ signal }) =>
    api(
      "/api/newsletter/recommendations",
      publicRecommendationListSchema,
      signal,
    ),
  staleTime: 60_000,
});

type Node = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
};

/**
 * Loads what the page's archive and recommendations blocks show, for a
 * server render and before a navigation shows the page. The archive page's own first page comes
 * with the page; a search, a topic or the block on another page is fetched
 * here. A failure leaves the block to fetch it itself.
 */
export function prefetchNewsletter(
  content: unknown,
  newsletter: SiteNewsletter | undefined,
  search: string,
  language: string | null = null,
) {
  if (!content || typeof content !== "object") return [];
  const jobs: Promise<unknown>[] = [];
  for (const node of Object.values(content as Record<string, Node>)) {
    // A post's comments (PRD 101, part B) come with its server render, as
    // someone signed out reads them; the browser reads them again. Post
    // body (PRD 156, part B) draws them unless they're turned off.
    const name = node?.type?.resolvedName;
    if (
      (name === "NewsletterPost" ||
        (name === "PostBody" && node?.props?.comments !== false)) &&
      newsletter?.kind === "post" &&
      !newsletter.preview &&
      ssrContext()
    )
      jobs.push(
        queryClient
          .ensureQueryData(commentsOptions("post", newsletter.post.id))
          .catch(() => undefined),
      );
    if (node?.type?.resolvedName === "NewsletterRecommendations")
      jobs.push(
        queryClient
          .ensureQueryData(recommendationsOptions)
          .catch(() => undefined),
      );
    if (node?.type?.resolvedName !== "NewsletterArchive") continue;
    const props = node.props ?? {};
    const filters =
      props.search !== false || props.topics !== false
        ? archiveFilters(search)
        : {};
    if (newsletter?.kind === "archive" && !filtered(filters)) continue;
    jobs.push(
      queryClient
        .ensureInfiniteQueryData(archivePagesOptions(filters, language))
        .catch(() => undefined),
    );
  }
  return jobs;
}

/** The sealed paywall break, as the page's paywall return counts locks. */
export const newsletterBreakNode = "newsletter-break";

export function newsletterBreakLock(newsletter: SiteNewsletter | undefined) {
  if (newsletter?.kind !== "post" || !newsletter.post.sealed) return null;
  const { rule, paywall } = newsletter.post.sealed;
  return {
    id: newsletterBreakNode,
    rule,
    paywall: paywall || null,
    page: false,
  };
}

/**
 * Whether the break's lock opens for the visitor now (back from checkout,
 * until the webhook has written the subscription). The page's own access
 * check doesn't know a post's break, so this asks about its rule.
 */
export async function breakOpened(rule: AccessRule) {
  const check = await post("/api/site/lock-check", lockCheckSchema, {
    rule,
    paywall: null,
  });
  return check.open;
}
