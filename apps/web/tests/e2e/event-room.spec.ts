import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type CommunityEvent,
  type CommunityOverview,
  communityAddress,
  communityHref,
  communityPageSlug,
  type EventRoom,
  type EventRoomAction,
  type EventRoomKind,
  type EventRoomMessage,
  type RsvpChoice,
  type RsvpState,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// An event's live room (PRD 118, part C), against a stubbed API that keeps
// the room. On a live online event's page a member plays the stream, sees
// who's in the room, chats, hears someone else's message arrive, asks a
// question and upvotes another; the host pins a message, marks a question
// answered and hides one. Before the doors open there's no room. While
// it's on, it leads the feed and the events page, its page doesn't ask
// who's going (someone who isn't joins in for the meeting's link), and on
// a phone the stream stays in view above the chat. Who may
// read and write, mutes, bans, slow mode, presence, the masked demo and
// the summary afterwards are tested against a database in apps/server.
const base = "/community";
const minute = 60_000;
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

type Person = { id: string; name: string; role: "user" | "admin" };
const ana: Person = { id: "u_ana", name: "Ana Reyes", role: "user" };
const bo: Person = { id: "u_bo", name: "Bo Lindqvist", role: "user" };
const grace: Person = { id: "u_grace", name: "Grace Hopper", role: "admin" };
const people = [ana, bo, grace];

const general = {
  id: "space_general",
  slug: "general",
  name: "General",
  emoji: "💬",
};
const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const communityPage = siteTemplate.find(
  (page) => page.slug === communityPageSlug,
);

type Message = {
  id: string;
  kind: EventRoomKind;
  authorId: string;
  body: string;
  createdAt: string;
  pinned: boolean;
  hidden: boolean;
  answered: boolean;
  voters: Set<string>;
};

/** One online event and its room, kept as people use it. */
class FakeRoom {
  who: Person = ana;
  startsAt: number;
  endsAt: number;
  messages: Message[] = [];
  present = new Set<string>();
  beats = 0;
  sent: { kind: EventRoomKind; body: string }[] = [];
  actions: { messageId: string; action: EventRoomAction }[] = [];
  events: { id: number; topic: string; type: string; data: unknown }[] = [];
  /** Whether it has a meeting, whose link shows to who's going. */
  meeting = false;
  rsvp: RsvpState | null = "going";
  rsvps: RsvpChoice[] = [];
  readonly id = "0b7c2f4e-1a2b-4c3d-8e9f-0000000000aa";
  readonly title = "Launch day live Q&A";
  readonly stream = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

  constructor(startsIn = -10 * minute) {
    this.startsAt = Date.now() + startsIn;
    this.endsAt = this.startsAt + 60 * minute;
  }

  get status() {
    const now = Date.now();
    return now < this.startsAt
      ? ("upcoming" as const)
      : now < this.endsAt
        ? ("live" as const)
        : ("ended" as const);
  }
  get open() {
    const now = Date.now();
    return now >= this.startsAt - 15 * minute && now < this.endsAt;
  }
  get moderator() {
    return this.who.role === "admin";
  }

  /** Someone writes: everyone in the room hears that it changed. */
  say(who: Person, body: string, kind: EventRoomKind = "chat") {
    const message: Message = {
      id: `m${this.messages.length + 1}`,
      kind,
      authorId: who.id,
      body,
      createdAt: new Date().toISOString(),
      pinned: false,
      hidden: false,
      answered: false,
      voters: new Set(),
    };
    this.messages.push(message);
    this.changed();
    return message;
  }
  changed() {
    this.events.push({
      id: this.events.length + 1,
      topic: `event:${this.id}`,
      type: "room.changed",
      data: { eventId: this.id },
    });
  }

