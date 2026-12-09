import {
  expect,
  type Locator,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import type {
  SupportMe,
  SupportMessage,
  SupportMyConversation,
  SupportRatingInput,
  SupportSend,
  SupportThread,
} from "@repo/contracts";
import { supportOneOpenMessage } from "@repo/contracts";
import { stubShell } from "./shell";

// The app's Support page (PRD 140, part B1) at /account/support, against
// a stubbed API and stream. A signed-in customer finds it in the sidebar
// while Chat in the app is on, reads their conversations newest first with
// how each stands, opens one (marking the team's reply read), sees "Seen"
// and the team's next reply arrive live, replies (saying they're typing),
// reopens a resolved one by writing to it, searches the help and starts a
// new conversation. One is open at a time (part C): while it is, the page
// points to it instead of starting another or reopening an older one. A
// reply email's "How did we do?" link lands on a resolved one with its
// answer picked (PRD 143), and "Email me this chat" sends one to their
// address (part B1). On a phone the list and a conversation are views
// one after another, and nothing is wider than the screen. Who may read which
// conversation is tested against a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const ana = { id: "user_ana", name: "Ana Ruiz", image: null };

type Fixture = { item: SupportMyConversation; thread: SupportThread };

const message = (
  id: string,
  kind: SupportMessage["kind"],
  body: string,
  minutes: number,
): SupportMessage => ({
  id,
  kind,
  body,
  event: kind === "event" ? "resolved" : null,
  author: kind === "team" ? ana : null,
  attachments: [],
  createdAt: ago(minutes),
});

function fixtures(): Map<string, Fixture> {
  const plan: Fixture = {
    item: {
      id: "c_plan",
      status: "waiting",
      subject: "Can I move my plan to annual?",
      preview: "Yes: switch it in Billing.",
      unread: 1,
      lastMessageAt: ago(5),
    },
    thread: {
      id: "c_plan",
      status: "waiting",
      unread: 1,
      teamReadAt: ago(8),
      createdAt: ago(30),
      rating: null,
      messages: [
        message("p1", "customer", "Can I move my plan to annual?", 30),
        message("p2", "customer", "And keep my seats?", 29),
        message("p3", "team", "Yes: switch it in Billing.", 5),
      ],
    },
  };
  const invoice: Fixture = {
    item: {
      id: "c_invoice",
      status: "resolved",
      subject: "Where's my March invoice?",
      preview: "It's under Billing → Invoices.",
      unread: 0,
      lastMessageAt: ago(3 * 24 * 60),
    },
    thread: {
      id: "c_invoice",
      status: "resolved",
      unread: 0,
      teamReadAt: ago(3 * 24 * 60),
      createdAt: ago(3 * 24 * 60 + 20),
      rating: null,
      messages: [
        message(
          "i1",
          "customer",
          "Where's my March invoice?",
          3 * 24 * 60 + 20,
        ),
        message(
          "i2",
          "team",
          "It's under Billing → Invoices.",
          3 * 24 * 60 + 5,
        ),
        {
          ...message("i3", "event", "Ana Ruiz resolved this", 3 * 24 * 60),
          author: null,
        },
      ],
    },
  };
  return new Map([
    [plan.item.id, plan],
    [invoice.item.id, invoice],
  ]);
}

async function signIn(page: Page, { appChat = true } = {}) {
  await stubShell(page);
  const at = new Date().toISOString();
  const user = {
    id: "user_sam",
    name: "Sam Reed",
    email: "sam@example.com",
    emailVerified: true,
    image: null,
    role: "user",
    onboardedAt: "2026-01-01T00:00:00.000Z",
    createdAt: at,
    updatedAt: at,
  };
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_sam",
          userId: user.id,
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: at,
          updatedAt: at,
        },
        user,
      },
    }),
  );

  const records = fixtures();
  const state = {
    records,
    sent: [] as SupportSend[],
    rated: [] as SupportRatingInput[],
    mailed: [] as string[],
    reads: [] as string[],
    typed: [] as string[],
    /** Changes the stream says, each once. */
    events: [] as { id: number; conversationId: string }[],
    /** A teammate typing, said once. */
    typing: null as {
      conversationId: string;
      name: string;
      said?: boolean;
    } | null,
    /** Topics the stream was asked for beyond their own. */
    topics: [] as string[],
    connected: false,
    /** When the list, and a conversation, were asked for, and `ready` said. */
    listed: [] as number[],
    opened: [] as number[],
    readyAt: 0,
    /** The last change the stream sent. */
    delivered: 0,
  };
  const newest = () =>
    [...records.values()].sort((a, b) =>
      b.item.lastMessageAt.localeCompare(a.item.lastMessageAt),
    );
  const meOf = (thread: SupportThread | null): SupportMe => ({
    widget: {
      siteChat: true,
      appChat,
      greeting: "",
      replyTime: "hours",
      hours: null,
      pages: { mode: "all", paths: [] },
      teamFaces: false,
      suggestions: true,
      team: [],
    },
    contact: { email: user.email, name: user.name, signedIn: true },
    thread,
  });
  const write = (record: Fixture, add: SupportMessage) => {
    record.thread.messages.push(add);
    record.item.lastMessageAt = add.createdAt;
    record.item.preview = add.body;
  };

  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    (route: Route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const body = request.postDataJSON() as Record<string, string> | null;
      // The open one, else the latest, as the server picks.
      if (path === "/api/support/me")
        return route.fulfill({
          json: meOf(
            (
              newest().find((each) => each.item.status !== "resolved") ??
              newest()[0]
            )?.thread ?? null,
          ),
        });
      if (path === "/api/support/conversations") {
        state.listed.push(Date.now());
        return route.fulfill({
          json: { conversations: newest().map((each) => each.item) },
        });
      }
      if (path.startsWith("/api/support/conversations/")) {
        const id = path.split("/").at(-1) ?? "";
        state.opened.push(Date.now());
        const record = records.get(id);
        return record
          ? route.fulfill({ json: record.thread })
          : route.fulfill({
              status: 404,
              json: { error: { message: "No such conversation" } },
            });
      }
      if (path === "/api/support/rating") {
        const input = request.postDataJSON() as SupportRatingInput;
        state.rated.push(input);
        const rating = {
          score: input.score,
          comment: input.comment ?? null,
          createdAt: ago(0),
        };
        const record = records.get(input.conversationId);
        if (record) record.thread.rating = rating;
        return route.fulfill({ json: rating });
      }
      if (path === "/api/support/transcript") {
        const input = request.postDataJSON() as { conversationId: string };
        state.mailed.push(input.conversationId);
        return route.fulfill({ json: { email: user.email } });
      }
      if (path === "/api/support/typing") {
        state.typed.push(body?.conversationId ?? "");
        return route.fulfill({ status: 204 });
      }
      if (path === "/api/support/read") {
        const record = records.get(body?.conversationId ?? "");
        state.reads.push(body?.conversationId ?? "");
        if (record) {
          record.item.unread = 0;
          record.thread.unread = 0;
        }
        return route.fulfill({ status: 204 });
      }
      if (path === "/api/support/messages") {
        const input = request.postDataJSON() as SupportSend;
        // One open at a time: a new one, or reopening another, waits.
        const target = input.conversationId
          ? records.get(input.conversationId)
          : undefined;
        const openOne = newest().find(
          (each) => each.item.status !== "resolved",
        );
        if (
          openOne &&
          openOne !== target &&
          (input.fresh || target?.item.status === "resolved")
        )
          return route.fulfill({
            status: 409,
            json: { error: { message: supportOneOpenMessage } },
          });
        state.sent.push(input);
        const id = input.conversationId ?? `c_new${state.sent.length}`;
        let record = records.get(id);
        if (!record) {
          record = {
            item: {
              id,
              status: "open",
              subject: input.body,
              preview: input.body,
              unread: 0,
              lastMessageAt: ago(0),
            },
            thread: {
              id,
              status: "open",
              unread: 0,
              teamReadAt: null,
              createdAt: ago(0),
              messages: [],
              rating: null,
            },
          };
          records.set(id, record);
        }
        // Writing reopens it.
        record.item.status = "open";
        record.thread.status = "open";
        write(
          record,
          message(`s${state.sent.length}`, "customer", input.body, 0),
        );
        // The server says so on their topic, as for any change.
        state.events.push({ id: state.events.length + 1, conversationId: id });
        return route.fulfill({ json: meOf(record.thread) });
      }
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not stubbed" } },
      });
    },
  );

  // The site's search: for "refund", an answer, a page and a /docs guide;
  // the help keeps the answer and the guide.
  await page.route(
    (url) => url.pathname === "/api/site/search",
    (route) => {
      const q = new URL(route.request().url()).searchParams.get("q") ?? "";
      const results = /refund/i.test(q)
        ? [
            {
              path: "/answers/refunds",
              kind: "answers",
              title: [
                { text: "Can I get a " },
                { text: "refund", match: true },
                { text: "?" },
              ],
              snippet: [{ text: "Yes, within 30 days of paying." }],
            },
            {
              path: "/pricing",
              kind: "pages",
              title: [{ text: "Pricing" }],
              snippet: [{ text: "Refunds within 30 days." }],
            },
            {
              path: "/docs/billing#refunds",
              kind: "docs",
              title: [{ text: "Billing" }],
              snippet: [{ text: "How refunds reach your card." }],
            },
          ]
        : [];
      return route.fulfill({ json: { query: q, results } });
    },
  );

  // The stream: ready with the topics it took, then what changed since the
  // last event the browser heard, all on their own topic (every stream
  // hears it), and a teammate's typing once, as a signal with no id.
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      // Where the browser got to: its reconnects through this route carry
      // no Last-Event-ID, so what this page was sent already counts too.
      const last = Math.max(
        state.delivered,
        Number(
          request.headers()["last-event-id"] ??
            url.searchParams.get("lastEventId") ??
            0,
        ),
      );
      const topics = (url.searchParams.get("topics") ?? "")
        .split(",")
        .filter(Boolean);
      state.topics.push(...topics);
      const topic = `user:${user.id}`;
      // `ready` (which reads everything again) on the first connection
      // only, so what's seen later came by `support.changed`. The stub
      // ends each response; the browser reconnects in 400ms.
      const lines = ["retry: 400", ""];
      if (!state.connected) {
        state.connected = true;
        state.readyAt = Date.now();
        lines.push(
          "event: ready",
          `data: ${JSON.stringify({ topic, data: { topics } })}`,
          "",
        );
      }
      for (const event of state.events) {
        if (event.id <= last) continue;
        state.delivered = event.id;
        lines.push(
          `id: ${event.id}`,
          "event: support.changed",
          `data: ${JSON.stringify({
            topic,
            data: { conversationId: event.conversationId },
          })}`,
          "",
        );
      }
      if (state.typing && !state.typing.said) {
        state.typing.said = true;
        lines.push(
          "event: support.typing",
          `data: ${JSON.stringify({
            topic,
            data: {
              conversationId: state.typing.conversationId,
              who: "team",
              name: state.typing.name,
            },
          })}`,
          "",
        );
      }
      return route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
        body: `${lines.join("\n")}\n`,
      });
    },
  );

  /** A teammate resolves it in the admin. */
  const resolve = (id: string) => {
    const record = records.get(id);
    if (!record) throw new Error(`No conversation ${id}`);
    write(
      record,
      message(`r${Date.now()}`, "event", "Ana Ruiz resolved this", 0),
    );
    record.item.status = "resolved";
    record.thread.status = "resolved";
    state.events.push({ id: state.events.length + 1, conversationId: id });
  };
  /** A teammate answers in the admin. */
  const reply = (id: string, body: string) => {
    const record = records.get(id);
    if (!record) throw new Error(`No conversation ${id}`);
    write(record, message(`t${Date.now()}`, "team", body, 0));
    record.item.status = "waiting";
    record.thread.status = "waiting";
    record.item.unread += 1;
    record.thread.unread += 1;
    state.events.push({ id: state.events.length + 1, conversationId: id });
  };
  // The same object the stubs read: a test sets `typing` on it.
  return Object.assign(state, { reply, resolve });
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
const rows = (page: Page) =>
  page.getByRole("region", { name: "Your conversations" }).getByRole("link");
