import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type CommunityMuteInput,
  type CommunityOverview,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  type CommunityReportReason,
  communityAddress,
  communityHref,
  communityPageSlug,
  type DirectMessage,
  type DirectMessageReportItem,
  type DirectPerson,
  type RealtimeEventType,
  type SitePage,
  siteTemplate,
  templateContent,
  type WhoCanMessage,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Direct messages (PRD 118, part A), against a stubbed API that keeps what
// members write and streams their events. A member messages another from
// the directory, and the reply arrives live; the inbox, the bell and its
// Messages row count what's unread. A member reports a message, blocks the
// sender and changes who can message them; a moderator of every space sees
// the report with the messages around it, mutes the sender everywhere and
// removes it. Who may read what, the counts, push and the batched email
// are tested against a database in apps/server.
const now = "2026-12-04T09:00:00.000Z";
const base = "/community";

type Person = { id: string; name: string; moderator: boolean };
const ana: Person = { id: "u_ana", name: "Ana Reyes", moderator: false };
const bo: Person = { id: "u_bo", name: "Bo Lind", moderator: false };
const mo: Person = { id: "u_mo", name: "Mo Okafor", moderator: true };
const people = [ana, bo, mo];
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

type Conversation = {
  id: string;
  members: [Person, Person];
  messages: DirectMessage[];
  readAt: Record<string, string>;
};
type Report = {
  id: string;
  conversationId: string;
  messageId: string;
  reporterId: string;
  reason: CommunityReportReason;
  note: string;
};
type Streamed = {
  id: number;
  userId: string;
  type: RealtimeEventType;
  data: unknown;
};

const person = (who: Person): DirectPerson => ({
  id: who.id,
  name: who.name,
  image: null,
  path: null,
});

/** One community's messages, kept as members change them, answering as `who`. */
class FakeMessages {
  who: Person = ana;
  conversations: Conversation[] = [];
  reports: Report[] = [];
  resolutions: { id: string; action: string }[] = [];
  blocks: { by: string; userId: string }[] = [];
  whoCanMessage: WhoCanMessage = "everyone";
  settingsSaves: WhoCanMessage[] = [];
  reads: string[] = [];
  muteInputs: CommunityMuteInput[] = [];
  events: Streamed[] = [];
  preferences: CommunityPreferences = {
    path: base,
    readOnly: false,
    email: {
      digest: "weekly",
      mentionEmails: true,
      replyEmails: true,
      eventEmails: true,
      messageEmails: true,
    },
    spaces: [{ ...general, app: "mentions", email: "mentions" }],
    sending: true,
    suppressed: false,
  };
  preferenceSaves: CommunityPreferencesInput[] = [];
  /** A new community: nobody has saved a profile the directory shows. */
  noProfiles = false;
  /** What the new-message picker searched for. */
  searches: string[] = [];

  other(conversation: Conversation, me = this.who) {
    return conversation.members[0].id === me.id
      ? conversation.members[1]
      : conversation.members[0];
  }
  mineOf(me = this.who) {
    return this.conversations.filter((each) =>
      each.members.some((member) => member.id === me.id),
    );
  }
  blocked(by: Person, userId: string) {
    return this.blocks.some(
      (each) => each.by === by.id && each.userId === userId,
    );
  }
  unread(conversation: Conversation, me = this.who) {
    const since = conversation.readAt[me.id] ?? "";
    return conversation.messages.filter(
      (message) =>
        message.senderId !== me.id &&
        !message.removed &&
        message.createdAt > since &&
        !this.blocked(me, message.senderId),
    ).length;
  }
  stream(userId: string, type: RealtimeEventType, data: unknown) {
    this.events.push({ id: this.events.length + 1, userId, type, data });
  }

  /** Someone sends a message, as the server does: stored, then streamed to both. */
  say(from: Person, conversation: Conversation, body: string) {
    const message: DirectMessage = {
      id: crypto.randomUUID(),
      conversationId: conversation.id,
      senderId: from.id,
      body,
      removed: false,
      createdAt: new Date(
        Date.parse(now) + (this.events.length + 1) * 60_000,
      ).toISOString(),
    };
    conversation.messages.push(message);
    for (const member of conversation.members)
      if (member.id === from.id || !this.blocked(member, from.id))
        this.stream(member.id, "message.created", {
          conversationId: conversation.id,
          message,
        });
    return message;
  }

