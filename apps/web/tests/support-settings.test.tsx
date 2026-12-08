import { type SupportSettings, supportWeekdays } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminSupportSettingsPage from "../src/features/admin/support/settings";

// Admin → Support → Settings (PRD 140 part B1): the switches save one at a
// time as they're flipped, the form saves only what changed, a bad window
// or page path stops the save and says where, and the read-only demo sees
// it all disabled. Against a stubbed API.

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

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
        user: { id: "user_ana", name: "Ana", role: auth.role },
      }),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

let saved: SupportSettings;
let saveFails = false;
let loadFails = false;
let puts: unknown[] = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  // The Agent card (PRD 142) on the same screen.
  if (url.pathname === "/api/admin/support/agent")
    return json({ mode: "off", name: "Assistant" });
  // Who gets new conversations and saved replies (PRD 143), the same.
  if (url.pathname === "/api/admin/support/team")
    return json({ assignment: "none", members: [] });
  if (url.pathname === "/api/admin/support/replies")
    return json({ replies: [] });
  if (url.pathname !== "/api/admin/support/settings")
    return json({ error: { message: "Not found" } }, 404);
  if (init?.method === "PUT") {
    const body = JSON.parse(String(init.body));
    puts.push(body);
    if (saveFails)
      return json({ error: { message: "The server is down." } }, 503);
    saved = { ...saved, ...body };
  } else if (loadFails)
    return json({ error: { message: "The server is down." } }, 503);
  return json(saved);
}

beforeEach(() => {
  auth.role = "admin";
  saveFails = false;
  loadFails = false;
  puts = [];
  saved = {
    siteChat: true,
    appChat: true,
    greeting: "",
    replyTime: "hours",
    hours: null,
    pages: { mode: "all", paths: [] },
    teamFaces: false,
    suggestions: false,
  };
  vi.stubGlobal("fetch", vi.fn(answer));
  // Radix measures a switch's or radio's hidden input in a form; jsdom
  // draws nothing to measure.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

async function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AdminSupportSettingsPage />
    </QueryClientProvider>,
  );
  await screen.findByRole("textbox", { name: /Greeting/ });
  return client;
}

const saveButton = () => screen.getByRole("button", { name: "Save" });