const rowOf = (page: Page, text: string) =>
  rows(page).filter({ hasText: text });
const messages = (page: Page) =>
  page.getByRole("list", { name: "Messages, oldest first" });
/** What a screen reader is told as it happens. */
const news = (page: Page) => page.locator('p[aria-live="polite"]');

/**
 * Sends what's written, as someone would: Enter on a computer, the Send
 * button on a phone, where Enter starts a new line.
 */
async function send(box: Locator) {
  if (test.info().project.name !== "mobile") return box.press("Enter");
  await box
    .locator("xpath=ancestor::form[1]")
    .getByRole("button", { name: "Send" })
    .click();
}

test("a customer reads a conversation, replies, and reopens a resolved one", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The list beside the conversation; the phone has its own test",
  );
  const state = await signIn(page);
  await page.goto("/account");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Support", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account\/support$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Support" }),
  ).toBeVisible();
  // This page is the chat: no bubble.
  await expect(page.locator("button.support-launcher")).toHaveCount(0);

  // Newest first, each with how it stands; the team's reply is unread.
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText(
    "Can I move my plan to annual?",
  );
  await expect(rows(page).first()).toContainText("Answered");
  await expect(rows(page).first()).toContainText("1 unread reply");
  await expect(rows(page).last()).toContainText("Where's my March invoice?");
  await expect(rows(page).last()).toContainText("Resolved");
  await expect(page.getByText("Pick a conversation")).toBeVisible();

  // Opening it marks the reply read, and shows the team saw theirs.
  await rowOf(page, "annual").click();
  await expect(page).toHaveURL(/\/account\/support\/c_plan$/);
  await expect(rowOf(page, "annual")).toHaveAttribute("aria-current", "page");
  const thread = messages(page);
  await expect(thread.getByRole("listitem")).toContainText([
    "Can I move my plan to annual?",
    "Yes: switch it in Billing.",
  ]);
  await expect(
    thread.getByRole("listitem").filter({ hasText: "And keep my seats?" }),
  ).toContainText("Seen");
  await expect.poll(() => state.reads).toEqual(["c_plan"]);
  await expect(rowOf(page, "annual")).not.toContainText("unread");

  // A teammate starts typing, then their reply arrives live: both shown,
  // and said aloud.
  state.typing = { conversationId: "c_plan", name: "Ana" };
  await expect(thread).toContainText("Ana is typing…");
  await expect(news(page)).toHaveText("Ana is typing…");
  state.reply("c_plan", "Your seats come with it.");
  await expect(thread).toContainText("Your seats come with it.");
  await expect(thread).not.toContainText("Ana is typing…");
  await expect(news(page)).toHaveText(
    "New reply from Ana Ruiz: Your seats come with it.",
  );
  // Their own topic carries it all: no conversation's topic is asked.
  expect(state.topics).toEqual([]);

  // A reply says they're typing, goes with Enter, and moves it to Open.
  const box = page.getByRole("textbox", { name: "Reply" });
  await box.pressSequentially("Great, thanks");
  await expect.poll(() => state.typed).toEqual(["c_plan"]);
  await send(box);
  await expect(box).toHaveValue("");
  await expect(thread).toContainText("Great, thanks");
  expect(state.sent).toEqual([
    {
      body: "Great, thanks",
      surface: "app",
      path: "/account/support/c_plan",
      conversationId: "c_plan",
    },
  ]);
  await expect(rows(page).first()).toContainText("Open");
  await expect(thread).not.toContainText("Seen");

  // A resolved one reads while another is open, and points to that one.
  await rowOf(page, "invoice").click();
  await expect(page).toHaveURL(/\/account\/support\/c_invoice$/);
  await expect(
    page.getByText(
      "This conversation is resolved, and you have another one open.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Reply" })).toHaveCount(0);

  // Once that one's resolved, writing to this one reopens it.
  state.resolve("c_plan");
  await expect(page.getByRole("region", { name: "Messages" })).toContainText(
    "This conversation is resolved. Write again to reopen it.",
  );
  await expect(messages(page)).toContainText("Ana Ruiz resolved this");
  await page
    .getByRole("textbox", { name: "Reply" })
    .fill("It's missing the VAT number.");
  // Resolved, it also asks how we did (PRD 143), with a Send of its own.
  await page
    .getByRole("form", { name: "Reply" })
    .getByRole("button", { name: "Send" })
    .click();
  await expect(messages(page)).toContainText("It's missing the VAT number.");
  await expect(
    page.getByRole("region", { name: "Messages" }),
  ).not.toContainText("This conversation is resolved.");
  await expect(rows(page).first()).toContainText("Where's my March invoice?");
  await expect(rows(page).first()).toContainText("Open");
  expect(state.sent.at(-1)).toEqual({
    body: "It's missing the VAT number.",
    surface: "app",
    path: "/account/support/c_invoice",
    conversationId: "c_invoice",
  });
});