  start(a: Person, b: Person) {
    const found = this.conversations.find(
      (each) =>
        each.members.some((m) => m.id === a.id) &&
        each.members.some((m) => m.id === b.id),
    );
    if (found) return found;
    const made: Conversation = {
      id: crypto.randomUUID(),
      members: [a, b],
      messages: [],
      readAt: {},
    };
    this.conversations.push(made);
    return made;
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
          moderator: this.who.moderator,
          unread: 0,
          slowModeSeconds: 0,
          join: null,
        },
      ],
      freshCount: 0,
      queue: this.who.moderator ? this.reportItems().length : null,
      lastVisitAt: null,
      join: null,
    };
  }

  reportItems(): DirectMessageReportItem[] {
    return this.reports.map((report) => {
      const conversation = this.conversations.find(
        (each) => each.id === report.conversationId,
      ) as Conversation;
      const at = conversation.messages.findIndex(
        (each) => each.id === report.messageId,
      );
      const reported = conversation.messages[at] as DirectMessage;
      const nameOf = (id: string) =>
        people.find((each) => each.id === id)?.name ?? "Former member";
      return {
        id: report.id,
        messageId: report.messageId,
        reason: report.reason,
        note: report.note || null,
        sender: person(
          people.find((p) => p.id === reported.senderId) as Person,
        ),
        reporter: person(
          people.find((p) => p.id === report.reporterId) as Person,
        ),
        excerpt: conversation.messages
          .slice(Math.max(0, at - 5), at + 3)
          .map((each) => ({
            id: each.id,
            name: nameOf(each.senderId),
            body: each.body,
            createdAt: each.createdAt,
            reported: each.id === report.messageId,
          })),
        createdAt: now,
      };
    });
  }

  /** The real-time stream: what this person missed since the last event it heard. */
  answerStream(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const last = Number(
      request.headers()["last-event-id"] ??
        url.searchParams.get("lastEventId") ??
        0,
    );
    const lines = ["retry: 250", ""];
    const ready = {
      topic: `user:${this.who.id}`,
      data: { topics: [`user:${this.who.id}`] },
    };
    lines.push("event: ready", `data: ${JSON.stringify(ready)}`, "");
    for (const event of this.events)
      if (event.userId === this.who.id && event.id > last)
        lines.push(
          `id: ${event.id}`,
          `event: ${event.type}`,
          `data: ${JSON.stringify({ topic: `user:${event.userId}`, data: event.data })}`,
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

    if (method === "GET" && path === "") return json(this.overview());
    if (method === "POST" && path === "/visit") return ok();
    if (method === "GET" && path === "/push")
      return json({ enabled: false, publicKey: null });
    if (method === "GET" && path === "/feed")
      return json({ posts: [], pinned: [], next: null });
    if (method === "GET" && path === "/notifications/count")
      return json({
        unread: 0,
        active: true,
        path: base,
        messages: this.mineOf().reduce(
          (sum, each) => sum + this.unread(each),
          0,
        ),
      });
    if (method === "GET" && path === "/notifications")
      return json({
        notifications: [],
        unread: 0,
        settings: communityHref.settings(base),
      });
    if (method === "GET" && path === "/directory")
      return json({
        members: people
          .filter((each) => !this.noProfiles && each.id !== this.who.id)
          .map((each) => ({
            ...person(each),
            level: 2,
            location: "",
            bio: "",
            joinedAt: "2026-06-01T00:00:00.000Z",
            role: each.moderator ? "moderator" : "member",
            posts: [],
            fields: [],
          })),
        fields: [],
        total: this.noProfiles ? 0 : 2,
        page: 1,
        pages: 1,
      });
    if (path === "/preferences") {
      if (method === "PUT") {
        const input = body() as CommunityPreferencesInput;
        this.preferenceSaves.push(input);
        this.preferences = {
          ...this.preferences,
          email: { ...this.preferences.email, ...input.email },
        };
      }
      return json(this.preferences);
    }
    if (method === "GET" && path === "/moderation")
      return this.who.moderator
        ? json({
            items: [],
            joins: [],
            mutes: [],
            spaces: [general],
            everywhere: true,
            admin: false,
          })
        : refuse(403, "Only this space's moderators can do that");
    if (method === "POST" && path === "/mutes") {
      const input = body() as CommunityMuteInput;
      this.muteInputs.push(input);
      return json({ id: crypto.randomUUID(), userId: input.userId });
    }

    /* Messages */
    if (method === "GET" && path === "/messages/people") {
      // The picker: by the start of any word of a name, never the member
      // themselves or someone they blocked.
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      this.searches.push(q);
      if (q.length < 2) return refuse(400, "Type at least 2 letters");
      return json({
        people: people
          .filter(
            (each) =>
              each.id !== this.who.id &&
              !this.blocked(this.who, each.id) &&
              each.name
                .toLowerCase()
                .split(" ")
                .some((word) => word.startsWith(q)),
          )
          .map(person),
        cannotSend: null,
      });
    }
    if (path === "/messages/settings") {
      if (method === "PUT") {
        this.whoCanMessage = body().whoCanMessage as WhoCanMessage;
        this.settingsSaves.push(this.whoCanMessage);
        return ok();
      }
      return json({
        whoCanMessage: this.whoCanMessage,
        blocked: this.blocks
          .filter((each) => each.by === this.who.id)
          .map((each) =>
            person(people.find((p) => p.id === each.userId) as Person),
          ),
        readOnly: false,
      });
    }
    if (method === "POST" && path === "/messages/blocks") {
      this.blocks.push({ by: this.who.id, userId: body().userId as string });
      return ok();
    }
    const unblocked = /^\/messages\/blocks\/([^/]+)$/.exec(path);
    if (method === "DELETE" && unblocked) {
      this.blocks = this.blocks.filter(
        (each) => !(each.by === this.who.id && each.userId === unblocked[1]),
      );
      return ok();
    }
    if (path === "/messages/reports") {
      if (!this.who.moderator)
        return refuse(
          403,
          "Only admins and moderators of every space can do that",
        );
      return json(this.reportItems());
    }
    const resolved = /^\/messages\/reports\/([^/]+)$/.exec(path);
    if (method === "POST" && resolved) {
      const report = this.reports.find((each) => each.id === resolved[1]);
      if (!report) return refuse(404, "This report isn't here");
      const action = body().action as string;
      this.resolutions.push({ id: report.id, action });
      if (action === "remove") {
        const conversation = this.conversations.find(
          (each) => each.id === report.conversationId,
        ) as Conversation;
        const message = conversation.messages.find(
          (each) => each.id === report.messageId,
        ) as DirectMessage;
        message.removed = true;
        message.body = "";
      }
      this.reports = this.reports.filter((each) => each.id !== report.id);
      return ok();
    }
    if (method === "GET" && path === "/messages")
      return json({
        conversations: this.mineOf()
          .filter((each) => each.messages.length > 0)
          .map((each) => {
            const last = each.messages
              .filter(
                (m) =>
                  m.senderId === this.who.id ||
                  !this.blocked(this.who, m.senderId),
              )
              .at(-1);
            return {
              id: each.id,
              other: person(this.other(each)),
              last: last ?? null,
              unread: this.unread(each),
              lastMessageAt: last?.createdAt ?? null,
            };
          })
          .reverse(),
        unread: this.mineOf().reduce((sum, each) => sum + this.unread(each), 0),
        readOnly: false,
      });
    if (method === "POST" && path === "/messages") {
      const other = people.find((each) => each.id === body().userId);
      if (!other) return refuse(404, "That member isn't here");
      return json({ id: this.start(this.who, other).id });
    }
    const one = /^\/messages\/([^/]+)(\/read)?$/.exec(path);
    const message = /^\/messages\/([^/]+)\/messages\/([^/]+)(\/report)?$/.exec(
      path,
    );
    const id = one?.[1] ?? message?.[1];
    const conversation = this.mineOf().find((each) => each.id === id);
    if (!conversation) return refuse(404, "This conversation isn't here");
    const other = this.other(conversation);
    if (one && method === "GET" && !one[2]) {
      const blocked = this.blocked(this.who, other.id);
      return json({
        id: conversation.id,
        other: person(other),
        messages: conversation.messages.filter(
          (m) =>
            m.senderId === this.who.id || !this.blocked(this.who, m.senderId),
        ),
        more: false,
        canSend:
          this.whoCanMessage !== "nobody" || conversation.messages.length > 0,
        cannotSend: null,
        blocked,
        readOnly: false,
      });
    }
    if (one && method === "POST" && one[2]) {
      this.reads.push(conversation.id);
      conversation.readAt[this.who.id] =
        conversation.messages.at(-1)?.createdAt ?? now;
      this.stream(this.who.id, "conversation.read", {
        conversationId: conversation.id,
      });
      return ok();
    }
    if (one && method === "POST")
      return json(this.say(this.who, conversation, body().body as string));
    if (message && method === "POST" && message[3]) {
      const already = this.reports.some(
        (each) =>
          each.messageId === message[2] && each.reporterId === this.who.id,
      );
      if (!already)
        this.reports.push({
          id: crypto.randomUUID(),
          conversationId: conversation.id,
          messageId: message[2] as string,
          reporterId: this.who.id,
          reason: body().reason as CommunityReportReason,
          note: (body().note as string) ?? "",
        });
      return json({ already });
    }
    return refuse(404, "Not found");
  }
}