describe("Admin → Support → Settings", () => {
  it("saves a switch at once, alone", async () => {
    await renderPage();
    const site = screen.getByRole("switch", { name: "Chat on the site" });
    expect(site).toBeChecked();
    await userEvent.click(site);
    await waitFor(() => expect(puts).toEqual([{ siteChat: false }]));
    await waitFor(() => expect(site).not.toBeChecked());
    await userEvent.click(screen.getByRole("switch", { name: "Team faces" }));
    await waitFor(() =>
      expect(puts).toEqual([{ siteChat: false }, { teamFaces: true }]),
    );
    expect(screen.getByText("All saved.")).toBeInTheDocument();
  });

  it("puts a switch back when its save fails", async () => {
    saveFails = true;
    await renderPage();
    const app = screen.getByRole("switch", { name: "Chat in the app" });
    await userEvent.click(app);
    await waitFor(() => expect(puts).toEqual([{ appChat: false }]));
    await waitFor(() => expect(app).toBeChecked());
    expect(app).toBeEnabled();
  });

  it("sends only the greeting when only the greeting changed", async () => {
    await renderPage();
    expect(saveButton()).toBeDisabled();
    await userEvent.type(
      screen.getByRole("textbox", { name: /Greeting/ }),
      "  Hello! We're here.  ",
    );
    expect(screen.getByText("You have unsaved changes.")).toBeInTheDocument();
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(puts).toEqual([{ greeting: "Hello! We're here." }]),
    );
    expect(await screen.findByText("All saved.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Greeting/ })).toHaveValue(
      "Hello! We're here.",
    );
  });

  it("discards the edits back to what's saved", async () => {
    await renderPage();
    const greeting = screen.getByRole("textbox", { name: /Greeting/ });
    await userEvent.type(greeting, "Hi");
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(greeting).toHaveValue("");
    expect(screen.getByText("All saved.")).toBeInTheDocument();
    expect(puts).toEqual([]);
  });

  it("starts office hours at weekdays, nine to five, in the browser's zone", async () => {
    await renderPage();
    expect(screen.queryByRole("group", { name: "Days" })).toBeNull();
    await userEvent.click(
      screen.getByRole("switch", { name: "Set office hours" }),
    );
    expect(screen.getByRole("group", { name: "Days" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Monday" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sunday" })).not.toBeChecked();
    expect(screen.getByLabelText("Monday opens")).toHaveValue("09:00");
    expect(screen.getByLabelText("Monday closes")).toHaveValue("17:00");
    await userEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      hours: {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        days: supportWeekdays
          .slice(0, 5)
          .map((day) => ({ day, open: "09:00", close: "17:00" })),
      },
    });
  });

  it("adds later hours to a day, and keeps the week in order", async () => {
    saved = {
      ...saved,
      hours: {
        timezone: "Europe/London",
        days: [
          { day: "tue", open: "09:00", close: "12:00" },
          { day: "mon", open: "09:00", close: "17:00" },
        ],
      },
    };
    await renderPage();
    await userEvent.click(
      screen.getByRole("button", { name: "Add later hours on Tuesday" }),
    );
    expect(screen.getByLabelText("Tuesday, later hours, opens")).toHaveValue(
      "18:00",
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Saturday" }));
    await userEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      hours: {
        timezone: "Europe/London",
        days: [
          { day: "mon", open: "09:00", close: "17:00" },
          { day: "tue", open: "09:00", close: "12:00" },
          { day: "tue", open: "18:00", close: "20:00" },
          { day: "sat", open: "09:00", close: "17:00" },
        ],
      },
    });
  });

  it("keeps a day's rows in place while a time is typed, and saves them in order", async () => {
    saved = {
      ...saved,
      hours: {
        timezone: "Europe/London",
        days: [
          { day: "mon", open: "13:00", close: "17:00" },
          { day: "mon", open: "18:00", close: "20:00" },
        ],
      },
    };
    await renderPage();
    const laterOpens = screen.getByLabelText("Monday, later hours, opens");
    const laterCloses = screen.getByLabelText("Monday, later hours, closes");
    // Earlier than the first now: still the second row, under the cursor.
    fireEvent.change(laterOpens, { target: { value: "07:00" } });
    fireEvent.change(laterCloses, { target: { value: "08:00" } });
    expect(screen.getByLabelText("Monday opens")).toHaveValue("13:00");
    expect(screen.getByLabelText("Monday, later hours, opens")).toBe(
      laterOpens,
    );
    expect(laterOpens).toHaveValue("07:00");
    expect(laterCloses).toHaveValue("08:00");
    await userEvent.click(saveButton());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      hours: {
        timezone: "Europe/London",
        days: [
          { day: "mon", open: "07:00", close: "08:00" },
          { day: "mon", open: "13:00", close: "17:00" },
        ],
      },
    });
  });

  it("adds later hours that fit after a late close, and none with no time left", async () => {
    saved = {
      ...saved,
      hours: {
        timezone: "Europe/London",
        days: [
          { day: "mon", open: "09:00", close: "21:00" },
          { day: "tue", open: "09:00", close: "23:59" },
        ],
      },
    };
    await renderPage();
    await userEvent.click(
      screen.getByRole("button", { name: "Add later hours on Monday" }),
    );
    expect(screen.getByLabelText("Monday, later hours, opens")).toHaveValue(
      "21:00",
    );
    expect(screen.getByLabelText("Monday, later hours, closes")).toHaveValue(
      "22:00",
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveButton()).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Add later hours on Tuesday" }),
    ).toBeDisabled();
  });

  it("keeps the form, and what's typed in it, when a refetch fails", async () => {
    const client = await renderPage();
    const greeting = screen.getByRole("textbox", { name: /Greeting/ });
    await userEvent.type(greeting, "Hi there");
    loadFails = true;
    await client.refetchQueries();
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .getAll()
          .some((query) => query.state.status === "error"),
      ).toBe(true),
    );
    await screen.findByText("You have unsaved changes.");
    expect(screen.getByRole("textbox", { name: /Greeting/ })).toHaveValue(
      "Hi there",
    );
    expect(screen.getByText("You have unsaved changes.")).toBeInTheDocument();
  });

  it("won't save a day that closes before it opens", async () => {
    await renderPage();
    await userEvent.click(
      screen.getByRole("switch", { name: "Set office hours" }),
    );
    fireEvent.change(screen.getByLabelText("Monday closes"), {
      target: { value: "08:00" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Close after it opens");
    expect(screen.getByLabelText("Monday closes")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(saveButton()).toBeDisabled();
  });

  it("lists the pages, says which line is wrong and saves the list", async () => {
    await renderPage();
    expect(screen.queryByRole("textbox", { name: /Pages with/ })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /Only these/ }));
    const paths = screen.getByRole("textbox", { name: /Pages with it/ });
    expect(
      screen.getByText("With none listed, no page of the site shows it."),
    ).toBeInTheDocument();
    await userEvent.type(paths, "/pricing{Enter}docs/*");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Line 2: Start a path with /",
    );
    expect(saveButton()).toBeDisabled();
    await userEvent.clear(paths);
    await userEvent.type(paths, "/pricing{Enter}{Enter}/docs/*");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(puts).toEqual([
        { pages: { mode: "only", paths: ["/pricing", "/docs/*"] } },
      ]),
    );
  });

  it("drops the list for All pages", async () => {
    saved = { ...saved, pages: { mode: "except", paths: ["/checkout"] } };
    await renderPage();
    expect(
      screen.getByRole("textbox", { name: /Pages without it/ }),
    ).toHaveValue("/checkout");
    await userEvent.click(screen.getByRole("radio", { name: /All pages/ }));
    await userEvent.click(saveButton());
    await waitFor(() =>
      expect(puts).toEqual([{ pages: { mode: "all", paths: [] } }]),
    );
  });

  it("shows the read-only demo everything, disabled", async () => {
    auth.role = "viewer";
    await renderPage();
    expect(
      await screen.findByText("The read-only demo can't change these."),
    ).toBeInTheDocument();
    for (const name of [
      "Chat on the site",
      "Chat in the app",
      "Team faces",
      "Help suggestions",
      "Set office hours",
    ])
      expect(screen.getByRole("switch", { name })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: /Greeting/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /All pages/ })).toBeDisabled();
    expect(saveButton()).toBeDisabled();
    expect(puts).toEqual([]);
  });
});
