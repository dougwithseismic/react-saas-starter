import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type SupportMe,
  type SupportPages,
  type SupportWidget,
  supportAppPathShows,
  supportLimits,
  supportNextOpen,
  supportWeekdays,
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
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createAppRouter } from "../src/app/router";
import { useResetAuthState } from "../src/features/auth/hooks";
import {
  supportConversationKey,
  supportConversationsKey,
  useAfterSend,
} from "../src/features/support/chat-queries";
import { SupportLauncher } from "../src/features/support/host";
import { useMessageBox } from "../src/features/support/message-box";
import { closeSupport, drafts } from "../src/features/support/state";
import {
  appShellRouteId,
  siteShows,
  supportSurface,
} from "../src/features/support/surface";
import { awayText, useMarkRead } from "../src/features/support/thread";
import { useRealtime } from "../src/lib/realtime";

// The support bubble (PRD 140, part A): where it shows, that a visitor who
// never reaches for it costs no request, that a failed send keeps what was
// written, and that `?support=open` opens it. Part B1: Which pages, the
// greeting and reply time with the team's faces, office hours, help
// suggestions, "is typing…" both ways, and "Seen". Against a stubbed API;
// the whole page in a browser is apps/web/tests/e2e/support-widget.spec.ts.

const auth = vi.hoisted(() => ({
  session: null as { user: { id: string; name: string } } | null,
}));
vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => auth.session,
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
let me: SupportMe;
let sendFails = false;
let calls: { method: string; path: string; body?: unknown }[] = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ method, path: url.pathname, body });
  if (url.pathname === "/api/support/me") return json(me);
  if (url.pathname === "/api/support/messages") {
    if (sendFails)
      return json(
        {
          error: {
            message: "That's a lot at once. Wait a little and try again.",
          },
        },
        429,
      );
    me = {
      ...me,
      contact: { email: null, name: null, signedIn: false },
      thread: {
        id: "conv_1",
        status: "open",
        unread: 0,
        teamReadAt: null,
        rating: null,
        createdAt: at,
        messages: [
          {
            id: "m_1",
            kind: "customer",
            body: body.body,
            event: null,
            author: null,
            attachments: [],
            createdAt: at,
          },
        ],
      },
    };
    return json(me);
  }
  if (url.pathname === "/api/support/contact") {
    me = {
      ...me,
      contact: { email: body.email, name: null, signedIn: false },
    };
    return json(me);
  }
  if (url.pathname === "/api/support/read")
    return new Response(null, { status: 204 });
  if (url.pathname === "/api/support/typing")
    return new Response(null, { status: 204 });
  if (url.pathname === "/api/site/search")
    return json({ query: url.searchParams.get("q") ?? "", results: found });
  if (url.pathname === "/api/support/rating") {
    const rating = {
      score: body.score,
      comment: body.comment ?? null,
      createdAt: at,
    };
    if (me.thread) me = { ...me, thread: { ...me.thread, rating } };
    return json(rating);
  }
  if (url.pathname.startsWith("/api/support/conversations/")) {
    const past = pastThreads.get(url.pathname.split("/").at(-1) ?? "");
    return past
      ? json(past)
      : json({ error: { message: "Conversation not found" } }, 404);
  }
  if (url.pathname === "/api/support/transcript") {
    if (transcriptRefused)
      return json(
        {
          error: {
            message:
              "You've had this chat by email 3 times in the last hour. Try again later.",
          },
        },
        429,
      );
    return json({ email: me.contact?.email });
  }
  return json({ error: { message: "Not stubbed" } }, 404);
}
let transcriptRefused = false;
/** Their other conversations, by id, as `GET /api/support/conversations/:id`. */
let pastThreads = new Map<string, NonNullable<SupportMe["thread"]>>();
const asked = (path: string) => calls.filter((call) => call.path === path);

class QuietSource {
  readyState = 0;
  onerror: (() => void) | null = null;
  addEventListener() {}
  close() {}
}

type Heard = (event: { data: string; lastEventId: string }) => void;
/** A stream the test speaks into: `say` sends the open one an event. */
class LiveSource {
  static CLOSED = 2;
  static current: LiveSource | null = null;
  readyState = 1;
  onerror: (() => void) | null = null;
  heard = new Map<string, Heard[]>();
  constructor(readonly url: string) {
    LiveSource.current = this;
  }
  addEventListener(type: string, listener: Heard) {
    this.heard.set(type, [...(this.heard.get(type) ?? []), listener]);
  }
  close() {
    this.readyState = LiveSource.CLOSED;
  }
}
function say(type: string, topic: string, data: unknown) {
  act(() => {
    for (const listener of LiveSource.current?.heard.get(type) ?? [])
      listener({ data: JSON.stringify({ topic, data }), lastEventId: "" });
  });
}

/** What the stubbed site search finds, in its order. */
let found: unknown[] = [];
const result = (kind: string, path: string, title: string) => ({
  path,
  kind,
  title: [{ text: title }],
  snippet: [{ text: `${title}: ` }, { text: "refunds", match: true }],
});