const session = (who: Person) => ({
  session: {
    id: `session_${who.id}`,
    userId: who.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  },
  user: {
    id: who.id,
    name: who.name,
    email: `${who.id}@example.com`,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: "user",
    createdAt: now,
    updatedAt: now,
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
      publishedAt: now,
    },
    header: {
      slug: headerPage.slug,
      title: headerPage.title,
      description: "",
      content: templateContent(headerPage),
      publishedAt: now,
    },
    footer: null,
    path,
    community: { path: base, at },
  };
}

async function messages(page: Page) {
  const fake = new FakeMessages();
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
  return fake;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    // WebKit reports a stream reconnect cut short by a navigation (the fake
    // ends each one and asks for the next in 250ms) as an access-control
    // failure; it isn't one.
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
const bell = (page: Page) =>
  page.getByRole("button", { name: /^Notifications, / });

test("a member messages another from the directory, and replies arrive live", async ({
  page,
}) => {
  const fake = await messages(page);

  await page.goto(`${base}/messages`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Messages" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "No messages yet. To start a conversation, choose New message",
    ),
  ).toBeVisible();

  // From Bo's card in the directory.
  await page.getByRole("link", { name: "Find members" }).click();
  await page.getByRole("button", { name: "Message Bo Lind" }).click();
  await expect(page).toHaveURL(/\/community\/messages\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Bo Lind" }),
  ).toBeVisible();
  await expect(page.getByText("No messages yet. Say hello.")).toBeVisible();

  const box = page.getByRole("textbox", { name: "Message Bo Lind" });
  await box.fill("Hi Bo, are you coming on Friday?");
  await box.press("Enter");
  const thread = page.getByRole("list", { name: "Messages, oldest first" });
  await expect(
    thread.getByText("Hi Bo, are you coming on Friday?"),
  ).toBeVisible();
  await expect(box).toHaveValue("");
  // Shift+Enter is a new line, not a send.
  await box.fill("First line");
  await box.press("Shift+Enter");
  await box.pressSequentially("second line");
  await expect(box).toHaveValue("First line\nsecond line");
  await box.fill("");

  // Bo answers: it arrives without a reload, and Ana has read it.
  const conversation = fake.conversations[0] as Conversation;
  fake.say(bo, conversation, "Yes! See you there");
  await expect(thread.getByText("Yes! See you there")).toBeVisible();
  await expect.poll(() => fake.reads.length).toBeGreaterThan(0);
  expect(await overflowsSideways(page)).toBe(false);

  // The inbox shows the latest; a new message counts in it and in the bell.
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Messages" })
    .click();
  const row = page.getByRole("link", { name: /Bo Lind/ }).first();
  await expect(row).toContainText("Yes! See you there");
  fake.say(bo, conversation, "Bring snacks");
  await expect(row).toContainText("Bring snacks");
  await expect(row).toContainText("1 unread");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
  await expect(
    page.getByRole("link", { name: "Messages 1 unread" }),
  ).toBeVisible();

  // The bell's list leads to the inbox.
  await bell(page).click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await panel.getByRole("link", { name: /^Messages/ }).click();
  await expect(page).toHaveURL(`${base}/messages`);

  // Opening it reads it, and the counts go.
  await row.click();
  await expect(page.getByText("Bring snacks")).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
});

