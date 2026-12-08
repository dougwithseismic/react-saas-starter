/*
 * What the bubble's panel and the app's Support page ask and send (PRD
 * 140), apart from `me` itself (queries.ts): that one is in the app's
 * entry, since every page that may show the bubble asks it, and this
 * isn't, so only the panel and the page load it.
 *
 * - A message, a read mark and where to reply, each answered with the
 *   whole state again (a read mark with nothing).
 * - The app's Support page: their conversations, and one of them, and
 *   what a send there changes in them.
 * - Typing signals (part B1).
 * - Help suggestions: /docs guides and published answers, from the site's
 *   own search.
 */
import {
  type SearchSegment,
  type SupportContactInput,
  type SupportMe,
  type SupportSend,
  siteSearchLimits,
  siteSearchResultsSchema,
  supportLimits,
  supportMeSchema,
  supportMyConversationsSchema,
  supportThreadSchema,
} from "@repo/contracts";
import {
  keepPreviousData,
  queryOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { z } from "zod";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { realtimeLive } from "../../lib/realtime";
import { whileSending } from "./hello";
import { supportKey, supportMeKey } from "./queries";

export const sendSupportMessage = (input: SupportSend): Promise<SupportMe> =>
  whileSending(() => post("/api/support/messages", supportMeSchema, input));

/** Marks a conversation of theirs read, else their latest (204). */
export const readSupport = (conversationId?: string) =>
  post("/api/support/read", z.null(), conversationId ? { conversationId } : {});

export const saveSupportContact = (
  input: SupportContactInput,
): Promise<SupportMe> =>
  post("/api/support/contact", supportMeSchema, input, "PUT");

/* The app's Support page ------------------------------------------------ */

export const supportConversationsKey = (userId: string | null) =>
  [...supportKey, "conversations", userId ?? "visitor"] as const;

/** Theirs, the open one first, then newest first. */
export const supportConversationsOptions = (userId: string | null) =>
  queryOptions({
    queryKey: supportConversationsKey(userId),
    queryFn: ({ signal }) =>
      api("/api/support/conversations", supportMyConversationsSchema, signal),
    staleTime: 30_000,
  });

/** Every one of theirs that's been opened. */
export const supportThreadsKey = (userId: string | null) =>
  [...supportKey, "conversation", userId ?? "visitor"] as const;

export const supportConversationKey = (userId: string | null, id: string) =>
  [...supportThreadsKey(userId), id] as const;

/** One of theirs, as the bubble shows a conversation (404 if not theirs). */
export const supportConversationOptions = (userId: string | null, id: string) =>
  queryOptions({
    queryKey: supportConversationKey(userId, id),
    queryFn: ({ signal }) =>
      api(
        `/api/support/conversations/${encodeURIComponent(id)}`,
        supportThreadSchema,
        signal,
      ),
    staleTime: 30_000,
  });

/**
 * Keeps the bubble's copy and the Support page's in step with what a send
 * there says, and gives back the conversation it went to. The list, and a
 * conversation the answer isn't, are read again by the send's own
 * `support.changed` while the stream is open (their own topic is always on
 * it), so only here when it isn't.
 */
export function useAfterSend(userId: string | null) {
  const client = useQueryClient();
  return useCallback(
    (me: SupportMe, conversationId?: string) => {
      client.setQueryData(supportMeKey(userId), me);
      const thread = me.thread;
      const live = realtimeLive();
      if (thread && (!conversationId || thread.id === conversationId))
        client.setQueryData(supportConversationKey(userId, thread.id), thread);
      else if (conversationId && !live)
        void client.invalidateQueries({
          queryKey: supportConversationKey(userId, conversationId),
        });
      if (!live)
        void client.invalidateQueries({
          queryKey: supportConversationsKey(userId),
        });
      return thread;
    },
    [client, userId],
  );
}

/**
 * A send the server refused because another chat of theirs is open (409):
 * their chats are asked again, so the open one shows. Says whether it was.
 */
export function useOneOpenRefusal(userId: string | null) {
  const client = useQueryClient();
  return useCallback(
    (failure: unknown) => {
      if (!(failure instanceof ApiError) || failure.status !== 409)
        return false;
      for (const queryKey of [
        supportMeKey(userId),
        supportConversationsKey(userId),
      ])
        void client.invalidateQueries({ queryKey });
      return true;
    },
    [client, userId],
  );
}

/* Typing ---------------------------------------------------------------- */

/**
 * The customer is typing in this conversation of theirs. Nothing waits on
 * it and nothing is said if it fails: the next keystroke's signal tries
 * again. Never a passkey prompt: the server doesn't ask one for it.
 */
export const sendSupportTyping = (conversationId: string) =>
  void post("/api/support/typing", z.null(), { conversationId }).catch(
    () => {},
  );

/* Help suggestions ------------------------------------------------------ */

/** A /docs guide or a published answer that may answer what they ask. */
export type HelpLink = {
  kind: "docs" | "answers";
  key: string;
  title: string;
  text: string;
  href: string;
};

/** The site search's sources that are help. */
const helpKinds = new Set<string>([
  "docs",
  "answers",
] satisfies HelpLink["kind"][]);
/** Results asked for, before keeping the help among them. */
const helpAsked = 12;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const plain = (segments: readonly SearchSegment[]) =>
  oneLine(segments.map((segment) => segment.text).join(""));

/**
 * Up to `limit` guides and answers for their words, as the site's search
 * ranks them: one request (rate limited on the server), the rest of its
 * sources left out.
 */
export const helpOptions = (
  words: string,
  limit: number = supportLimits.suggestions,
) => {
  const q = oneLine(words).slice(0, siteSearchLimits.query);
  return queryOptions({
    queryKey: [...supportKey, "help", q.toLowerCase()],
    queryFn: async ({ signal }): Promise<HelpLink[]> => {
      const found = await api(
        `/api/site/search?${new URLSearchParams({ q, limit: String(helpAsked) })}`,
        siteSearchResultsSchema,
        signal,
      );
      return found.results
        .filter((result) => helpKinds.has(result.kind))
        .map((result) => ({
          kind: result.kind as HelpLink["kind"],
          key: `${result.kind}:${result.path}`,
          title: plain(result.title),
          text: plain(result.snippet),
          href: result.path,
        }));
    },
    select: (links) => links.slice(0, limit),
    staleTime: 5 * 60_000,
    // The last links stay while the next words' load.
    placeholderData: keepPreviousData,
    // A refusal (too many searches) isn't asked again at once.
    retry: false,
  });
};