test("a customer searches the help, then asks the team", async ({
  page,
}, testInfo) => {
  const state = await signIn(page);
  // Nothing open, so a new one can start.
  state.resolve("c_plan");
  await page.goto("/account/support");
  const search = page.getByRole("searchbox", { name: "Search the help" });
  await search.fill("refund");
  await expect(page).toHaveURL(/\/account\/support\?q=refund$/);
  const found = page
    .getByRole("region", { name: "Search the help" })
    .getByRole("link");
  await expect(found).toHaveCount(2);
  await expect(found.first()).toContainText("Can I get a refund?");
  await expect(found.first()).toHaveAttribute("href", "/answers/refunds");
  await expect(found.last()).toContainText("Billing");
  await expect(found.last()).toHaveAttribute("href", "/docs/billing#refunds");

  if (testInfo.project.name === "desktop") {
    // The sidebar's Support link starts afresh: the words don't come back.
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Support", exact: true })
      .click();
    await expect(page).toHaveURL(/\/account\/support$/);
    await expect(search).toHaveValue("");
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/account\/support$/);
    await expect(search).toHaveValue("");
  }

  // Nothing found: it offers the team.
  await search.fill("crypto payouts");
  await expect(
    page.getByText("Nothing in the help matches “crypto payouts”."),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await page.getByRole("link", { name: "Ask the team" }).click();
  await expect(page).toHaveURL(/\/account\/support\/new\?q=crypto/);

  // A new conversation: the help it may be answered by, then sent fresh.
  const box = page.getByRole("textbox", { name: "Your message" });
  await expect(box).toBeFocused();
  await box.fill("How do refunds work for annual plans?");
  const suggested = page.getByRole("region", { name: "These may answer it" });
  await expect(suggested.getByRole("link")).toHaveCount(2);
  await expect(suggested.getByRole("link").first()).toContainText(
    "Can I get a refund?",
  );
  expect(state.typed).toEqual([]);
  await send(box);
  await expect(page).toHaveURL(/\/account\/support\/c_new1\?q=crypto/);
  expect(state.sent).toEqual([
    {
      body: "How do refunds work for annual plans?",
      surface: "app",
      path: "/account/support/new",
      fresh: true,
    },
  ]);
  await expect(messages(page)).toContainText(
    "How do refunds work for annual plans?",
  );
  expect(await overflowsSideways(page)).toBe(false);
  // On a phone the list is the view before this one.
  if (testInfo.project.name !== "desktop") return;
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first()).toContainText(
    "How do refunds work for annual plans?",
  );
  await expect(rows(page).first()).toHaveAttribute("aria-current", "page");
});