  author(id: string) {
    const person = people.find((each) => each.id === id) ?? ana;
    return {
      id: person.id,
      name: person.name,
      image: null,
      role: person.role === "admin" ? ("admin" as const) : ("member" as const),
      path: null,
      host: person.id === grace.id,
    };
  }
  message(message: Message): EventRoomMessage {
    const own = message.authorId === this.who.id;
    return {
      id: message.id,
      kind: message.kind,
      author: this.author(message.authorId),
      body: message.body,
      createdAt: message.createdAt,
      pinned: message.pinned,
      hidden: message.hidden,
      answered: message.answered,
      votes: message.voters.size,
      voted: message.voters.has(this.who.id),
      can: {
        vote: message.kind === "question" && this.open && !own,
        delete: own || this.moderator,
        moderate: this.moderator,
      },
    };
  }
  room(): EventRoom {
    const shown = this.messages.filter(
      (each) => this.moderator || !each.hidden,
    );
    const pinned = this.messages.find((each) => each.pinned && !each.hidden);
    const here = [...this.present];
    return {
      eventId: this.id,
      status: this.status,
      opensAt: new Date(this.startsAt - 15 * minute).toISOString(),
      open: this.open,
      pinned: pinned ? this.message(pinned) : null,
      chat: shown
        .filter((each) => each.kind === "chat")
        .map((each) => this.message(each)),
      questions: shown
        .filter((each) => each.kind === "question")
        .sort((a, b) => b.voters.size - a.voters.size)
        .map((each) => this.message(each)),
      present: {
        count: here.length,
        people: here.map((id) => this.author(id)),
      },
      attended: here.length,
      can: { write: this.open, moderate: this.moderator, attend: true },
      note: null,
      slowModeSeconds: null,
    };
  }

  event(): CommunityEvent {
    const startsAt = new Date(this.startsAt).toISOString();
    return {
      id: this.id,
      space: general,
      audience: "space",
      slug: null,
      summary: "",
      doorsOpenAt: null,
      venue: null,
      hosts: [],
      agenda: [],
      faqs: [],
      refundPolicy: "",
      category: "",
      tags: [],
      title: this.title,
      description: "Ask us **anything** about the launch.",
      cover: null,
      startsAt,
      endsAt: new Date(this.endsAt).toISOString(),
      timeZone: "Europe/London",
      status: this.status,
      place: "online",
      address: null,
      online: {
        opensAt: new Date(this.startsAt - 15 * minute).toISOString(),
        meeting: this.meeting,
        join:
          this.meeting && this.rsvp === "going" && this.open
            ? "https://meet.example.test/launch"
            : null,
        stream: this.stream,
      },
      host: { id: grace.id, name: grace.name, image: null },
      capacity: null,
      going: this.rsvp === "going" ? 3 : 2,
      maybe: 0,
      waitlist: 0,
      rsvp: this.rsvp,
      position: null,
      canRsvp: this.status !== "ended",
      replay: null,
      recap: null,
      series: null,
      href: communityHref.event(base, this.id),
    };
  }

  overview(): CommunityOverview {
    return {
      path: base,
      signedIn: true,
      readOnly: false,
      groups: [],
      spaces: [
        {
          ...general,
          description: "Say hello.",
          type: "discussion",
          groupId: null,
          open: true,
          lock: null,
          canPost: true,
          postNote: null,
          moderator: this.moderator,
          unread: 0,
          slowModeSeconds: 0,
          join: null,
        },
      ],
      freshCount: 0,
      queue: null,
      lastVisitAt: null,
      join: null,
    };
  }

