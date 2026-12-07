import { Editor } from "@craftjs/core";
import type {
  CommunityAuthor,
  CommunityChat,
  CommunityChatMessage,
  CommunityOverview,
  CommunityThread,
  SpaceCard,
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChatWithThread,
  closesBack,
} from "../src/features/community/chat-thread";
import {
  openThreadOf,
  threadHref,
  threadPanelId,
} from "../src/features/community/thread-link";
import { useRealtime } from "../src/lib/realtime";

// A chat message's thread beside the chat (chat-thread.tsx): the address
// says which is open, the panel replies in it and hears others' replies on
// the chat's own channel, and Escape, the close button and Back close it,
// back on the message's thread link. Against a stubbed API; the whole page
// in a browser is apps/web/tests/e2e/chat-spaces.spec.ts.

vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => ({ user: { id: "u_ana", name: "Ana Reyes" } }),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

const id = {
  hello: "6573fc7d-87b7-4aed-a5eb-dae33f584891",
  webhook: "d547588e-e182-4ef1-950b-a06971923850",
  first: "99cb96bc-7151-4413-b807-cda35b6827a2",
  second: "f8a52b0b-1173-4951-9ba9-f000833d7f82",
};

const lounge: SpaceCard = {
  id: "space_lounge",
  slug: "lounge",
  name: "Lounge",
  emoji: "☕",
  description: "",
  type: "chat",
  groupId: null,
  open: true,
  lock: null,
  canPost: true,
  postNote: null,
  moderator: false,
  unread: 0,
  slowModeSeconds: 0,
  join: null,
};
const overview: CommunityOverview = {
  path: "/community",
  signedIn: true,
  readOnly: false,
  groups: [],
  spaces: [lounge],
  freshCount: 0,
  queue: null,
  lastVisitAt: null,
  join: null,
};

const author = (who: "u_ana" | "u_bo"): CommunityAuthor => ({
  id: who,
  name: who === "u_ana" ? "Ana Reyes" : "Bo Lind",
  image: null,
  role: "member",
  path: null,
});
const at = "2026-12-07T09:00:00.000Z";

type Reply = { id: string; authorId: "u_ana" | "u_bo"; body: string };
/** What the stubbed API keeps: the webhook message's replies, and what was sent. */
let replies: Reply[];
let sent: { path: string; method: string; body: unknown }[];
/** When set, the thread's reads fail with it. */
let failing: { status: number; message: string } | null;
/** Whether Ana moderates the lounge, and the webhook message's state. */
let moderating: boolean;
let pinned: boolean;
let closed: boolean;
/** How many of the webhook message's replies Ana had read when she last read it. */
let readUpTo: number;
/** Ana's own message in the chat, which she can edit. */
let morning: string;
/** Whether the tab is hidden. */
let hidden = false;
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => (hidden ? "hidden" : "visible"),
});

const message = (
  messageId: string,
  from: "u_ana" | "u_bo",
  body: string,
  count: number,
): CommunityChatMessage => ({
  id: messageId,
  author: author(from),
  body,
  createdAt: at,
  editedAt: null,
  reactions: [],
  replies: count,
  lastReplyAt: count ? at : null,
  pinned: messageId === id.webhook && pinned,
  closed: messageId === id.webhook && closed,
  removed: null,
  can: {
    edit: from === "u_ana",
    delete: from === "u_ana" || moderating,
    moderate: moderating,
    reply: !(messageId === id.webhook && closed) || moderating,
  },
});

function chat(): CommunityChat {
  return {
    messages: [
      message(id.hello, "u_ana", morning, 0),
      message(
        id.webhook,
        "u_bo",
        "Has anyone set up the webhook?",
        replies.length,
      ),
    ],
    pinned: [],
    older: null,
    names: {},
    readAt: null,
    note: null,
  };
}

