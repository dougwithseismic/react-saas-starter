import { expect, type Page, test } from "@playwright/test";
import {
  liveHelloDefault,
  type SupportMe,
  starterPageContent,
} from "@repo/contracts";

// Support from Admin → Live in a visitor's bubble (PRD 141, part B): a
// minute on the page, the beat's answer says the team said hi, and the
// hello peeks above the chat button without opening the panel; "We're
// here" while the team has the admin open. The API is stubbed; the
// server's side is apps/server/tests/integration/live-hello.test.ts, and
// Say hi in Admin → Live is in live.spec.ts.
const now = "2026-12-08T10:00:00.000Z";

async function site(page: Page, me: SupportMe, greeted: SupportMe | null) {
  const taken: string[] = [];
  // The site's banner is off: analytics counts the visitor at once.
  await page.route(
    (url) => url.pathname === "/pricing",
    async (route) => {
      if (route.request().resourceType() !== "document")
        return route.fallback();
      const response = await route.fetch();
      const html = (await response.text()).replace(
        "</head>",
        `<meta name="site-consent" content="off"></head>`,
      );
      return route.fulfill({ response, body: html });
    },
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/events/beat", (route) =>
    greeted
      ? route.fulfill({ json: { hello: true } })
      : route.fulfill({ status: 204 }),
  );
  await page.route("**/api/experiments/assign", (route) =>
    route.fulfill({ json: { assignments: {} } }),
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
            consent: {
              mode: "off",
              regional: false,
              text: "",
              policyUrl: "/privacy",
            },
            support: {
              siteChat: true,
              appChat: true,
              pages: { mode: "all", paths: [] },
            },
          },
        },
      }),
  );
  let current = me;
  await page.route(
    (url) => url.pathname.startsWith("/api/support/"),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/support/me") return route.fulfill({ json: current });
      if (path === "/api/support/hello") {
        taken.push(path);
        if (!greeted)
          return route.fulfill({ json: { hello: false, me: current } });
        current = greeted;
        return route.fulfill({ json: { hello: true, me: current } });
      }
      if (path === "/api/support/read" && current.thread)
        current = { ...current, thread: { ...current.thread, unread: 0 } };
      return route.fulfill({ status: 204 });
    },
  );
  return { taken };
}

const widget: SupportMe["widget"] = {
  siteChat: true,
  appChat: true,
  greeting: "Hi there. What can we help you with?",
  replyTime: "hours",
  hours: null,
  pages: { mode: "all", paths: [] },
  teamFaces: false,
  suggestions: false,
  team: [],
};

test("a hello from Admin → Live peeks above the chat button after a minute on the page", async ({
  page,
}) => {
  const { taken } = await site(
    page,
    { widget, contact: null, thread: null },
    {
      widget,
      contact: { email: null, name: null, signedIn: false },
      thread: {
        id: "conv_hello",
        status: "waiting",
        unread: 1,
        teamReadAt: now,
        rating: null,
        createdAt: now,
        messages: [
          {
            id: "m_hello",
            kind: "team",
            body: liveHelloDefault,
            event: null,
            author: { id: "admin_1", name: "Ana", image: null },
            attachments: [],
            createdAt: now,
          },
        ],
      },
    },
  );
  await page.clock.install();
  await page.goto("/pricing");
  const launcher = page.getByRole("button", { name: "Chat with us" });
  // The site's first page and the bubble's code load on demand: a cold dev
  // server takes a while to build them.
  await expect(launcher).toBeVisible({ timeout: 15_000 });
  expect(taken).toEqual([]);

  // A visible minute: the beat, its answer, and the bubble takes it.
  await page.clock.runFor(61_000);
  const peek = page.getByRole("button", { name: /Anything we can help/ });
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("Ana");
  expect(taken).toEqual(["/api/support/hello"]);
  await expect(
    page.getByRole("button", { name: "Open chat (1 unread)" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);

  // Opened from the peek: the conversation, and the peek goes.
  await peek.click();
  const dialog = page.getByRole("dialog", { name: "Chat with us" });
  await expect(dialog.getByText(liveHelloDefault)).toBeVisible();
  await expect(peek).toHaveCount(0);
});

test('the bubble says "We\'re here" while the team has the admin open', async ({
  page,
}) => {
  await site(
    page,
    {
      widget: {
        ...widget,
        hours: { timezone: "UTC", days: [] },
        here: true,
      },
      contact: null,
      thread: null,
    },
    null,
  );
  await page.goto("/pricing");
  await page
    .getByRole("button", { name: "Chat with us" })
    .click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "Chat with us" });
  await expect(dialog.getByText("We're here")).toBeVisible();
  await expect(dialog).not.toContainText("We're away");
});