test("a reply to a resolved conversation shows in the list live", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The list beside it");
  const state = await signIn(page);
  await page.goto("/account/support/c_plan");
  await expect(messages(page)).toContainText("Yes: switch it in Billing.");
  await expect(rowOf(page, "invoice")).toContainText("Resolved");
  state.reply("c_invoice", "We've added the VAT number for you.");
  await expect(rows(page).first()).toContainText("Where's my March invoice?");
  await expect(rows(page).first()).toContainText("Answered");
  await expect(rows(page).first()).toContainText("1 unread reply");
  // Not the open one: nothing said about it there.
  await expect(news(page)).toHaveText("");
});

test("a conversation opened earlier shows the reply that came while another was open", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The list beside it");
  const state = await signIn(page);
  await page.goto("/account/support/c_invoice");
  await expect(messages(page)).toContainText("Ana Ruiz resolved this");
  await rowOf(page, "annual").click();
  await expect(messages(page)).toContainText("Yes: switch it in Billing.");
  state.reply("c_invoice", "We've added the VAT number for you.");
  await expect(rowOf(page, "invoice")).toContainText("1 unread reply");
  // Back to the first within moments: the reply is there, and read.
  await rowOf(page, "invoice").click();
  await expect(messages(page)).toContainText(
    "We've added the VAT number for you.",
  );
  await expect.poll(() => state.reads).toEqual(["c_plan", "c_invoice"]);
  await expect(rowOf(page, "invoice")).not.toContainText("unread");
});

