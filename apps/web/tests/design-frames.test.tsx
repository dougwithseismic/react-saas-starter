/*
 * Admin → Design's frames (PRD 107, part B): the turns four of them load
 * in, the places they draw in (every frame that can be seen, frames only
 * near the screen while there's room), none starting while a canvas
 * moves, no frames inside a frame, and the session a frame borrows from
 * the page around it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  isTopWindow,
  places,
  settleAfter,
  turns,
} from "../src/features/design/frames";
import { PagePreview } from "../src/features/design/preview";

describe("turns", () => {
  it("lets so many go at once, the rest in the order they asked", () => {
    const take = turns(2);
    const started: string[] = [];
    const giveA = take(() => started.push("a"));
    const giveB = take(() => started.push("b"));
    const giveC = take(() => started.push("c"));
    expect(started).toEqual(["a", "b"]);
    giveA();
    expect(started).toEqual(["a", "b", "c"]);
    // Given back twice, or by one that never had it: nothing more starts.
    giveA();
    take(() => started.push("d"));
    expect(started).toEqual(["a", "b", "c"]);
    giveB();
    giveC();
    expect(started).toEqual(["a", "b", "c", "d"]);
  });

  it("starts a frame that can be seen before those that can't", () => {
    const take = turns(1);
    const started: string[] = [];
    const giveA = take(() => started.push("a"));
    take(() => started.push("near"));
    let seen = false;
    take(
      () => started.push("seen"),
      () => seen,
    );
    // It came into sight while it waited.
    seen = true;
    giveA();
    expect(started).toEqual(["a", "seen"]);
  });

  it("forgets one that stops waiting", () => {
    const take = turns(1);
    const started: string[] = [];
    const giveA = take(() => started.push("a"));
    const stopB = take(() => started.push("b"));
    take(() => started.push("c"));
    stopB();
    giveA();
    expect(started).toEqual(["a", "c"]);
  });
});

describe("while a canvas moves", () => {
  // One clock for them all: the canvas's motion is the module's, in a copy
  // of their own. Their last move ends in fake time, which the real clock
  // may not have reached when the previews below draw: in the previews'
  // copy, no frame would load until some other move came to rest.
  let motion: typeof import("../src/features/design/frames");
  beforeAll(async () => {
    vi.resetModules();
    motion = await import("../src/features/design/frames");
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance", "Date"],
    });
  });
  afterAll(() => vi.useRealTimers());

  it("is moving until it has been still a moment, and says when it comes to rest", () => {
    const rested = vi.fn();
    const stop = motion.onStill(rested);
    motion.markMoving();
    expect(motion.isMoving()).toBe(true);
    vi.advanceTimersByTime(settleAfter - 20);
    // Moved again before it settled: it waits from the last move.
    motion.markMoving();
    vi.advanceTimersByTime(settleAfter - 20);
    expect(motion.isMoving()).toBe(true);
    expect(rested).not.toHaveBeenCalled();
    vi.advanceTimersByTime(40);
    expect(motion.isMoving()).toBe(false);
    expect(rested).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does what waits for rest now when still, then, or not at all once cancelled", () => {
    const now = vi.fn();
    motion.whenStill(now);
    expect(now).toHaveBeenCalledTimes(1);

    motion.markMoving();
    const later = vi.fn();
    const dropped = vi.fn();
    motion.whenStill(later);
    const cancel = motion.whenStill(dropped);
    cancel();
    expect(later).not.toHaveBeenCalled();
    vi.advanceTimersByTime(settleAfter);
    expect(later).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();
    // Once, not every time it rests.
    motion.markMoving();
    vi.advanceTimersByTime(settleAfter);
    expect(later).toHaveBeenCalledTimes(1);
  });

  it("starts no turn while it moves, and the waiting ones once it rests", () => {
    const take = turns(2, { paused: motion.isMoving, resume: motion.onStill });
    const started: string[] = [];
    motion.markMoving();
    const giveA = take(() => started.push("a"));
    take(() => started.push("b"));
    take(() => started.push("c"));
    expect(started).toEqual([]);
    vi.advanceTimersByTime(settleAfter);
    expect(started).toEqual(["a", "b"]);
    // One given back mid-pan waits for rest too.
    motion.markMoving();
    giveA();
    expect(started).toEqual(["a", "b"]);
    vi.advanceTimersByTime(settleAfter);
    expect(started).toEqual(["a", "b", "c"]);
  });
});

describe("places to draw in", () => {
  const setUp = (limit: number) => {
    const place = places(limit);
    const held = new Map<string, boolean>();
    const ask = (name: string, seen: boolean) => {
      const claim = place(seen, (now) => held.set(name, now));
      return {
        see: claim.see,
        // Its frame is gone with it.
        release: () => {
          claim.release();
          held.delete(name);
        },
      };
    };
    const drawn = () =>
      [...held]
        .filter(([, now]) => now)
        .map(([name]) => name)
        .sort();
    return { ask, drawn };
  };

  it("draws every frame that can be seen, past the limit, and frames near it only while there's room", () => {
    const { ask, drawn } = setUp(2);
    const a = ask("a", false);
    ask("b", false);
    ask("c", false);
    expect(drawn()).toEqual(["a", "b"]);
    // Coming into sight, frames take the places of those only near, the
    // first to ask first.
    const one = ask("seen-1", true);
    expect(drawn()).toEqual(["b", "seen-1"]);
    ask("seen-2", true);
    expect(drawn()).toEqual(["seen-1", "seen-2"]);
    const three = ask("seen-3", true);
    expect(drawn()).toEqual(["seen-1", "seen-2", "seen-3"]);
    // Out of sight but still near, it's back under the limit.
    three.see(false);
    expect(drawn()).toEqual(["seen-1", "seen-2"]);
    // A place given back goes to the first still waiting.
    one.release();
    expect(drawn()).toEqual(["a", "seen-2"]);
    a.release();
    expect(drawn()).toEqual(["b", "seen-2"]);
  });

  it("gives a place to one that comes into sight while it waits", () => {
    const { ask, drawn } = setUp(1);
    ask("a", false);
    const waiting = ask("b", false);
    expect(drawn()).toEqual(["a"]);
    waiting.see(true);
    expect(drawn()).toEqual(["b"]);
    // Released while it waited, it's never told it has a place.
    const gone = ask("c", false);
    gone.release();
    waiting.release();
    expect(drawn()).toEqual(["a"]);
  });
});

describe("frames only in the top window", () => {
  /** Everything is on screen. */
  class OnScreen {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.callback(
        [{ isIntersecting: true, target } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }

  beforeEach(() => vi.stubGlobal("IntersectionObserver", OnScreen));
  afterEach(() => vi.unstubAllGlobals());

  it("knows the top window from a frame's", () => {
    expect(isTopWindow(window)).toBe(true);
    expect(isTopWindow(null)).toBe(false);
    const frame = { top: window } as unknown as Window;
    expect(isTopWindow(Object.assign(frame, { self: frame }))).toBe(false);
    const elsewhere = Object.defineProperty({}, "top", {
      get: () => {
        throw new Error("Blocked a frame with another origin");
      },
    }) as Window;
    expect(isTopWindow(elsewhere)).toBe(false);
  });

  // The draft's queries never answer here: what's asserted is where it draws.
  const queries = new QueryClient({
    defaultOptions: {
      queries: { retry: false, queryFn: () => new Promise(() => {}) },
    },
  });
  const withQueries = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queries}>{children}</QueryClientProvider>
  );

  // The preview loads the site's renderer when it first draws, which in a
  // full parallel run can take longer than waitFor's default second.
  it("draws a page's preview in the top window, in the page itself, and only its placeholder in a frame", {
    timeout: 10_000,
  }, async () => {
    const top = render(
      <PagePreview pageId="page_pricing" title="Pricing" width={64} />,
      { wrapper: withQueries },
    );
    await waitFor(
      () =>
        expect(
          top.container.querySelector("[data-draft-preview]"),
        ).not.toBeNull(),
      { timeout: 5000 },
    );
    // No frame boots the app for it.
    expect(top.container.querySelector("iframe")).toBeNull();
    top.unmount();

    // The same preview in a screen that's itself drawn in a frame.
    const host = document.createElement("iframe");
    document.body.append(host);
    const inside = host.contentDocument as Document;
    expect(isTopWindow(host.contentWindow)).toBe(false);
    const container = inside.createElement("div");
    inside.body.append(container);
    const framed = render(
      <PagePreview pageId="page_pricing" title="Pricing" width={64} />,
      { container, wrapper: withQueries },
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const preview = container.querySelector("[data-preview]");
    expect(preview?.getAttribute("data-preview-state")).toBe("idle");
    expect(container.querySelector("iframe, [data-draft-preview]")).toBeNull();
    framed.unmount();
    host.remove();
  });
});

