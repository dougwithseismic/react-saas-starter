import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type SupportMe,
  type SupportMessage,
  type SupportPages,
  type SupportThread,
  starterPageContent,
  supportOneOpenMessage,
} from "@repo/contracts";
import { apart } from "./boxes";

// The support bubble on a site page (PRD 140, part A): a visitor opens it,
// writes, leaves an email, and sees the team's reply arrive, with the
// cookie card still asking at the foot of the window. Part B1: a page
// Which pages leaves out never loads the bubble's code. Part B2: a
// screenshot goes with a message. Part C: a resolved chat keeps its
// history, Your chats lists every one to read, and a new chat starts once
// the open one is resolved. The API is stubbed; the server's side is
// apps/server/tests/integration/support.test.ts and support-files.test.ts.
const now = "2026-12-08T10:00:00.000Z";
// A 1×1 PNG.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const fileId = "a".repeat(32);

type Sent = { method: string; path: string; body: unknown };

async function site(
  page: Page,
  { siteChat = true, pages = { mode: "all", paths: [] } as SupportPages } = {},
) {
  const consent = {
    mode: "opt-in" as const,
    regional: false,
    text: "",
    policyUrl: "/privacy",
  };
  let me: SupportMe = {
    widget: {
      siteChat,
      appChat: true,
      greeting: "Hi there. What can we help you with?",
      replyTime: "hours",
      hours: null,
      pages,
      teamFaces: false,
      suggestions: false,
      team: [],
    },
    contact: null,
    thread: null,
  };
  const sent: Sent[] = [];
  const typed: string[] = [];
  const meAsked: number[] = [];

  // The server writes the consent mode into every page; the dev server
  // doesn't, so add it the same way (cookie-consent.spec.ts).
  await page.route(
    (url) => url.pathname === "/pricing",
    async (route) => {
      if (route.request().resourceType() !== "document")
        return route.fallback();
      const response = await route.fetch();
      const html = (await response.text()).replace(
        "</head>",
        `<meta name="site-consent" content="opt-in"></head>`,
      );
      return route.fulfill({ response, body: html });
    },
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/experiments/assign", (route) =>
    route.fulfill({ json: { assignments: {} } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          json: { mode: "opt-in", regional: false, required: true },
        }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          site: {
            name: "Starter",
            shareImage: "",
            googleVerification: "",
            consent,
            support: { siteChat, appChat: true, pages },
          },
        },
      }),
  );

  // Support, as the server answers it.
  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      if (path === "/api/support/me") {
        meAsked.push(Date.now());
        return route.fulfill({ json: me });
      }
      // A file: uploaded as its bytes, then opened by its id.
      if (path === "/api/support/attachments") {
        const name = new URL(request.url()).searchParams.get("name") ?? "";
        // (WebKit doesn't give a stub a file's bytes, so only its name.)
        sent.push({ method, path, body: { name } });
        return route.fulfill({
          json: {
            id: fileId,
            kind: "image",
            name,
            size: png.length,
            width: 1,
            height: 1,
          },
        });
      }
      if (path.startsWith("/api/support/attachments/"))
        return route.fulfill({ contentType: "image/png", body: png });
      const body = request.postDataJSON() as Record<string, unknown> | null;
      const text = (key: string) =>
        typeof body?.[key] === "string" ? body[key] : null;
      if (path === "/api/support/typing") {
        typed.push(text("conversationId") ?? "");
        return route.fulfill({ status: 204 });
      }
      sent.push({ method, path, body });
      if (path === "/api/support/messages") {
        const message: SupportMessage = {
          id: `m_${sent.length}`,
          kind: "customer",
          body: text("body") ?? "",
          event: null,
          author: null,
          attachments: Array.isArray(body?.attachments)
            ? body.attachments.map((id) => ({
                id: String(id),
                kind: "image" as const,
                name: "screen.png",
                size: png.length,
                width: 1,
                height: 1,
                url: `/api/support/attachments/${id}`,
                thumb: `/api/support/attachments/${id}?size=thumb`,
              }))
            : [],
          createdAt: new Date().toISOString(),
        };
        me = {
          ...me,
          contact: me.contact ?? { email: null, name: null, signedIn: false },
          thread: {
            id: "conv_1",
            status: "open",
            unread: 0,
            teamReadAt: null,
            rating: null,
            createdAt: now,
            messages: [...(me.thread?.messages ?? []), message],
          },
        };
        return route.fulfill({ json: me });
      }
      if (path === "/api/support/contact") {
        me = {
          ...me,
          contact: {
            email: text("email"),
            name: text("name"),
            signedIn: false,
          },
        };
        return route.fulfill({ json: me });
      }
      if (path === "/api/support/read") {
        if (me.thread) me = { ...me, thread: { ...me.thread, unread: 0 } };
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ status: 404, json: { error: { message: "" } } });
    },
  );

  // The visitor's stream: `ready` on each connection, and the browser
  // reconnects as soon as each short answer ends, so every reply the team
  // writes is a `support.changed` on the next one.
  let changed = false;
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route) => {
      const topics = (
        new URL(route.request().url()).searchParams.get("topics") ?? ""
      )
        .split(",")
        .filter(Boolean);
      const lines = ["retry: 250", ""];
      lines.push(
        "event: ready",
        `data: ${JSON.stringify({ topic: topics[0] ?? "", data: { topics } })}`,
        "",
      );
      if (changed && me.thread) {
        changed = false;
        lines.push(
          "event: support.changed",
          `data: ${JSON.stringify({ topic: `support:${me.thread.id}`, data: { conversationId: me.thread.id } })}`,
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

  /** A teammate answers in the admin. */
  const reply = (body: string) => {
    if (!me.thread) throw new Error("No conversation to reply to");
    me = {
      ...me,
      thread: {
        ...me.thread,
        unread: me.thread.unread + 1,
        messages: [
          ...me.thread.messages,
          {
            id: `t_${me.thread.messages.length}`,
            kind: "team",
            body,
            event: null,
            author: { id: "u_ana", name: "Ana", image: null },
            attachments: [],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    };
    changed = true;
  };
  return { sent, typed, meAsked, reply };
}

/** The round button (while the panel's open, its own close button shares
 *  the name "Close chat"). */
const launcher = (page: Page) => page.locator("button.support-launcher");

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

test("a visitor writes, leaves an email, and sees the team's reply", async ({
  page,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { sent, typed, meAsked, reply } = await site(page);
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();

  // The cookie card asks; the bubble waits above it, and has asked the
  // server nothing yet.
  const cookies = page.getByRole("region", { name: "Cookies" });
  await expect(cookies).toBeVisible();
  const button = launcher(page);
  await expect(button).toHaveAccessibleName("Chat with us");
  await apart(button, cookies);
  await expect(button).not.toBeFocused();
  expect(meAsked).toEqual([]);

  await button.click();
  const panel = page.getByRole("dialog", { name: "Chat with us" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Hi there. What can we help you with?");
  if (!isMobile) await apart(panel, cookies);
  await expect.poll(() => meAsked.length).toBeGreaterThan(0);

  // Enter sends on a computer; on a phone it starts a new line, and the
  // button sends. The box empties and the message shows as theirs.
  const box = panel.getByRole("textbox", { name: "Message" });
  await box.fill("Do you ship to Spain?");
  if (isMobile) {
    await box.press("Enter");
    await expect(box).toHaveValue("Do you ship to Spain?\n");
  }
  await send(box);
  await expect(box).toHaveValue("");
  await expect(
    panel.locator(".support-group[data-side='customer']"),
  ).toContainText("Do you ship to Spain?");
  expect(sent[0]).toEqual({
    method: "POST",
    path: "/api/support/messages",
    body: { body: "Do you ship to Spain?", surface: "site", path: "/pricing" },
  });

  // Asked where to reply; what they gave is shown back.
  const ask = panel.getByRole("form", {
    name: "Where can we reply if you leave?",
  });
  await expect(ask).toBeVisible();
  await ask.getByLabel("Email").fill("sam@example.com");
  await ask.getByLabel("Name (optional)").fill("Sam");
  await ask.getByRole("button", { name: "Save" }).click();
  await expect(panel).toContainText(
    "Sam, we'll email sam@example.com if you've left when we reply.",
  );
  expect(sent.at(-1)).toEqual({
    method: "PUT",
    path: "/api/support/contact",
    body: { email: "sam@example.com", name: "Sam" },
  });

  // The team answers while it's open: it arrives, and is marked read.
  reply("Yes, we ship across the EU.");
  await expect(
    panel.locator(".support-group[data-side='team']").last(),
  ).toContainText("Yes, we ship across the EU.");
  await expect(
    panel.locator(".support-group[data-side='team']").last(),
  ).toContainText("Ana");
  await expect
    .poll(() => sent.filter((call) => call.path === "/api/support/read").length)
    .toBe(1);

  // Closed, the next answer waits on the button as unread.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  reply("Delivery takes 3 to 5 days.");
  await expect(button).toHaveAccessibleName("Open chat (1 unread)");
  await expect(button.locator(".support-launcher-badge")).toHaveText("1");
  await button.click();
  await expect(panel).toContainText("Delivery takes 3 to 5 days.");
  await expect(button).toHaveAccessibleName("Close chat");
  await expect
    .poll(() => sent.filter((call) => call.path === "/api/support/read").length)
    .toBe(2);

  // Writing again tells the team they're typing, once for a burst; the
  // first message, before there was a conversation, didn't.
  expect(typed).toEqual([]);
  await box.pressSequentially("Thanks!");
  await expect.poll(() => typed).toEqual(["conv_1"]);
  expect(errors).toEqual([]);
});

test("a visitor sends a screenshot with a message, and sees it", async ({
  page,
}) => {
  const { sent } = await site(page);
  await page.goto("/pricing");
  await launcher(page).click();
  const panel = page.getByRole("dialog", { name: "Chat with us" });
  const box = panel.getByRole("textbox", { name: "Message" });
  await box.fill("This is what I see");
  await panel.locator('input[type="file"]').setInputFiles({
    name: "screen.png",
    mimeType: "image/png",
    buffer: png,
  });
  const pending = panel.getByRole("list", { name: "Files to send" });
  await expect(pending).toContainText("screen.png");
  expect(sent[0]).toEqual({
    method: "POST",
    path: "/api/support/attachments",
    body: { name: "screen.png" },
  });

  await panel.getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("");
  await expect(pending).toBeHidden();
  expect(sent[1]).toEqual({
    method: "POST",
    path: "/api/support/messages",
    body: {
      body: "This is what I see",
      surface: "site",
      path: "/pricing",
      attachments: [fileId],
    },
  });
  const files = panel
    .locator(".support-group[data-side='customer']")
    .getByRole("list", { name: "Files" });
  await expect(files.getByRole("link")).toHaveAttribute(
    "href",
    `/api/support/attachments/${fileId}`,
  );
  await expect(files.getByRole("img", { name: "screen.png" })).toBeVisible();
});

test("a resolved chat keeps its history, and a new one starts from it", async ({
  page,
  isMobile,
}) => {
  await site(page);
  const at = (minutes: number) =>
    new Date(Date.parse(now) - minutes * 60_000).toISOString();
  const line = (
    id: string,
    kind: SupportMessage["kind"],
    body: string,
    minutes: number,
  ): SupportMessage => ({
    id,
    kind,
    body,
    event: kind === "event" ? "resolved" : null,
    author: kind === "team" ? { id: "u_ana", name: "Ana", image: null } : null,
    attachments: [],
    createdAt: at(minutes),
  });
  const threads = {
    conv_2: {
      id: "conv_2",
      status: "resolved" as const,
      unread: 0,
      teamReadAt: at(60),
      rating: null,
      createdAt: at(90),
      messages: [
        line("a1", "customer", "Where's my invoice?", 90),
        line("a2", "team", "It's under Billing.", 70),
        line("a3", "event", "Marked resolved", 60),
      ],
    },
    conv_1: {
      id: "conv_1",
      status: "resolved" as const,
      unread: 0,
      teamReadAt: at(3000),
      rating: null,
      createdAt: at(3100),
      messages: [
        line("b1", "customer", "Do you ship to Canada?", 3100),
        line("b2", "team", "Yes, we do.", 3050),
        line("b3", "event", "Marked resolved", 3000),
      ],
    },
  };
  let me: SupportMe = {
    widget: {
      siteChat: true,
      appChat: true,
      greeting: "Hi there. What can we help you with?",
      replyTime: "hours",
      hours: null,
      pages: { mode: "all", paths: [] },
      teamFaces: false,
      suggestions: false,
      team: [],
    },
    contact: { email: "sam@example.com", name: "Sam", signedIn: false },
    thread: threads.conv_2,
  };
  const sent: unknown[] = [];
  // Later routes win: this visitor has had two chats, both resolved.
  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/support/me") return route.fulfill({ json: me });
      if (path === "/api/support/conversations")
        return route.fulfill({
          json: {
            conversations: [
              {
                id: "conv_2",
                status: "resolved",
                subject: "Where's my invoice?",
                preview: "It's under Billing.",
                unread: 0,
                lastMessageAt: at(70),
              },
              {
                id: "conv_1",
                status: "resolved",
                subject: "Do you ship to Canada?",
                preview: "Yes, we do.",
                unread: 0,
                lastMessageAt: at(3050),
              },
            ],
          },
        });
      if (path === "/api/support/conversations/conv_1")
        return route.fulfill({ json: threads.conv_1 });
      if (path === "/api/support/messages") {
        const body = request.postDataJSON() as { body: string };
        sent.push(body);
        me = {
          ...me,
          thread: {
            id: "conv_3",
            status: "open",
            unread: 0,
            teamReadAt: null,
            rating: null,
            createdAt: now,
            messages: [line("c1", "customer", body.body, 0)],
          },
        };
        return route.fulfill({ json: me });
      }
      return route.fulfill({ status: 204 });
    },
  );
  await page.goto("/pricing");
  await launcher(page).click();
  const panel = page.locator(".support-panel");
  await expect(panel).toContainText("It's under Billing.");
  await expect(panel).toContainText("This chat is resolved.");

  // Every chat of theirs, and an older one to read without a composer.
  await panel.getByRole("button", { name: "Your chats" }).click();
  await expect(
    panel.getByRole("heading", { name: "Your chats" }),
  ).toBeVisible();
  const chats = panel.getByRole("list", { name: "Your chats" });
  await expect(chats.getByRole("button")).toHaveCount(2);
  await expect(chats.getByRole("button").first()).toContainText("Resolved");
  await expect(
    panel.getByRole("button", { name: "Back to the chat" }),
  ).toBeFocused();
  await chats.getByRole("button", { name: /Do you ship to Canada/ }).click();
  await expect(panel.getByRole("heading", { name: "Your chat" })).toBeVisible();
  await expect(panel).toContainText("Yes, we do.");
  await expect(panel.getByRole("textbox", { name: "Message" })).toHaveCount(0);

  // Nothing open: a new chat starts empty, and is sent as a new one.
  await panel.getByRole("button", { name: "Start a new chat" }).click();
  await expect(
    panel.getByRole("heading", { name: "Chat with us" }),
  ).toBeVisible();
  await expect(panel).not.toContainText("It's under Billing.");
  const box = panel.getByRole("textbox", { name: "Message" });
  // On a phone the panel takes the focus, so the keyboard waits.
  if (!isMobile) await expect(box).toBeFocused();
  await box.fill("Can I change my address?");
  await send(box);
  await expect(
    panel.locator(".support-group[data-side='customer']"),
  ).toContainText("Can I change my address?");
  expect(sent).toEqual([
    {
      body: "Can I change my address?",
      surface: "site",
      path: "/pricing",
      fresh: true,
    },
  ]);
  await expect(panel).not.toContainText("This chat is resolved.");
});

test("the open chat is where they write, whichever the bubble showed", async ({
  page,
}) => {
  await site(page);
  const at = (minutes: number) =>
    new Date(Date.parse(now) - minutes * 60_000).toISOString();
  const chat = (
    id: string,
    status: SupportThread["status"],
    said: string,
    minutes: number,
  ): SupportThread => ({
    id,
    status,
    unread: 0,
    teamReadAt: null,
    rating: null,
    createdAt: at(minutes),
    messages: [
      {
        id: `${id}_m`,
        kind: "customer",
        body: said,
        event: null,
        author: null,
        attachments: [],
        createdAt: at(minutes),
      },
    ],
  });
  // The bubble last saw their invoice chat, resolved. Since then the team
  // reopened the export one, and later another of theirs was opened too.
  const invoice = chat("conv_2", "resolved", "Where's my invoice?", 60);
  const exports = chat("conv_4", "open", "The export is empty.", 3000);
  const plan = chat("conv_5", "open", "Can I change plans?", 5);
  let me: SupportMe = {
    widget: {
      siteChat: true,
      appChat: true,
      greeting: "Hi there. What can we help you with?",
      replyTime: "hours",
      hours: null,
      pages: { mode: "all", paths: [] },
      teamFaces: false,
      suggestions: false,
      team: [],
    },
    contact: { email: "sam@example.com", name: "Sam", signedIn: false },
    thread: invoice,
  };
  const row = (thread: SupportThread, subject: string) => ({
    id: thread.id,
    status: thread.status,
    subject,
    preview: thread.messages[0]?.body ?? "",
    unread: 0,
    lastMessageAt: thread.createdAt,
  });
  const sent: unknown[] = [];
  let planShown = false;
  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/support/me") {
        if (me.thread?.id === plan.id) planShown = true;
        return route.fulfill({ json: me });
      }
      if (path === "/api/support/conversations")
        return route.fulfill({
          json: {
            conversations: [
              ...(me.thread?.id === plan.id
                ? [row(plan, "Can I change plans?")]
                : []),
              row(exports, "The export is empty."),
              row(invoice, "Where's my invoice?"),
            ],
          },
        });
      if (path === "/api/support/conversations/conv_4")
        return route.fulfill({ json: exports });
      if (path === "/api/support/conversations/conv_2")
        return route.fulfill({ json: invoice });
      if (path === "/api/support/conversations/conv_5")
        return route.fulfill({ json: plan });
      if (path === "/api/support/messages") {
        const body = request.postDataJSON() as {
          body: string;
          fresh?: boolean;
          conversationId?: string;
        };
        sent.push(body);
        if (body.fresh) {
          // Refused: the export chat is open. Asked again, it's theirs.
          me = { ...me, thread: exports };
          return route.fulfill({
            status: 409,
            json: {
              error: { code: "conflict", message: supportOneOpenMessage },
            },
          });
        }
        const into = body.conversationId === "conv_4" ? exports : plan;
        me = {
          ...me,
          thread: {
            ...into,
            messages: [
              ...into.messages,
              {
                id: `${into.id}_${sent.length}`,
                kind: "customer",
                body: body.body,
                event: null,
                author: null,
                attachments: [],
                createdAt: now,
              },
            ],
          },
        };
        return route.fulfill({ json: me });
      }
      return route.fulfill({ status: 204 });
    },
  );
  await page.goto("/pricing");
  await launcher(page).click();
  const panel = page.locator(".support-panel");
  await expect(panel).toContainText("This chat is resolved.");

  // A new chat is refused while another is open: the open one shows.
  await panel.getByRole("button", { name: "Start a new chat" }).click();
  const box = panel.getByRole("textbox", { name: "Message" });
  await box.fill("Hello again");
  await send(box);
  await expect(panel.getByRole("alert")).toContainText(supportOneOpenMessage);
  await expect(panel).toContainText("The export is empty.");
  await expect(panel).not.toContainText("This chat is resolved.");
  await expect(box).toHaveValue("Hello again");

  // From the list and back, the chat they read keeps the focus.
  await panel.getByRole("button", { name: "Your chats" }).click();
  const chats = panel.getByRole("list", { name: "Your chats" });
  await chats.getByRole("button", { name: /Where's my invoice/ }).click();
  await expect(panel.getByRole("heading", { name: "Your chat" })).toBeVisible();
  await panel.getByRole("button", { name: "Back to your chats" }).click();
  await expect(
    chats.getByRole("button", { name: /Where's my invoice/ }),
  ).toBeFocused();

  // Two open (the team reopened one): either is written into by its id.
  me = { ...me, thread: plan };
  await panel.getByRole("button", { name: "Back to the chat" }).click();
  await panel.getByRole("button", { name: "Your chats" }).click();
  await chats.getByRole("button", { name: /Can I change plans/ }).click();
  await expect(panel.locator(".support-list")).toContainText(
    "Can I change plans?",
  );
  // Asked again (picking it does), the bubble's open chat is this one.
  await expect.poll(() => planShown).toBe(true);
  await panel
    .getByRole("button", { name: /^(Your chats|Back to your chats)$/ })
    .click();
  await chats.getByRole("button", { name: /The export is empty/ }).click();
  await expect(panel.getByRole("heading", { name: "Your chat" })).toBeVisible();
  await box.fill("Here's the file");
  await send(box);
  await expect(panel).toContainText("Here's the file");
  expect(sent.at(-1)).toMatchObject({
    body: "Here's the file",
    conversationId: "conv_4",
  });
  expect(sent.at(-1)).not.toHaveProperty("fresh");
});

test("a failed send keeps what was written", async ({ page }) => {
  await site(page);
  await page.route("**/api/support/messages", (route) =>
    route.fulfill({
      status: 429,
      json: {
        error: {
          message: "That's a lot at once. Wait a little and try again.",
        },
      },
    }),
  );
  await page.goto("/pricing?support=open");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  // Opening loads the launcher's and the panel's code, which the dev
  // server compiles on first asking.
  const panel = page.getByRole("dialog", { name: "Chat with us" });
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/pricing$/);
  const box = panel.getByRole("textbox", { name: "Message" });
  await box.fill("Hello?");
  await send(box);
  await expect(panel.getByRole("alert")).toContainText("That's a lot at once");
  await expect(box).toHaveValue("Hello?");
});

test("a reply email's link opens the chat it's about, to read (PRD 143)", async ({
  page,
}) => {
  await site(page);
  const older = "9b8c7d6e-5f4a-4b3c-9d2e-1f0a9b8c7d6e";
  const latest = "6a0e5f1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
  const line = (
    id: string,
    kind: SupportMessage["kind"],
    body: string,
  ): SupportMessage => ({
    id,
    kind,
    body,
    event: kind === "event" ? "resolved" : null,
    author: kind === "team" ? { id: "u_ana", name: "Ana", image: null } : null,
    attachments: [],
    createdAt: now,
  });
  const resolved = (id: string, asked: string, answer: string) => ({
    id,
    status: "resolved" as const,
    unread: 0,
    teamReadAt: now,
    rating: null,
    createdAt: now,
    messages: [
      line(`${id}-1`, "customer", asked),
      line(`${id}-2`, "team", answer),
      line(`${id}-3`, "event", "Marked resolved"),
    ],
  });
  const me: SupportMe = {
    widget: {
      siteChat: true,
      appChat: true,
      greeting: "Hi there. What can we help you with?",
      replyTime: "hours",
      hours: null,
      pages: { mode: "all", paths: [] },
      teamFaces: false,
      suggestions: false,
      team: [],
    },
    contact: { email: "sam@example.com", name: "Sam", signedIn: false },
    thread: resolved(latest, "Where's my invoice?", "It's under Billing."),
  };
  const written: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/support/me") return route.fulfill({ json: me });
      if (path === `/api/support/conversations/${older}`)
        return route.fulfill({
          json: resolved(older, "Do you ship to Canada?", "Yes, we do."),
        });
      if (path === "/api/support/messages") written.push(path);
      return route.fulfill({ status: 204 });
    },
  );
  // Where the server's redirect sends it (support.test.ts).
  await page.goto(`/pricing?support=open&chat=${older}`);
  const panel = page.getByRole("dialog", { name: "Your chat" });
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(panel).toContainText("Yes, we do.");
  await expect(panel).not.toContainText("It's under Billing.");
  await expect(panel.locator("[data-subject]")).toHaveText(
    "Do you ship to Canada?",
  );
  // A past chat is read, not written into, so it stays resolved.
  await expect(panel.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  expect(written).toEqual([]);
});

test("stays off the page when chat on the site is off", async ({ page }) => {
  await site(page, { siteChat: false });
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  await expect(launcher(page)).toHaveCount(0);
});

test("a page Which pages leaves out never loads the bubble's code", async ({
  page,
}) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    if (/\/features\/support\/(launcher|panel)\b/.test(request.url()))
      loaded.push(request.url());
  });
  const { meAsked } = await site(page, {
    pages: { mode: "except", paths: ["/pricing", "/docs/*"] },
  });
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  await expect(launcher(page)).toHaveCount(0);
  expect(loaded).toEqual([]);
  expect(meAsked).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the panel fills the screen and the bubble clears the cookie card", async ({
    page,
  }) => {
    await site(page);
    await page.goto("/pricing");
    const cookies = page.getByRole("region", { name: "Cookies" });
    await expect(cookies).toBeVisible();
    const button = launcher(page);
    await expect(button).toBeVisible();
    await apart(button, cookies);

    await button.click();
    const panel = page.getByRole("dialog", { name: "Chat with us" });
    await expect(panel).toBeVisible();
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return box && [box.x, box.y, box.width, Math.round(box.height)];
      })
      .toEqual([0, 0, 390, 844]);
    await panel.getByRole("button", { name: "Close chat" }).click();
    await expect(panel).toBeHidden();
    await expect(button).toBeVisible();
  });
});
