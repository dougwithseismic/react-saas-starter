/*
 * Verified reviews (PRD 129): a thing's rating and reviews as anyone reads
 * them (rendered with the page on the server), whether this person can
 * review it, what members' home asks them for, and Admin → Reviews.
 */
import {
  type AdminReviewsQuery,
  adminReviewSchema,
  adminReviewsSchema,
  communityReviewId,
  type MyReviews,
  membersReviewsBlockName,
  myReviewSchema,
  myReviewsSchema,
  productReviewTarget,
  type ReviewInput,
  type ReviewKind,
  type ReviewSettings,
  reviewEmailSettingsSchema,
  reviewListSchema,
  reviewRequestsSchema,
  reviewSettingsSchema,
  reviewStandingSchema,
  reviewsBlockDefaults,
  reviewsBlockLimit,
  reviewsBlocksIn,
  reviewsBlockTarget,
  reviewTargetsSchema,
  type SiteCommunity,
  type SiteCourse,
  type SiteStore,
} from "@repo/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { adminKey } from "../admin/key";
import { productOptions, queryString } from "../store/queries";

export const reviewsKey = ["reviews"] as const;
const ok = z.object({ ok: z.literal(true) });
const on = (kind: ReviewKind, id: string) =>
  `/api/reviews/on/${kind}/${encodeURIComponent(id)}`;
const admin = "/api/admin/reviews";

/** A thing's rating and its newest reviews. */
export const reviewListOptions = (
  kind: ReviewKind,
  id: string,
  limit: number,
) =>
  queryOptions({
    queryKey: [...reviewsKey, "on", kind, id, limit],
    queryFn: ({ signal }) =>
      api(`${on(kind, id)}?limit=${limit}`, reviewListSchema, signal),
    staleTime: 60_000,
    retry: false,
  });

/** Whether this visitor can review a thing, and their review of it. */
export const reviewStandingOptions = (kind: ReviewKind, id: string) =>
  queryOptions({
    queryKey: [...reviewsKey, "standing", kind, id],
    queryFn: ({ signal }) =>
      api(
        `/api/reviews/mine/${kind}/${encodeURIComponent(id)}`,
        reviewStandingSchema,
        signal,
      ),
    staleTime: 0,
    retry: false,
  });

