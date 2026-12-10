/*
 * The newsletter's remote data in the admin panel (PRD 100, part A): the
 * posts list, a post, its exact audience, the pre-send check and results,
 * and the sending settings, health and suppressions. Every key sits under
 * the admin key, so admin-wide invalidation refreshes them too.
 */
import {
  adminPostListSchema,
  adminPostSchema,
  adminRecommendationListSchema,
  audienceCountSchema,
  growOverviewSchema,
  type NewsletterImportInput,
  newsletterImportCheckSchema,
  newsletterImportDoneSchema,
  newsletterImportListSchema,
  newsletterRevenueReportSchema,
  type PostStatus,
  type PostTranslationSave,
  podcastAdminSchema,
  postPagePreviewSchema,
  postResultsSchema,
  postTranslationListSchema,
  postTranslationSchema,
  presendCheckSchema,
  type Segment,
  sendingOverviewSchema,
  suppressionListSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { adminKey } from "../admin/queries";
import { queryString } from "../store/queries";

export const newsletterKey = [...adminKey, "newsletter"] as const;

export const newsletterApi = "/api/admin/newsletter";
/** A post's admin address, for its actions: `${postApi(id)}/publish`. */
export const postApi = (id: string) =>
  `${newsletterApi}/posts/${encodeURIComponent(id)}`;

export type AdminPostQuery = { q?: string; status?: PostStatus; page?: number };

export const adminPostsOptions = (query: AdminPostQuery) =>
  queryOptions({
    queryKey: [...newsletterKey, "posts", query],
    queryFn: ({ signal }) =>
      api(
        `${newsletterApi}/posts${queryString(query)}`,
        adminPostListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

export const adminPostOptions = (id: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "post", id],
    queryFn: ({ signal }) => api(postApi(id), adminPostSchema, signal),
  });

/**
 * The exact recipients a post's send would have now: its saved segment, or
 * `segment` (the editor's unsaved one).
 */
export const postAudienceOptions = (id: string, segment?: Segment) =>
  queryOptions({
    queryKey: [...newsletterKey, "audience", id, segment ?? null],
    queryFn: ({ signal }) =>
      api(
        `${postApi(id)}/audience${queryString({
          segment: segment ? JSON.stringify(segment) : undefined,
        })}`,
        audienceCountSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** The pre-send check of the saved post. */
export const presendCheckOptions = (id: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "check", id],
    queryFn: ({ signal }) =>
      api(`${postApi(id)}/check`, presendCheckSchema, signal),
    staleTime: 0,
  });

export const postResultsOptions = (id: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "results", id],
    queryFn: ({ signal }) =>
      api(`${postApi(id)}/results`, postResultsSchema, signal),
  });

/** The provider, settings, domain records, block, warm-up and health. */
export const sendingOptions = queryOptions({
  queryKey: [...newsletterKey, "sending"],
  queryFn: ({ signal }) =>
    api(`${newsletterApi}/sending`, sendingOverviewSchema, signal),
});

export const suppressionsOptions = (page: number) =>
  queryOptions({
    queryKey: [...newsletterKey, "suppressions", page],
    queryFn: ({ signal }) =>
      api(
        `${newsletterApi}/suppressions${queryString({ page: page > 1 ? page : undefined })}`,
        suppressionListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/**
 * Growing it (part B): the welcome emails with their counts, referrals'
 * settings, milestones and totals, and why nothing sends now.
 */
/** Admin → Newsletter → Podcast (PRD 122, part A). */
export const podcastOptions = queryOptions({
  queryKey: [...newsletterKey, "podcast"],
  queryFn: ({ signal }) =>
    api(`${newsletterApi}/podcast`, podcastAdminSchema, signal),
});

export const growOptions = queryOptions({
  queryKey: [...newsletterKey, "grow"],
  queryFn: ({ signal }) =>
    api(`${newsletterApi}/grow`, growOverviewSchema, signal),
});

/** Analytics → Newsletter: what each post's readers went on to do. */
export const newsletterRevenueOptions = (days: number) =>
  queryOptions({
    queryKey: [...newsletterKey, "revenue", days],
    queryFn: ({ signal }) =>
      api(
        `${newsletterApi}/revenue?days=${days}`,
        newsletterRevenueReportSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** Recommendations (part C2): other newsletters, in order, with their clicks. */
export const recommendationsApi = `${newsletterApi}/recommendations`;
export const adminRecommendationsOptions = queryOptions({
  queryKey: [...newsletterKey, "recommendations"],
  queryFn: ({ signal }) =>
    api(recommendationsApi, adminRecommendationListSchema, signal),
});

/** A post's translations (part C2): its languages, and one beside the post. */
export const postTranslationsOptions = (id: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "translations", id],
    queryFn: ({ signal }) =>
      api(`${postApi(id)}/translations`, postTranslationListSchema, signal),
  });

const translationApi = (id: string, language: string) =>
  `${postApi(id)}/translations/${encodeURIComponent(language)}`;

export const postTranslationOptions = (id: string, language: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "translations", id, language],
    queryFn: ({ signal }) =>
      api(translationApi(id, language), postTranslationSchema, signal),
  });

export const postTranslations = {
  save: (id: string, language: string, input: PostTranslationSave) =>
    post(translationApi(id, language), postTranslationSchema, input, "PUT"),
  publish: (id: string, language: string, baseUpdatedAt?: string) =>
    post(`${translationApi(id, language)}/publish`, postTranslationSchema, {
      baseUpdatedAt,
    }),
  unpublish: (id: string, language: string) =>
    post(
      `${translationApi(id, language)}/unpublish`,
      postTranslationSchema,
      undefined,
    ),
  remove: (id: string, language: string) =>
    remove(
      translationApi(id, language),
      z.object({ postId: z.string(), language: z.string() }),
    ),
};

/** After a write: every newsletter list reads again, and the site's pages. */
export function refreshNewsletter() {
  void queryClient.invalidateQueries({ queryKey: newsletterKey });
  void queryClient.invalidateQueries({ queryKey: ["site-page"] });
  // The public archive, cached in this tab.
  void queryClient.invalidateQueries({ queryKey: ["newsletter-site"] });
}

/** Admin → Newsletter → Import (part C1): the earlier imports. */
export const newsletterImportsOptions = queryOptions({
  queryKey: [...newsletterKey, "imports"],
  queryFn: ({ signal }) =>
    api(`${newsletterApi}/imports`, newsletterImportListSchema, signal),
});

/** The dry run, and the import itself. */
export const newsletterImports = {
  check: (input: NewsletterImportInput) =>
    post(`${newsletterApi}/imports/check`, newsletterImportCheckSchema, input),
  apply: (input: NewsletterImportInput) =>
    post(`${newsletterApi}/imports`, newsletterImportDoneSchema, input),
};

/**
 * The post the page editor previews the Post page with (PRD 156, part B):
 * the posts to pick from and the one shown, never its paid part.
 */
export const postPagePreviewOptions = (slug?: string) =>
  queryOptions({
    queryKey: [...newsletterKey, "page-preview", slug ?? ""],
    queryFn: ({ signal }) =>
      api(
        `${newsletterApi}/page-preview${queryString({ post: slug })}`,
        postPagePreviewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });
