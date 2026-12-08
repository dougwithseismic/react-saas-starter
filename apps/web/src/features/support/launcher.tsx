/*
 * The support bubble's launcher (PRD 140): the round button in the bottom
 * right corner, loaded once host.tsx says the bubble shows here. It holds
 * the conversation's live updates, so the unread count is right while the
 * panel is closed, and loads the panel the first time it opens (fetching
 * its code as soon as a pointer or focus comes near).
 *
 * - `GET /api/support/me` is asked at once only for someone signed in or a
 *   browser that has written before (state.ts); anyone else's first
 *   request is when they reach for the button.
 * - Once there's a conversation, the real-time stream carries
 *   `support.changed` for it, and each one (and the stream's `ready` and
 *   `reset`) asks again: on their own topic (`user:<id>`, which every
 *   stream hears) for someone signed in, on the conversation's
 *   (`support:<id>`) for a visitor. While the stream can't carry it, the
 *   bubble asks every `supportLimits.pollMs` instead: for someone signed
 *   in, while it isn't open; for a visitor, until a `ready` says it took
 *   their conversation's topic. Someone signed in has the app's Support
 *   page's copies marked old too, so it shows what changed when it opens.
 * - Where it sits, and when it steps aside, is in launcher.css.
 */
import {
  realtimeTopic,
  type SupportSurface,
  supportLimits,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, X } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  realtimeLive,
  useRealtime,
  useRealtimeEvent,
  useRealtimeTopic,
} from "../../lib/realtime";
import { refreshLive } from "../../lib/refresh-live";
import { supportConversationsKey, supportThreadsKey } from "./chat-queries";
import { hidePeek } from "./hello";
import { useReplyNews } from "./news";
import { HelloPeek } from "./peek";
import { supportMeKey, supportMeOptions } from "./queries";
import {
  closeSupport,
  hasThreadHint,
  openSupport,
  setThreadHint,
  useSupportOpen,
} from "./state";
import "./launcher.css";

const loadPanel = () => import("./panel");
const Panel = lazy(loadPanel);

export default function Launcher({
  surface,
  userId,
  settled,
}: {
  surface: SupportSurface;
  userId: string | null;
  /** Whether the session is known, so `me` is asked as the right person. */
  settled: boolean;
}) {
  const client = useQueryClient();
  const open = useSupportOpen();
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [reached, setReached] = useState(hasThreadHint);
  const enabled = settled && (!!userId || reached || open);
  const query = useQuery({ ...supportMeOptions(userId), enabled });
  const me = query.data;
  const thread = me?.thread ?? null;
  const threadId = thread?.id || null;

  // Remember whether this browser has a conversation, for the next page.
  useEffect(() => {
    if (me && !userId && !me.contact?.signedIn) setThreadHint(!!me.thread);
  }, [me, userId]);

  const refresh = useCallback(
    () => void refreshLive(client, { queryKey: supportMeKey(userId) }),
    [client, userId],
  );
  // Live: someone signed in hears their conversations on their own topic,
  // which every stream carries; a visitor's needs its conversation's.
  const account = !!userId && !!me?.contact?.signedIn;
  const listening = !threadId
    ? null
    : account
      ? realtimeTopic.user(userId)
      : realtimeTopic.support(threadId);
  useRealtime(!!listening);
  useRealtimeTopic(account ? null : listening);
  /** Whether the stream's last `ready` took the topic it's heard on. */
  const carried = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: forgets on a new topic
  useEffect(() => {
    carried.current = false;
  }, [listening]);
  useRealtimeEvent("ready", (message) => {
    if (!listening) return;
    carried.current = message.data.topics.includes(listening);
    refresh();
  });
  useRealtimeEvent("reset", () => {
    if (listening) refresh();
  });
  useRealtimeEvent("support.changed", (message) => {
    if (!listening) return;
    if (
      account
        ? message.topic !== listening
        : message.data.conversationId !== threadId
    )
      return;
    // Any of their conversations may be the latest now. Their list and an
    // older chat are asked again if the bubble shows them, else when shown.
    refresh();
    for (const queryKey of [
      supportConversationsKey(userId),
      supportThreadsKey(userId),
    ])
      void client.invalidateQueries({ queryKey });
  });
  // Polling while the stream can't carry it: refused, unreachable, or
  // not opened yet. Someone signed in is heard on any open stream (their
  // own topic is always on it, even one another feature opened, with no
  // `ready` for the bubble); a visitor's topic only once a `ready` says.
  // Nothing comes before there's a conversation: the team can't start
  // one, and sending answers with the new state.
  useEffect(() => {
    if (!enabled || !listening) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if ((account || carried.current) && realtimeLive()) return;
      refresh();
    }, supportLimits.pollMs);
    return () => window.clearInterval(timer);
  }, [enabled, listening, account, refresh]);

  // A new reply is said aloud, wherever focus is, and for someone signed
  // in makes a sound (unless they muted it in the panel).
  const [news] = useReplyNews(thread?.messages ?? null, { chime: account });

  // The panel stays once opened: what was scrolled to and typed is kept,
  // and it closes with its own animation.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // Just closed with focus inside it (or lost to the page): back to the
  // button. Never on arriving, when focus is on the page by rights.
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    const active = document.activeElement;
    const panel = document.getElementById(panelId);
    if (!active || active === document.body || panel?.contains(active))
      button.current?.focus({ preventScroll: true });
  }, [open, panelId]);

  // A hello from Live peeks until the panel opens (PRD 141, part B).
  useEffect(() => {
    if (open) hidePeek();
  }, [open]);

  const off =
    me && !(surface === "site" ? me.widget.siteChat : me.widget.appChat);
  useEffect(() => {
    if (off) closeSupport({ restoreFocus: false });
  }, [off]);
  const close = useCallback(() => closeSupport(), []);
  if (off) return null;

  const reach = () => {
    setReached(true);
    void loadPanel();
  };
  const unread = !open && thread ? thread.unread : 0;
  const label = open
    ? "Close chat"
    : unread > 0
      ? `Open chat (${unread} unread)`
      : "Chat with us";
  return (
    <>
      <div
        className={`support-ui support-launcher-root${surface === "site" ? " site" : ""}`}
        data-surface={surface}
        data-open={open || undefined}
      >
        <button
          ref={button}
          type="button"
          className="support-launcher"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={mounted ? panelId : undefined}
          onPointerEnter={reach}
          onPointerDown={reach}
          onFocus={reach}
          onClick={() => (open ? closeSupport() : openSupport(button.current))}
        >
          <MessageCircle
            className="support-launcher-icon"
            data-icon="chat"
            aria-hidden="true"
          />
          <X
            className="support-launcher-icon"
            data-icon="close"
            aria-hidden="true"
          />
          {unread > 0 && (
            <span className="support-launcher-badge" aria-hidden="true">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
        {/* Only with a conversation, where a reply can come, and a live
            region rather than a status: the page's own status is the one
            it means. */}
        {thread && (
          <p className="support-sr" aria-live="polite" aria-atomic="true">
            {news}
          </p>
        )}
        <HelloPeek thread={thread} onOpen={() => openSupport(button.current)} />
      </div>
      {mounted && (
        <Suspense fallback={null}>
          <Panel
            id={panelId}
            surface={surface}
            userId={userId}
            me={me ?? null}
            loading={enabled && query.isPending}
            failed={query.isError && !me}
            onRetry={refresh}
            open={open}
            onClose={close}
          />
        </Suspense>
      )}
    </>
  );
}
