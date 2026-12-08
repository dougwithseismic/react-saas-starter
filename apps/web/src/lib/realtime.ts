/*
 * The real-time channel in the browser (PRD 118, part A): one EventSource
 * per tab on `realtimePath`, shared by everything that listens (see
 * packages/contracts/src/realtime.ts for what it carries).
 *
 * - `useRealtime(on)` keeps the stream open while any caller wants it (the
 *   community's live updates do, for a signed-in member).
 * - `useRealtimeEvent(type, handler)` hears one type of event.
 * - `useRealtimeTopic(topic)` adds a topic beyond the member's own (a chat
 *   space or an event's live room, parts B and C): the stream reopens with
 *   it and catches up from the last event it heard, so nothing is missed.
 *
 * A dropped stream reconnects by itself and catches up. One the server
 * refuses (signed out, too many tabs) or can't reach is tried again later,
 * waiting longer each time. A tab hidden for a minute closes its stream so
 * tabs left open don't each hold a connection; it reopens, and catches up,
 * when the tab comes back.
 */
import {
  type RealtimeEventType,
  type RealtimeMessage,
  realtimeEventTypes,
  realtimePath,
} from "@repo/contracts";
import { useEffect, useLayoutEffect, useRef } from "react";

type Listener = (message: RealtimeMessage) => void;

/** How long a hidden tab keeps its stream. */
export const hiddenCloseMs = 60_000;
const maxRetryMs = 5 * 60_000;

const listeners = new Map<RealtimeEventType, Set<Listener>>();
/** Topics asked for, each with how many callers want it. */
const topics = new Map<string, number>();
let holders = 0;
let source: EventSource | null = null;
/** The topics the open stream asked for. */
let opened = new Set<string>();
let lastEventId: string | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let retries = 0;
let hidden: ReturnType<typeof setTimeout> | undefined;
let settling = false;

function address() {
  const params = new URLSearchParams();
  const wanted = [...topics.keys()].sort();
  if (wanted.length) params.set("topics", wanted.join(","));
  if (lastEventId) params.set("lastEventId", lastEventId);
  const query = params.toString();
  return query ? `${realtimePath}?${query}` : realtimePath;
}

function close() {
  clearTimeout(retry);
  retry = undefined;
  source?.close();
  source = null;
}

function open() {
  close();
  if (holders === 0 || typeof EventSource === "undefined") return;
  const stream = new EventSource(address(), { withCredentials: true });
  source = stream;
  opened = new Set(topics.keys());
  for (const type of realtimeEventTypes)
    stream.addEventListener(type, (event) => {
      const { data, lastEventId: id } = event as MessageEvent<string>;
      if (id) lastEventId = id;
      if (type === "ready") retries = 0;
      let message: RealtimeMessage;
      try {
        message = JSON.parse(data) as RealtimeMessage;
      } catch {
        return;
      }
      for (const listener of listeners.get(type) ?? []) listener(message);
    });
  stream.onerror = () => {
    // Still connecting means the browser is reconnecting on its own.
    if (source !== stream || stream.readyState !== EventSource.CLOSED) return;
    source = null;
    const wait = Math.min(maxRetryMs, 2_000 * 2 ** retries++);
    retry = setTimeout(open, wait + Math.random() * 1_000);
  };
  if (document.visibilityState === "hidden") onVisibility();
}

/** Reopens once callers settle, if one asked for a topic the stream lacks. */
function settle() {
  if (settling) return;
  settling = true;
  queueMicrotask(() => {
    settling = false;
    if (!source) return;
    for (const topic of topics.keys())
      if (!opened.has(topic)) {
        open();
        return;
      }
  });
}

function onVisibility() {
  clearTimeout(hidden);
  if (document.visibilityState === "hidden")
    hidden = setTimeout(close, hiddenCloseMs);
  else if (holders > 0 && !source && !retry) open();
}

/** Whether the stream is open now, for a caller that polls when it isn't. */
export const realtimeLive = () => source?.readyState === 1;

/** Keeps the stream open while `on`. */
export function useRealtime(on: boolean) {
  useEffect(() => {
    if (!on) return;
    holders++;
    if (holders === 1) {
      document.addEventListener("visibilitychange", onVisibility);
      open();
    }
    return () => {
      holders--;
      if (holders > 0) return;
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(hidden);
      close();
      // The next person to sign in starts afresh.
      lastEventId = null;
      retries = 0;
    };
  }, [on]);
}

/** Calls `handler` with each event of this type, from any topic. */
export function useRealtimeEvent<T extends RealtimeEventType>(
  type: T,
  handler: (message: RealtimeMessage<T>) => void,
) {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const listener: Listener = (message) =>
      latest.current(message as RealtimeMessage<T>);
    let set = listeners.get(type);
    if (!set) {
      set = new Set();
      listeners.set(type, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }, [type]);
}

/**
 * Listens on a topic beyond the member's own while mounted (null for none).
 * The server leaves out one the member can't read; `ready` lists those taken.
 */
export function useRealtimeTopic(topic: string | null) {
  useEffect(() => {
    if (!topic) return;
    topics.set(topic, (topics.get(topic) ?? 0) + 1);
    settle();
    return () => {
      const left = (topics.get(topic) ?? 1) - 1;
      // A topic no one wants goes at the next reopen; until then its
      // events are heard and ignored.
      if (left > 0) topics.set(topic, left);
      else topics.delete(topic);
    };
  }, [topic]);
}
