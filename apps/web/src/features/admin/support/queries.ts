/*
 * Admin → Support's reads and writes (PRD 140): the inbox a page at a time,
 * one conversation with its customer, a reply or a note, its status and
 * assignee, reading it, blocking its customer, and where the bubble shows.
 * The routes and shapes are in packages/contracts/src/support.ts.
 */
import {
  type SupportConversation,
  type SupportInbox,
  type SupportInboxQuery,
  type SupportReply,
  type SupportSettingsInput,
  type SupportUpdate,
  supportConversationSchema,
  supportInboxSchema,
  supportSettingsSchema,
} from "@repo/contracts";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { refreshLive } from "../../../lib/refresh-live";
import { adminKey } from "../queries";

const base = "/api/admin/support";
const one = (id: string) => `${base}/conversations/${encodeURIComponent(id)}`;
// What a write answers isn't relied on: the conversation is read again.
const any = z.unknown();

export const supportKey = [...adminKey, "support"] as const;
export const inboxKey = [...supportKey, "inbox"] as const;
export const conversationKey = (id: string) =>
  [...supportKey, "conversation", id] as const;
export const settingsKey = [...supportKey, "settings"] as const;

export type InboxFilters = Omit<SupportInboxQuery, "before">;
export type InboxPages = InfiniteData<SupportInbox, string | undefined>;

function queryString(query: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** The inbox, newest first, a page at a time (`before` the last row). */
export const inboxOptions = (filters: InboxFilters) =>
  infiniteQueryOptions({
    queryKey: [...inboxKey, filters],
    queryFn: ({ signal, pageParam }) =>
      api(
        `${base}/conversations${queryString({
          status: filters.status,
          assignee: filters.assignee,
          q: filters.q,
          before: pageParam,
        })}`,
        supportInboxSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.hasMore ? last.conversations.at(-1)?.lastMessageAt : undefined,
    // The stream says when something changes; this is the fallback.
    refetchInterval: 60_000,
  });

export const conversationOptions = (id: string) =>
  queryOptions({
    queryKey: conversationKey(id),
    queryFn: ({ signal }) => api(one(id), supportConversationSchema, signal),
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });

/** Where the bubble shows, and what it says (Admin → Support → Settings). */
export const supportSettingsOptions = queryOptions({
  queryKey: settingsKey,
  queryFn: ({ signal }) =>
    api(`${base}/settings`, supportSettingsSchema, signal),
});
/** A save changes only what it sends. */
export const saveSupportSettings = (input: SupportSettingsInput) =>
  post(`${base}/settings`, supportSettingsSchema, input, "PUT");

export const sendReply = (id: string, input: SupportReply) =>
  post(`${one(id)}/messages`, any, input);
export const updateConversation = (id: string, input: SupportUpdate) =>
  post(one(id), any, input, "PATCH");
export const readConversation = (id: string) => post(`${one(id)}/read`, any);
/**
 * A teammate is typing a reply (never a note): the customer hears it.
 * Nothing waits on it and a failure says nothing; no passkey prompt or
 * audit entry for it on the server.
 */
export const sendTeamTyping = (id: string) =>
  void post(`${one(id)}/typing`, z.null()).catch(() => {});
export const blockContact = (contactId: string) =>
  post(
    `${base}/contacts/${encodeURIComponent(contactId)}/block`,
    any,
    {},
    "PUT",
  );
export const unblockContact = (contactId: string) =>
  remove(`${base}/contacts/${encodeURIComponent(contactId)}/block`, any);

/**
 * After a write or a live change: the conversation (if given) and every
 * page of every inbox, and the sidebar's open count.
 */
export function refreshSupport(client: QueryClient, conversationId?: string) {
  if (conversationId)
    void refreshLive(client, { queryKey: conversationKey(conversationId) });
  void refreshLive(client, { queryKey: inboxKey });
  void refreshLive(client, { queryKey: [...adminKey, "overview"] });
}

/** Changes one conversation's row in every inbox already loaded. */
export function patchRows(
  client: QueryClient,
  id: string,
  change: (row: SupportInbox["conversations"][number]) => typeof row,
) {
  client.setQueriesData<InboxPages>({ queryKey: inboxKey }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            conversations: page.conversations.map((row) =>
              row.id === id ? change(row) : row,
            ),
          })),
        }
      : data,
  );
}

/** Changes the open conversation's copy, for a write that's on its way. */
export function patchConversation(
  client: QueryClient,
  id: string,
  change: (conversation: SupportConversation) => SupportConversation,
) {
  client.setQueryData<SupportConversation>(conversationKey(id), (data) =>
    data ? change(data) : data,
  );
}
