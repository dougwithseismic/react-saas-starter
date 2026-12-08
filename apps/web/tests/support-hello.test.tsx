import {
  liveHelloDefault,
  type SupportMe,
  type SupportWidget,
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
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { hidePeek, whileSending } from "../src/features/support/hello";
import { SupportLauncher } from "../src/features/support/host";
import { closeSupport } from "../src/features/support/state";
import { sendBeat } from "../src/lib/analytics-first-party";
import { helloWaiting, onHelloWaiting } from "../src/lib/live-hello";

// Support from Admin → Live in the bubble (PRD 141, part B): the beat's
// answer says a hello waits, the bubble takes it and it peeks above the
// chat button; and "We're here" while the team has the admin open.

vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => null,
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

const at = "2026-12-08T10:00:00.000Z";
const widget: SupportWidget = {
  siteChat: true,
  appChat: true,
  greeting: "Hi! Ask us anything and we'll answer right here.",
  replyTime: "hours",
  hours: null,
  pages: { mode: "all", paths: [] },
  teamFaces: false,
  suggestions: false,
  team: [],
};
const greeted: SupportMe = {
  widget,
  contact: { email: null, name: null, signedIn: false },
  thread: {
    id: "conv_hello",
    status: "waiting",
    unread: 1,
    teamReadAt: at,
    rating: null,
    createdAt: at,
    messages: [
      {
        id: "m_hello",
        kind: "team",
        body: liveHelloDefault,
        event: null,
        author: { id: "admin_1", name: "Ana", image: null },
        attachments: [],
        createdAt: at,
      },
    ],
  },
};
let me: SupportMe;
let hello: SupportMe | null;
let calls: { method: string; path: string }[] = [];
const asked = (path: string) => calls.filter((call) => call.path === path);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  calls.push({ method: init?.method ?? "GET", path: url.pathname });
  if (url.pathname === "/api/support/me") return json(me);
  if (url.pathname === "/api/support/hello") {
    if (!hello) return json({ hello: false, me });
    me = hello;
    hello = null;
    return json({ hello: true, me });
  }
  if (url.pathname === "/api/support/read") {
    me = me.thread ? { ...me, thread: { ...me.thread, unread: 0 } } : me;
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 204 });
}

class QuietSource {
  readyState = 0;
  onerror: (() => void) | null = null;
  addEventListener() {}
  close() {}
}

beforeAll(async () => {
  await Promise.all([
    import("../src/features/support/launcher"),
    import("../src/features/support/panel"),
  ]);
});
beforeEach(() => {
  me = { widget, contact: null, thread: null };
  hello = greeted;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(answer));
  vi.stubGlobal("EventSource", QuietSource);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  closeSupport({ restoreFocus: false });
  hidePeek();
  vi.unstubAllGlobals();
});

function renderAt(start: string, siteChat = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["site-page", start], {
    page: { slug: start.slice(1) },
    header: null,
    footer: null,
    missing: false,
    site: {
      name: "Starter",
      shareImage: "",
      googleVerification: "",
      support: { siteChat, appChat: true, pages: widget.pages },
    },
  });
  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <SupportLauncher />
      </>
    ),
  });
  const page = createRoute({
    getParentRoute: () => root,
    path: start,
    component: () => <main>{start}</main>,
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [start] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("the beat's answer", () => {
  it("says a hello waits only when the server answers so", async () => {
    const heard = vi.fn();
    const stop = onHelloWaiting(heard);
    const beat = { sessionId: "1b9f2c3d-4e5f", path: "/pricing" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await sendBeat(beat);
    expect(heard).not.toHaveBeenCalled();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ hello: true })),
    );
    await sendBeat(beat);
    expect(heard).toHaveBeenCalledTimes(1);
    // A failed beat is dropped, not thrown.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await expect(sendBeat(beat)).resolves.toBeUndefined();
    stop();
  });
});

describe("a hello from Admin → Live", () => {
  it("is taken by the bubble and peeks above the chat button, never opening the panel", async () => {
    renderAt("/pricing");
    await screen.findByRole("button", { name: "Chat with us" });
    act(() => helloWaiting());
    const peek = await screen.findByRole("button", {
      name: new RegExp(liveHelloDefault.slice(0, 12)),
    });
    expect(peek).toHaveTextContent("Ana");
    expect(asked("/api/support/hello")).toEqual([
      { method: "POST", path: "/api/support/hello" },
    ]);
    expect(
      screen.getByRole("button", { name: "Open chat (1 unread)" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Read out as it arrives.
    expect(screen.getByText(`Ana says: ${liveHelloDefault}`)).toHaveAttribute(
      "aria-live",
      "polite",
    );

    // Opened from the peek: the conversation, and the peek goes.
    fireEvent.click(peek);
    const dialog = await screen.findByRole("dialog", { name: "Chat with us" });
    expect(await within(dialog).findByText(liveHelloDefault)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Dismiss Ana's message/ }),
    ).toBeNull();
  });

  it("waves away with its close, leaving the unread count", async () => {
    renderAt("/pricing");
    await screen.findByRole("button", { name: "Chat with us" });
    act(() => helloWaiting());
    fireEvent.click(
      await screen.findByRole("button", { name: "Dismiss Ana's message" }),
    );
    expect(
      screen.queryByRole("button", { name: "Dismiss Ana's message" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open chat (1 unread)" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("waits while a message of theirs is on its way", async () => {
    renderAt("/pricing");
    await screen.findByRole("button", { name: "Chat with us" });
    let sent = () => {};
    const sending = whileSending(
      () => new Promise<void>((resolve) => (sent = resolve)),
    );
    act(() => helloWaiting());
    await settle();
    expect(asked("/api/support/hello")).toEqual([]);
    sent();
    await sending;
    // The next beat says it waits again.
    act(() => helloWaiting());
    expect(
      await screen.findByRole("button", { name: "Dismiss Ana's message" }),
    ).toBeInTheDocument();
    expect(asked("/api/support/hello")).toHaveLength(1);
  });

  it("waits on a page without the bubble", async () => {
    renderAt("/pricing", false);
    await settle();
    act(() => helloWaiting());
    await settle();
    expect(asked("/api/support/hello")).toEqual([]);
  });
});

describe("the team's presence", () => {
  it('says "We\'re here" in place of the office hours, and asks no email', async () => {
    me = {
      widget: { ...widget, hours: { timezone: "UTC", days: [] }, here: true },
      contact: null,
      thread: null,
    };
    hello = null;
    renderAt("/pricing");
    fireEvent.click(
      await screen.findByRole("button", { name: "Chat with us" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Chat with us" });
    expect(await within(dialog).findByText("We're here")).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("We're away");
    expect(
      within(dialog).queryByRole("textbox", { name: "Your email (optional)" }),
    ).toBeNull();
    await waitFor(() => expect(asked("/api/support/me").length).toBe(1));
  });
});
