import {
  expect,
  type Locator,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import {
  type CommunityAuthor,
  type CommunityChat,
  type CommunityChatMessage,
  type CommunityOverview,
  type CommunityThread,
  communityAddress,
  communityExcerpt,
  communityHref,
  communityLimits,
  communityMentions,
  communityPageSlug,
  type ReactionKey,
  type RealtimeEventType,
  type SitePage,
  type SpaceCard,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Chat spaces (PRD 118, part B), against a stubbed API that keeps what
// members write and streams `chat.changed` on the space's topic. A member
// reads the chat, sends a message that mentions someone, sees another's
// arrive live, reacts, and replies in its thread, beside the chat, where the
// next reply arrives live too; Escape, Back and the thread's button close it,
// and its address (or the message's own) opens it again. A new member's first message is held until a moderator
// approves it; slow mode says so and refuses a second message too soon; a
// moderator pins and hides. The read-only demo account reads the chat and
// pages back through it, and is told it can't write. Who may read what, the
// counts and the stream's authorisation are tested against a database in
// apps/server.
const base = "/community";
const minute = 60_000;

type Person = { id: string; name: string; moderator: boolean };
const ana: Person = { id: "u_ana", name: "Ana Reyes", moderator: false };
const bo: Person = { id: "u_bo", name: "Bo Lind", moderator: false };
const cy: Person = { id: "u_cy", name: "Cy Park", moderator: false };
const mo: Person = { id: "u_mo", name: "Mo Okafor", moderator: true };
const people = [ana, bo, cy, mo];

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};
const lounge = {
  id: "space_lounge",
  slug: "lounge",
  name: "Lounge",
  emoji: "☕",
};

type Reply = { id: string; authorId: string; body: string; at: string };
type Message = {
  id: string;
  authorId: string;
  body: string;
  at: string;
  editedAt: string | null;
  pinned: boolean;
  state: "held" | "hidden" | "deleted" | null;
  reactions: { key: ReactionKey; userId: string }[];
  replies: Reply[];
};
type Streamed = {
  id: number;
  topic: string;
  type: RealtimeEventType;
  data: unknown;
};

const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

/** One community with a chat space, kept as members change it, answering as `who`. */
class FakeChat {
  who: Person | null = ana;
  /** The demo login: reads, never writes. */
  readOnly = false;
  messages: Message[] = [];
  /** Whose first message waits for a moderator. */
  holdFirst = new Set<string>();
  slowModeSeconds = 0;
  readAt: Record<string, string> = {};
  reads: string[] = [];
  sent: { title: string; body: string; link: string | null }[] = [];
  events: Streamed[] = [];
  private clock = Date.now() - 30 * minute;

  stamp() {
    this.clock += 1_000;
    return new Date(Math.max(this.clock, Date.now())).toISOString();
  }

  author(id: string): CommunityAuthor {
    const person = people.find((each) => each.id === id);
    return {
      id,
      name: person?.name ?? "Former member",
      image: null,
      role: person?.moderator ? "moderator" : "member",
      path: null,
    };
  }

  moderator() {
    return !!this.who?.moderator;
  }

  seen(message: Message) {
    if (!message.state) return true;
    if (this.moderator()) return true;
    return message.state === "held" && message.authorId === this.who?.id;
  }

  /** As the server does: only ids go out, on the space's topic. */
  changed(threadId: string) {
    this.events.push({
      id: this.events.length + 1,
      topic: `space:${lounge.id}`,
      type: "chat.changed",
      data: { spaceId: lounge.id, threadId },
    });
  }

  /** Someone says something in the chat, as the server stores it. */
  say(from: Person, body: string, at = this.stamp()) {
    const held =
      this.holdFirst.has(from.id) &&
      !this.messages.some(
        (each) => each.authorId === from.id && each.state !== "held",
      );
    const message: Message = {
      id: crypto.randomUUID(),
      authorId: from.id,
      body,
      at,
      editedAt: null,
      pinned: false,
      state: held ? "held" : null,
      reactions: [],
      replies: [],
    };
    this.messages.push(message);
    this.changed(message.id);
    return message;
  }

  reply(from: Person, message: Message, body: string) {
    const reply: Reply = {
      id: crypto.randomUUID(),
      authorId: from.id,
      body,
      at: this.stamp(),
    };
    message.replies.push(reply);
    this.changed(message.id);
    return reply;
  }

  spaces(): SpaceCard[] {
    const who = this.who;
    const unread = who
      ? this.messages.filter(
          (each) =>
            !each.state &&
            each.authorId !== who.id &&
            each.at > (this.readAt[who.id] ?? ""),
        ).length
      : 0;
    return [
      {
        ...general,
        description: "Say hello.",
        type: "discussion",
        groupId: null,
        open: true,
        lock: null,
        canPost: !!who,
        postNote: null,
        moderator: this.moderator(),
        unread: 0,
        slowModeSeconds: 0,
        join: null,
      },
      {
        ...lounge,
        description: "Talk, live.",
        type: "chat",
        groupId: null,
        // Members only, as the server says to someone signed out.
        open: !!who,
        lock: who ? null : "Sign in to read this space.",
        canPost: !!who,
        postNote: null,
        moderator: this.moderator(),
        unread,
        slowModeSeconds: this.slowModeSeconds,
        join: null,
      },
    ];
  }

  overview(): CommunityOverview {
    return {
      path: base,
      signedIn: !!this.who,
      readOnly: this.readOnly,
      groups: [],
      spaces: this.spaces(),
      freshCount: 0,
      queue: this.moderator() ? 0 : null,
      lastVisitAt: null,
      join: null,
    };
  }

  counts(message: Message) {
    const keys = [...new Set(message.reactions.map((each) => each.key))];
    return keys.map((key) => {
      const of = message.reactions.filter((each) => each.key === key);
      return {
        key,
        count: of.length,
        mine: of.some((each) => each.userId === this.who?.id),
      };
    });
  }

  removed(message: Message) {
    return message.state
      ? { kind: message.state, at: message.at, restoreUntil: null }
      : null;
  }

  message(message: Message): CommunityChatMessage {
    const mine = message.authorId === this.who?.id;
    const moderate = this.moderator();
    return {
      id: message.id,
      author: this.author(message.authorId),
      body: message.body,
      createdAt: message.at,
      editedAt: message.editedAt,
      reactions: this.counts(message),
      replies: message.replies.length,
      lastReplyAt: message.replies.at(-1)?.at ?? null,
      pinned: message.pinned,
      closed: false,
      removed: this.removed(message),
      can: {
        edit: mine,
        delete: mine || moderate,
        moderate,
        reply: !!this.who && !message.state,
      },
    };
  }

  names() {
    return Object.fromEntries(people.map((each) => [each.id, each.name]));
  }

  /** A page of the chat, oldest first, before the message `before`. */
  chat(before: string | null): CommunityChat {
    const shown = this.messages.filter((each) => this.seen(each));
    const end = before
      ? shown.findIndex((each) => each.id === before)
      : shown.length;
    const start = Math.max(0, end - communityLimits.chatPage);
    const page = shown.slice(start, end);
    return {
      messages: page.map((each) => this.message(each)),
      pinned: before
        ? []
        : shown
            .filter((each) => each.pinned && !each.state)
            .map((each) => this.message(each)),
      older: start > 0 ? (page[0]?.id ?? null) : null,
      names: this.names(),
      readAt: this.who ? (this.readAt[this.who.id] ?? null) : null,
      note: !this.who
        ? "Sign in to write here."
        : this.readOnly
          ? "This account can read the community but not post in it."
          : null,
    };
  }

  thread(message: Message): CommunityThread {
    const mine = message.authorId === this.who?.id;
    const moderate = this.moderator();
    return {
      post: {
        id: message.id,
        space: lounge,
        author: this.author(message.authorId),
        title: "",
        excerpt: communityExcerpt(message.body),
        image: null,
        question: false,
        poll: false,
        answered: false,
        pinned: message.pinned,
        closed: false,
        createdAt: message.at,
        activityAt: message.replies.at(-1)?.at ?? message.at,
        replies: message.replies.length,
        reactions: this.counts(message),
        unread: false,
        fresh: false,
        removed: this.removed(message),
        body: message.body,
        link: null,
        editedAt: message.editedAt,
        answerId: null,
        can: {
          edit: mine,
          delete: mine || moderate,
          moderate,
          reply: !!this.who,
          answer: false,
        },
      },
      replies: message.replies.map((reply) => ({
        id: reply.id,
        author: this.author(reply.authorId),
        body: reply.body,
        quote: null,
        createdAt: reply.at,
        editedAt: null,
        reactions: [],
        answer: false,
        unread: false,
        can: {
          edit: reply.authorId === this.who?.id,
          delete: reply.authorId === this.who?.id || moderate,
          moderate,
        },
        removed: null,
      })),
      names: this.names(),
      replyNote: null,
      poll: null,
    };
  }

  /** The real-time stream: what this person missed on the topics asked for. */
  answerStream(route: Route) {
    const who = this.who;
    if (!who)
      return route.fulfill({ status: 401, json: { error: { message: "" } } });
    const request = route.request();
    const url = new URL(request.url());
    const last = Number(
      request.headers()["last-event-id"] ??
        url.searchParams.get("lastEventId") ??
        0,
    );
    const topics = [
      `user:${who.id}`,
      ...(url.searchParams.get("topics") ?? "").split(",").filter(Boolean),
    ];
    const lines = ["retry: 250", ""];
    lines.push(
      "event: ready",
      `data: ${JSON.stringify({ topic: `user:${who.id}`, data: { topics } })}`,
      "",
    );
    for (const event of this.events)
      if (topics.includes(event.topic) && event.id > last)
        lines.push(
          `id: ${event.id}`,
          `event: ${event.type}`,
          `data: ${JSON.stringify({ topic: event.topic, data: event.data })}`,
          "",
        );
    return route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      },
      body: `${lines.join("\n")}\n`,
    });
  }

  async answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/community/, "");
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body });
    const refuse = (status: number, message: string) =>
      json({ error: { message } }, status);
    const ok = () => json({ ok: true });
    const body = () => request.postDataJSON() as Record<string, unknown>;
    const who = this.who;

    if (method === "GET" && path === "") return json(this.overview());
    if (method === "POST" && path === "/visit") return ok();
    if (method === "GET" && path === "/push")
      return json({ enabled: false, publicKey: null });
    if (method === "GET" && path === "/feed")
      return json({ posts: [], pinned: [], next: null });
    if (method === "GET" && path === "/notifications/count")
      return json({ unread: 0, active: true, path: base, messages: 0 });
    if (method === "GET" && path === "/notifications")
      return json({
        notifications: [],
        unread: 0,
        settings: communityHref.settings(base),
      });
    if (method === "GET" && path === "/members") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return json({
        people: people
          .filter((each) => each.id !== who?.id)
          .filter((each) => each.name.toLowerCase().includes(q))
          .map(({ id, name }) => ({ id, name })),
      });
    }
    if (method === "GET" && path === `/spaces/${lounge.slug}/chat`)
      return json(this.chat(url.searchParams.get("before")));
    if (method === "POST" && path === `/spaces/${lounge.slug}/chat/read`) {
      if (!who) return refuse(401, "Sign in first");
      this.reads.push(lounge.slug);
      this.readAt[who.id] = new Date().toISOString();
      return ok();
    }
    if (method === "POST" && path === `/spaces/${lounge.slug}/posts`) {
      if (!who) return refuse(401, "Sign in first");
      const input = body() as {
        title: string;
        body: string;
        link: string | null;
      };
      this.sent.push(input);
      if (input.title || input.link)
        return refuse(
          400,
          "A chat message has no title or link preview: put it all in the message",
        );
      const lastOwn = this.messages
        .filter((each) => each.authorId === who.id)
        .at(-1);
      if (
        this.slowModeSeconds > 0 &&
        !who.moderator &&
        lastOwn &&
        Date.now() - Date.parse(lastOwn.at) < this.slowModeSeconds * 1_000
      )
        return refuse(
          429,
          "Slow mode is on here: you can post again in a minute.",
        );
      const message = this.say(who, input.body, new Date().toISOString());
      return json({
        id: message.id,
        space: lounge.slug,
        held: message.state === "held",
      });
    }

    const one = /^\/posts\/([^/]+)(\/[a-z]+)?(\/[a-z]+)?$/.exec(path);
    if (!one?.[1]) return refuse(404, "Not found");
    const message = this.messages.find(
      (each) => each.id === one[1] && this.seen(each),
    );
    if (!message) return refuse(404, "This post isn't here");
    const tail = one[2] ?? "";
    const moderatorOnly = () =>
      refuse(403, "Only this space's moderators can do that");
    if (method === "GET" && tail === "") return json(this.thread(message));
    if (method === "POST" && tail === "/read") return ok();
    if (method === "GET" && tail === "/reactions")
      return json({ reactions: [] });
    if (tail === "/reactions" && who) {
      const key = one[3]?.slice(1) as ReactionKey;
      message.reactions = message.reactions.filter(
        (each) => !(each.key === key && each.userId === who.id),
      );
      if (method === "PUT") message.reactions.push({ key, userId: who.id });
      this.changed(message.id);
      return json(this.counts(message));
    }
    if (method === "POST" && tail === "/replies" && who) {
      const reply = this.reply(who, message, body().body as string);
      return json({ id: reply.id, postId: message.id, held: false });
    }
    if (method === "PATCH" && who?.id === message.authorId) {
      message.body = body().body as string;
      message.editedAt = new Date().toISOString();
      this.changed(message.id);
      return json({ id: message.id, editedAt: message.editedAt });
    }
    if (!who?.moderator) return moderatorOnly();
    const set = (change: Partial<Message>) => {
      Object.assign(message, change);
      this.changed(message.id);
      return ok();
    };
    if (tail === "/pin") return set({ pinned: method === "POST" });
    if (tail === "/hide")
      return set({ state: method === "POST" ? "hidden" : null });
    if (method === "POST" && tail === "/approve") return set({ state: null });
    if (method === "DELETE" && tail === "") return set({ state: "deleted" });
    return refuse(404, "Not found");
  }
}

