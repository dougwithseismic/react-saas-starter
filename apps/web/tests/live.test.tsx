import type { AdminLive } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminLivePage, {
  cameFrom,
  liveSummary,
  timeOnSite,
} from "../src/features/admin/live";
import { liveOptions } from "../src/features/admin/queries";
import { analytics, watchEngagement } from "../src/lib/analytics";
import { watchPresence } from "../src/lib/presence";

// Who's on the site now (PRD 141, part A).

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
});

describe("an unlisted tab", () => {
  it("says it's open when visible, each visible minute, and when it leaves", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const tab = "9f1c7f0e-8b4a-4c1e-9d2a-3b5e6f7a8b9c";
    visibility = "hidden";
    const stop = watchPresence(send, tab);
    vi.advanceTimersByTime(5 * 60_000);
    expect(send).not.toHaveBeenCalled();
    visibility = "visible";
    vi.advanceTimersByTime(1000);
    expect(send.mock.calls).toEqual([[{ tab }]]);
    vi.advanceTimersByTime(59_000);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("pagehide"));
    expect(send).toHaveBeenLastCalledWith({ tab, left: true });
    stop();
    expect(send).toHaveBeenLastCalledWith({ tab, left: true });
    const calls = send.mock.calls.length;
    vi.advanceTimersByTime(10 * 60_000);
    expect(send).toHaveBeenCalledTimes(calls);
    // Only the tab's random id goes: no page, referrer or anything else.
    for (const [body] of send.mock.calls)
      expect(Object.keys(body).sort()).toEqual(
        "left" in body ? ["left", "tab"] : ["tab"],
      );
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
    visitors: 5,
    listed: 2,
    unlisted: 3,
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
    event: null,
    incident: null,
    openChats: null,
  };

  it("counts unlisted visitors in the total and says so", () => {
    expect(liveSummary(data)).toBe(
      "5 visitors with a page open in the last 5 minutes. 3 of them haven't said yes to cookies, so they're counted, not listed.",
    );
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
    expect(screen.getByText(/3 of them haven't said yes/)).toBeInTheDocument();
  });
});