// The launcher and panel load on demand; loaded once here, a slow first
// transform doesn't count against a test's wait.
beforeAll(async () => {
  await Promise.all([
    import("../src/features/support/launcher"),
    import("../src/features/support/panel"),
  ]);
});
beforeEach(() => {
  auth.session = null;
  me = { widget, contact: null, thread: null };
  sendFails = false;
  transcriptRefused = false;
  pastThreads = new Map();
  calls = [];
  found = [];
  LiveSource.current = null;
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
  drafts.clear();
  vi.unstubAllGlobals();
});

/** The app's shape where it matters: site pages, the sign-in screen, the
 *  admin, and the app shell's pathless layout around the dashboard. */
function renderAt(start: string, seed?: (client: QueryClient) => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  seed?.(client);
  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <SupportLauncher />
      </>
    ),
  });
  const page = (path: string) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => <main>{path}</main>,
    });
  const shell = createRoute({
    getParentRoute: () => root,
    id: "protected",
    component: Outlet,
  });
  const dashboard = createRoute({
    getParentRoute: () => shell,
    path: "/dashboard",
    component: () => <main>Dashboard</main>,
  });
  // The app's Support page is the chat: its route says no bubble.
  const chat = createRoute({
    getParentRoute: () => shell,
    path: "/account/support",
    component: () => <main>Support</main>,
    staticData: { supportChat: true },
  });
  const router = createRouter({
    routeTree: root.addChildren([
      page("/"),
      page("/pricing"),
      page("/blog/hello"),
      page("/sign-in"),
      page("/admin"),
      shell.addChildren([dashboard, chat]),
    ]),
    history: createMemoryHistory({ initialEntries: [start] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}

/** The public page's data as the site's pages cache it. */
const sitePage =
  (
    siteChat: boolean,
    pages: SupportPages = { mode: "all", paths: [] },
    path = "/pricing",
  ) =>
  (client: QueryClient) =>
    client.setQueryData(["site-page", path], {
      page: { slug: path.slice(1) },
      header: null,
      footer: null,
      missing: false,
      site: {
        name: "Starter",
        shareImage: "",
        googleVerification: "",
        support: { siteChat, appChat: true, pages },
      },
    });

/** Lets the router settle and lazy chunks load before saying it's absent. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("where it shows", () => {
  it("is a site page or the app shell, never a frame, a preview or elsewhere", () => {
    const where = (
      pathname: string,
      more: Partial<Parameters<typeof supportSurface>[0]> = {},
    ) =>
      supportSurface({
        pathname,
        search: "",
        inAppShell: false,
        signedIn: false,
        framed: false,
        ...more,
      });
    expect(where("/")).toBe("site");
    expect(where("/pricing")).toBe("site");
    expect(where("/blog/hello")).toBe("site");
    for (const path of [
      "/admin",
      "/admin/pages",
      "/sign-in",
      "/sign-up",
      "/checkout",
      "/preview/abc",
      "/p/abc",
    ])
      expect(where(path)).toBeNull();
    expect(where("/", { framed: true })).toBeNull();
    expect(where("/pricing", { search: "?experiment=e1&variant=b" })).toBe(
      null,
    );
    expect(where("/dashboard", { inAppShell: true, signedIn: true })).toBe(
      "app",
    );
    expect(where("/dashboard", { inAppShell: true })).toBeNull();
    expect(
      where("/dashboard", { inAppShell: true, signedIn: true, framed: true }),
    ).toBeNull();
  });

  it("knows the app's shell by the router's id for it", () => {
    const router = createAppRouter({ history: createMemoryHistory() });
    expect(router.routesById).toHaveProperty(appShellRouteId);
    const dashboard = Object.values(router.routesById).find(
      (route) => route.fullPath === "/dashboard",
    );
    expect(dashboard?.parentRoute?.id).toBe(appShellRouteId);
  });

  it("shows on a site page while chat on the site is on", async () => {
    renderAt("/pricing", sitePage(true));
    expect(
      await screen.findByRole("button", { name: "Chat with us" }),
    ).toBeInTheDocument();
  });

  it("stays away when the site's switch is off, on sign-in and in the admin", async () => {
    renderAt("/pricing", sitePage(false));
    await settle();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    for (const path of ["/sign-in", "/admin"]) {
      renderAt(path);
      await settle();
      expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    }
    expect(asked("/api/support/me")).toEqual([]);
  });

  it("shows in the app for someone signed in only while chat in the app is on", async () => {
    auth.session = { user: { id: "u_ana", name: "Ana Reyes" } };
    me = {
      widget: { ...widget, appChat: false },
      contact: null,
      thread: null,
    };
    renderAt("/dashboard");
    await waitFor(() => expect(asked("/api/support/me").length).toBe(1));
    await settle();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
  });

  it("shows in the app with the unread count", async () => {
    auth.session = { user: { id: "u_ana", name: "Ana Reyes" } };
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: true },
      thread: {
        id: "conv_1",
        status: "waiting",
        unread: 2,
        teamReadAt: null,
        rating: null,
        createdAt: at,
        messages: [],
      },
    };
    renderAt("/dashboard");
    expect(
      await screen.findByRole("button", { name: "Open chat (2 unread)" }),
    ).toBeInTheDocument();
  });

  it("stays away on the app's Support page, which is the chat", async () => {
    auth.session = { user: { id: "u_ana", name: "Ana Reyes" } };
    me = { widget, contact: null, thread: null };
    expect(
      supportSurface({
        pathname: "/account/support",
        search: "",
        inAppShell: true,
        chatPage: true,
        signedIn: true,
        framed: false,
      }),
    ).toBeNull();
    renderAt("/account/support");
    expect(await screen.findByText("Support")).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
  });

  it("is where Admin → Live says it is: every app screen, by path", () => {
    // Live can't ask the router: it reads `supportAppPaths` (PRD 141 B).
    const router = readFileSync(
      join(process.cwd(), "src/app/router.tsx"),
      "utf8",
    );
    const screens = [...router.matchAll(/createRoute\(\{([\s\S]*?)\n\}\)/g)]
      .map(([, body]) => body ?? "")
      .filter((body) => body.includes("getParentRoute: () => protectedRoute"));
    expect(screens.length).toBeGreaterThan(4);
    for (const body of screens) {
      const path = body.match(/path: "([^"]+)"/)?.[1] ?? "";
      const chat = body.includes("supportChat: true");
      expect([path, supportAppPathShows(path)]).toEqual([path, !chat]);
      expect(supportAppPathShows(`${path}/more`)).toBe(!chat);
    }
  });
});

describe("what it costs", () => {
  it("asks nothing of a visitor until they reach for it", async () => {
    renderAt("/pricing", sitePage(true));
    const button = await screen.findByRole("button", { name: "Chat with us" });
    await settle();
    expect(asked("/api/support/me")).toEqual([]);
    expect(document.activeElement).not.toBe(button);
    fireEvent.focus(button);
    await waitFor(() => expect(asked("/api/support/me").length).toBe(1));
  });

  it("asks at once in a browser that has written before", async () => {
    localStorage.setItem("support-thread", "1");
    renderAt("/pricing", sitePage(true));
    await waitFor(() => expect(asked("/api/support/me").length).toBe(1));
  });
});

describe("the panel", () => {
  it("opens for ?support=open and takes it out of the address", async () => {
    const { router } = renderAt("/pricing?support=open&ref=mail");
    expect(
      await screen.findByRole("dialog", { name: "Chat with us" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(router.state.location.href).toBe("/pricing?ref=mail"),
    );
    expect(
      screen.getByRole("button", { name: "Close chat", expanded: true }),
    ).toBeInTheDocument();
  });

  it("asks how we did once it's resolved, with the email's answer picked", async () => {
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: false },
      thread: {
        id: "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
        status: "resolved",
        unread: 0,
        teamReadAt: null,
        rating: null,
        createdAt: at,
        messages: [],
      },
    };
    const { router } = renderAt("/pricing?support=open&rate=okay");
    expect(await screen.findByText("How did we do?")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.href).toBe("/pricing"));
    // The link picked Okay and recorded nothing.
    expect(screen.getByRole("button", { name: "Okay" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(asked("/api/support/rating")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Good" }));
    fireEvent.change(screen.getByLabelText(/Anything to add/), {
      target: { value: "Quick and kind" },
    });
    fireEvent.click(
      within(screen.getByRole("form", { name: "How did we do?" })).getByRole(
        "button",
        { name: "Send" },
      ),
    );
    expect(
      await screen.findByText("Thanks for telling us."),
    ).toBeInTheDocument();
    expect(asked("/api/support/rating")[0]?.body).toEqual({
      conversationId: "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
      score: "good",
      comment: "Quick and kind",
    });
    expect(screen.queryByText("How did we do?")).not.toBeInTheDocument();
  });

  it("picks the email's answer only for the conversation it came from", async () => {
    const resolved = (id: string) => ({
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: false },
      thread: {
        id,
        status: "resolved" as const,
        unread: 0,
        teamReadAt: null,
        rating: null,
        createdAt: at,
        messages: [],
      },
    });
    me = resolved("conv_open");
    const { router } = renderAt(
      "/pricing?support=open&rate=bad&rateFor=conv_open",
    );
    expect(await screen.findByText("How did we do?")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.href).toBe("/pricing"));
    expect(screen.getByRole("button", { name: "Bad" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("drops the email's answer when another conversation is open", async () => {
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: false },
      thread: {
        id: "conv_new",
        status: "resolved",
        unread: 0,
        teamReadAt: null,
        rating: null,
        createdAt: at,
        messages: [],
      },
    };
    const { router } = renderAt(
      "/pricing?support=open&rate=bad&rateFor=conv_old",
    );
    expect(await screen.findByText("How did we do?")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.href).toBe("/pricing"));
    for (const name of ["Good", "Okay", "Bad"])
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
  });

  it("doesn't ask again once it's rated", async () => {
    me = {
      widget,
      contact: null,
      thread: {
        id: "conv_1",
        status: "resolved",
        unread: 0,
        teamReadAt: null,
        rating: { score: "bad", comment: null, createdAt: at },
        createdAt: at,
        messages: [],
      },
    };
    renderAt("/pricing?support=open");
    expect(
      await screen.findByText(/This chat is resolved/),
    ).toBeInTheDocument();
    expect(screen.queryByText("How did we do?")).not.toBeInTheDocument();
  });

  it("keeps what was written when sending fails, and says why", async () => {
    sendFails = true;
    renderAt("/pricing", sitePage(true));
    fireEvent.click(
      await screen.findByRole("button", { name: "Chat with us" }),
    );
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Do you ship to Spain?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That's a lot at once",
    );
    expect(box).toHaveValue("Do you ship to Spain?");
    expect(asked("/api/support/messages")[0]?.body).toMatchObject({
      body: "Do you ship to Spain?",
      surface: "site",
    });

    // It sends once the server takes it, and the box clears.
    sendFails = false;
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box).toHaveValue(""));
    expect(
      await screen.findByText("Where can we reply if you leave?"),
    ).toBeInTheDocument();
    expect(localStorage.getItem("support-thread")).toBe("1");
  });

  it("closes on Escape and gives focus back to the button", async () => {
    renderAt("/pricing", sitePage(true));
    const button = await screen.findByRole("button", { name: "Chat with us" });
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Chat with us" });
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Message" })).toHaveFocus(),
    );
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
    await waitFor(() => expect(button).toHaveFocus());
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(dialog).toHaveAttribute("data-state", "closed");
  });

  it("starts a new line on Shift+Enter instead of sending", async () => {
    renderAt("/pricing", sitePage(true));
    fireEvent.click(
      await screen.findByRole("button", { name: "Chat with us" }),
    );
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Line one" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    await settle();
    expect(asked("/api/support/messages")).toEqual([]);
  });

  it("starts a new line on Enter on a touch screen, and the button sends", async () => {
    // A phone: a coarse pointer and nothing to hover with.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("pointer: coarse"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderAt("/pricing", sitePage(true));
    fireEvent.click(
      await screen.findByRole("button", { name: "Chat with us" }),
    );
    const box = await screen.findByRole("textbox", { name: "Message" });
    expect(box).toHaveAttribute("enterkeyhint", "enter");
    fireEvent.change(box, { target: { value: "Line one" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await settle();
    expect(asked("/api/support/messages")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(asked("/api/support/messages")).toHaveLength(1));
  });
});

/** A thread of theirs: one message of theirs, at `at`. */
const myThread = (
  more: Partial<NonNullable<SupportMe["thread"]>> = {},
): NonNullable<SupportMe["thread"]> => ({
  id: "conv_1",
  status: "open",
  unread: 0,
  teamReadAt: null,
  rating: null,
  createdAt: at,
  messages: [
    {
      id: "m_1",
      kind: "customer",
      body: "Do you ship to Spain?",
      event: null,
      author: null,
      attachments: [],
      createdAt: at,
    },
  ],
  ...more,
});

/** Opens the bubble on /pricing and waits for the panel with `me`. */
async function openPanel() {
  const view = renderAt("/pricing", sitePage(true));
  fireEvent.click(await screen.findByRole("button", { name: "Chat with us" }));
  const dialog = await screen.findByRole("dialog", { name: "Chat with us" });
  await waitFor(() => expect(asked("/api/support/me").length).toBe(1));
  return { ...view, dialog };
}

describe("which pages (part B1)", () => {
  it("matches an exact path or a prefix ending in *", () => {
    const only: SupportPages = { mode: "only", paths: ["/pricing", "/blog/*"] };
    const shows = (pages: SupportPages, path: string) =>
      siteShows({ siteChat: true, pages }, path);
    expect(shows(only, "/pricing")).toBe(true);
    expect(shows(only, "/pricing/")).toBe(true);
    expect(shows(only, "/blog/hello")).toBe(true);
    expect(shows(only, "/blog")).toBe(true);
    expect(shows(only, "/")).toBe(false);
    expect(shows(only, "/pricing-old")).toBe(false);
    const except: SupportPages = { mode: "except", paths: ["/blog/*"] };
    expect(shows(except, "/blog/hello")).toBe(false);
    expect(shows(except, "/pricing")).toBe(true);
    expect(siteShows({ siteChat: false }, "/pricing")).toBe(false);
    // A page's data from before Which pages: every page.
    expect(siteShows({ siteChat: true }, "/pricing")).toBe(true);
  });

  it("leaves a page it excludes without the bubble or a request", async () => {
    renderAt(
      "/pricing",
      sitePage(true, { mode: "except", paths: ["/pricing"] }),
    );
    await settle();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    expect(asked("/api/support/me")).toEqual([]);
  });

  it("closes on a page it leaves out, and stays closed on the next with it", async () => {
    const { router } = renderAt(
      "/pricing",
      sitePage(true, { mode: "except", paths: ["/blog/*"] }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Chat with us" }),
    );
    await screen.findByRole("dialog", { name: "Chat with us" });
    await act(() => router.navigate({ href: "/blog/hello" }));
    await settle();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    await act(() => router.navigate({ href: "/pricing" }));
    expect(
      await screen.findByRole("button", { name: "Chat with us" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("shows on a page under a listed prefix", async () => {
    renderAt(
      "/blog/hello",
      sitePage(true, { mode: "only", paths: ["/blog/*"] }, "/blog/hello"),
    );
    expect(
      await screen.findByRole("button", { name: "Chat with us" }),
    ).toBeInTheDocument();
  });
});

describe("email me this chat (PRD 143, part B1)", () => {
  it("emails a signed-in customer's chat to their account, and says where", async () => {
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: true },
      thread: myThread(),
    };
    const { dialog } = await openPanel();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Email me this chat" }),
    );
    expect(await within(dialog).findByRole("status")).toHaveTextContent(
      "We've emailed this chat to ana@example.com.",
    );
    expect(asked("/api/support/transcript")[0]?.body).toEqual({
      conversationId: "conv_1",
    });
  });

  it("says why when the server refuses", async () => {
    transcriptRefused = true;
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: true },
      thread: myThread(),
    };
    const { dialog } = await openPanel();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Email me this chat" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "3 times in the last hour",
    );
  });

  it("isn't offered to a visitor, or before a message", async () => {
    // A visitor's address is only what they typed: never mailed.
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: false },
      thread: myThread(),
    };
    const { dialog } = await openPanel();
    expect(
      within(dialog).queryByRole("button", { name: "Email me this chat" }),
    ).not.toBeInTheDocument();
    cleanup();
    closeSupport({ restoreFocus: false });
    calls = [];
    me = {
      widget,
      contact: { email: "ana@example.com", name: null, signedIn: true },
      thread: null,
    };
    const second = await openPanel();
    expect(
      within(second.dialog).queryByRole("button", {
        name: "Email me this chat",
      }),
    ).not.toBeInTheDocument();
  });
});

describe("a reply email's link opens the chat it's about (PRD 143, part B1)", () => {
  const openId = "6a0e5f1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
  const pastId = "9b8c7d6e-5f4a-4b3c-9d2e-1f0a9b8c7d6e";
  const pastChat = (more: Partial<NonNullable<SupportMe["thread"]>> = {}) =>
    myThread({
      id: pastId,
      status: "resolved",
      messages: [
        {
          id: "m_past",
          kind: "customer",
          body: "Where is my order?",
          event: null,
          author: null,
          attachments: [],
          createdAt: at,
        },
      ],
      ...more,
    });
  const contact = { email: "ana@example.com", name: "Ana", signedIn: false };

  it("opens a resolved one as a past chat, to read, and leaves the open one open", async () => {
    me = { widget, contact, thread: myThread({ id: openId }) };
    pastThreads.set(pastId, pastChat());
    const { router } = renderAt(`/pricing?support=open&chat=${pastId}`);
    const dialog = await screen.findByRole("dialog", { name: "Your chat" });
    await waitFor(() => expect(router.state.location.href).toBe("/pricing"));
    expect(
      await within(dialog).findByText("Where is my order?", {
        selector: ".support-bubble",
      }),
    ).toBeInTheDocument();
    expect(dialog.querySelector("[data-subject]")).toHaveTextContent(
      "Where is my order?",
    );
    // Read, never written into, so it isn't made open again.
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    expect(asked(`/api/support/conversations/${pastId}`)).toHaveLength(1);
    expect(asked("/api/support/messages")).toEqual([]);
  });

  it("opens theirs as usual when the link is about it", async () => {
    me = { widget, contact, thread: myThread({ id: openId }) };
    const { router } = renderAt(`/pricing?support=open&chat=${openId}`);
    const dialog = await screen.findByRole("dialog", { name: "Chat with us" });
    await waitFor(() => expect(router.state.location.href).toBe("/pricing"));
    expect(
      await within(dialog).findByText("Do you ship to Spain?", {
        selector: ".support-bubble",
      }),
    ).toBeInTheDocument();
    expect(
      calls.filter((call) =>
        call.path.startsWith("/api/support/conversations/"),
      ),
    ).toEqual([]);
  });

  it("asks how we did about an older chat, with the email's answer picked", async () => {
    me = { widget, contact, thread: myThread({ id: openId }) };
    pastThreads.set(pastId, pastChat());
    renderAt(
      `/pricing?support=open&chat=${pastId}&rate=good&rateFor=${pastId}`,
    );
    const dialog = await screen.findByRole("dialog", { name: "Your chat" });
    const form = await within(dialog).findByRole("form", {
      name: "How did we do?",
    });
    expect(within(form).getByRole("button", { name: "Good" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(asked("/api/support/rating")).toEqual([]);
  });

  it("keeps the email's answer for the older chat when the latest is resolved too", async () => {
    // The latest chat asks first; the answer is the older one's to keep.
    me = {
      widget,
      contact,
      thread: myThread({ id: openId, status: "resolved", rating: null }),
    };
    pastThreads.set(pastId, pastChat());
    renderAt(
      `/pricing?support=open&chat=${pastId}&rate=good&rateFor=${pastId}`,
    );
    const dialog = await screen.findByRole("dialog", { name: "Your chat" });
    // The older chat, once it's shown, asks with the email's answer.
    await waitFor(() => {
      expect(dialog).toHaveTextContent("Where is my order?");
      const form = within(dialog).getByRole("form", {
        name: "How did we do?",
      });
      expect(
        within(form).getByRole("button", { name: "Good" }),
      ).toHaveAttribute("aria-pressed", "true");
    });
    expect(asked("/api/support/rating")).toEqual([]);
  });
});

describe("before the first message (part B1)", () => {
  it("says the admin's greeting and reply time, with the team's faces", async () => {
    me = {
      widget: {
        ...widget,
        greeting: "Hello from the Starter team!",
        replyTime: "minutes",
        teamFaces: true,
        team: [
          { id: "u_ana", name: "Ana", image: null },
          { id: "u_ben", name: "Ben", image: null },
        ],
      },
      contact: null,
      thread: null,
    };
    const { dialog } = await openPanel();
    expect(
      await within(dialog).findByText("Hello from the Starter team!"),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Usually replies in a few minutes");
    expect(within(dialog).getByText("Ana and Ben")).toBeInTheDocument();
    expect(
      dialog.querySelectorAll(".support-faces .support-face"),
    ).toHaveLength(2);
  });

  it("shows no faces with Team faces off (the server sends none)", async () => {
    me = {
      widget: { ...widget, teamFaces: false, team: [] },
      contact: null,
      thread: null,
    };
    const { dialog } = await openPanel();
    expect(
      await within(dialog).findByText("Usually replies in a few hours"),
    ).toBeInTheDocument();
    expect(dialog.querySelector(".support-faces")).toBeNull();
    expect(within(dialog).queryByText("Ana")).toBeNull();
  });
});

describe("outside office hours (part B1)", () => {
  it("says the team is away and when it's back, in the visitor's time", async () => {
    const later = new Date(Date.now() + 2 * 24 * 60 * 60_000);
    const day = supportWeekdays[(later.getUTCDay() + 6) % 7] ?? "mon";
    const hours = {
      timezone: "UTC",
      days: [{ day, open: "09:00", close: "10:00" }],
    };
    me = { widget: { ...widget, hours }, contact: null, thread: null };
    const { dialog } = await openPanel();
    const back = supportNextOpen(hours, new Date());
    expect(back).not.toBeNull();
    const said = awayText(back, Date.now());
    expect(said).toMatch(/^We're away right now\. Back .+\.$/);
    expect(await within(dialog).findByText(said)).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("Usually replies");
  });

  it("asks for an email with the first message, and still takes it", async () => {
    me = {
      widget: { ...widget, hours: { timezone: "UTC", days: [] } },
      contact: null,
      thread: null,
    };
    const { dialog } = await openPanel();
    expect(
      await within(dialog).findByText("We're away right now."),
    ).toBeInTheDocument();
    const email = within(dialog).getByRole("textbox", {
      name: "Your email (optional)",
    });
    fireEvent.change(email, { target: { value: "not an email" } });
    const box = within(dialog).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Is the shop open on Sunday?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Enter an email address",
    );
    expect(asked("/api/support/messages")).toEqual([]);

    fireEvent.change(email, { target: { value: "sam@example.com" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box).toHaveValue(""));
    expect(asked("/api/support/messages")[0]?.body).toMatchObject({
      body: "Is the shop open on Sunday?",
      surface: "site",
    });
    expect(asked("/api/support/contact")[0]).toMatchObject({
      method: "PUT",
      body: { email: "sam@example.com" },
    });
    // Asked and answered: no second ask under the message.
    expect(
      within(dialog).queryByRole("textbox", { name: "Your email (optional)" }),
    ).toBeNull();
  });

  it("never asks a visitor's email while the team is in", async () => {
    const { dialog } = await openPanel();
    await within(dialog).findByText("Usually replies in a few hours");
    expect(
      within(dialog).queryByRole("textbox", { name: "Your email (optional)" }),
    ).toBeNull();
  });
});

describe("help suggestions (part B1)", () => {
  beforeEach(() => {
    found = [
      result("answers", "/answers/refunds", "Can I get a refund?"),
      result("pages", "/pricing", "Pricing"),
      result("docs", "/docs/billing#refunds", "Billing"),
      result("tools", "/tools/refund-calculator", "Refund calculator"),
      result("answers", "/answers/cancel", "How do I cancel?"),
      result("docs", "/docs/refund-policy", "Refund policy"),
    ];
  });

  it("links up to three guides and answers, as the site's search ranks them, as a first message is typed", async () => {
    me = {
      widget: { ...widget, suggestions: true },
      contact: null,
      thread: null,
    };
    const { dialog } = await openPanel();
    const box = within(dialog).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "re" } });
    await settle();
    await settle();
    expect(asked("/api/site/search")).toEqual([]);

    fireEvent.change(box, { target: { value: "refund" } });
    const help = await within(dialog).findByRole("region", {
      name: "These may answer it",
    });
    const links = within(help).getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute("href", "/answers/refunds");
    expect(links[0]).toHaveTextContent("Can I get a refund?");
    expect(links[0]).toHaveTextContent("Can I get a refund?: refunds");
    expect(links[1]).toHaveAttribute("href", "/docs/billing#refunds");
    expect(links[2]).toHaveAttribute("href", "/answers/cancel");
    expect(links[0]).toHaveAttribute("target", "_blank");
    // One search for it all, the help kept from what it ranks.
    const searches = vi
      .mocked(fetch)
      .mock.calls.map(([input]) => new URL(String(input), "http://localhost"))
      .filter((url) => url.pathname === "/api/site/search");
    expect(searches).toHaveLength(1);
    expect(searches[0]?.searchParams.get("q")).toBe("refund");
    expect(searches[0]?.searchParams.get("limit")).toBe("12");
  });

  it("suggests nothing with Help suggestions off, or in a conversation", async () => {
    const { dialog } = await openPanel();
    const box = within(dialog).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "refund please" } });
    await settle();
    await settle();
    await settle();
    expect(asked("/api/site/search")).toEqual([]);
  });
});