const session = (who: Person) => ({
  session: {
    id: `session_${who.id}`,
    userId: who.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  user: {
    id: who.id,
    name: who.name,
    email: `${who.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: "user",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
});

function sitePage(path: string): SitePage {
  if (!communityPage || !headerPage) throw new Error("Template pages missing");
  const at = communityAddress(base, path) ?? { view: "home" as const };
  return {
    page: {
      slug: communityPage.slug,
      title: communityPage.title,
      description: communityPage.description,
      content: templateContent(communityPage),
      publishedAt: "2026-12-01T00:00:00.000Z",
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: "2026-12-01T00:00:00.000Z",
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

async function chatSpace(page: Page) {
  const fake = new FakeChat();
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: fake.who ? session(fake.who) : null }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({ json: sitePage(path ?? base) });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/community"),
    (route) => fake.answer(route),
  );
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route) => fake.answerStream(route),
  );
  return fake;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    // WebKit reports a stream reconnect cut short by a navigation as an
    // access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
const chatList = (page: Page) =>
  page.getByRole("list", { name: "Messages, oldest first" });
const messageOf = (page: Page, text: string) =>
  chatList(page).getByRole("article").filter({ hasText: text });
/** The chat with message `id`'s thread open beside it. */
const threadAddress = (id: string) =>
  `${communityHref.space(base, lounge.slug)}?thread=${id}`;
const threadPanel = (page: Page) =>
  page.getByRole("region", { name: "Thread" });
const repliesIn = (thread: Locator) =>
  thread.getByRole("list", { name: "Replies, oldest first" });

test("a member talks in a chat space: a mention, a live message, a reaction and a thread", async ({
  page,
}) => {
  const fake = await chatSpace(page);
  const welcome = fake.say(mo, "Welcome to the lounge. Be kind.");
  welcome.pinned = true;
  fake.say(bo, "Morning all");

  await page.goto(communityHref.space(base, lounge.slug));
  await expect(
    page.getByRole("heading", { level: 1, name: /Lounge/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Pinned messages" })
      .getByText("Welcome to the lounge. Be kind."),
  ).toBeVisible();
  await expect(messageOf(page, "Morning all")).toBeVisible();
  // Opening it reads it.
  await expect.poll(() => fake.reads.length).toBeGreaterThan(0);
  // A chat has no post form, title or link.
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveCount(0);

  // Ana mentions Bo, and sends with Enter.
  const box = page.getByRole("textbox", { name: "Message Lounge" });
  await box.fill("Morning! ");
  await page.getByRole("button", { name: "Mention" }).click();
  const mention = page.getByRole("dialog", { name: "Mention someone" });
  await mention.getByPlaceholder("Type a name").fill("Bo");
  await mention.getByRole("button", { name: bo.name }).click();
  await expect(box).toHaveValue("Morning! @Bo Lind ");
  await box.pressSequentially("coffee?");
  await box.press("Enter");
  const mine = messageOf(page, "coffee?");
  await expect(mine).toBeVisible();
  await expect(mine.locator(".cm-mention")).toHaveText("@Bo Lind");
  await expect(box).toHaveValue("");
  expect(fake.sent.at(-1)).toMatchObject({ title: "", link: null });
  expect(communityMentions(fake.sent.at(-1)?.body ?? "")).toEqual([bo.id]);
  // Shift+Enter is a new line, not a send.
  await box.fill("one");
  await box.press("Shift+Enter");
  await box.pressSequentially("two");
  await expect(box).toHaveValue("one\ntwo");
  await box.fill("");

  // Bo answers: it arrives without a reload.
  const answer = fake.say(bo, "Yes please, oat milk");
  await expect(messageOf(page, "Yes please, oat milk")).toBeVisible();

  // Ana reacts to it.
  const his = messageOf(page, "Yes please, oat milk");
  await his.hover();
  await his.getByRole("button", { name: "Add a reaction" }).click();
  await page
    .getByRole("dialog", { name: "Add a reaction" })
    .getByRole("button", { name: "Celebrate" })
    .click();
  await expect(
    his.getByRole("button", { name: "Celebrate, 1, including you" }),
  ).toBeVisible();
  expect(answer.reactions).toEqual([{ key: "party", userId: ana.id }]);
  expect(await overflowsSideways(page)).toBe(false);

  // And replies in its thread, beside the chat, which is live too.
  await his.hover();
  await his.getByRole("link", { name: "Reply in thread" }).click();
  await expect(page).toHaveURL(threadAddress(answer.id));
  const thread = threadPanel(page);
  await expect(thread.getByText("Yes please, oat milk")).toBeVisible();
  // A chat message stays in its chat.
  await expect(thread.getByRole("button", { name: "Move" })).toHaveCount(0);
  const reply = thread.getByRole("textbox", { name: "Reply" });
  await reply.fill("Oat it is");
  await reply.press("Enter");
  await expect(repliesIn(thread)).toContainText("Oat it is");
  fake.reply(bo, answer, "Thanks!");
  await expect(repliesIn(thread)).toContainText("Thanks!");

  // Back in the chat, the message shows its thread.
  await page.goBack();
  await expect(thread).toHaveCount(0);
  await expect(
    messageOf(page, "Yes please, oat milk").getByRole("link", {
      name: /^2 replies/,
    }),
  ).toBeVisible();
});

test("a chat thread opens beside the chat, takes a reply, and closes with Escape, Back or its button", async ({
  page,
  isMobile,
}) => {
  const fake = await chatSpace(page);
  const question = fake.say(bo, "Anyone tried the new editor?");
  fake.reply(cy, question, "Yes, it's quick");
  fake.say(ana, "Lunch at one?");
  const chat = communityHref.space(base, lounge.slug);
  const linkOf = (replies: RegExp) =>
    messageOf(page, "Anyone tried the new editor?").getByRole("link", {
      name: replies,
    });

  await page.goto(chat);
  await linkOf(/^1 reply/).click();
  await expect(page).toHaveURL(threadAddress(question.id));
  const thread = threadPanel(page);
  await expect(repliesIn(thread)).toContainText("Yes, it's quick");
  await expect(thread.getByText("Anyone tried the new editor?")).toBeVisible();
  if (isMobile) {
    // A phone gives it the whole screen.
    await expect(page.getByRole("dialog", { name: "Thread" })).toBeVisible();
    const box = await thread.boundingBox();
    expect(box?.width).toBe(page.viewportSize()?.width);
  } else {
    // The chat stays in view, beside it.
    await expect(messageOf(page, "Lunch at one?")).toBeVisible();
    const left = await chatList(page).boundingBox();
    const right = await thread.boundingBox();
    expect(right?.x ?? 0).toBeGreaterThan((left?.x ?? 0) + (left?.width ?? 0));
  }
  // A member has none of a moderator's tools, and a chat message can't move.
  for (const name of ["Pin", "Close", "Move"])
    await expect(thread.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );

  // A plain box: Enter replies in the thread, and the chat counts it.
  const box = thread.getByRole("textbox", { name: "Reply" });
  await box.fill("Trying it now");
  await box.press("Enter");
  await expect(repliesIn(thread)).toContainText("Trying it now");
  await expect(box).toHaveValue("");
  expect(question.replies.at(-1)).toMatchObject({
    authorId: ana.id,
    body: "Trying it now",
  });
  // Another member's reply arrives live.
  fake.reply(bo, question, "Tell me how it goes");
  await expect(repliesIn(thread)).toContainText("Tell me how it goes");

  // Escape closes it, back on the message's thread link.
  await box.press("Escape");
  await expect(thread).toHaveCount(0);
  await expect(page).toHaveURL(chat);
  await expect(linkOf(/^3 replies/)).toBeFocused();

  // Back closes it too, and Forward opens it again.
  await linkOf(/^3 replies/).click();
  await expect(repliesIn(thread)).toContainText("Tell me how it goes");
  await page.goBack();
  await expect(thread).toHaveCount(0);
  await expect(page).toHaveURL(chat);
  await page.goForward();
  await expect(repliesIn(thread)).toContainText("Tell me how it goes");
  // And its button.
  await thread
    .getByRole("button", {
      name: isMobile ? "Back to Lounge" : "Close the thread",
    })
    .click();
  await expect(thread).toHaveCount(0);
  await expect(page).toHaveURL(chat);

  // Its address opens it with the chat after a reload.
  await page.goto(threadAddress(question.id));
  await expect(repliesIn(thread)).toContainText("Tell me how it goes");
  // So does the message's own address, which the bell and emails link to.
  await page.goto(communityHref.post(base, lounge.slug, question.id));
  await expect(page).toHaveURL(threadAddress(question.id));
  await expect(repliesIn(thread)).toContainText("Trying it now");
  expect(await overflowsSideways(page)).toBe(false);
});

test("Escape in the thread's mention picker or in a draft leaves the thread open", async ({
  page,
}) => {
  const fake = await chatSpace(page);
  const question = fake.say(bo, "Anyone tried the new editor?");
  fake.reply(cy, question, "Yes, it's quick");
  await page.goto(threadAddress(question.id));
  const thread = threadPanel(page);
  await expect(repliesIn(thread)).toContainText("Yes, it's quick");
  const box = thread.getByRole("textbox", { name: "Reply" });
  await box.fill("Half a thought");

  // The picker takes Escape for itself.
  await thread.getByRole("button", { name: "Mention" }).click();
  const picker = thread.getByRole("dialog", { name: "Mention someone" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  // So does a draft. On a phone the thread is a modal dialog, whose own
  // Escape would close it later: give that the time to happen.
  await box.press("Escape");
  await page.waitForTimeout(300);
  await expect(thread).toBeVisible();
  await expect(box).toHaveValue("Half a thought");
  await expect(page).toHaveURL(threadAddress(question.id));

  // With the box empty, Escape closes it.
  await box.fill("");
  await box.press("Escape");
  await expect(thread).toHaveCount(0);
  await expect(page).toHaveURL(communityHref.space(base, lounge.slug));
});

test("someone signed out who follows a link to a chat message signs in back to its thread", async ({
  page,
}) => {
  const fake = await chatSpace(page);
  const question = fake.say(bo, "Anyone tried the new editor?");
  const reply = fake.reply(cy, question, "Yes, it's quick");
  fake.who = null;
  // As the bell's email links to a reply.
  await page.goto(
    `${communityHref.post(base, lounge.slug, question.id)}#reply-${reply.id}`,
  );
  const back = `${threadAddress(question.id)}#reply-${reply.id}`;
  await expect(page).toHaveURL(back);
  const gate = page.getByRole("main");
  await expect(gate.getByText("Sign in to read this space.")).toBeVisible();
  await expect(
    gate.getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", `/sign-in?redirect=${encodeURIComponent(back)}`);
  await expect(
    gate.getByRole("link", { name: "Create an account" }),
  ).toHaveAttribute("href", `/sign-up?redirect=${encodeURIComponent(back)}`);
});

test("a new member's first message waits for a moderator, slow mode holds the next, and a moderator pins and hides", async ({
  page,
}) => {
  const fake = await chatSpace(page);
  fake.say(ana, "Hi everyone");
  fake.holdFirst.add(cy.id);
  fake.slowModeSeconds = 60;
  fake.who = cy;

  await page.goto(communityHref.space(base, lounge.slug));
  await expect(
    page.getByText(/^Slow mode: one post or reply every/),
  ).toBeVisible();
  const box = page.getByRole("textbox", { name: "Message Lounge" });
  await box.fill("Hello, I'm new here");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByText("Your message is waiting for a moderator's approval."),
  ).toBeVisible();
  // Only Cy and the moderators see it, and it says so.
  await expect(
    messageOf(page, "Hello, I'm new here").getByText(
      /^Waiting for a moderator's approval/,
    ),
  ).toBeVisible();

  // Too soon for another.
  await box.fill("Anyone around?");
  await box.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Slow mode is on here");
  await expect(box).toHaveValue("Anyone around?");

  // Mo approves it, pins Ana's message and hides another.
  fake.who = mo;
  const spam = fake.say(bo, "Buy cheap watches");
  await page.reload();
  // Moderators aren't held to slow mode.
  await expect(page.getByText(/^Slow mode:/)).toHaveCount(0);
  const held = messageOf(page, "Hello, I'm new here");
  await held.getByRole("button", { name: "Approve" }).click();
  await expect(
    held.getByText(/^Waiting for a moderator's approval/),
  ).toHaveCount(0);
  const hello = messageOf(page, "Hi everyone");
  await hello.hover();
  await hello.getByRole("button", { name: "Pin" }).click();
  await expect(
    page
      .getByRole("region", { name: "Pinned messages" })
      .getByText("Hi everyone"),
  ).toBeVisible();
  const watches = messageOf(page, "Buy cheap watches");
  await watches.hover();
  await watches.getByRole("button", { name: "Hide" }).click();
  await expect(
    watches.getByText("Hidden by a moderator: members don't see it."),
  ).toBeVisible();
  expect(spam.state).toBe("hidden");

  // Members don't see it.
  fake.who = ana;
  await page.reload();
  await expect(messageOf(page, "Hello, I'm new here")).toBeVisible();
  await expect(messageOf(page, "Buy cheap watches")).toHaveCount(0);
});

test("the demo account reads a chat and pages back through it, and is told it can't write", async ({
  page,
}) => {
  const fake = await chatSpace(page);
  const start = Date.now() - 2 * 60 * minute;
  for (let n = 1; n <= communityLimits.chatPage + 5; n++)
    fake.say(
      n % 2 ? ana : bo,
      `Message ${n}, done.`,
      new Date(start + n * minute).toISOString(),
    );
  fake.who = { id: "u_demo", name: "Demo", moderator: false };
  fake.readOnly = true;

  await page.goto(communityHref.space(base, lounge.slug));
  await expect(
    messageOf(page, `Message ${communityLimits.chatPage + 5}, done.`),
  ).toBeVisible();
  await expect(messageOf(page, "Message 5, done.")).toHaveCount(0);
  await page.getByRole("button", { name: "Load older messages" }).click();
  await expect(messageOf(page, "Message 1, done.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Load older messages" }),
  ).toHaveCount(0);

  await expect(
    page.getByText("This account can read the community but not post in it."),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Message Lounge" }),
  ).toHaveCount(0);
  await expect(
    chatList(page).getByRole("button", { name: "Add a reaction" }),
  ).toHaveCount(0);
  // Its posts would be refused, so it never marks the chat read.
  expect(fake.reads).toEqual([]);
  expect(await overflowsSideways(page)).toBe(false);
});
