/*
 * The header's bell (PRD 102, part A1): for a signed-in member who can read
 * a space, how many replies, mentions and reactions they haven't seen, read
 * again every minute and when the tab comes back. Opening it lists them;
 * following one marks it read. Part A2 adds new posts in followed spaces,
 * moderators' outcomes and a link to the notification settings. Not in the
 * editor. Its number counts unread direct messages too (PRD 118, part A),
 * with a way into the inbox at the top of the list.
 */
import {
  type CommunityNotification,
  communityHref,
  communityNotificationSentence,
  isReadOnly,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Bell, MessageCircle } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { useEditing } from "../site/kit/editable";
import {
  communityKey,
  notificationCountOptions,
  notificationsOptions,
  problemOf,
  readNotifications,
} from "./queries";
import { useFitted, When } from "./time";
import "./bell.css";

function Item({
  notification,
  onOpen,
}: {
  notification: CommunityNotification;
  onOpen: (notification: CommunityNotification) => void;
}) {
  return (
    <a
      href={notification.href}
      className="cm-bell-item"
      data-unread={notification.read ? undefined : true}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onOpen(notification);
      }}
    >
      <span className="cm-bell-line">
        {communityNotificationSentence(notification)}
        {!notification.read && <span className="cm-bell-sr">, unread</span>}
      </span>
      {notification.title && (
        <span className="cm-bell-title">{notification.title}</span>
      )}
      {notification.excerpt && (
        <span className="cm-bell-excerpt">{notification.excerpt}</span>
      )}
      <span className="cm-bell-when">
        <When at={notification.at} />
      </span>
    </a>
  );
}

/**
 * The member's notifications, and opening one: it's marked read and its
 * page opens. The bell's panel and the notifications page (part D) share it.
 */
export function useNotificationList(readOnly: boolean, onOpen?: () => void) {
  const router = useRouter();
  const client = useQueryClient();
  const list = useQuery(notificationsOptions);
  const markRead = useMutation({
    mutationFn: (ids?: string[]) => readNotifications(ids),
    onSettled: () =>
      client.invalidateQueries({
        queryKey: [...communityKey, "notifications"],
      }),
  });
  const open = (notification: CommunityNotification) => {
    if (!notification.read && !readOnly) markRead.mutate([notification.id]);
    onOpen?.();
    void router.navigate({ href: notification.href });
  };
  return { list, markRead, open };
}

/** The list, or why there's nothing in it. */
export function NotificationItems({
  list,
  open,
}: Pick<ReturnType<typeof useNotificationList>, "list" | "open">) {
  if (list.isPending) return <p className="cm-bell-empty">Loading…</p>;
  if (list.isError)
    return (
      <p className="cm-bell-empty" role="alert">
        {problemOf(list.error)}
      </p>
    );
  if (list.data.notifications.length === 0)
    return (
      <p className="cm-bell-empty">
        Nothing yet. Replies to you, mentions, reactions to your posts, new
        posts in the spaces you follow and reminders for events you answered
        show here.
      </p>
    );
  return (
    <ul className="cm-bell-list">
      {list.data.notifications.map((notification) => (
        <li key={notification.id}>
          <Item notification={notification} onOpen={open} />
        </li>
      ))}
    </ul>
  );
}

function Panel({
  id,
  anchor,
  readOnly,
  messages,
  onClose,
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  readOnly: boolean;
  /** The inbox's address and its unread messages. */
  messages: { href: string; unread: number } | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  const { list, markRead, open } = useNotificationList(readOnly, onClose);
  // Under the button, right-aligned, kept inside the window.
  const shift = useFitted(true, anchor, panel, "end");
  useEffect(() => {
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          onClose();
          anchor.current?.focus();
        }
        return;
      }
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target))
        onClose();
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [anchor, onClose]);
  const unread = list.data?.unread ?? 0;
  return (
    <div
      ref={panel}
      id={id}
      role="dialog"
      aria-label="Notifications"
      className="cm-bell-panel"
      style={
        shift === null ? { left: 0, visibility: "hidden" } : { left: shift }
      }
    >
      <div className="cm-bell-head">
        <p className="cm-bell-heading">Notifications</p>
        {unread > 0 && !readOnly && (
          <button
            type="button"
            className="cm-bell-all"
            disabled={markRead.isPending}
            onClick={() => markRead.mutate(undefined)}
          >
            Mark all read
          </button>
        )}
      </div>
      {messages && (
        <a
          href={messages.href}
          className="cm-bell-messages"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            onClose();
            void router.navigate({ href: messages.href });
          }}
        >
          <MessageCircle size={16} aria-hidden="true" />
          <span>Messages</span>
          {messages.unread > 0 && (
            <span className="cm-bell-messages-count">
              {messages.unread > 99 ? "99+" : messages.unread}
              <span className="cm-bell-sr"> unread</span>
            </span>
          )}
        </a>
      )}
      <NotificationItems list={list} open={open} />
      {list.data && (
        <a
          href={list.data.settings}
          className="cm-bell-settings"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            onClose();
            void router.navigate({ href: list.data.settings });
          }}
        >
          Notification settings
        </a>
      )}
    </div>
  );
}

export function NavBellButton() {
  const editing = useEditing();
  // Only in the browser: the server render doesn't know who's reading.
  const hydrated = useHydrated();
  const session = useQuery({
    ...sessionOptions,
    enabled: !editing && hydrated,
  });
  const user = hydrated ? session.data?.user : undefined;
  const readOnly = isReadOnly((user as { role?: string } | undefined)?.role);
  const count = useQuery({
    ...notificationCountOptions,
    enabled: !editing && !!user,
  });
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // A new page closes the list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new address
  useEffect(() => setOpen(false), [pathname]);
  if (editing || !user || !count.data?.active) return null;
  const messages = count.data.messages;
  const unread = count.data.unread + messages;
  const inbox = count.data.path
    ? { href: communityHref.messages(count.data.path), unread: messages }
    : null;
  return (
    <span className="nav-bell-root">
      <button
        ref={button}
        type="button"
        className="nav-search nav-bell"
        aria-label={
          unread > 0
            ? `Notifications, ${unread} unread`
            : "Notifications, none unread"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && (
          <span className="nav-bell-count" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <Panel
          id={id}
          anchor={button}
          readOnly={readOnly}
          messages={inbox}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
