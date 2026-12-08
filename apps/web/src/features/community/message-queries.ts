/*
 * Direct messages' remote data (PRD 118, part A): the inbox, a conversation
 * (the latest page, then older ones on request), the new-message picker's
 * search, who can message the member and whom they blocked, and the
 * moderators' reported messages.
 * Live updates arrive over the real-time channel (live.tsx keeps these
 * caches current).
 */
import {
  type DirectConversation,
  type DirectMessage,
  type DirectReportInput,
  directConversationSchema,
  directInboxSchema,
  directMessageLimits,
  directMessageReportItemSchema,
  directMessageSchema,
  directRecipientsSchema,
  directReportSchema,
  directSettingsSchema,
  directStartSchema,
  type WhoCanMessage,
} from "@repo/contracts";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { refreshLive } from "../../lib/refresh-live";
import { queryString } from "../store/queries";
import {
  communityKey,
  notificationCountOptions,
  retryServerErrors,
} from "./queries";

const base = "/api/community/messages";
const ok = z.object({ ok: z.literal(true) });
const one = (id: string) => `${base}/${encodeURIComponent(id)}`;

export const messagesKey = [...communityKey, "messages"] as const;

export const inboxOptions = queryOptions({
  queryKey: [...messagesKey, "inbox"],
  queryFn: ({ signal }) => api(base, directInboxSchema, signal),
  retry: retryServerErrors,
});

/** A conversation's pages, newest first: each older page is loaded on request. */
export type ConversationPages = InfiniteData<
  DirectConversation,
  string | undefined
>;
export const conversationKey = (id: string) =>
  [...messagesKey, "conversation", id] as const;
export const conversationOptions = (id: string) =>
  infiniteQueryOptions({
    queryKey: conversationKey(id),
    queryFn: ({ signal, pageParam }) =>
      api(
        `${one(id)}${queryString({ before: pageParam })}`,
        directConversationSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.more ? (last.messages[0]?.id ?? undefined) : undefined,
    retry: retryServerErrors,
  });

/**
 * The new-message picker's search: members whose name matches and whom the
 * member may message now. Nothing is asked for under `searchMin` letters.
 */
export const recipientsOptions = (q: string) =>
  queryOptions({
    queryKey: [...messagesKey, "people", q],
    queryFn: ({ signal }) =>
      api(
        `${base}/people${queryString({ q })}`,
        directRecipientsSchema,
        signal,
      ),
    enabled: q.length >= directMessageLimits.searchMin,
    staleTime: 30_000,
    retry: false,
  });

export const messageSettingsOptions = queryOptions({
  queryKey: [...messagesKey, "settings"],
  queryFn: ({ signal }) =>
    api(`${base}/settings`, directSettingsSchema, signal),
});

export const messageReportsOptions = queryOptions({
  queryKey: [...messagesKey, "reports"],
  queryFn: ({ signal }) =>
    api(`${base}/reports`, z.array(directMessageReportItemSchema), signal),
  retry: false,
});

const byTime = (a: DirectMessage, b: DirectMessage) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** A conversation with a new message in its latest page, once. */
export function withMessage(
  pages: ConversationPages | undefined,
  message: DirectMessage,
): ConversationPages | undefined {
  const [latest, ...older] = pages?.pages ?? [];
  if (!pages || !latest) return pages;
  if (
    pages.pages.some((page) => page.messages.some((m) => m.id === message.id))
  )
    return pages;
  return {
    ...pages,
    pages: [
      { ...latest, messages: [...latest.messages, message].sort(byTime) },
      ...older,
    ],
  };
}

/** A conversation with a message shown as removed. */
export function withRemoved(
  pages: ConversationPages | undefined,
  messageId: string,
): ConversationPages | undefined {
  if (!pages) return pages;
  return {
    ...pages,
    pages: pages.pages.map((page) => ({
      ...page,
      messages: page.messages.map((message) =>
        message.id === messageId
          ? { ...message, body: "", removed: true }
          : message,
      ),
    })),
  };
}

/** The inbox and the unread counts (the bell and the tab bar). */
export function refreshInbox(client: QueryClient) {
  void refreshLive(client, { queryKey: inboxOptions.queryKey });
  void refreshLive(client, { queryKey: notificationCountOptions.queryKey });
}

/* Writes --------------------------------------------------------------- */

export const startConversation = (userId: string) =>
  post(base, directStartSchema, { userId });
export const sendMessage = (id: string, body: string) =>
  post(one(id), directMessageSchema, { body });
export const readConversation = (id: string) => post(`${one(id)}/read`, ok);
export const removeMessage = (id: string, messageId: string) =>
  remove(`${one(id)}/messages/${encodeURIComponent(messageId)}`, ok);
export const reportMessage = (
  id: string,
  messageId: string,
  input: DirectReportInput,
) =>
  post(
    `${one(id)}/messages/${encodeURIComponent(messageId)}/report`,
    directReportSchema,
    input,
  );
export const saveMessageSettings = (whoCanMessage: WhoCanMessage) =>
  post(`${base}/settings`, ok, { whoCanMessage }, "PUT");
export const blockMember = (userId: string) =>
  post(`${base}/blocks`, ok, { userId });
export const unblockMember = (userId: string) =>
  remove(`${base}/blocks/${encodeURIComponent(userId)}`, ok);
export const resolveMessageReport = (
  reportId: string,
  action: "dismiss" | "remove",
) => post(`${base}/reports/${encodeURIComponent(reportId)}`, ok, { action });
