import {
  type AdminLive,
  type LiveVisitor,
  liveHelloDefault,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminLivePage, {
  cameFrom,
  liveSummary,
  timeOnSite,
} from "../src/features/admin/live";
import {
  axisTop,
  Change,
  minuteTotals,
  rank,
  runningTotal,
  unlistedPages,
} from "../src/features/admin/live-charts";
import { liveOptions } from "../src/features/admin/queries";
import { analytics, watchEngagement } from "../src/lib/analytics";
import {
  currentSession,
  firstPartyPlugin,
  sessionId,
} from "../src/lib/analytics-first-party";
import { watchPresence } from "../src/lib/presence";

// Who's on the site now (PRD 141, part A), and Say hi from it (part B).

// Who's looking: Say hi is for admins, never the read-only demo.
const auth = vi.hoisted(() => ({ role: "admin" }));
vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => ({
        user: { id: "admin-1", role: auth.role },
        session: { id: "s" },
      }),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

let visibility: DocumentVisibilityState = "visible";
beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the engagement beat", () => {
  it("goes once a minute while the tab is visible, never while it's hidden", () => {
    vi.useFakeTimers();
    const track = vi
      .spyOn(analytics, "track")
      .mockImplementation(() => Promise.resolve() as never);
    const beats = () =>
      track.mock.calls.filter(([name]) => name === "engagement");
    const stop = watchEngagement("/pricing");
    vi.advanceTimersByTime(59_000);
    expect(beats()).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(beats()).toEqual([["engagement", { path: "/pricing" }]]);
    visibility = "hidden";
    vi.advanceTimersByTime(10 * 60_000);
    expect(beats()).toHaveLength(1);
    visibility = "visible";
    vi.advanceTimersByTime(60_000);
    expect(beats()).toHaveLength(2);
    stop();
    vi.advanceTimersByTime(10 * 60_000);
    expect(beats()).toHaveLength(2);
  });

  it("counts the minute across pages, so a reader moving on still beats", () => {
    vi.useFakeTimers();
    const track = vi
      .spyOn(analytics, "track")
      .mockImplementation(() => Promise.resolve() as never);
    const beats = () =>
      track.mock.calls.filter(([name]) => name === "engagement");
    // The minute so far, from earlier tests: run it out on a page first.
    let stop = watchEngagement("/");
    while (!beats().length) vi.advanceTimersByTime(1000);
    stop();
    track.mockClear();
    // A new page every 40 seconds.
    stop = watchEngagement("/pricing");
    vi.advanceTimersByTime(40_000);
    stop();
    stop = watchEngagement("/features");
    vi.advanceTimersByTime(19_000);
    expect(beats()).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(beats()).toEqual([["engagement", { path: "/features" }]]);
    stop();
    // Each page still counts as engaged on its own.
    expect(
      track.mock.calls.filter(([name]) => name === "page_engaged"),
    ).toEqual([
      ["page_engaged", { path: "/pricing" }],
      ["page_engaged", { path: "/features" }],
    ]);
  });
});

describe("an unlisted tab", () => {
  const tab = "9f1c7f0e-8b4a-4c1e-9d2a-3b5e6f7a8b9c";
  const show = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  it("says it's open on becoming visible, each visible minute, and when it leaves", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    visibility = "hidden";
    const stop = watchPresence({ send, id: tab });
    vi.advanceTimersByTime(5 * 60_000);
    expect(send).not.toHaveBeenCalled();
    // At once on becoming visible, not a minute later.
    show("visible");
    expect(send.mock.calls).toEqual([[{ tab }]]);
    vi.advanceTimersByTime(59_000);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
    // Hidden: nothing, however long; back: at once.
    show("hidden");
    vi.advanceTimersByTime(10 * 60_000);
    expect(send).toHaveBeenCalledTimes(2);
    show("visible");
    expect(send).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event("pagehide"));
    expect(send).toHaveBeenLastCalledWith({ tab, left: true });
    // Back from the back-forward cache: open again.
    const restored = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(restored, "persisted", { value: true });
    window.dispatchEvent(restored);
    expect(send).toHaveBeenLastCalledWith({ tab });
    stop();
    expect(send).toHaveBeenLastCalledWith({ tab, left: true });
    const calls = send.mock.calls.length;
    vi.advanceTimersByTime(10 * 60_000);
    show("visible");
    expect(send).toHaveBeenCalledTimes(calls);
    // Only the tab's random id goes: no page, referrer or anything else.
    for (const [body] of send.mock.calls)
      expect(Object.keys(body).sort()).toEqual(
        "left" in body ? ["left", "tab"] : ["tab"],
      );
  });
  it("says it's on a site page for the read-only demo", () => {
    const send = vi.fn();
    const stop = watchPresence({ send, id: tab, site: true });
    expect(send).toHaveBeenCalledWith({ tab, site: true });
    stop();
  });
});

