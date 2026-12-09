import {
  type CommentAnchor,
  type CommentPeople,
  commentPeopleSchema,
  isEmailKey,
  mentionedIds,
  type PageComment,
  type PageCommentList,
  type PageCommentRead,
  type PageCommentThread,
  pageCommentListSchema,
  pageCommentThreadSchema,
  pagePresenceSchema,
  pagesPresenceSchema,
  presenceLimits,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../../lib/api";
import { adminKey } from "../../admin/queries";

/** A page's API, or an email's by its key (PRD 146, part C). */
const base = (pageId: string) =>
  `/api/admin/${isEmailKey(pageId) ? "emails" : "pages"}/${encodeURIComponent(pageId)}`;
const beat = presenceLimits.beatSeconds * 1000;

/** A page's comment threads; refreshed with the heartbeat, so others' show. */
export const commentsOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...adminKey, "page-comments", pageId],
    queryFn: ({ signal }) =>
      api(`${base(pageId)}/comments`, pageCommentListSchema, signal),
    refetchInterval: beat,
    refetchOnWindowFocus: "always",
  });

/** The admins a comment can mention. */
export const commentPeopleOptions = queryOptions({
  queryKey: [...adminKey, "page-comment-people"],
  queryFn: ({ signal }) =>
    api("/api/admin/page-comment-people", commentPeopleSchema, signal),
  staleTime: 5 * 60_000,
});

/** Who else has a page open (or `path`'s), for viewers, who don't beat. */
export const presenceOptions = (
  pageId: string,
  path = `${base(pageId)}/presence`,
) =>
  queryOptions({
    queryKey: [...adminKey, "page-presence", pageId, path],
    queryFn: ({ signal }) => api(path, pagePresenceSchema, signal),
    refetchInterval: beat,
  });

/** Every page someone has open, for Admin → Pages. */
export const pagesPresenceOptions = queryOptions({
  queryKey: [...adminKey, "pages-presence"],
  queryFn: ({ signal }) =>
    api("/api/admin/page-presence", pagesPresenceSchema, signal),
  refetchInterval: beat,
});

/** `path` is another presence's (a component's main, PRD 78). */
export const presenceBeat = (
  pageId: string,
  tab: string,
  editing: boolean,
  path = `${base(pageId)}/presence`,
) => post(path, pagePresenceSchema, { tab, editing });

/** Says goodbye as the tab leaves; `keepalive` lets it outlive the page. */
export function presenceLeave(
  pageId: string,
  tab: string,
  path = `${base(pageId)}/presence`,
) {
  void fetch(`${path}/${encodeURIComponent(tab)}`, {
    method: "DELETE",
    credentials: "include",
    keepalive: true,
  }).catch(() => undefined);
}

type Me = { id: string; name: string; image: string | null };

/**
 * Every change to a page's comments, applied to the list at once and put
 * back if the server refuses it. Each answers the thread as saved, and
 * the list is fetched again once the last change settles, so a refresh
 * that started before a change can't leave the list as it was.
 */