describe("typing and seen (part B1)", () => {
  beforeEach(() => {
    vi.stubGlobal("EventSource", LiveSource);
    localStorage.setItem("support-thread", "1");
  });

  it("shows Seen under their latest message once the team has read it", async () => {
    me = {
      widget,
      contact: null,
      thread: myThread({ teamReadAt: "2026-12-08T10:05:00.000Z" }),
    };
    const { dialog } = await openPanel();
    await within(dialog).findByText("Do you ship to Spain?");
    expect(dialog.querySelector(".support-seen")).toHaveTextContent("Seen");
  });

  it("shows no Seen while the team hasn't read it", async () => {
    me = {
      widget,
      contact: null,
      thread: myThread({ teamReadAt: "2026-12-08T09:00:00.000Z" }),
    };
    const { dialog } = await openPanel();
    await within(dialog).findByText("Do you ship to Spain?");
    expect(dialog.querySelector(".support-seen")).toBeNull();
  });

  it("says who's typing until their reply lands", async () => {
    me = { widget, contact: null, thread: myThread() };
    const { dialog } = await openPanel();
    await waitFor(() => expect(LiveSource.current).not.toBeNull());
    say("support.typing", "support:conv_1", {
      conversationId: "conv_1",
      who: "team",
      name: "Ana",
    });
    expect(
      await within(dialog).findByText("Ana is typing…"),
    ).toBeInTheDocument();
    // Someone else's conversation, or the customer's own typing: nothing.
    say("support.typing", "support:conv_2", {
      conversationId: "conv_2",
      who: "team",
      name: "Ben",
    });
    expect(within(dialog).queryByText("Ben is typing…")).toBeNull();

    const thread = myThread();
    me = {
      ...me,
      thread: {
        ...thread,
        messages: [
          ...thread.messages,
          {
            id: "m_2",
            kind: "team",
            body: "Yes, in 3 to 5 days.",
            event: null,
            author: { id: "u_ana", name: "Ana", image: null },
            attachments: [],
            createdAt: "2026-12-08T10:02:00.000Z",
          },
        ],
      },
    };
    say("support.changed", "support:conv_1", { conversationId: "conv_1" });
    expect(
      await within(dialog).findByText("Yes, in 3 to 5 days."),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("Ana is typing…")).toBeNull();
  });

  it("hears someone signed in on their own topic, for any conversation of theirs", async () => {
    auth.session = { user: { id: "u_ana", name: "Ana Reyes" } };
    me = {
      widget,
      contact: { email: "ana@example.com", name: "Ana", signedIn: true },
      thread: myThread(),
    };
    const { client } = renderAt("/dashboard", (client) => {
      // What the app's Support page kept from earlier.
      client.setQueryData(supportConversationsKey("u_ana"), {
        conversations: [],
      });
      client.setQueryData(supportConversationKey("u_ana", "conv_0"), {
        ...myThread(),
        id: "conv_0",
      });
    });
    await screen.findByRole("button", { name: "Chat with us" });
    await waitFor(() => expect(LiveSource.current).not.toBeNull());
    // Their own topic is every stream's: the conversation's isn't asked.
    expect(LiveSource.current?.url).toBe("/api/realtime");
    const before = asked("/api/support/me").length;
    // Another of theirs (a reply reopened an older one): asked again.
    say("support.changed", "user:u_ana", { conversationId: "conv_0" });
    await waitFor(() =>
      expect(asked("/api/support/me").length).toBe(before + 1),
    );
    // The Support page's copies are marked old, not asked for here.
    expect(
      client.getQueryState(supportConversationsKey("u_ana"))?.isInvalidated,
    ).toBe(true);
    expect(
      client.getQueryState(supportConversationKey("u_ana", "conv_0"))
        ?.isInvalidated,
    ).toBe(true);
    expect(asked("/api/support/conversations")).toEqual([]);
    // Someone else's topic: nothing.
    say("support.changed", "staff:support", { conversationId: "conv_1" });
    await settle();
    expect(asked("/api/support/me").length).toBe(before + 1);
  });

  it("doesn't poll for someone signed in while the stream is open, though no ready came for it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      auth.session = { user: { id: "u_ana", name: "Ana Reyes" } };
      me = {
        widget,
        contact: { email: "ana@example.com", name: "Ana", signedIn: true },
        thread: myThread(),
      };
      renderAt("/dashboard");
      await screen.findByRole("button", { name: "Chat with us" });
      await waitFor(() => expect(LiveSource.current).not.toBeNull());
      const before = asked("/api/support/me").length;
      // Open (as when the community's live updates opened it first), and
      // no `ready` for the bubble: their own topic is on it all the same.
      act(() => {
        vi.advanceTimersByTime(supportLimits.pollMs * 2 + 100);
      });
      await settle();
      expect(asked("/api/support/me").length).toBe(before);
      // Down: asked every so often again.
      if (LiveSource.current) LiveSource.current.readyState = 0;
      act(() => {
        vi.advanceTimersByTime(supportLimits.pollMs + 100);
      });
      await waitFor(() =>
        expect(asked("/api/support/me").length).toBe(before + 1),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes six seconds after the last signal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      me = { widget, contact: null, thread: myThread() };
      const { dialog } = await openPanel();
      await waitFor(() => expect(LiveSource.current).not.toBeNull());
      say("support.typing", "support:conv_1", {
        conversationId: "conv_1",
        who: "team",
        name: null,
      });
      expect(await within(dialog).findByText("Typing…")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(within(dialog).getByText("Typing…")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1_500);
      });
      expect(within(dialog).queryByText("Typing…")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the team they're typing, at most every few seconds", async () => {
    me = { widget, contact: null, thread: myThread() };
    const { dialog } = await openPanel();
    const box = within(dialog).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "A" } });
    fireEvent.change(box, { target: { value: "An" } });
    fireEvent.change(box, { target: { value: "And" } });
    await waitFor(() => expect(asked("/api/support/typing").length).toBe(1));
    expect(asked("/api/support/typing")[0]).toMatchObject({
      method: "POST",
      body: { conversationId: "conv_1" },
    });
  });

  it("sends no typing before there's a conversation", async () => {
    localStorage.clear();
    const { dialog } = await openPanel();
    const box = within(dialog).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Hello" } });
    await settle();
    expect(asked("/api/support/typing")).toEqual([]);
  });
});