  answerStream(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const last = Number(
      request.headers()["last-event-id"] ??
        url.searchParams.get("lastEventId") ??
        0,
    );
    const topics = [
      `user:${this.who.id}`,
      ...(url.searchParams.get("topics") ?? "").split(",").filter(Boolean),
    ];
    const lines = [
      "retry: 250",
      "",
      "event: ready",
      `data: ${JSON.stringify({ topic: `user:${this.who.id}`, data: { topics } })}`,
      "",
    ];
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
    const path = new URL(request.url()).pathname.replace(
      /^\/api\/community/,
      "",
    );
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body });
    const missing = () => json({ error: { message: "Not here" } }, 404);
    if (method === "GET" && path === "") return json(this.overview());
    if (method === "POST" && path === "/visit") return json({ ok: true });
    if (method === "GET" && path === "/notifications/count")
      return json({ unread: 0, active: true });
    if (method === "GET" && path === "/feed")
      return json({ posts: [], pinned: [], next: null });
    if (method === "GET" && path === "/events")
      return json({
        upcoming: [this.event()],
        past: [],
        signedIn: true,
        readOnly: false,
      });
    if (method === "GET" && path === `/events/${this.id}`)
      return json(this.event());
    if (method === "PUT" && path === `/events/${this.id}/rsvp`) {
      const { choice } = request.postDataJSON() as { choice: RsvpChoice };
      this.rsvps.push(choice);
      this.rsvp = choice;
      return json(this.event());
    }
    const at =
      /^\/events\/([^/]+)\/room(?:\/(messages|presence)(?:\/([^/]+)(?:\/(moderate|vote))?)?)?$/.exec(
        path,
      );
    if (!at || at[1] !== this.id) return missing();
    const [, , part, messageId, verb] = at;
    if (method === "GET" && !part) return json(this.room());
    if (method === "POST" && part === "presence") {
      this.beats += 1;
      if (this.open && !this.present.has(this.who.id)) {
        this.present.add(this.who.id);
        this.changed();
      }
      return json(this.room());
    }
    if (method === "POST" && part === "messages" && !messageId) {
      const input = request.postDataJSON() as {
        kind: EventRoomKind;
        body: string;
      };
      this.sent.push(input);
      this.say(this.who, input.body.trim(), input.kind);
      return json(this.room());
    }
    const message = this.messages.find((each) => each.id === messageId);
    if (!message) return missing();
    if (verb === "vote") {
      if (method === "PUT") message.voters.add(this.who.id);
      else message.voters.delete(this.who.id);
      this.changed();
      return json(this.room());
    }
    if (verb === "moderate" && method === "POST") {
      const { action } = request.postDataJSON() as { action: EventRoomAction };
      this.actions.push({ messageId: message.id, action });
      if (action === "pin")
        for (const each of this.messages) each.pinned = each === message;
      if (action === "unpin") message.pinned = false;
      if (action === "answer") message.answered = true;
      if (action === "unanswer") message.answered = false;
      if (action === "hide") {
        message.hidden = true;
        message.pinned = false;
      }
      if (action === "restore") message.hidden = false;
      this.changed();
      return json(this.room());
    }
    return missing();
  }
}