function thread(postId: string): CommunityThread | null {
  const of = chat().messages.find((each) => each.id === postId);
  if (!of) return null;
  const list = postId === id.webhook ? replies : [];
  return {
    post: {
      id: of.id,
      space: {
        id: lounge.id,
        slug: lounge.slug,
        name: lounge.name,
        emoji: lounge.emoji,
      },
      author: of.author,
      title: "",
      excerpt: of.body,
      image: null,
      question: false,
      poll: false,
      answered: false,
      pinned: of.pinned,
      closed: of.closed,
      createdAt: at,
      activityAt: at,
      replies: list.length,
      reactions: [],
      unread: false,
      fresh: false,
      removed: null,
      body: of.body,
      link: null,
      editedAt: null,
      answerId: null,
      can: { ...of.can, answer: false },
    },
    replies: list.map((reply, index) => ({
      id: reply.id,
      author: author(reply.authorId),
      body: reply.body,
      quote: null,
      createdAt: at,
      editedAt: null,
      reactions: [],
      answer: false,
      unread: reply.authorId !== "u_ana" && index >= readUpTo,
      can: {
        edit: reply.authorId === "u_ana",
        delete: reply.authorId === "u_ana" || moderating,
        moderate: moderating,
      },
      removed: null,
    })),
    names: {},
    replyNote: of.can.reply ? null : "This post is closed to new replies.",
    poll: null,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  const method = init?.method ?? "GET";
  const path = url.pathname.replace(/^\/api\/community/, "");
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (method !== "GET") sent.push({ path, method, body });
  if (path === "/spaces/lounge/chat") return json(chat());
  if (path === "/spaces/lounge/chat/read") return json({ ok: true });
  const one = /^\/posts\/([^/]+)(\/[a-z]+)?$/.exec(path);
  if (one?.[1]) {
    if (one[2] === "/read") {
      if (one[1] === id.webhook) readUpTo = replies.length;
      return json({ ok: true });
    }
    if (one[2] === "/pin" || one[2] === "/close") {
      const on = method === "POST";
      if (one[2] === "/pin") pinned = on;
      else closed = on;
      return json({ ok: true });
    }
    if (!one[2] && method === "PATCH") {
      const reply = replies.find((each) => each.id === one[1]);
      if (reply) reply.body = body.body;
      if (one[1] === id.hello) morning = body.body;
      return json({ id: one[1], editedAt: at });
    }
    if (one[2] === "/replies" && method === "POST") {
      const reply = {
        id: crypto.randomUUID(),
        authorId: "u_ana" as const,
        body: body.body,
      };
      replies.push(reply);
      return json({ id: reply.id, postId: one[1], held: false });
    }
    if (failing)
      return json({ error: { message: failing.message } }, failing.status);
    const found = thread(one[1]);
    return found
      ? json(found)
      : json({ error: { message: "This post isn't here" } }, 404);
  }
  return json({ error: { message: "Not found" } }, 404);
}

/** A stand-in for the browser's EventSource that the test drives. */
class FakeSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static made: FakeSource[] = [];
  readyState = FakeSource.OPEN;
  onerror: (() => void) | null = null;
  private handlers = new Map<string, ((event: MessageEvent) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.made.push(this);
  }
  addEventListener(type: string, handler: (event: MessageEvent) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  close() {
    this.readyState = FakeSource.CLOSED;
  }
  emit(type: string, data: unknown) {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const handler of this.handlers.get(type) ?? []) handler(event);
  }
}

let phone = false;
const mediaChanges = new Set<() => void>();
/** The window crosses the phone's breakpoint. */
const turn = (toPhone: boolean) =>
  act(() => {
    phone = toPhone;
    for (const change of mediaChanges) change();
  });
