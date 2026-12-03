/*
 * Comments on lessons and posts (PRD 101, part B): a lesson's or post's
 * comments as this person reads them, the writes that change them, Admin →
 * Comments' lists and actions, and a member's comment emails. Everything
 * is read with the person's own session, so comments render in the browser
 * once the page has loaded.
 */
import {
  type AdminCommentsQuery,
  adminCommentSchema,
  adminCommentsSchema,
  type CommentAction,
  type CommentEmailSettings,
  type CommentInput,
  type CommentSettings,
  type CommentTargetKind,
  type CommunityReportInput,
  commentEmailSettingsSchema,
  commentHeartSchema,
  commentMadeSchema,
  commentSettingsSchema,
  commentsSchema,
} from "@repo/contracts";
import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { adminKey } from "../admin/queries";
import { queryString } from "../store/queries";

export const commentsKey = ["comments"] as const;
const one = (id: string) => `/api/comments/${encodeURIComponent(id)}`;
const admin = "/api/admin/comments";
const ok = z.object({ ok: z.literal(true) });

/**
 * A lesson's or post's comments, read again every 30 seconds, and on
 * mount: a server render's copy is the signed-out one.
 */
export const commentsOptions = (kind: CommentTargetKind, id: string) =>
  queryOptions({
    queryKey: [...commentsKey, kind, id],
    queryFn: ({ signal }) =>
      api(
        `/api/comments/on/${kind}/${encodeURIComponent(id)}`,
        commentsSchema,
        signal,
      ),
    staleTime: 0,
    refetchInterval: 30_000,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });

export const addComment = (
  kind: CommentTargetKind,
  id: string,
  input: CommentInput,
) =>
  post(
    `/api/comments/on/${kind}/${encodeURIComponent(id)}`,
    commentMadeSchema,
    input,
  );
export const editComment = (commentId: string, body: string) =>
  post(one(commentId), commentMadeSchema, { body }, "PATCH");
export const deleteComment = (commentId: string) => remove(one(commentId), ok);
export const heartComment = (commentId: string, on: boolean) =>
  on
    ? post(`${one(commentId)}/heart`, commentHeartSchema)
    : remove(`${one(commentId)}/heart`, commentHeartSchema);
export const reportComment = (commentId: string, input: CommunityReportInput) =>
  post(`${one(commentId)}/report`, z.object({ already: z.boolean() }), input);

/* Members' home ----------------------------------------------------------- */

export const commentEmailOptions = queryOptions({
  queryKey: [...commentsKey, "email"],
  queryFn: ({ signal }) =>
    api("/api/comments/email-settings", commentEmailSettingsSchema, signal),
});
export const saveCommentEmails = (
  input: Partial<Pick<CommentEmailSettings, "replyEmails" | "commentEmails">>,
) =>
  post(
    "/api/comments/email-settings",
    commentEmailSettingsSchema,
    input,
    "PUT",
  );

/* Admin → Comments -------------------------------------------------------- */

export const adminCommentsKey = [...adminKey, "comments"] as const;

export const adminCommentsOptions = (
  query: Omit<AdminCommentsQuery, "cursor">,
) =>
  infiniteQueryOptions({
    queryKey: [...adminCommentsKey, "list", query],
    queryFn: ({ signal, pageParam }) =>
      api(
        `${admin}${queryString({ ...query, cursor: pageParam })}`,
        adminCommentsSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    refetchInterval: 60_000,
  });

export const commentSettingsOptions = queryOptions({
  queryKey: [...adminCommentsKey, "settings"],
  queryFn: ({ signal }) =>
    api(`${admin}/settings`, commentSettingsSchema, signal),
});
export const saveCommentSettings = (input: Partial<CommentSettings>) =>
  post(`${admin}/settings`, commentSettingsSchema, input, "PUT");

const actionRoutes: Record<
  CommentAction,
  { path: string; method: "POST" | "DELETE" }
> = {
  approve: { path: "/approve", method: "POST" },
  hide: { path: "/hide", method: "POST" },
  unhide: { path: "/hide", method: "DELETE" },
  delete: { path: "", method: "DELETE" },
  dismiss: { path: "/dismiss", method: "POST" },
  pin: { path: "/pin", method: "POST" },
  unpin: { path: "/pin", method: "DELETE" },
};

export function moderateComment(commentId: string, action: CommentAction) {
  const route = actionRoutes[action];
  const path = `${admin}/${encodeURIComponent(commentId)}${route.path}`;
  return route.method === "DELETE"
    ? remove(path, adminCommentSchema)
    : post(path, adminCommentSchema);
}

export const muteCommenter = (
  userId: string,
  input: { days: number | null; reason?: string },
) =>
  post(
    `${admin}/mutes/${encodeURIComponent(userId)}`,
    z.object({ userId: z.string(), until: z.string().nullable() }),
    input,
  );
export const unmuteCommenter = (userId: string) =>
  remove(
    `${admin}/mutes/${encodeURIComponent(userId)}`,
    z.object({ userId: z.string() }),
  );

/**
 * After a moderation action: the site's comments, Admin → Comments and the
 * nav's waiting count.
 */
export function refreshComments(client: QueryClient) {
  void client.invalidateQueries({ queryKey: commentsKey });
  void client.invalidateQueries({ queryKey: adminCommentsKey });
  void client.invalidateQueries({ queryKey: [...adminKey, "overview"] });
}
