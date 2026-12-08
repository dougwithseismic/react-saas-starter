import type { SupportMe } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import { SupportLauncher } from "../src/features/support/host";
import { closeSupport, draft } from "../src/features/support/state";
import {
  appShellRouteId,
  supportSurface,
} from "../src/features/support/surface";

// The support bubble (PRD 140, part A): where it shows, that a visitor who
// never reaches for it costs no request, that a failed send keeps what was
// written, and that `?support=open` opens it. Against a stubbed API; the
// whole page in a browser is apps/web/tests/e2e/support-widget.spec.ts.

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
const widget = { siteChat: true, appChat: true };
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
        createdAt: at,
        messages: [
          {
            id: "m_1",
            kind: "customer",
            body: body.body,
            event: null,
            author: null,
            createdAt: at,
          },
        ],
      },
    };
    return json(me);
  }
  if (url.pathname === "/api/support/read")
    return new Response(null, { status: 204 });
  return json({ error: { message: "Not stubbed" } }, 404);
}
const asked = (path: string) => calls.filter((call) => call.path === path);

class QuietSource {
  readyState = 0;
  onerror: (() => void) | null = null;
  addEventListener() {}
  close() {}
}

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
  draft.text = "";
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
  const router = createRouter({
    routeTree: root.addChildren([
      page("/"),
      page("/pricing"),
      page("/sign-in"),
      page("/admin"),
      shell.addChildren([dashboard]),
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
const sitePage = (siteChat: boolean) => (client: QueryClient) =>
  client.setQueryData(["site-page", "/pricing"], {
    page: { slug: "pricing" },
    header: null,
    footer: null,
    missing: false,
    site: {
      name: "Starter",
      shareImage: "",
      googleVerification: "",
      support: { siteChat, appChat: true },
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
      widget: { siteChat: true, appChat: false },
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
        createdAt: at,
        messages: [],
      },
    };
    renderAt("/dashboard");
    expect(
      await screen.findByRole("button", { name: "Open chat (2 unread)" }),
    ).toBeInTheDocument();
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
});