const session = (person: Person) => ({
  session: {
    id: `session_${person.id}`,
    userId: person.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  user: {
    id: person.id,
    name: person.name,
    email: `${person.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: person.role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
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
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: "2026-01-01T00:00:00.000Z",
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

async function liveEvent(page: Page, who: Person, startsIn?: number) {
  const fake = new FakeRoom(startsIn);
  fake.who = who;
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(fake.who) }),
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
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Player</p>" }),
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
const liveRoom = (page: Page) =>
  page.getByRole("region", { name: "The live room" });
const chatOf = (page: Page) =>
  liveRoom(page).getByRole("list", { name: "Chat messages" });
const questionsOf = (page: Page) =>
  liveRoom(page).getByRole("list", { name: "Questions, most upvoted first" });

test("a member joins a live event's room: the stream, the chat and the Q&A", async ({
  page,
}) => {
  const fake = await liveEvent(page, ana);
  fake.say(grace, "Welcome! Questions go in the Q&A tab.").pinned = true;
  const slides = fake.say(bo, "Will the slides be shared?", "question");
  slides.voters.add(grace.id);
  slides.voters.add("u_cy");

  await page.goto(communityHref.event(base, fake.id));
  await expect(
    page.getByRole("heading", { level: 1, name: fake.title }),
  ).toBeVisible();
  const room = liveRoom(page);
  await expect(room.getByText("Live now")).toBeVisible();
  // The room has the stream, so the page doesn't link it again.
  await expect(
    page.getByRole("link", { name: "Watch the stream" }),
  ).toHaveCount(0);
  // Opening the page says she's here.
  await expect.poll(() => fake.beats).toBeGreaterThan(0);
  await expect(room.getByText("1 here")).toBeVisible();
  // The pinned message shows once: above the chat, not in it as well.
  const pinned = room.getByRole("region", { name: "Pinned by the host" });
  await expect(pinned).toContainText("Welcome! Questions go in the Q&A tab.");
  await expect(pinned).toContainText("Host");
  await expect(
    room.getByText("Welcome! Questions go in the Q&A tab."),
  ).toHaveCount(1);
  await expect(
    chatOf(page).getByRole("article").filter({ hasText: "Welcome!" }),
  ).toHaveCount(0);

  // She chats, sending with Enter.
  const box = room.getByRole("textbox", { name: "Message the room" });
  await box.fill("Hello from Leith!");
  await box.press("Enter");
  await expect(
    chatOf(page).getByRole("article").filter({ hasText: "Hello from Leith!" }),
  ).toBeVisible();
  await expect(box).toHaveValue("");
  expect(fake.sent).toEqual([{ kind: "chat", body: "Hello from Leith!" }]);
  // Someone else's message arrives without a reload.
  fake.say(bo, "Morning from Malmö");
  await expect(
    chatOf(page).getByRole("article").filter({ hasText: "Morning from Malmö" }),
  ).toBeVisible();

  // The Q&A: she upvotes Bo's question, then asks her own.
  await room.getByRole("tab", { name: /^Q&A/ }).click();
  const theirs = questionsOf(page)
    .getByRole("article")
    .filter({ hasText: "Will the slides be shared?" });
  await theirs.getByRole("button", { name: "Upvote: 2 votes" }).click();
  await expect(
    theirs.getByRole("button", { name: "Upvote: 3 votes" }),
  ).toHaveAttribute("aria-pressed", "true");
  await room
    .getByRole("textbox", { name: "Ask a question" })
    .fill("Is there a discount for early members?");
  await room.getByRole("button", { name: "Ask", exact: true }).click();
  const mine = questionsOf(page)
    .getByRole("article")
    .filter({ hasText: "Is there a discount for early members?" });
  await expect(mine).toBeVisible();
  // Not her own.
  await expect(mine.getByRole("button", { name: /^Upvote/ })).toBeDisabled();
  await expect(room.getByRole("tab", { name: /^Q&A/ })).toContainText("2");
  expect(fake.sent.at(-1)).toEqual({
    kind: "question",
    body: "Is there a discount for early members?",
  });

  // The stream plays here once asked, from YouTube's privacy domain.
  await room.getByRole("button", { name: "Play the stream" }).click();
  await expect(
    room.locator(`iframe[title="${fake.title}: the stream"]`),
  ).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
  expect(await overflowsSideways(page)).toBe(false);
});

test("the host pins a message, marks a question answered and hides one", async ({
  page,
}) => {
  const fake = await liveEvent(page, grace);
  fake.say(ana, "Can everyone hear the host?");
  fake.say(bo, "Buy followers cheap");
  fake.say(ana, "What's on the roadmap?", "question");

  await page.goto(communityHref.event(base, fake.id));
  const room = liveRoom(page);
  const hear = chatOf(page)
    .getByRole("article")
    .filter({ hasText: "Can everyone hear the host?" });
  await hear.getByRole("button", { name: "Pin", exact: true }).click();
  // It moves above the chat, where the host can unpin it, and back after.
  const pinned = room.getByRole("region", { name: "Pinned by the host" });
  await expect(pinned).toContainText("Can everyone hear the host?");
  await expect(hear).toHaveCount(0);
  // The button pressed went with it: the focus follows, to what undoes it,
  // so the host can carry on from the keyboard.
  await expect(pinned.getByRole("button", { name: "Unpin" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pinned).toHaveCount(0);
  await expect(hear).toBeVisible();
  await expect(hear.getByText("Pinned", { exact: true })).toHaveCount(0);
  await expect(
    hear.getByRole("button", { name: "Pin", exact: true }),
  ).toBeFocused();
  // Pinned again and hidden from the strip: back in the chat, at Restore.
  await page.keyboard.press("Enter");
  await pinned.getByRole("button", { name: "Hide" }).click();
  await expect(pinned).toHaveCount(0);
  await expect(hear.getByRole("button", { name: "Restore" })).toBeFocused();

  const spam = chatOf(page)
    .getByRole("article")
    .filter({ hasText: "Buy followers cheap" });
  await spam.getByRole("button", { name: "Hide" }).click();
  // The host still sees it, marked, and can restore it.
  await expect(spam.getByText("Hidden", { exact: true })).toBeVisible();
  await expect(spam.getByRole("button", { name: "Restore" })).toBeFocused();

  await room.getByRole("tab", { name: /^Q&A/ }).click();
  const roadmap = questionsOf(page)
    .getByRole("article")
    .filter({ hasText: "What's on the roadmap?" });
  await roadmap.getByRole("button", { name: "Mark answered" }).click();
  await expect(roadmap.getByText("Answered", { exact: true })).toBeVisible();
  await expect(
    roadmap.getByRole("button", { name: "Not answered" }),
  ).toBeFocused();
  // Pinned, a question leaves the Q&A and its count: the tab doesn't say 1
  // over an empty list.
  const qa = room.getByRole("tab", { name: /^Q&A/ });
  await expect(qa.locator(".cm-count")).toHaveText("1");
  await roadmap.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(pinned).toContainText("What's on the roadmap?");
  await expect(qa.locator(".cm-count")).toHaveCount(0);
  await expect(
    room.getByText(
      "No other questions yet. Ask one, and upvote the ones you want answered.",
    ),
  ).toBeVisible();
  await expect(pinned.getByRole("button", { name: "Unpin" })).toBeFocused();
  expect(fake.actions.map((each) => each.action)).toEqual([
    "pin",
    "unpin",
    "pin",
    "hide",
    "hide",
    "answer",
    "pin",
  ]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("the room opens 15 minutes before the start, not before", async ({
  page,
}) => {
  const later = await liveEvent(page, ana, 2 * 60 * minute);
  await page.goto(communityHref.event(base, later.id));
  await expect(
    page.getByRole("heading", { level: 1, name: later.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Watch the stream" }),
  ).toBeVisible();
  await expect(liveRoom(page)).toHaveCount(0);
  expect(later.beats).toBe(0);

  const soon = await liveEvent(page, ana, 10 * minute);
  await page.goto(communityHref.event(base, soon.id));
  await expect(liveRoom(page).getByText("Opening soon")).toBeVisible();
  await expect(
    liveRoom(page).getByText("No messages yet. Say hello."),
  ).toBeVisible();
});

test("YouTube's poster waits for consent, and the button says where it plays", async ({
  page,
}) => {
  const fake = await liveEvent(page, ana);
  // The site asks first: nothing comes from YouTube before a yes or a press.
  await page.route("**/api/site/consent", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          json: { mode: "opt-in", regional: false, required: true },
        }),
  );
  const fromYouTube: string[] = [];
  page.on("request", (request) => {
    if (
      /(^|\.)(ytimg|youtube|youtube-nocookie)\.com$/.test(
        new URL(request.url()).hostname,
      )
    )
      fromYouTube.push(request.url());
  });
  await page.goto(communityHref.event(base, fake.id));
  const room = liveRoom(page);
  const play = room.getByRole("button", { name: "Play the stream" });
  await expect(play).toBeVisible();
  await expect(play).toHaveAccessibleDescription("Plays from YouTube");
  await expect(play.locator("img")).toHaveCount(0);
  expect(fromYouTube).toEqual([]);
  // Pressing it is the visitor asking for the player.
  await play.click();
  await expect(
    room.locator(`iframe[title="${fake.title}: the stream"]`),
  ).toBeVisible();
});

test("an event that's on leads the feed and the events page, and its page doesn't ask who's going", async ({
  page,
  isMobile,
}) => {
  const fake = await liveEvent(page, ana);
  await page.goto(base);
  const onNow = page.getByRole("region", { name: "On now" });
  const card = onNow.locator(".cm-event-card", { hasText: fake.title });
  await expect(card.getByText("On now", { exact: true })).toBeVisible();
  await card.getByRole("link", { name: fake.title }).click();
  await expect(page).toHaveURL(new RegExp(`/community/events/${fake.id}$`));
  await expect(liveRoom(page).getByText("Live now")).toBeVisible();
  // Nothing asks whether she's going, or offers her calendar.
  await expect(
    page.getByRole("heading", { name: "Who's going" }),
  ).toBeVisible();
  await expect(page.getByText("3 going")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Are you going?" }),
  ).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Your answer" })).toHaveCount(0);
  await expect(page.getByText("Add to your calendar")).toHaveCount(0);

  // On the events page it comes first, not under what's coming up.
  await page.goto(communityHref.events(base));
  await expect(
    page.getByRole("region", { name: "On now" }).getByRole("link", {
      name: fake.title,
    }),
  ).toBeVisible();
  await expect(page.locator(".cm-agenda")).not.toContainText(fake.title);
  if (isMobile)
    await expect(page.getByText("Nothing else is planned yet.")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // About to start, it says so.
  const soon = await liveEvent(page, ana, 10 * minute);
  await page.goto(base);
  await expect(
    page
      .getByRole("region", { name: "On now" })
      .locator(".cm-event-card", { hasText: soon.title })
      .getByText("Starting soon", { exact: true }),
  ).toBeVisible();
});

test("a member who isn't going joins a live meeting from its page", async ({
  page,
}) => {
  const fake = await liveEvent(page, ana);
  fake.meeting = true;
  fake.rsvp = null;
  await page.goto(communityHref.event(base, fake.id));
  await expect(
    page.getByText("It's on now. Join in and the meeting's link shows here."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Join the meeting" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Join in" }).click();
  await expect(
    page.getByRole("link", { name: "Join the meeting" }),
  ).toHaveAttribute("href", "https://meet.example.test/launch");
  await expect(page.getByRole("button", { name: "Join in" })).toHaveCount(0);
  await expect(page.getByText("3 going")).toBeVisible();
  expect(fake.rsvps).toEqual(["going"]);
});

test("on a phone the stream stays in view while the chat scrolls", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's layout");
  const fake = await liveEvent(page, ana);
  for (let n = 1; n <= 14; n += 1)
    fake.say(n % 2 ? bo : grace, `Message number ${n} in the room`);
  await page.goto(communityHref.event(base, fake.id));
  const room = liveRoom(page);
  const stage = room.locator(".cm-live-stage");
  const box = room.getByRole("textbox", { name: "Message the room" });
  await expect(box).toBeVisible();
  // Down to where she writes, as someone following the chat would be.
  await box.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await expect(box).toBeInViewport();
  await expect(stage).toBeInViewport({ ratio: 1 });
  const video = await stage.boundingBox();
  const composer = await box.boundingBox();
  expect(video && composer && video.y + video.height <= composer.y).toBe(true);
  expect(await overflowsSideways(page)).toBe(false);
});
