import type {
  DataExportState,
  SupportReport,
  SupportReportDays,
  SupportReportPerson,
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
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminSupportReportsPage from "../src/features/admin/support/reports";
import { adminSupportReportsSearch } from "../src/features/admin/support/search";

// Admin → Support → Reports (PRD 143, part B1): the tiles, the chart and
// the per-person table for the range in the address, the agent's row, an
// empty range, Download CSV for the same range, the range control moving
// the address, and (part B2) the zip of every conversation. Against a
// stubbed API; the figures are the server's.

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({
    children,
    to,
    search: _search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    search?: unknown;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

// Who's signed in: an admin, or the read-only demo.
const signedIn = vi.hoisted(() => ({ role: "admin" }));

vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => ({
        user: { id: "user_ana", name: "Ana", role: signedIn.role },
      }),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

const none = { good: 0, okay: 0, bad: 0, goodShare: null };

const person = (
  overrides: Partial<SupportReportPerson> & Pick<SupportReportPerson, "name">,
): SupportReportPerson => ({
  id: `user_${overrides.name.split(" ")[0]?.toLowerCase()}`,
  agent: false,
  conversations: 0,
  replies: 0,
  firstResponseMedian: null,
  ratings: none,
  ...overrides,
});

function report(
  days: SupportReportDays,
  overrides: Partial<SupportReport> = {},
): SupportReport {
  return {
    days,
    from: "2026-11-09",
    to: "2026-12-08",
    timezone: "Europe/London",
    officeHours: true,
    conversations: 42,
    notAnswered: 3,
    firstResponse: { count: 39, median: 12, p90: 185 },
    resolve: { count: 30, median: 26 * 60, p90: 52 * 60 },
    ratings: { good: 9, okay: 1, bad: 1, goodShare: 9 / 11 },
    byDay: [
      { date: "2026-12-06", started: 2, replies: 6, resolved: 1 },
      { date: "2026-12-07", started: 4, replies: 9, resolved: 3 },
      { date: "2026-12-08", started: 1, replies: 2, resolved: 0 },
    ],
    people: [
      person({
        name: "Ana Admin",
        conversations: 20,
        replies: 51,
        firstResponseMedian: 9,
        ratings: { good: 6, okay: 1, bad: 0, goodShare: 6 / 7 },
      }),
      person({
        name: "Ben Ito",
        conversations: 14,
        replies: 30,
        firstResponseMedian: 25,
        ratings: { good: 3, okay: 0, bad: 1, goodShare: 0.75 },
      }),
      person({
        id: null,
        name: "Assistant",
        agent: true,
        conversations: 8,
        replies: 12,
        firstResponseMedian: 0.5,
      }),
    ],
    ...overrides,
  };
}

let reports: Partial<Record<SupportReportDays, SupportReport>>;
let asked: string[] = [];
let loadFails = false;
// The support export's state, and the methods it was called with.
let exportState: DataExportState;
let exportCalls: string[] = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  if (url.pathname === "/api/admin/support/export") {
    const method = init?.method ?? "GET";
    exportCalls.push(method);
    if (method === "POST")
      exportState = {
        ...exportState,
        export: {
          id: "export_1",
          status: "pending",
          createdAt: "2031-06-09T10:00:00.000Z",
          expiresAt: "2031-06-10T10:00:00.000Z",
          readyAt: null,
          bytes: null,
          fileName: null,
          error: null,
          downloadUrl: null,
        },
        remaining: exportState.remaining - 1,
      };
    return json(exportState, method === "POST" ? 202 : 200);
  }
  if (url.pathname !== "/api/admin/support/reports")
    return json({ error: { message: "Not found" } }, 404);
  asked.push(url.search);
  if (loadFails)
    return json({ error: { message: "The server is down." } }, 503);
  const days = Number(url.searchParams.get("days")) as SupportReportDays;
  return json(reports[days] ?? report(days));
}

beforeEach(() => {
  reports = {};
  asked = [];
  loadFails = false;
  signedIn.role = "admin";
  exportState = { export: null, remaining: 3, emails: true };
  exportCalls = [];
  vi.stubGlobal("fetch", vi.fn(answer));
  // The chart measures its box, which jsdom doesn't draw: say it's 600px.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly measured: ResizeObserverCallback) {}
      observe() {
        this.measured(
          [{ contentRect: { width: 600 } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

/** The page at `start`, on a router with its real address and search. */
async function renderPage(start = "/admin/support/reports?days=30") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute({ component: Outlet });
  const admin = createRoute({
    getParentRoute: () => root,
    path: "/admin",
    component: Outlet,
  });
  const page = createRoute({
    getParentRoute: () => admin,
    path: "support/reports",
    component: AdminSupportReportsPage,
    validateSearch: (search) => adminSupportReportsSearch.parse(search),
  });
  const router = createRouter({
    routeTree: root.addChildren([admin.addChildren([page])]),
    history: createMemoryHistory({ initialEntries: [start] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return router;
}

/** A tile in the totals, by its label. */
async function tile(label: string) {
  const totals = await screen.findByRole("region", { name: "Totals" });
  const element = within(totals).getByText(label).parentElement;
  if (!element) throw new Error(`No tile ${label}`);
  return element;
}

const rowOf = (name: string) => {
  const row = screen
    .getByRole("cell", { name: new RegExp(name) })
    .closest("tr");
  if (!row) throw new Error(`No row for ${name}`);
  return row;
};

describe("Admin → Support → Reports", () => {
  it("shows the range's tiles, in people's units", async () => {
    await renderPage();
    expect(
      screen.getByRole("heading", { name: "Support reports" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Support" }),
    ).toHaveAttribute("href", "/admin/support");
    const conversations = await tile("Conversations");
    expect(conversations).toHaveTextContent("42");
    expect(conversations).toHaveTextContent("3 not answered yet");
    const first = await tile("Median first response");
    expect(first).toHaveTextContent("12 min");
    expect(first).toHaveTextContent("90th percentile 3 h 5 min");
    const resolve = await tile("Median time to resolve");
    expect(resolve).toHaveTextContent("1 d 2 h");
    expect(resolve).toHaveTextContent("90th percentile 2 d 4 h");
    const ratings = await tile("Ratings");
    expect(ratings).toHaveTextContent("82% good");
    expect(ratings).toHaveTextContent("9 good · 1 okay · 1 bad");
    expect(
      screen.getByText(
        "9 Nov to 8 Dec. Times count office hours only. Days and times are in Europe/London.",
      ),
    ).toBeInTheDocument();
    expect(asked).toEqual(["?days=30"]);
  });

  it("says when nothing's answered, resolved or rated, and when every minute counts", async () => {
    reports[30] = report(30, {
      notAnswered: 0,
      firstResponse: { count: 0, median: null, p90: null },
      resolve: { count: 0, median: null, p90: null },
      ratings: none,
      officeHours: false,
      timezone: "UTC",
    });
    await renderPage();
    const conversations = await tile("Conversations");
    expect(conversations).toHaveTextContent(/^Conversations42$/);
    expect(await tile("Median first response")).toHaveTextContent(
      "–None answered yet",
    );
    expect(await tile("Median time to resolve")).toHaveTextContent(
      "–None resolved yet",
    );
    expect(await tile("Ratings")).toHaveTextContent("–No ratings yet");
    expect(
      screen.getByText(
        "9 Nov to 8 Dec. Times count every minute, as there are no office hours. Days and times are in UTC.",
      ),
    ).toBeInTheDocument();
  });

  it("lists each person, and marks the agent's row", async () => {
    await renderPage();
    await screen.findByRole("region", { name: "Totals" });
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual([
      "Name",
      "Conversations",
      "Replies",
      "Median first response",
      "Ratings",
    ]);
    const ana = rowOf("Ana Admin");
    expect(
      within(ana)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["Ana Admin", "20", "51", "9 min", "6 of 7 good"]);
    expect(ana).not.toHaveAttribute("data-agent");
    expect(within(ana).queryByText("Agent")).not.toBeInTheDocument();
    const agent = rowOf("Assistant");
    expect(agent).toHaveAttribute("data-agent", "true");
    expect(
      within(agent)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["AssistantAgent", "8", "12", "under a minute", "–"]);
  });

  it("draws each day, today's still under way", async () => {
    await renderPage();
    const days = await screen.findByRole("region", { name: "Each day" });
    const chart = within(days).getByRole("img", {
      name: "Conversations started and resolved each day, last 30 days",
    });
    expect(within(days).getByText("Started")).toBeInTheDocument();
    expect(within(days).getByText("Resolved")).toBeInTheDocument();
    expect(chart).toHaveTextContent("6 Dec");
    expect(chart).toHaveTextContent("8 Dec");
    // A line each, its last day dashed.
    expect(chart.querySelectorAll("[data-so-far]")).toHaveLength(2);
  });

  it("says so when the range is empty", async () => {
    reports[7] = report(7, {
      conversations: 0,
      notAnswered: 0,
      firstResponse: { count: 0, median: null, p90: null },
      resolve: { count: 0, median: null, p90: null },
      ratings: none,
      people: [],
    });
    await renderPage("/admin/support/reports?days=7");
    expect(
      await screen.findByText("No conversations in the last 7 days."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Totals" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("still shows the figures for ratings with no new conversations", async () => {
    reports[7] = report(7, {
      conversations: 0,
      notAnswered: 0,
      ratings: { good: 1, okay: 0, bad: 0, goodShare: 1 },
    });
    await renderPage("/admin/support/reports?days=7");
    expect(await tile("Ratings")).toHaveTextContent("100% good");
    expect(screen.queryByText(/No conversations/)).not.toBeInTheDocument();
  });

  it("downloads the CSV of the range in the address", async () => {
    await renderPage("/admin/support/reports?days=90");
    const csv = screen.getByRole("link", { name: "Download CSV" });
    expect(csv).toHaveAttribute(
      "href",
      "/api/admin/support/reports.csv?days=90",
    );
    expect(csv).toHaveAttribute("download");
  });

  it("moves the range in the address, and reads that range", async () => {
    reports[90] = report(90, { conversations: 130, notAnswered: 0 });
    const router = await renderPage();
    expect(await tile("Conversations")).toHaveTextContent("42");
    const range = screen.getByRole("radiogroup", { name: "Range" });
    expect(
      within(range).getByRole("radio", { name: "Last 30 days" }),
    ).toBeChecked();
    await userEvent.click(
      within(range).getByRole("radio", { name: "Last 90 days" }),
    );
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ days: 90 }),
    );
    expect(router.state.location.searchStr).toBe("?days=90");
    await waitFor(async () =>
      expect(await tile("Conversations")).toHaveTextContent("130"),
    );
    expect(asked).toEqual(["?days=30", "?days=90"]);
    expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute(
      "href",
      "/api/admin/support/reports.csv?days=90",
    );
    expect(
      within(range).getByRole("radio", { name: "Last 90 days" }),
    ).toBeChecked();
  });

  it("reads an unknown range as the last 30 days", async () => {
    await renderPage("/admin/support/reports?days=14");
    await screen.findByRole("region", { name: "Totals" });
    expect(asked).toEqual(["?days=30"]);
    expect(
      within(screen.getByRole("radiogroup", { name: "Range" })).getByRole(
        "radio",
        {
          name: "Last 30 days",
        },
      ),
    ).toBeChecked();
  });

  it("says what went wrong, and tries again", async () => {
    loadFails = true;
    await renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The server is down.");
    loadFails = false;
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    expect(await tile("Conversations")).toHaveTextContent("42");
  });

  it("asks for a zip of every conversation (PRD 143, part B2)", async () => {
    await renderPage();
    const card = await screen.findByRole("region", {
      name: "Download all conversations",
    });
    await userEvent.click(
      await within(card).findByRole("button", {
        name: "Download all conversations",
      }),
    );
    expect(await within(card).findByText(/Building your zip/)).toBeVisible();
    expect(exportCalls).toContain("POST");
  });

  it("doesn't ask or read the export for the read-only demo", async () => {
    signedIn.role = "viewer";
    await renderPage();
    const card = await screen.findByRole("region", {
      name: "Download all conversations",
    });
    expect(
      within(card).getByText("Only admins can download every conversation."),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Download all conversations" }),
    ).toBeDisabled();
    expect(exportCalls).toEqual([]);
  });
});
