import type { DirectConversation, DirectMessage } from "@repo/contracts";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type ConversationPages,
  withMessage,
  withRemoved,
} from "../src/features/community/message-queries";

/** A stand-in for the browser's EventSource that the test drives. */
class FakeSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static made: FakeSource[] = [];
  readyState = FakeSource.CONNECTING;
  onerror: (() => void) | null = null;
  private handlers = new Map<string, ((event: MessageEvent) => void)[]>();
  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeSource.made.push(this);
  }
  addEventListener(type: string, handler: (event: MessageEvent) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  close() {
    this.readyState = FakeSource.CLOSED;
  }
  emit(type: string, data: unknown, id?: string) {
    const event = new MessageEvent(type, {
      data: JSON.stringify(data),
      lastEventId: id ?? "",
    });
    for (const handler of this.handlers.get(type) ?? []) handler(event);
  }
  fail(closed: boolean) {
    if (closed) this.readyState = FakeSource.CLOSED;
    this.onerror?.();
  }
}

const latest = () => FakeSource.made.at(-1) as FakeSource;

beforeEach(() => {
  FakeSource.made = [];
  vi.stubGlobal("EventSource", FakeSource);
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens one stream for the tab, hears events, and closes when no one wants it", async () => {
  const { useRealtime, useRealtimeEvent } = await import("../src/lib/realtime");
  const heard: unknown[] = [];
  const first = renderHook(() => {
    useRealtime(true);
    useRealtimeEvent("message.created", (message) => heard.push(message));
  });
  const second = renderHook(() => useRealtime(true));
  expect(FakeSource.made).toHaveLength(1);
  expect(latest().url).toBe("/api/realtime");
  expect(latest().init).toEqual({ withCredentials: true });
  act(() =>
    latest().emit(
      "message.created",
      { topic: "user:a", data: { conversationId: "c" } },
      "7",
    ),
  );
  expect(heard).toEqual([{ topic: "user:a", data: { conversationId: "c" } }]);
  second.unmount();
  expect(latest().readyState).not.toBe(FakeSource.CLOSED);
  first.unmount();
  expect(latest().readyState).toBe(FakeSource.CLOSED);
});

it("reopens with a new topic, catching up from the last event it heard", async () => {
  const { useRealtime, useRealtimeTopic } = await import("../src/lib/realtime");
  renderHook(() => useRealtime(true));
  act(() => latest().emit("ready", { topic: "", data: { topics: [] } }, "41"));
  const room = renderHook(() => useRealtimeTopic("event:e1"));
  await act(async () => {});
  expect(FakeSource.made).toHaveLength(2);
  expect(FakeSource.made[0]?.readyState).toBe(FakeSource.CLOSED);
  expect(latest().url).toBe("/api/realtime?topics=event%3Ae1&lastEventId=41");
  // The same topic again, or one leaving, doesn't reopen it.
  renderHook(() => useRealtimeTopic("event:e1"));
  room.unmount();
  await act(async () => {});
  expect(FakeSource.made).toHaveLength(2);
});

it("hears a signal with no id (typing) without moving where it catches up from", async () => {
  const { useRealtime, useRealtimeEvent, useRealtimeTopic } = await import(
    "../src/lib/realtime"
  );
  const heard: unknown[] = [];
  renderHook(() => {
    useRealtime(true);
    useRealtimeEvent("support.typing", (message) => heard.push(message));
  });
  act(() => latest().emit("ready", { topic: "", data: { topics: [] } }, "41"));
  // Signals are never stored, so the server sends them without an `id:`.
  const typing = {
    topic: "user:a",
    data: { conversationId: "c", who: "team", name: "Ana" },
  };
  act(() => latest().emit("support.typing", typing));
  expect(heard).toEqual([typing]);
  renderHook(() => useRealtimeTopic("support:c"));
  await act(async () => {});
  expect(latest().url).toBe("/api/realtime?topics=support%3Ac&lastEventId=41");
});

it("tries again later, slower each time, when the server refuses or is down", async () => {
  vi.useFakeTimers();
  const { useRealtime } = await import("../src/lib/realtime");
  renderHook(() => useRealtime(true));
  // A dropped stream the browser is reconnecting on its own: left alone.
  act(() => latest().fail(false));
  expect(FakeSource.made).toHaveLength(1);
  act(() => latest().fail(true));
  act(() => vi.advanceTimersByTime(1_900));
  expect(FakeSource.made).toHaveLength(1);
  act(() => vi.advanceTimersByTime(1_200));
  expect(FakeSource.made).toHaveLength(2);
  act(() => latest().fail(true));
  act(() => vi.advanceTimersByTime(3_100));
  expect(FakeSource.made).toHaveLength(2);
  act(() => vi.advanceTimersByTime(2_000));
  expect(FakeSource.made).toHaveLength(3);
});

it("closes a hidden tab's stream after a minute and reopens it on return", async () => {
  vi.useFakeTimers();
  let state: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  const { hiddenCloseMs, useRealtime } = await import("../src/lib/realtime");
  renderHook(() => useRealtime(true));
  act(() => latest().emit("ready", { topic: "", data: { topics: [] } }, "9"));
  state = "hidden";
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  act(() => vi.advanceTimersByTime(hiddenCloseMs));
  expect(latest().readyState).toBe(FakeSource.CLOSED);
  state = "visible";
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(FakeSource.made).toHaveLength(2);
  expect(latest().url).toBe("/api/realtime?lastEventId=9");
});

const message = (id: string, createdAt: string): DirectMessage => ({
  id,
  conversationId: "c",
  senderId: "a",
  body: id,
  removed: false,
  createdAt,
});
const page = (messages: DirectMessage[], more = false): DirectConversation => ({
  id: "c",
  other: { id: "b", name: "Bo", image: null, path: null },
  messages,
  more,
  canSend: true,
  cannotSend: null,
  blocked: false,
  readOnly: false,
});

it("puts a new message in the latest page once, in time order, and marks one removed", () => {
  const pages: ConversationPages = {
    pages: [
      page([message("m2", "2026-12-04T10:00:00Z")], true),
      page([message("m1", "2026-12-04T09:00:00Z")]),
    ],
    pageParams: [undefined, "m2"],
  };
  const added = withMessage(pages, message("m3", "2026-12-04T11:00:00Z"));
  expect(added?.pages[0]?.messages.map((m) => m.id)).toEqual(["m2", "m3"]);
  expect(withMessage(added, message("m3", "2026-12-04T11:00:00Z"))).toBe(added);
  expect(withMessage(pages, message("m1", "2026-12-04T09:00:00Z"))).toBe(pages);
  const early = withMessage(pages, message("m0", "2026-12-04T09:30:00Z"));
  expect(early?.pages[0]?.messages.map((m) => m.id)).toEqual(["m0", "m2"]);
  expect(withMessage(undefined, message("m3", "x"))).toBeUndefined();
  const removed = withRemoved(added, "m1");
  expect(removed?.pages[1]?.messages[0]).toMatchObject({
    id: "m1",
    body: "",
    removed: true,
  });
});