export const myReviewsKey = [...reviewsKey, "mine"] as const;
/** Members' home: what they're asked for and what they wrote. Null signed out. */
export const myReviewsOptions = queryOptions({
  queryKey: myReviewsKey,
  queryFn: async ({ signal }): Promise<MyReviews | null> => {
    try {
      return await api("/api/reviews/mine", myReviewsSchema, signal);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 0,
  retry: false,
});

export const writeReview = (kind: ReviewKind, id: string, input: ReviewInput) =>
  post(on(kind, id), myReviewSchema, input);

export const dismissAsk = (kind: ReviewKind, id: string) =>
  post(`/api/reviews/asks/${kind}/${encodeURIComponent(id)}/dismiss`, ok);

export const saveReviewEmails = (emails: boolean) =>
  post(
    "/api/reviews/email-settings",
    reviewEmailSettingsSchema,
    { emails },
    "PUT",
  );

/** An email's "stop these" link: off on arrival, or back on. */
export const setReviewRequests = (input: { token: string; on: boolean }) =>
  post("/api/reviews/requests", reviewRequestsSchema, input);

/** What a page carries that a Reviews block set to "this page" reads. */
type Reviewed = {
  store?: SiteStore;
  course?: SiteCourse;
  community?: SiteCommunity;
};

/**
 * What a block's `of` means on a page: the thing it names, or on `current`
 * the product or course whose page this is, or the community on its home.
 */
export function reviewsTargetOn(
  of: unknown,
  page: Reviewed | undefined,
): { kind: ReviewKind; id: string } | null {
  const named = reviewsBlockTarget(of);
  if (named) return named;
  if (page?.store?.kind === "product" && page.store.product)
    return productReviewTarget(page.store.product);
  if (page?.course?.kind === "course" && page.course.course)
    return { kind: "course", id: page.course.course.id };
  if (page?.community?.at.view === "home")
    return { kind: "community", id: communityReviewId };
  return null;
}

/**
 * Reads what the Reviews blocks in these parts of a page show, so they
 * render with it; and on members' home the member's own, with their
 * cookie. A failure leaves a block to ask again (and draw nothing).
 */
export function prefetchReviews(
  parts: unknown[],
  page: Reviewed | undefined,
  preload: boolean,
) {
  const wanted = new Map<string, ReturnType<typeof reviewListOptions>>();
  const picked: Promise<unknown>[] = [];
  let mine = false;
  for (const part of parts) {
    for (const props of reviewsBlocksIn(part, page?.store?.product?.id)) {
      const limit = reviewsBlockLimit(
        props.limit ?? reviewsBlockDefaults.limit,
      );
      // A product's Reviews set to another product reads what its block
      // does: the product first, as a course sold in the store is
      // reviewed as its course.
      if (props.product) {
        picked.push(
          queryClient
            .ensureQueryData(productOptions(props.product))
            .then(({ product }) => {
              if (product.status !== "active") return;
              const target = productReviewTarget(product);
              return queryClient.ensureQueryData(
                reviewListOptions(target.kind, target.id, limit),
              );
            })
            .catch(() => undefined),
        );
        continue;
      }
      const target = reviewsTargetOn(props.of ?? reviewsBlockDefaults.of, page);
      if (!target) continue;
      wanted.set(
        `${target.kind}:${target.id}:${limit}`,
        reviewListOptions(target.kind, target.id, limit),
      );
    }
    if (part && typeof part === "object")
      mine ||= Object.values(part as Record<string, unknown>).some(
        (node) =>
          (node as { type?: { resolvedName?: string } } | null)?.type
            ?.resolvedName === membersReviewsBlockName,
      );
  }
  return [
    ...[...wanted.values()].map((options) =>
      queryClient.ensureQueryData(options).catch(() => undefined),
    ),
    ...picked,
    ...(mine && !preload
      ? [
          queryClient
            .fetchQuery({ ...myReviewsOptions, staleTime: 0 })
            .catch(() => undefined),
        ]
      : []),
  ];
}

/** After a write: every list, standing and ask is read again. */
export const reviewsChanged = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: reviewsKey });

/* Admin → Reviews --------------------------------------------------------- */

const adminReviewsKey = [...adminKey, "reviews"] as const;

export const adminReviewsOptions = (query: Partial<AdminReviewsQuery>) =>
  queryOptions({
    queryKey: [...adminReviewsKey, "list", query],
    queryFn: ({ signal }) =>
      api(`${admin}${queryString(query)}`, adminReviewsSchema, signal),
    placeholderData: (previous) => previous,
  });

export const reviewSettingsOptions = queryOptions({
  queryKey: [...adminReviewsKey, "settings"],
  queryFn: ({ signal }) =>
    api(`${admin}/settings`, reviewSettingsSchema, signal),
});

/** What a Reviews block can show, for the editor's picker. */
export const reviewTargetsOptions = queryOptions({
  queryKey: [...adminReviewsKey, "targets"],
  queryFn: ({ signal }) => api(`${admin}/targets`, reviewTargetsSchema, signal),
  staleTime: 60_000,
});

export const saveReviewSettings = (input: Partial<ReviewSettings>) =>
  post(`${admin}/settings`, reviewSettingsSchema, input, "PUT");

export const hideReview = (id: string, reason: string) =>
  post(`${admin}/${encodeURIComponent(id)}/hide`, adminReviewSchema, {
    reason,
  });

export const showReview = (id: string) =>
  remove(`${admin}/${encodeURIComponent(id)}/hide`, adminReviewSchema);

/** After a moderator's change: the admin's lists and the public ones. */
export async function adminReviewsChanged(client: QueryClient) {
  await Promise.all([
    client.invalidateQueries({ queryKey: adminReviewsKey }),
    client.invalidateQueries({ queryKey: reviewsKey }),
  ]);
}