describe("the beat's session", () => {
  const key = "analytics-session";
  const id = "1b9f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  afterEach(() => sessionStorage.clear());
  it("goes on its own, in the visit as it stands, without keeping it alive", () => {
    const at = Date.now() - 10 * 60_000;
    sessionStorage.setItem(key, JSON.stringify({ id, at }));
    const send = vi.fn();
    const beat = vi.fn();
    const plugin = firstPartyPlugin({ send, beat, path: () => "/a" });
    plugin.track("engagement", { path: "/pricing" });
    plugin.flush();
    expect(beat).toHaveBeenCalledWith({ sessionId: id, path: "/pricing" });
    // Not with the events, and the idle clock didn't move.
    expect(send.mock.calls.flat(2)).toEqual([]);
    expect(JSON.parse(sessionStorage.getItem(key) ?? "{}").at).toBe(at);
  });
  it("stops once the visit has gone 30 minutes without an event", () => {
    sessionStorage.setItem(
      key,
      JSON.stringify({ id, at: Date.now() - 31 * 60_000 }),
    );
    const beat = vi.fn();
    firstPartyPlugin({ send: vi.fn(), beat }).track("engagement", {
      path: "/pricing",
    });
    expect(beat).not.toHaveBeenCalled();
    expect(currentSession()).toBeNull();
    // A real event starts a new visit, and beats go in it.
    const fresh = sessionId();
    expect(fresh).not.toBe(id);
    expect(currentSession()).toBe(fresh);
  });
});