export function useCommentActions(pageId: string, me: Me | null) {
  const queryClient = useQueryClient();
  const key = commentsOptions(pageId).queryKey;
  const mutationKey = ["page-comments", pageId];
  const now = () => new Date().toISOString();

  /** Applies a change to the cached list, returning how to undo it. */
  async function optimistic(
    change: (threads: PageCommentThread[]) => PageCommentThread[],
  ) {
    await queryClient.cancelQueries({ queryKey: key });
    const before = queryClient.getQueryData<PageCommentList>(key);
    if (before)
      queryClient.setQueryData<PageCommentList>(key, {
        threads: change(before.threads),
      });
    return () => {
      if (before) queryClient.setQueryData(key, before);
    };
  }
  const put = (thread: PageCommentThread) =>
    queryClient.setQueryData<PageCommentList>(key, (list) => {
      if (!list) return list;
      const known = list.threads.some((entry) => entry.id === thread.id);
      return {
        threads: known
          ? list.threads.map((entry) =>
              entry.id === thread.id ? thread : entry,
            )
          : [thread, ...list.threads],
      };
    });
  const drop = (threadId: string) =>
    queryClient.setQueryData<PageCommentList>(key, (list) =>
      list
        ? { threads: list.threads.filter((entry) => entry.id !== threadId) }
        : list,
    );
  // (A change still on its way would be undone by the refetch: the last
  // one to settle refetches for all.)
  const settle = () => {
    if (queryClient.isMutating({ mutationKey }) <= 1)
      void queryClient.invalidateQueries({ queryKey: key });
  };
  const author = me ? { id: me.id, name: me.name, image: me.image } : null;
  // Mentions by name while a comment saves, from the people it was written
  // with, so none reads "@someone" until the server answers.
  const mentionsIn = (body: string, known: PageComment["mentions"] = []) => {
    const people =
      queryClient.getQueryData<CommentPeople>(commentPeopleOptions.queryKey)
        ?.people ?? [];
    return mentionedIds(body).flatMap((id) => {
      const found = known.find((each) => each.id === id);
      if (found) return [found];
      const person = people.find((each) => each.id === id);
      return person ? [{ id, name: person.name, mentionable: true }] : [];
    });
  };
  const draftComment = (body: string) => ({
    id: `pending-${crypto.randomUUID()}`,
    author,
    body,
    mentions: mentionsIn(body),
    createdAt: now(),
    editedAt: null,
  });

  const create = useMutation({
    mutationKey,
    onSettled: settle,
    mutationFn: (input: {
      body: string;
      anchor: CommentAnchor;
      tempId: string;
    }) =>
      post(`${base(pageId)}/comments`, pageCommentThreadSchema, {
        body: input.body,
        anchor: input.anchor,
      }),
    onMutate: (input) =>
      optimistic((threads) => [
        {
          id: input.tempId,
          pageId,
          anchor: input.anchor,
          comments: [draftComment(input.body)],
          resolvedAt: null,
          resolvedBy: null,
          unread: false,
          createdAt: now(),
          lastActivityAt: now(),
        },
        ...threads,
      ]),
    onSuccess: (thread, input) => {
      drop(input.tempId);
      put(thread);
    },
    onError: (_error, _input, undo) => undo?.(),
  });

  const reply = useMutation({
    mutationKey,
    onSettled: settle,
    mutationFn: (input: { threadId: string; body: string }) =>
      post(
        `${base(pageId)}/comments/${encodeURIComponent(input.threadId)}/replies`,
        pageCommentThreadSchema,
        { body: input.body },
      ),
    onMutate: (input) =>
      optimistic((threads) =>
        threads.map((thread) =>
          thread.id === input.threadId
            ? {
                ...thread,
                comments: [...thread.comments, draftComment(input.body)],
                unread: false,
                lastActivityAt: now(),
              }
            : thread,
        ),
      ),
    onSuccess: put,
    onError: (_error, _input, undo) => undo?.(),
  });

  const edit = useMutation({
    mutationKey,
    onSettled: settle,
    mutationFn: (input: {
      threadId: string;
      commentId: string;
      body: string;
    }) =>
      post(
        `${base(pageId)}/comments/${encodeURIComponent(input.threadId)}/comments/${encodeURIComponent(input.commentId)}`,
        pageCommentThreadSchema,
        { body: input.body },
        "PATCH",
      ),
    onMutate: (input) =>
      optimistic((threads) =>
        threads.map((thread) =>
          thread.id === input.threadId
            ? {
                ...thread,
                comments: thread.comments.map((comment) =>
                  comment.id === input.commentId
                    ? {
                        ...comment,
                        body: input.body,
                        mentions: mentionsIn(input.body, comment.mentions),
                        editedAt: now(),
                      }
                    : comment,
                ),
              }
            : thread,
        ),
      ),
    onSuccess: put,
    onError: (_error, _input, undo) => undo?.(),
  });

  const removeComment = useMutation({
    mutationKey,
    onSettled: settle,
    mutationFn: (input: { threadId: string; commentId: string }) =>
      remove(
        `${base(pageId)}/comments/${encodeURIComponent(input.threadId)}/comments/${encodeURIComponent(input.commentId)}`,
        z.object({ thread: pageCommentThreadSchema.nullable() }),
      ),
    onMutate: (input) =>
      optimistic((threads) =>
        threads.flatMap((thread) => {
          if (thread.id !== input.threadId) return [thread];
          if (thread.comments[0]?.id === input.commentId) return [];
          return [
            {
              ...thread,
              comments: thread.comments.filter(
                (comment) => comment.id !== input.commentId,
              ),
            },
          ];
        }),
      ),
    onSuccess: (result, input) =>
      result.thread ? put(result.thread) : drop(input.threadId),
    onError: (_error, _input, undo) => undo?.(),
  });

  const resolve = useMutation({
    mutationKey,
    onSettled: settle,
    mutationFn: (input: { threadId: string; resolved: boolean }) =>
      post(
        `${base(pageId)}/comments/${encodeURIComponent(input.threadId)}/${input.resolved ? "resolve" : "reopen"}`,
        pageCommentThreadSchema,
      ),
    onMutate: (input) =>
      optimistic((threads) =>
        threads.map((thread) =>
          thread.id === input.threadId
            ? {
                ...thread,
                resolvedAt: input.resolved ? now() : null,
                resolvedBy: input.resolved ? author : null,
              }
            : thread,
        ),
      ),
    onSuccess: put,
    onError: (_error, _input, undo) => undo?.(),
  });

  /** Each thread read up to its newest comment shown (`seen`). */
  const read = useMutation({
    mutationKey,
    mutationFn: (threads: PageCommentRead["threads"]) =>
      post(`${base(pageId)}/comments/read`, z.null(), { threads }),
    onMutate: (reads) =>
      optimistic((threads) =>
        threads.map((thread) =>
          reads.some((entry) => entry.id === thread.id)
            ? { ...thread, unread: false }
            : thread,
        ),
      ),
    // A read that didn't save shows as unread again on the refresh.
    onSettled: settle,
  });

  return { create, reply, edit, remove: removeComment, resolve, read };
}
export type CommentActions = ReturnType<typeof useCommentActions>;