test("reads what it shows once more when the stream opens, and only once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The list beside it");
  const state = await signIn(page);
  await page.goto("/account/support/c_plan");
  await expect(messages(page)).toContainText("Yes: switch it in Billing.");
  await expect.poll(() => state.connected).toBe(true);
  // The stream's `ready` reads the list and the open conversation again,
  // so nothing sent between the first reads and the stream is missed.
  // (How often it asked as it came is React's: the dev server's strict
  // mode asks twice.)
  const since = (times: number[], at: number) =>
    times.filter((time) => time > at).length;
  await expect.poll(() => since(state.listed, state.readyAt)).toBe(1);
  await expect.poll(() => since(state.opened, state.readyAt)).toBe(1);
  // And nothing more while nothing changes.
  await page.waitForTimeout(800);
  expect(since(state.listed, state.readyAt)).toBe(1);
  expect(since(state.opened, state.readyAt)).toBe(1);
});

test("a conversation that isn't theirs says so", async ({ page }) => {
  await signIn(page);
  await page.goto("/account/support/c_someone_else");
  await expect(page.getByText("No such conversation")).toBeVisible();
  await page.getByRole("link", { name: "All conversations" }).last().click();
  await expect(page).toHaveURL(/\/account\/support$/);
});

test("a reply email's rating link asks how we did, with its answer picked", async ({
  page,
}) => {
  const state = await signIn(page);
  await page.goto("/account/support/c_invoice?support=open&rate=okay");
  const ask = page.getByRole("form", { name: "How did we do?" });
  await expect(ask.getByRole("button", { name: "Okay" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Off the address; nothing recorded until it's sent.
  await expect(page).not.toHaveURL(/rate=/);
  expect(state.rated).toEqual([]);
  await ask.getByRole("button", { name: "Good" }).click();
  await ask.getByLabel(/Anything to add/).fill("Found it, thanks");
  await ask.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Thanks for telling us.")).toBeVisible();
  expect(state.rated).toEqual([
    { conversationId: "c_invoice", score: "good", comment: "Found it, thanks" },
  ]);
  // Rated: not asked again.
  await page.reload();
  await expect(messages(page)).toBeVisible();
  await expect(page.getByText("How did we do?")).toHaveCount(0);
});

test("a customer emails themselves a conversation", async ({ page }) => {
  const state = await signIn(page);
  await page.goto("/account/support/c_invoice");
  await expect(messages(page)).toBeVisible();
  await page.getByRole("button", { name: "Email me this chat" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "emailed" }),
  ).toHaveText(/We've emailed this chat to .+@.+\./);
  expect(state.mailed).toEqual(["c_invoice"]);
});

test("Support isn't in the app while Chat in the app is off", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The sidebar, open");
  await signIn(page, { appChat: false });
  await page.goto("/account");
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Support", exact: true }),
  ).toHaveCount(0);

  // A bookmark, or a reply email's link, finds it off.
  await page.goto("/account/support/c_plan");
  await expect(page.getByText("Chat with the team is off")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Reply" })).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
});

test("one conversation is open at a time", async ({ page }) => {
  const state = await signIn(page);
  await page.goto("/account/support");
  // The open one, not a new one.
  await expect(
    page.getByRole("link", { name: "New conversation" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Your open chat", exact: true }),
  ).toHaveAttribute("href", "/account/support/c_plan");

  // A bookmark to a new one says where to write instead.
  await page.goto("/account/support/new");
  await expect(page.getByText("You have a chat open")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your message" })).toHaveCount(
    0,
  );
  await page
    .getByRole("main")
    .getByRole("link", { name: "Go to your open chat" })
    .click();
  await expect(page).toHaveURL(/\/account\/support\/c_plan$/);
  await expect(page.getByRole("textbox", { name: "Reply" })).toBeVisible();
  // The open one has no link to itself.
  await expect(
    page.getByRole("link", { name: "Your open chat", exact: true }),
  ).toHaveCount(0);

  // Resolved by the team, live: a new one can start.
  state.resolve("c_plan");
  await expect(
    page.getByRole("link", { name: "New conversation" }),
  ).toBeVisible();
  expect(state.sent).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the list and a conversation are views one after another", async ({
    page,
  }) => {
    const state = await signIn(page);
    state.resolve("c_plan");
    await page.goto("/account/support");
    await expect(rows(page)).toHaveCount(2);
    await expect(
      page.getByRole("searchbox", { name: "Search the help" }),
    ).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);

    await rowOf(page, "annual").click();
    await expect(messages(page)).toContainText("Yes: switch it in Billing.");
    await expect(rows(page).first()).toBeHidden();
    await expect(
      page.getByRole("searchbox", { name: "Search the help" }),
    ).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Reply" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Email me this chat" }),
    ).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);

    await page.getByRole("link", { name: "All conversations" }).click();
    await expect(page).toHaveURL(/\/account\/support$/);
    await expect(rows(page).first()).toBeVisible();

    await page.getByRole("link", { name: "New conversation" }).first().click();
    await expect(
      page.getByRole("textbox", { name: "Your message" }),
    ).toBeVisible();
    await expect(rows(page).first()).toBeHidden();
    expect(await overflowsSideways(page)).toBe(false);
  });
});