describe("Admin → Live", () => {
  it("says how long a visit has lasted", () => {
    const at = "2026-12-08T12:00:00Z";
    expect(timeOnSite(at, "2026-12-08T12:00:40Z")).toBe("Under a minute");
    expect(timeOnSite(at, "2026-12-08T12:10:05Z")).toBe("10 min");
    expect(timeOnSite(at, "2026-12-08T13:00:00Z")).toBe("1 h");
    expect(timeOnSite(at, "2026-12-08T13:25:00Z")).toBe("1 h 25 min");
  });

  const now = "2026-12-08T12:30:00Z";
  const data: AdminLive = {
    at: now,
    visitors: 2,
    unlistedTabs: 3,
    rows: [
      {
        id: "session-a",
        path: "/pricing",
        pages: 3,
        campaign: "newsletter · spring",
        referrer: "news.example",
        country: "DE",
        device: "phone",
        startedAt: "2026-12-08T12:20:00Z",
        lastSeenAt: "2026-12-08T12:29:30Z",
        user: {
          id: "user-1",
          name: "W. F.",
          plan: "pro",
          organisation: { id: "org-1", name: "F. S." },
        },
      },
      {
        id: "session-b",
        path: "/blog/hello",
        pages: 1,
        campaign: null,
        referrer: null,
        country: null,
        device: null,
        startedAt: "2026-12-08T12:29:00Z",
        lastSeenAt: "2026-12-08T12:29:20Z",
        user: null,
      },
    ],
    today: {
      signUps: 4,
      orders: 2,
      revenue: [{ currency: "usd", amount: 9000 }],
    },
    yesterday: { signUps: 2, orders: 2, revenue: [] },
    trend: {
      minutes: Array.from({ length: 30 }, (_, index) => ({
        at: new Date(Date.parse(now) - (29 - index) * 60_000).toISOString(),
        visitors: index === 29 ? 2 : index % 3,
        unlistedTabs: index === 29 ? 3 : 0,
      })),
      hours: Array.from({ length: 13 }, (_, hour) => ({
        at: new Date(
          Date.parse("2026-12-08T00:00:00Z") + hour * 3_600_000,
        ).toISOString(),
        signUps: hour === 9 ? 3 : hour === 12 ? 1 : 0,
        orders: hour === 11 ? 2 : 0,
        revenue: hour === 11 ? [{ currency: "usd", amount: 9000 }] : [],
      })),
    },
    event: null,
    incident: null,
    openChats: null,
  };

  it("runs today's hours up to now, and names the minutes", () => {
    const signUps = runningTotal(data.trend.hours, (hour) => hour.signUps);
    expect(signUps.values).toHaveLength(14);
    expect(signUps.values[0]).toBe(0);
    expect(signUps.values.at(-1)).toBe(data.today.signUps);
    expect(signUps.labels[0]).toBe("Midnight UTC");
    expect(signUps.labels[10]).toBe("By 10:00 UTC");
    expect(signUps.labels.at(-1)).toBe("Now");
    const minutes = minuteTotals(data.trend.minutes);
    expect(minutes.values.at(-1)).toBe(data.visitors);
    expect(minutes.labels.at(-1)).toBe("Now");
  });

  it("tops the half hour's axis just above the peak, with a whole half", () => {
    expect([0, 3, 5, 7, 11, 23, 150].map(axisTop)).toEqual([
      4, 4, 6, 8, 12, 30, 150,
    ]);
  });

  it("ranks what visitors share, most first", () => {
    expect(
      rank(
        [{ at: "/b" }, { at: "/a" }, { at: "/b" }, { at: null }],
        (row) => row.at,
      ),
    ).toEqual([
      { key: "/b", label: "/b", value: 2 },
      { key: "/a", label: "/a", value: 1 },
    ]);
  });

  it("sets today beside yesterday by this time", () => {
    const { rerender } = render(<Change today={4} yesterday={2} />);
    expect(screen.getByText("Up 2 on yesterday")).toBeInTheDocument();
    rerender(<Change today={1} yesterday={3} />);
    expect(screen.getByText("Down 2 on yesterday")).toBeInTheDocument();
    rerender(<Change today={2} yesterday={2} />);
    expect(screen.getByText("Level with yesterday")).toBeInTheDocument();
  });

  it("counts tabs with no cookie answer apart from the visitors", () => {
    expect(liveSummary(data)).toBe(
      "2 visitors with a page open in the last 5 minutes. Besides them, 3 pages are open in tabs whose visitor hasn't answered the cookie banner: counted per tab, never listed.",
    );
    expect(unlistedPages(1)).toBe("1 page open, no cookie answer yet");
    expect(unlistedPages(3)).toBe("3 pages open, no cookie answer yet");
    expect(cameFrom(data.rows[0] as never)).toBe("newsletter · spring");
    expect(cameFrom(data.rows[1] as never)).toBe("Direct");
  });

  it("lists each visitor with their page and, when signed in, who they are", async () => {
    const root = createRootRoute({ component: Outlet });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/admin/live",
      component: AdminLivePage,
    });
    const router = createRouter({
      routeTree: root.addChildren([page]),
      history: createMemoryHistory({ initialEntries: ["/admin/live"] }),
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(liveOptions.queryKey, data);
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await act(() => router.load());
    const table = await screen.findByRole("table", {
      name: "On the site now",
    });
    const rows = within(table).getAllByRole("row");
    // The header, then one row per listed visitor; the unlisted aren't rows.
    expect(rows).toHaveLength(3);
    const [, signedIn, visitor] = rows;
    expect(signedIn).toHaveTextContent("/pricing");
    expect(signedIn).toHaveTextContent("Germany");
    expect(signedIn).toHaveTextContent("Phone");
    expect(signedIn).toHaveTextContent("9 min");
    expect(
      within(signedIn as HTMLElement).getAllByRole("link", {
        name: "W. F.",
      })[0],
    ).toHaveAttribute("href", "/admin/users?selected=user-1");
    expect(
      within(signedIn as HTMLElement).getAllByRole("link", {
        name: "F. S.",
      })[0],
    ).toHaveAttribute("href", "/admin/organisations?selected=org-1");
    expect(signedIn).toHaveTextContent("Pro");
    expect(visitor).toHaveTextContent("/blog/hello");
    expect(visitor).toHaveTextContent("Direct");
    expect(visitor).toHaveTextContent("Visitor");
    expect(
      screen.getByText(/3 pages are open in tabs whose visitor/),
    ).toBeInTheDocument();
    // Above the table: everyone now, the half hour, and where they are.
    const hero = screen.getByRole("region", { name: "On the site now" });
    expect(hero).toHaveTextContent("2");
    expect(hero).toHaveTextContent("+ 3 pages open, no cookie answer yet");
    expect(hero).toHaveTextContent("Phone 100%");
    expect(
      within(hero).getByRole("img", { name: /On the site each minute/ }),
    ).toHaveAccessibleName(
      "On the site each minute, the last 30 minutes: 2 visitors now, 2 visitors at the most.",
    );
    expect(screen.getByRole("region", { name: "Pages" })).toHaveTextContent(
      "/pricing",
    );
    expect(screen.getByRole("region", { name: "Came from" })).toHaveTextContent(
      "newsletter · spring",
    );
    expect(screen.getByRole("region", { name: "Countries" })).toHaveTextContent(
      "Germany",
    );
  });

  // Part B: Say hi into a visitor's chat bubble.
  function renderLive(role: string, rows: AdminLive["rows"]) {
    const root = createRootRoute({ component: Outlet });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/admin/live",
      component: AdminLivePage,
    });
    const chat = createRoute({
      getParentRoute: () => root,
      path: "/admin/support/$conversationId",
      component: () => null,
    });
    const router = createRouter({
      routeTree: root.addChildren([page, chat]),
      history: createMemoryHistory({ initialEntries: ["/admin/live"] }),
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(liveOptions.queryKey, { ...data, rows });
    auth.role = role;
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return { router, client };
  }
  const [first, second] = data.rows as [LiveVisitor, LiveVisitor];

  it("says hi to a visitor from their row, and shows it waiting", async () => {
    const said: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        said.push({ url: String(input), body: JSON.parse(String(init?.body)) });
        return new Response(
          JSON.stringify({
            can: true,
            said: "waiting",
            conversationId: null,
            openChat: null,
          }),
          { status: 202, headers: { "Content-Type": "application/json" } },
        );
      }),
    );
    const { router } = renderLive("admin", [
      {
        ...first,
        hello: { can: true, said: null, conversationId: null, openChat: null },
      },
      {
        ...second,
        hello: { can: false, said: null, conversationId: null, openChat: null },
      },
    ]);
    await act(() => router.load());
    const table = await screen.findByRole("table", {
      name: "On the site now",
    });
    const [, signedIn, visitor] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(visitor).toHaveTextContent("No chat here");
    expect(
      within(visitor).queryByRole("button", { name: "Say hi" }),
    ).toBeNull();
    fireEvent.click(within(signedIn).getByRole("button", { name: "Say hi" }));
    const words = await screen.findByRole("textbox", {
      name: /^Say hi to W\. F\./,
    });
    expect(words).toHaveValue(liveHelloDefault);
    fireEvent.change(words, { target: { value: "Need a hand with plans?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await within(signedIn).findByText("Waiting for their tab"),
    ).toBeInTheDocument();
    expect(said).toEqual([
      {
        url: "/api/admin/live/hello",
        body: { visitor: "session-a", body: "Need a hand with plans?" },
      },
    ]);
    vi.unstubAllGlobals();
  });

  it("links to the chat a hello started, and never offers it to the demo", async () => {
    const { router } = renderLive("viewer", [
      {
        ...first,
        hello: {
          can: true,
          said: "opened",
          conversationId: "conv-1",
          openChat: "conv-1",
        },
      },
      {
        ...second,
        hello: { can: true, said: null, conversationId: null, openChat: null },
      },
    ]);
    await act(() => router.load());
    const table = await screen.findByRole("table", {
      name: "On the site now",
    });
    const [, signedIn, visitor] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(
      within(signedIn).getByRole("link", { name: "Open chat" }),
    ).toHaveAttribute("href", "/admin/support/conv-1");
    expect(
      within(visitor).queryByRole("button", { name: "Say hi" }),
    ).toBeNull();
  });

  it("links to a chat they have open in place of Say hi", async () => {
    const { router } = renderLive("admin", [
      {
        ...first,
        hello: { can: true, said: null, conversationId: null, openChat: "q-1" },
      },
      {
        ...second,
        hello: {
          can: false,
          said: null,
          conversationId: null,
          openChat: "q-2",
        },
      },
    ]);
    await act(() => router.load());
    const table = await screen.findByRole("table", {
      name: "On the site now",
    });
    const [, signedIn, visitor] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(
      within(signedIn).getByRole("link", { name: "Open chat" }),
    ).toHaveAttribute("href", "/admin/support/q-1");
    expect(
      within(signedIn).queryByRole("button", { name: "Say hi" }),
    ).toBeNull();
    // Even where the bubble isn't: the chat's still theirs.
    expect(
      within(visitor).getByRole("link", { name: "Open chat" }),
    ).toHaveAttribute("href", "/admin/support/q-2");
  });
});
