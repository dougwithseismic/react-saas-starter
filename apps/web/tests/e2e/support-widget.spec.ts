import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type SupportMe,
  type SupportMessage,
  type SupportPages,
  starterPageContent,
} from "@repo/contracts";

// The support bubble on a site page (PRD 140, part A): a visitor opens it,
// writes, leaves an email, and sees the team's reply arrive, with the
// cookie card still asking at the foot of the window. Part B1: a page
// Which pages leaves out never loads the bubble's code. Part B2: a
// screenshot goes with a message. The API is stubbed; the server's side is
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

async function apart(a: Locator, b: Locator) {
  const one = await a.boundingBox();
  const two = await b.boundingBox();
  expect(one && two).toBeTruthy();
  if (!one || !two) return;
  const overlap =
    one.x < two.x + two.width &&
    two.x < one.x + one.width &&
    one.y < two.y + two.height &&
    two.y < one.y + one.height;
  expect(overlap, "the two overlap").toBe(false);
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

  // Enter sends; the box empties and the message shows as theirs.
  const box = panel.getByRole("textbox", { name: "Message" });
  await box.fill("Do you ship to Spain?");
  await box.press("Enter");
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
  await box.press("Enter");
  await expect(panel.getByRole("alert")).toContainText("That's a lot at once");
  await expect(box).toHaveValue("Hello?");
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