test("a member starts a conversation from the inbox's New message, in a community with no profiles", async ({
  page,
}) => {
  const fake = await messages(page);
  fake.noProfiles = true;

  // Nobody has a profile yet, so the directory points to the picker.
  await page.goto(`${base}/members`);
  await expect(page.getByText("No member profiles yet.")).toBeVisible();
  await page.getByRole("link", { name: "Message a member by name" }).click();
  await expect(page).toHaveURL(`${base}/messages?new=1`);
  const picker = page.getByRole("region", { name: "New message" });
  const to = picker.getByRole("searchbox", { name: "To" });
  await expect(to).toBeFocused();
  await expect(
    page.getByText(
      "No messages yet. To start a conversation, choose New message",
    ),
  ).toBeVisible();

  // Cancel closes it, and focus goes back to New message.
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(`${base}/messages`);
  const open = page.getByRole("button", { name: "New message", exact: true });
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  // Escape does too. Opening and closing it don't add to history, so Back
  // leaves the inbox rather than opening the picker again.
  await open.click();
  await expect(page).toHaveURL(`${base}/messages?new=1`);
  await expect(to).toBeFocused();
  await to.press("Escape");
  await expect(picker).toBeHidden();
  await expect(open).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(`${base}/members`);
  await page.goForward();
  await expect(page).toHaveURL(`${base}/messages`);
  await expect(picker).toBeHidden();
  await open.click();
  await expect(page).toHaveURL(`${base}/messages?new=1`);
  await expect(open).toHaveAttribute("aria-expanded", "true");

  // One letter isn't a search; a name nobody has says so.
  const status = picker.getByRole("status");
  await to.fill("B");
  await expect(status).toHaveText("Type at least 2 letters of their name.");
  await to.fill("Zed");
  await expect(status).toContainText("Nobody you can message has that name.");
  await to.fill("bo");
  await expect(status).toHaveText("1 member");
  const choices = picker.getByRole("list", {
    name: "Members you can message",
  });
  await expect(choices.getByRole("button")).toHaveCount(1);
  expect(await overflowsSideways(page)).toBe(false);
  expect(fake.searches).not.toContain("b");

  // Picking Bo opens the conversation, ready to write.
  await choices.getByRole("button", { name: "Message Bo Lind" }).click();
  await expect(page).toHaveURL(/\/community\/messages\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Bo Lind" }),
  ).toBeVisible();
  const box = page.getByRole("textbox", { name: "Message Bo Lind" });
  await box.fill("Hi Bo, welcome to the community");
  await box.press("Enter");
  await expect(
    page
      .getByRole("list", { name: "Messages, oldest first" })
      .getByText("Hi Bo, welcome to the community"),
  ).toBeVisible();
  expect(fake.conversations).toHaveLength(1);

  // Picking him again opens the same conversation.
  const first = page.url();
  await page.goto(`${base}/messages?new=1`);
  await page.getByRole("searchbox", { name: "To" }).fill("Lind");
  await page.getByRole("button", { name: "Message Bo Lind" }).click();
  await expect(page).toHaveURL(first);
  expect(fake.conversations).toHaveLength(1);
});