describe("a frame's borrowed session", () => {
  afterEach(() => {
    vi.resetModules();
    Reflect.deleteProperty(window, "frameElement");
    Reflect.deleteProperty(window, "__starterSession");
  });

  /** frame-session.ts as a window whose frame element is `element` loads it. */
  const loadIn = async (element: Element | null) => {
    Object.defineProperty(window, "frameElement", {
      configurable: true,
      get: () => element,
    });
    vi.resetModules();
    return import("../src/lib/frame-session");
  };

  it("reads a copy of the page's session in a frame the page marked", async () => {
    const session = { user: { id: "user_1", role: "admin" } };
    const marked = document.createElement("iframe");
    marked.setAttribute("data-session-from-parent", "");
    const frame = await loadIn(marked);
    expect(frame.framedSession).toBe(true);
    // In jsdom the page around this window is this window.
    frame.lendSession(() => session);
    const borrowed = frame.borrowedSession();
    expect(borrowed).toEqual(session);
    expect(borrowed).not.toBe(session);
    // Signed out (a visitor on /ui-kit): it takes that too.
    frame.lendSession(() => null);
    expect(frame.borrowedSession()).toBeNull();
    // Nothing to lend yet: it asks the server.
    frame.lendSession(() => undefined);
    expect(frame.borrowedSession()).toBeUndefined();
  });

  it("asks the server in any other frame, and in the page itself", async () => {
    const unmarked = await loadIn(document.createElement("iframe"));
    unmarked.lendSession(() => ({ user: { id: "user_1" } }));
    expect(unmarked.framedSession).toBe(false);
    expect(unmarked.borrowedSession()).toBeUndefined();
    const page = await loadIn(null);
    expect(page.framedSession).toBe(false);
    expect(page.borrowedSession()).toBeUndefined();
  });
});