describe("after a send on the Support page", () => {
  it("leaves the list to the send's own support.changed while the stream is open", async () => {
    vi.stubGlobal("EventSource", LiveSource);
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const list = supportConversationsKey("u_ana");
    client.setQueryData(list, { conversations: [] });
    const view = renderHook(
      () => {
        useRealtime(true);
        return useAfterSend("u_ana");
      },
      { wrapper },
    );
    await waitFor(() => expect(LiveSource.current).not.toBeNull());
    const sent: SupportMe = { widget, contact: null, thread: myThread() };
    act(() => {
      view.result.current(sent, "conv_1");
    });
    expect(client.getQueryData(supportConversationKey("u_ana", "conv_1"))).toBe(
      sent.thread,
    );
    expect(client.getQueryState(list)?.isInvalidated).toBe(false);
    // The stream down: nothing would come, so it's read again here.
    if (LiveSource.current) LiveSource.current.readyState = 0;
    act(() => {
      view.result.current(sent, "conv_1");
    });
    expect(client.getQueryState(list)?.isInvalidated).toBe(true);
    view.unmount();
  });
});

describe("marking read", () => {
  it("marks again when a reload that read before the mark says unread after it", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const onRead = vi.fn();
    const view = renderHook(
      ({ unread }: { unread: number }) =>
        useMarkRead(
          { id: "conv_1", unread },
          { enabled: true, key: "conv_1:m_2", onRead },
        ),
      { initialProps: { unread: 1 }, wrapper },
    );
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(asked("/api/support/read")).toHaveLength(1);
    // The caller's copy says read; then the late reload says unread.
    view.rerender({ unread: 0 });
    view.rerender({ unread: 1 });
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(2));
    expect(asked("/api/support/read")).toHaveLength(2);
    // Still unread with nothing new: not marked over and over.
    view.rerender({ unread: 1 });
    await settle();
    expect(asked("/api/support/read")).toHaveLength(2);
  });
});

describe("drafts", () => {
  it("forgets what was being written when someone signs out, not when they sign in", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    drafts.set("bubble", "My order number is 1234");
    const signedIn = renderHook(() => useResetAuthState(), { wrapper });
    await act(() => signedIn.result.current());
    expect(drafts.get("bubble")).toBe("My order number is 1234");
    const signedOut = renderHook(() => useResetAuthState({ signedOut: true }), {
      wrapper,
    });
    await act(() => signedOut.result.current());
    expect(drafts.size).toBe(0);
  });

  it("clears what a send sent, and only that, even once its composer has gone", () => {
    const box = () =>
      renderHook(() =>
        useMessageBox({ draftKey: "page:conv_1", maxHeight: 200 }),
      );
    const first = box();
    act(() => first.result.current.change("Thanks!"));
    const { sent } = first.result.current;
    // Another conversation opened while it sent.
    first.unmount();
    act(() => sent("Thanks!"));
    expect(drafts.has("page:conv_1")).toBe(false);
    expect(box().result.current.text).toBe("");

    const second = box();
    act(() => second.result.current.change("Thanks! And one more"));
    act(() => second.result.current.sent("Thanks!"));
    expect(second.result.current.text).toBe("Thanks! And one more");
  });
});