test("a member reports and blocks, sets who can message them, and a moderator acts on the report", async ({
  page,
}) => {
  const fake = await messages(page);
  const conversation = fake.start(ana, bo);
  fake.say(ana, conversation, "Hello Bo");
  fake.say(bo, conversation, "Hi Ana");
  const rude = fake.say(bo, conversation, "Something rude");
  fake.say(ana, conversation, "Please don't");

  await page.goto(communityHref.conversation(base, conversation.id));
  const thread = page.getByRole("list", { name: "Messages, oldest first" });
  const bubble = thread
    .getByRole("listitem")
    .filter({ hasText: "Something rude" });
  // Ana's own messages can be removed, not reported; Bo's the other way round.
  await expect(
    thread
      .getByRole("listitem")
      .filter({ hasText: "Hello Bo" })
      .getByRole("button", { name: "Report" }),
  ).toHaveCount(0);
  await bubble.getByRole("button", { name: "Report" }).click();
  const report = page.getByRole("dialog", { name: "Report to the moderators" });
  await report.getByLabel("Harassment or hate").check();
  await report.getByLabel("A note for the moderators").fill("Not OK");
  await report.getByRole("button", { name: "Report" }).click();
  await expect(report.getByText("Thanks for telling us")).toBeVisible();
  expect(fake.reports).toMatchObject([
    { messageId: rude.id, reason: "harassment", note: "Not OK" },
  ]);
  await page.keyboard.press("Escape");

  // Blocking asks first, then says so; Bo isn't told.
  await page.getByRole("button", { name: "Block" }).click();
  await page
    .getByRole("group", { name: /^Block Bo Lind\?/ })
    .getByRole("button", { name: "Block" })
    .click();
  await expect(page.getByText("You blocked Bo Lind.")).toBeVisible();
  expect(fake.blocks).toEqual([{ by: ana.id, userId: bo.id }]);

  // Settings: who can message her, whom she blocked, the email.
  await page.goto(communityHref.settings(base));
  await expect(
    page.getByRole("link", { name: "Messages" }).first(),
  ).toBeVisible();
  const section = page.getByRole("region", { name: "Messages" });
  await section.getByLabel("Nobody").click();
  await expect(section.getByLabel("Nobody")).toBeChecked();
  await expect.poll(() => fake.settingsSaves).toEqual(["nobody"]);
  await section.getByRole("button", { name: "Unblock" }).click();
  await expect(section.getByText(/^Nobody\. Block someone/)).toBeVisible();
  expect(fake.blocks).toEqual([]);
  const messageEmails = page.getByLabel(
    /^Messages you haven't read after a while/,
  );
  await messageEmails.click();
  await expect(messageEmails).not.toBeChecked();
  await expect
    .poll(() => fake.preferenceSaves)
    .toContainEqual({ email: { messageEmails: false } });
  expect(await overflowsSideways(page)).toBe(false);

  // Mo moderates every space: the report, with the messages around it.
  fake.who = mo;
  await page.goto(communityHref.moderation(base));
  const reported = page.getByRole("region", { name: "Reported messages" });
  await expect(reported).toBeVisible();
  const excerpt = reported.getByRole("list", {
    name: "The reported message and those around it",
  });
  await expect(excerpt.getByRole("listitem")).toHaveText([
    /Hello Bo/,
    /Hi Ana/,
    /Something rude.*|.*\(reported\).*Something rude/,
    /Please don't/,
  ]);
  await expect(reported.getByText("“Not OK”")).toBeVisible();

  // Muted everywhere: the only place offered.
  await reported.getByRole("button", { name: "Mute" }).click();
  const mute = page.getByRole("dialog", { name: "Mute Bo Lind" });
  await expect(mute.getByLabel("Where").locator("option")).toHaveText([
    "Every space",
  ]);
  await mute.getByRole("button", { name: "Mute" }).click();
  await expect
    .poll(() => fake.muteInputs)
    .toMatchObject([{ userId: bo.id, spaceId: null, days: 7 }]);

  await reported.getByRole("button", { name: "Remove" }).click();
  await reported
    .getByRole("group", { name: /^Remove the message\?/ })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(reported).toHaveCount(0);
  expect(fake.resolutions).toMatchObject([{ action: "remove" }]);
  expect(rude.removed).toBe(true);
});
