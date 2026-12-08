/*
 * The community's live updates (PRD 118, part A), drawn once for the whole
 * app from the router's root: for a signed-in member who can read a space,
 * the real-time channel stays open and keeps what's on screen current. A
 * new message lands in its conversation and the inbox, and the bell and
 * the tab bar count it; a removed one goes; reading a conversation in
 * another tab clears its count. After too long away, what's shown is read
 * again. No stylesheet here: this is in the app's entry.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRealtime, useRealtimeEvent } from "../../lib/realtime";
import { refreshLive } from "../../lib/refresh-live";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import {
  type ConversationPages,
  conversationKey,
  messagesKey,
  refreshInbox,
  withMessage,
  withRemoved,
} from "./message-queries";
import { notificationCountOptions } from "./queries";

/** Up to how long a tab waits to refetch after `reset`. */
const resetSpreadMs = 5_000;

export function LiveUpdates() {
  const client = useQueryClient();
  // Only in the browser: the server render doesn't know who's reading.
  const hydrated = useHydrated();
  const session = useQuery({ ...sessionOptions, enabled: hydrated });
  const user = hydrated ? session.data?.user : undefined;
  const count = useQuery({ ...notificationCountOptions, enabled: !!user });
  useRealtime(!!user && !!count.data?.active);
  useRealtimeEvent("message.created", ({ data }) => {
    client.setQueryData<ConversationPages>(
      conversationKey(data.conversationId),
      (pages) => withMessage(pages, data.message),
    );
    refreshInbox(client);
  });
  useRealtimeEvent("message.removed", ({ data }) => {
    client.setQueryData<ConversationPages>(
      conversationKey(data.conversationId),
      (pages) => withRemoved(pages, data.messageId),
    );
    refreshInbox(client);
  });
  useRealtimeEvent("conversation.read", () => refreshInbox(client));
  // Once the stream is open (again), what's on screen is fetched afresh:
  // anything sent between the page's fetch and the stream, or while it was
  // away, is then there, and events from now on keep it current. On
  // `reset` too, when too much was missed to catch up: that comes to every
  // tab at once when the server lost its database connection for a moment,
  // so each waits a few seconds at random first.
  const refetch = () => {
    void refreshLive(client, { queryKey: messagesKey });
    void refreshLive(client, { queryKey: notificationCountOptions.queryKey });
  };
  useRealtimeEvent("ready", refetch);
  useRealtimeEvent("reset", () => {
    setTimeout(refetch, Math.random() * resetSpreadMs);
  });
  return null;
}
