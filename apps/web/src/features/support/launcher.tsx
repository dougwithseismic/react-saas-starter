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
 *   `support.changed` on its topic, and each one (and the stream's `ready`
 *   and `reset`) asks again. While the stream can't carry it, the bubble
 *   asks every `supportLimits.pollMs` instead.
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

/** A message's first words, for the screen reader's announcement. */
function excerpt(body: string) {
  const line = body.replace(/\s+/g, " ").trim();
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}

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
    () => void client.invalidateQueries({ queryKey: supportMeKey(userId) }),
    [client, userId],
  );
  // Live: the conversation's topic on the shared stream.
  const topic = threadId ? realtimeTopic.support(threadId) : null;
  useRealtime(!!topic);
  useRealtimeTopic(topic);
  /** Whether the stream's last `ready` took this conversation's topic. */
  const carried = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: forgets on a new topic
  useEffect(() => {
    carried.current = false;
  }, [topic]);
  useRealtimeEvent("ready", (message) => {
    if (!topic) return;
    carried.current = message.data.topics.includes(topic);
    refresh();
  });
  useRealtimeEvent("reset", () => {
    if (topic) refresh();
  });
  useRealtimeEvent("support.changed", (message) => {
    if (threadId && message.data.conversationId === threadId) refresh();
  });
  // Polling while the stream can't carry it: refused, unreachable, or
  // not opened yet. Nothing comes before there's a conversation: the
  // team can't start one, and sending answers with the new state.
  useEffect(() => {
    if (!enabled || !topic) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (topic && carried.current && realtimeLive()) return;
      refresh();
    }, supportLimits.pollMs);
    return () => window.clearInterval(timer);
  }, [enabled, topic, refresh]);

  // A new reply is said aloud, wherever focus is.
  const [news, setNews] = useState("");
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!thread) return;
    const team = thread.messages.filter((message) => message.kind === "team");
    const seen = known.current;
    if (!seen) {
      known.current = new Set(team.map((message) => message.id));
      return;
    }
    const fresh = team.filter((message) => !seen.has(message.id));
    for (const message of fresh) seen.add(message.id);
    const last = fresh.at(-1);
    if (last)
      setNews(
        `New reply from ${last.author?.name ?? "the team"}: ${excerpt(last.body)}`,
      );
  }, [thread]);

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