beforeEach(() => {
  failing = null;
  moderating = false;
  pinned = false;
  closed = false;
  readUpTo = 2;
  morning = "Morning all";
  hidden = false;
  mediaChanges.clear();
  replies = [
    {
      id: id.first,
      authorId: "u_ana",
      body: "Use the signing secret the CLI prints.",
    },
    { id: id.second, authorId: "u_bo", body: "That was it, thanks!" },
  ];
  sent = [];
  phone = false;
  FakeSource.made = [];
  vi.stubGlobal("fetch", vi.fn(answer));
  vi.stubGlobal("EventSource", FakeSource);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone,
    media: query,
    addEventListener: (_: string, change: () => void) =>
      mediaChanges.add(change),
    removeEventListener: (_: string, change: () => void) =>
      mediaChanges.delete(change),
  }));
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// jsdom has no modal dialogs: open is enough to read the one on a phone.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

function Page() {
  useRealtime(true);
  return (
    // The site's links ask the page editor whether they're being edited.
    <Editor resolver={{}} enabled={false}>
      <ChatWithThread space={lounge} base="/community" overview={overview} />
    </Editor>
  );
}

/** The query cache of the page last drawn. */
let queries: QueryClient;

async function draw(start: string) {
  const root = createRootRoute({ component: Outlet });
  const page = createRoute({
    getParentRoute: () => root,
    path: "$",
    component: Page,
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [start] }),
  });
  const client = new QueryClient({
    // The thread's own query retries a server error: at once, here.
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  queries = client;
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return router;
}

const panel = () => screen.findByRole("region", { name: "Thread" });
const threadLink = () => screen.findByRole("link", { name: /^2 replies/ });
const openIn = (router: Awaited<ReturnType<typeof draw>>) =>
  openThreadOf(router.state.location.searchStr);
/** The chat's channel says the webhook message's thread changed. */
const threadChanged = () =>
  act(() =>
    FakeSource.made.at(-1)?.emit("chat.changed", {
      topic: `space:${lounge.id}`,
      data: { spaceId: lounge.id, threadId: id.webhook },
    }),
  );
const replyBox = (region: HTMLElement) =>
  within(region).getByRole("textbox", { name: "Reply" });

describe("the open thread's address", () => {
  it("reads the thread from the search, only a message id", () => {
    expect(openThreadOf(`?thread=${id.webhook}`)).toBe(id.webhook);
    expect(openThreadOf(`?q=x&thread=${id.webhook.toUpperCase()}`)).toBe(
      id.webhook,
    );
    expect(openThreadOf("?thread=hello")).toBeNull();
    expect(openThreadOf("")).toBeNull();
  });

  it("opens and closes a thread and keeps the rest of the search", () => {
    expect(threadHref("/community/lounge", "?q=x", id.webhook)).toBe(
      `/community/lounge?q=x&thread=${id.webhook}`,
    );
    expect(
      threadHref("/community/lounge", `?thread=${id.webhook}&q=x`, null),
    ).toBe("/community/lounge?q=x");
    expect(threadHref("/community/lounge", "", null)).toBe("/community/lounge");
    expect(
      threadHref("/community/lounge", "", id.webhook, `#reply-${id.second}`),
    ).toBe(`/community/lounge?thread=${id.webhook}#reply-${id.second}`);
  });

  it("steps back to close only a thread opened from the chat just before", () => {
    const chatEntry = { index: 3, href: "/community/lounge?q=x" };
    const open = {
      index: 4,
      href: `/community/lounge?thread=${id.webhook}&q=x`,
    };
    expect(closesBack(chatEntry, open)).toBe(true);
    // Linked to, or reloaded: no entry of the chat's to go back to.
    expect(closesBack(null, open)).toBe(false);
    expect(closesBack(chatEntry, { ...open, index: 6 })).toBe(false);
    expect(
      closesBack(chatEntry, {
        index: 4,
        href: `/community/general?thread=${id.webhook}`,
      }),
    ).toBe(false);
  });
});

describe("a chat thread beside the chat", () => {
  it("opens beside the chat, replies, hears a reply live, and Escape goes back to the message", async () => {
    const router = await draw("/community/lounge");
    fireEvent.click(await threadLink());
    expect(openIn(router)).toBe(id.webhook);
    expect(router.state.location.pathname).toBe("/community/lounge");

    const region = await panel();
    // The chat stays.
    expect(
      screen.getByRole("list", { name: "Messages, oldest first" }),
    ).toBeInTheDocument();
    await within(region).findByText("That was it, thanks!");
    expect(
      within(region).getByText("Has anyone set up the webhook?"),
    ).toBeInTheDocument();
    expect(within(region).getByText("2 replies")).toBeInTheDocument();
    // A member has none of a moderator's tools, and a chat message can't move.
    for (const name of ["Pin", "Close", "Move"])
      expect(within(region).queryByRole("button", { name })).toBeNull();

    // A plain box: Enter sends a reply in the thread.
    const box = within(region).getByRole("textbox", { name: "Reply" });
    fireEvent.change(box, { target: { value: "Same here" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(region).findByText("Same here");
    expect(sent).toContainEqual({
      path: `/posts/${id.webhook}/replies`,
      method: "POST",
      body: { body: "Same here", quoteId: null },
    });
    await waitFor(() => expect(box).toHaveValue(""));

    // Bo replies: the chat's channel says so, and it shows.
    replies.push({
      id: crypto.randomUUID(),
      authorId: "u_bo",
      body: "Glad it worked",
    });
    act(() =>
      FakeSource.made.at(-1)?.emit("chat.changed", {
        topic: `space:${lounge.id}`,
        data: { spaceId: lounge.id, threadId: id.webhook },
      }),
    );
    await within(region).findByText("Glad it worked");
    // Opening it marked it read.
    expect(sent.some((each) => each.path === `/posts/${id.webhook}/read`)).toBe(
      true,
    );

    // Escape closes it, by stepping back, onto the message's thread link.
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() => expect(openIn(router)).toBeNull());
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Thread" })).toBeNull(),
    );
    expect(router.history.location.state.__TSR_index).toBe(0);
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute(
        "data-thread-of",
        id.webhook,
      ),
    );
  });

  it("keeps a draft when Escape is pressed in its box", async () => {
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    const box = within(region).getByRole("textbox", { name: "Reply" });
    fireEvent.change(box, { target: { value: "Half a thought" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByRole("region", { name: "Thread" })).toBeInTheDocument();
    expect(box).toHaveValue("Half a thought");
  });

  it("opens from a link, and its close button stays on the page", async () => {
    const router = await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    await within(region).findByText("That was it, thanks!");
    fireEvent.click(
      within(region).getByRole("button", { name: "Close the thread" }),
    );
    await waitFor(() => expect(openIn(router)).toBeNull());
    // Replaced, not stepped back: there was no chat before it to go back to.
    expect(router.history.location.state.__TSR_index).toBe(0);
    expect(router.state.location.pathname).toBe("/community/lounge");
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute(
        "data-thread-of",
        id.webhook,
      ),
    );
  });

  it("closes with Back, and opening another thread takes its place", async () => {
    const router = await draw("/community/lounge");
    fireEvent.click(await threadLink());
    await panel();
    fireEvent.click(screen.getByRole("link", { name: "Reply in thread" }));
    await waitFor(() => expect(openIn(router)).toBe(id.hello));
    // One entry for the thread, whichever is open.
    expect(router.history.location.state.__TSR_index).toBe(1);
    await act(async () => router.history.back());
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Thread" })).toBeNull(),
    );
    expect(openIn(router)).toBeNull();
  });

  it("says so when the message isn't there", async () => {
    await draw("/community/lounge?thread=00000000-0000-4000-8000-000000000000");
    const region = await panel();
    expect(
      await within(region).findByText(/This message isn't here/),
    ).toBeInTheDocument();
  });

  it("takes the whole screen on a phone, with a way back to the chat", async () => {
    phone = true;
    const router = await draw("/community/lounge");
    fireEvent.click(await threadLink());
    const region = await panel();
    expect(
      within(region).queryByRole("button", { name: "Close the thread" }),
    ).toBeNull();
    fireEvent.click(
      within(region).getByRole("button", { name: "Back to Lounge" }),
    );
    await waitFor(() => expect(openIn(router)).toBeNull());
  });

  it("keeps the thread and the draft when a refetch fails on the way, but not when the message is gone", async () => {
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    await within(region).findByText("That was it, thanks!");
    fireEvent.change(replyBox(region), {
      target: { value: "Half a thought" },
    });
    const state = () =>
      queries.getQueryState(["community", "thread", id.webhook]);

    // The network drops as a live change refetches it.
    failing = { status: 503, message: "The server is restarting" };
    const before = state()?.errorUpdateCount ?? 0;
    threadChanged();
    await waitFor(() =>
      expect(state()?.errorUpdateCount ?? 0).toBeGreaterThan(before),
    );
    expect(state()?.status).toBe("error");
    expect(within(region).getByText("That was it, thanks!")).toBeVisible();
    expect(replyBox(region)).toHaveValue("Half a thought");
    expect(within(region).queryByRole("alert")).toBeNull();

    // Deleted meanwhile: that, it says.
    failing = { status: 404, message: "This post isn't here" };
    threadChanged();
    expect(
      await within(region).findByText(/This message isn't here/),
    ).toBeInTheDocument();
  });

  it("keeps what's typed in its box across the phone's width, and when it's closed and opened again", async () => {
    const router = await draw("/community/lounge");
    fireEvent.click(await threadLink());
    await within(await panel()).findByText("That was it, thanks!");
    fireEvent.change(replyBox(await panel()), {
      target: { value: "Half a thought" },
    });

    // Turned to a phone: the same thread, over the chat.
    turn(true);
    let region = await panel();
    expect(
      within(region).getByRole("button", { name: "Back to Lounge" }),
    ).toBeInTheDocument();
    expect(replyBox(region)).toHaveValue("Half a thought");
    turn(false);
    region = await panel();
    expect(
      within(region).getByRole("button", { name: "Close the thread" }),
    ).toBeInTheDocument();
    expect(replyBox(region)).toHaveValue("Half a thought");

    fireEvent.click(
      within(region).getByRole("button", { name: "Close the thread" }),
    );
    await waitFor(() => expect(openIn(router)).toBeNull());
    fireEvent.click(await threadLink());
    expect(replyBox(await panel())).toHaveValue("Half a thought");
  });

  it("says on each thread link whether its thread is the one open", async () => {
    await draw("/community/lounge");
    const link = await threadLink();
    expect(link).toHaveAttribute("aria-expanded", "false");
    expect(link).not.toHaveAttribute("aria-controls");
    fireEvent.click(link);
    const region = await panel();
    expect(region).toHaveAttribute("id", threadPanelId);
    await waitFor(() => expect(link).toHaveAttribute("aria-expanded", "true"));
    expect(link).toHaveAttribute("aria-controls", threadPanelId);
    expect(
      screen.getByRole("link", { name: "Reply in thread" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("takes a confirm back with Escape, and leaves the thread open", async () => {
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    const mine = (
      await within(region).findByText("Use the signing secret the CLI prints.")
    ).closest("article");
    if (!mine) throw new Error("No reply");
    fireEvent.click(within(mine).getByRole("button", { name: "Delete" }));
    const asking = within(region).getByRole("group", {
      name: "Delete this reply?",
    });
    fireEvent.keyDown(within(asking).getByRole("button", { name: "Keep it" }), {
      key: "Escape",
    });
    await waitFor(() =>
      expect(
        within(mine).getByRole("button", { name: "Delete" }),
      ).toHaveFocus(),
    );
    expect(
      within(region).queryByRole("group", { name: "Delete this reply?" }),
    ).toBeNull();
    expect(screen.getByRole("region", { name: "Thread" })).toBeInTheDocument();
  });

  it("opens another thread straight after Escape closes one", async () => {
    const router = await draw("/community/lounge");
    fireEvent.click(await threadLink());
    const region = await panel();
    await within(region).findByText("That was it, thanks!");
    fireEvent.keyDown(replyBox(region), { key: "Escape" });
    fireEvent.click(screen.getByRole("link", { name: "Reply in thread" }));
    await waitFor(() => expect(openIn(router)).toBe(id.hello));
    // Back on the chat's entry first, then one entry for the new thread.
    expect(router.history.location.state.__TSR_index).toBe(1);
    expect(
      await within(await panel()).findByText("No replies yet"),
    ).toBeVisible();
  });

  it("edits a message in the chat itself in the same box: Escape puts it back, Enter saves", async () => {
    await draw("/community/lounge");
    const list = await screen.findByRole("list", {
      name: "Messages, oldest first",
    });
    const mine = () => {
      const article = within(list)
        .getByText(/^Morning all/)
        .closest("article");
      if (!article) throw new Error("No message");
      return within(article);
    };
    await within(list).findByText("Morning all");

    fireEvent.click(mine().getByRole("button", { name: "Edit" }));
    let box = mine().getByRole("textbox", { name: "Edit the message" });
    expect(box).toHaveFocus();
    expect(box).toHaveValue("Morning all");
    // The chat's plain box, not the post page's editor.
    expect(list.querySelector("[contenteditable]")).toBeNull();
    fireEvent.change(box, { target: { value: "Evening all" } });
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() =>
      expect(mine().getByRole("button", { name: "Edit" })).toHaveFocus(),
    );
    expect(mine().queryByRole("textbox")).toBeNull();
    expect(sent.some((each) => each.method === "PATCH")).toBe(false);

    fireEvent.click(mine().getByRole("button", { name: "Edit" }));
    box = mine().getByRole("textbox", { name: "Edit the message" });
    fireEvent.change(box, { target: { value: "Morning all, coffee's on" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(list).findByText("Morning all, coffee's on");
    expect(sent).toContainEqual({
      path: `/posts/${id.hello}`,
      method: "PATCH",
      body: { body: "Morning all, coffee's on" },
    });
    await waitFor(() =>
      expect(mine().getByRole("button", { name: "Edit" })).toHaveFocus(),
    );
  });

  it("edits a reply in a box like the chat's: Enter saves, Escape puts it back, and Edit has the focus after", async () => {
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    const mine = () => {
      const article = within(region)
        .getByText(/^Use the signing secret/)
        .closest("article");
      if (!article) throw new Error("No reply");
      return within(article);
    };
    await within(region).findByText("Use the signing secret the CLI prints.");

    // Escape: nothing saved, the reply as it was, the thread still open.
    fireEvent.click(mine().getByRole("button", { name: "Edit" }));
    let box = mine().getByRole("textbox", { name: "Edit the reply" });
    expect(box).toHaveFocus();
    expect(box).toHaveValue("Use the signing secret the CLI prints.");
    fireEvent.change(box, { target: { value: "Something else" } });
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() =>
      expect(mine().getByRole("button", { name: "Edit" })).toHaveFocus(),
    );
    expect(mine().queryByRole("textbox")).toBeNull();
    expect(
      within(region).getByText("Use the signing secret the CLI prints."),
    ).toBeVisible();
    expect(sent.some((each) => each.method === "PATCH")).toBe(false);
    expect(screen.getByRole("region", { name: "Thread" })).toBeInTheDocument();
    // A plain box, not the post page's editor.
    expect(region.querySelector("[contenteditable]")).toBeNull();

    // Enter saves it as an edit, which keeps the version before.
    fireEvent.click(mine().getByRole("button", { name: "Edit" }));
    box = mine().getByRole("textbox", { name: "Edit the reply" });
    fireEvent.change(box, {
      target: { value: "Use the signing secret the CLI prints once." },
    });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(region).findByText(
      "Use the signing secret the CLI prints once.",
    );
    expect(sent).toContainEqual({
      path: `/posts/${id.first}`,
      method: "PATCH",
      body: { body: "Use the signing secret the CLI prints once." },
    });
    await waitFor(() =>
      expect(mine().getByRole("button", { name: "Edit" })).toHaveFocus(),
    );
    expect(mine().getByText("Earlier versions")).toBeInTheDocument();
  });

  it("lets a moderator pin and close the message from the thread", async () => {
    moderating = true;
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    const message = () => {
      const article = region.querySelector("article[data-message]");
      if (!(article instanceof HTMLElement)) throw new Error("No message");
      return within(article);
    };
    await within(region).findByText("That was it, thanks!");
    expect(message().getByText("Earlier versions")).toBeInTheDocument();
    // A chat message stays in its chat.
    expect(message().queryByRole("button", { name: "Move" })).toBeNull();

    fireEvent.click(message().getByRole("button", { name: "Pin" }));
    await waitFor(() =>
      expect(message().getByRole("button", { name: "Unpin" })).toBeVisible(),
    );
    expect(sent).toContainEqual({
      path: `/posts/${id.webhook}/pin`,
      method: "POST",
      body: {},
    });
    expect(message().getByText("Pinned")).toBeVisible();

    fireEvent.click(message().getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(message().getByRole("button", { name: "Reopen" })).toBeVisible(),
    );
    expect(sent).toContainEqual({
      path: `/posts/${id.webhook}/close`,
      method: "POST",
      body: {},
    });
    expect(
      within(region).getByText(
        "Replies are closed. As a moderator, you can still reply.",
      ),
    ).toBeVisible();
    // A moderator still has the box.
    expect(replyBox(region)).toBeInTheDocument();

    fireEvent.click(message().getByRole("button", { name: "Reopen" }));
    await waitFor(() =>
      expect(message().getByRole("button", { name: "Close" })).toBeVisible(),
    );
    expect(within(region).queryByText(/^Replies are closed/)).toBeNull();
  });

  it("shows a member a closed thread's note where the box was", async () => {
    closed = true;
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    expect(
      await within(region).findByText("Replies are closed."),
    ).toBeVisible();
    expect(within(region).queryByRole("textbox", { name: "Reply" })).toBeNull();
    expect(within(region).getByText("Closed")).toBeVisible();
    for (const name of ["Pin", "Close", "Reopen"])
      expect(within(region).queryByRole("button", { name })).toBeNull();
  });

  it("marks the thread read as others' replies arrive in view, and a hidden tab's once it's shown", async () => {
    readUpTo = 1;
    await draw(`/community/lounge?thread=${id.webhook}`);
    const region = await panel();
    const reads = () =>
      sent.filter((each) => each.path === `/posts/${id.webhook}/read`).length;
    const flagged = (text: string) =>
      within(
        within(region).getByText(text).closest("article") as HTMLElement,
      ).queryByText("New");
    // Bo's reply was new when it opened: flagged, and read.
    await within(region).findByText("That was it, thanks!");
    await waitFor(() => expect(reads()).toBe(1));
    expect(flagged("That was it, thanks!")).toBeVisible();

    // One while it's in view: read as it comes, so not flagged.
    replies.push({ id: crypto.randomUUID(), authorId: "u_bo", body: "Ping" });
    threadChanged();
    await within(region).findByText("Ping");
    await waitFor(() => expect(reads()).toBe(2));
    expect(flagged("Ping")).toBeNull();

    // One while the tab is hidden: not read until it's shown, and flagged.
    hidden = true;
    replies.push({ id: crypto.randomUUID(), authorId: "u_bo", body: "Pong" });
    threadChanged();
    await within(region).findByText("Pong");
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(reads()).toBe(2);
    expect(flagged("Pong")).toBeVisible();
    hidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(reads()).toBe(3));
    // The flags stay while it's open, whatever the refetch after says.
    threadChanged();
    await waitFor(() =>
      expect(
        queries.getQueryState(["community", "thread", id.webhook])
          ?.dataUpdateCount,
      ).toBeGreaterThan(3),
    );
    expect(flagged("Pong")).toBeVisible();
    expect(flagged("That was it, thanks!")).toBeVisible();
  });
});
