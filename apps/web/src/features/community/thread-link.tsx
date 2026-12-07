/*
 * A link to a chat message's thread, and the address that says which one
 * is open (`?thread=<message id>`). The chat (chat.tsx) draws the links;
 * the thread beside it (chat-thread.tsx) provides what they open, so
 * neither imports the other for it. A chat message's own post address
 * comes here too (`ToChatThread`), from the block and from the post page.
 */
import { communityHref } from "@repo/contracts";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  type MouseEvent,
  useContext,
  useLayoutEffect,
} from "react";

/** The search parameter that holds the open thread. */
export const threadParam = "thread";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The message whose thread an address's search opens, or null. */
export function openThreadOf(search: string): string | null {
  const value = new URLSearchParams(search)
    .get(threadParam)
    ?.trim()
    .toLowerCase();
  return value && uuidPattern.test(value) ? value : null;
}

/**
 * The address with the thread of message `id` open, or none for null. The
 * search's other parameters stay; the hash (a reply to scroll to) only when
 * it's given.
 */
export function threadHref(
  pathname: string,
  search: string,
  id: string | null,
  hash = "",
): string {
  const params = new URLSearchParams(search);
  if (id) params.set(threadParam, id);
  else params.delete(threadParam);
  const query = params.toString();
  const anchor = hash.replace(/^#/, "");
  return `${pathname}${query ? `?${query}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** The panel the open thread is drawn in, which its links control. */
export const threadPanelId = "chat-thread-panel";

export type ChatThreadState = {
  /** The message whose thread is open. */
  open: string | null;
  base: string;
  space: string;
  openThread: (id: string) => void;
};
/** Given by the chat with its thread beside it. */
export const ChatThreadContext = createContext<ChatThreadState | null>(null);

/**
 * A link to a chat message's thread: in the chat, it opens the thread
 * beside it (a click with a modifier still opens a tab) and says whether
 * it's the one open; elsewhere it's the message's own address.
 */
export function useThreadLink(base: string, space: string, id: string) {
  const state = useContext(ChatThreadContext);
  if (!state || state.space !== space)
    return {
      href: communityHref.post(base, space, id),
      onClick: undefined,
      open: false,
    };
  const open = state.open === id;
  return {
    href: threadHref(communityHref.space(base, space), "", id),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      state.openThread(id);
    },
    open,
    "aria-expanded": open,
    "aria-controls": open ? threadPanelId : undefined,
  };
}

/**
 * A chat message's own address (`/community/<space>/<id>`, as the bell,
 * emails and search link to it) opens its thread beside the chat. The block
 * sends a chat space's addresses here, and the post page a chat message it
 * finds at another space's address, so a chat message never shows as a
 * post: only this placeholder is drawn while the address changes.
 */
export function ToChatThread({
  base,
  space,
  post,
}: {
  base: string;
  space: string;
  post: string;
}) {
  const router = useRouter();
  const hash = useRouterState({ select: (s) => s.location.hash });
  // Before the first paint (it never runs on the server).
  useLayoutEffect(() => {
    void router.navigate({
      href: threadHref(communityHref.space(base, space), "", post, hash),
      replace: true,
      viewTransition: false,
      // The panel scrolls to a linked reply itself, not the page.
      hashScrollIntoView: false,
    });
  }, [router, base, space, post, hash]);
  return (
    <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
      <span className="cm-sr">Opening the thread</span>
    </div>
  );
}
