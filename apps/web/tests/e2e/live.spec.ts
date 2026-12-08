import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { AdminLive } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Live and the Right now strip on Overview (PRD 141, part A), and
// part B's open chats, Say hi and the admin's presence for the bubble. The
// API is stubbed: who counts as on the site now, the opt-in count, the
// masking for the read-only demo and who may read it are tested against a
// database in apps/server (tests/integration/live.test.ts).
const now = new Date();
const ago = (seconds: number) =>
  new Date(now.getTime() - seconds * 1000).toISOString();
const midnight = Date.UTC(
  now.getUTCFullYear(),
  now.getUTCMonth(),
  now.getUTCDate(),
);
const hoursToday = now.getUTCHours() + 1;
const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  const cancelled = (text: string) =>
    text.endsWith("due to access control checks.");
  page.on("pageerror", (error) => {
    if (!cancelled(error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      message.type() === "error" &&
      !text.startsWith("Failed to load resource:") &&
      !cancelled(text)
    )
      errors.push(text);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

async function signedIn(page: BrowserPage) {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: ago(60),
          updatedAt: ago(60),
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "grace@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: ago(60),
          updatedAt: ago(60),
        },
      },
    }),
  );
}

/** The page itself doesn't scroll sideways. */
async function expectNoSideways(page: BrowserPage) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
}

const live: AdminLive = {
  at: now.toISOString(),
  visitors: 2,
  unlistedTabs: 3,
  rows: [
    {
      id: "session_a",
      path: "/pricing",
      pages: 3,
      campaign: "newsletter · spring",
      referrer: "news.example",
      country: "DE",
      device: "phone",
      startedAt: ago(12 * 60 + 30),
      lastSeenAt: ago(20),
      user: {
        id: "user_ada",
        name: "Ada Lovelace",
        plan: "pro",
        organisation: { id: "org_engines", name: "Analytical Engines" },
      },
    },
    {
      id: "session_b",
      path: "/blog/a-rather-long-article-address-that-goes-on-and-on-for-a-while",
      pages: 1,
      campaign: null,
      referrer: "google.com",
      country: null,
      device: "desktop",
      startedAt: ago(30),
      lastSeenAt: ago(10),
      user: null,
    },
  ],
  today: {
    signUps: 4,
    orders: 2,
    revenue: [{ currency: "usd", amount: 9000 }],
  },
  yesterday: {
    signUps: 2,
    orders: 3,
    revenue: [{ currency: "usd", amount: 12000 }],
  },
  trend: {
    // A busy half hour that ends on the counts above.
    minutes: Array.from({ length: 30 }, (_, index) => ({
      at: ago((29 - index) * 60),
      visitors: index === 29 ? 2 : 1 + (index % 4),
      unlistedTabs: index === 29 ? 3 : index % 3,
    })),
    hours: Array.from({ length: hoursToday }, (_, hour) => ({
      at: new Date(midnight + hour * 3_600_000).toISOString(),
      signUps: hour === hoursToday - 1 ? 4 : 0,
      orders: hour === hoursToday - 1 ? 2 : 0,
      revenue:
        hour === hoursToday - 1 ? [{ currency: "usd", amount: 9000 }] : [],
    })),
  },
  event: {
    id: "event_1",
    title: "Office hours",
    endsAt: new Date(now.getTime() + 3600_000).toISOString(),
  },
  incident: {
    id: "incident_1",
    title: "Slow checkout",
    impact: "major",
    status: "identified",
  },
  openChats: null,
};

test("Overview says what's happening right now, and Live lists who's on the site", async ({
  page,
}) => {
  await signedIn(page);
  await page.route("**/api/admin/live", (route) =>
    route.fulfill({ json: live }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 0,
      },
    }),
  );
  await page.goto("/admin");

  const strip = page.getByRole("link", { name: /^On the site/ });
  await expect(strip).toContainText("2");
  await expect(strip).toContainText("+ 3 pages open, no cookie answer yet");
  await expect(
    strip.getByRole("img", { name: /On the site each minute/ }),
  ).toBeVisible();
  const signUps = page.getByRole("link", { name: /^Sign-ups today\s*4/ });
  await expect(signUps).toHaveAttribute("href", "/admin/analytics");
  await expect(signUps).toContainText("Up 2 on yesterday");
  const orders = page.getByRole("link", { name: /^Orders today\s*2/ });
  await expect(orders).toHaveAttribute("href", "/admin/analytics?view=store");
  await expect(orders).toContainText("Down 1 on yesterday");
  const takings = page.getByRole("link", { name: /^Takings today/ });
  await expect(takings).toContainText("$90.00");
  await expect(takings).toContainText("Down $30.00 on yesterday");
  await expect(
    page.getByRole("link", { name: /^On now\s*Office hours/ }),
  ).toHaveAttribute("href", "/admin/community");
  await expect(
    page.getByRole("link", { name: /^Open incident\s*Slow checkout/ }),
  ).toHaveAttribute("href", "/admin/status");
  // Open chats join the strip with support (PRD 141, part B).
  await expect(page.getByText("Open chats")).toHaveCount(0);
  await expectNoSideways(page);

  await strip.click();
  await expect(page).toHaveURL(/\/admin\/live$/);
  const table = page.getByRole("table", { name: "On the site now" });
  await expect(table).toBeVisible();
  // Everyone now, the half hour a minute at a time, and where they are.
  const hero = page.getByRole("region", { name: "On the site now" });
  await expect(hero.locator("[data-now]")).toHaveText("2");
  await expect(hero).toContainText("+ 3 pages open, no cookie answer yet");
  await expect(hero).toContainText("Phone 50%");
  await expect(hero).toContainText("Desktop 50%");
  await hero.locator("[data-minute='26']").hover();
  const readout = hero.locator("[data-readout]");
  await expect(readout).toContainText("3 visitors");
  await expect(readout).toContainText("2 pages open, no cookie answer yet");
  await expect(page.getByRole("region", { name: "Pages" })).toContainText(
    "/pricing",
  );
  await expect(page.getByRole("region", { name: "Came from" })).toContainText(
    "newsletter · spring",
  );
  await expect(page.getByRole("region", { name: "Countries" })).toContainText(
    "Germany",
  );
  await expect(
    page.getByText(
      "2 visitors with a page open in the last 5 minutes. Besides them, 3 pages are open in tabs whose visitor hasn't answered the cookie banner: counted per tab, never listed.",
    ),
  ).toBeVisible();
  const rows = table.getByRole("row");
  await expect(rows).toHaveCount(3);
  const ada = rows.nth(1);
  await expect(ada).toContainText("/pricing");
  await expect(ada).toContainText("Germany");
  await expect(ada).toContainText("Phone");
  await expect(ada).toContainText("12 min");
  await expect(ada).toContainText("Pro");
  await expect(rows.nth(2)).toContainText("google.com");
  await expect(rows.nth(2)).toContainText("Visitor");
  await expectNoSideways(page);

  // Nothing runs off the side, phones included: a long address is cut.
  expect(
    await table.evaluate(
      (element) =>
        element.scrollWidth <= (element.parentElement?.clientWidth ?? 0) + 1,
    ),
  ).toBe(true);

  // A signed-in visitor's name opens them in Admin → Users.
  await ada.getByRole("link", { name: "Ada Lovelace" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?selected=user_ada$/);
});

test("Say hi from a Live row, and open chats on Overview", async ({ page }) => {
  await signedIn(page);
  const [ada, visitor] = live.rows as [
    AdminLive["rows"][number],
    AdminLive["rows"][number],
  ];
  let rows: AdminLive["rows"] = [
    {
      ...ada,
      hello: { can: true, said: null, conversationId: null, openChat: null },
    },
    {
      ...visitor,
      hello: { can: false, said: null, conversationId: null, openChat: null },
    },
  ];
  const said: unknown[] = [];
  await page.route("**/api/admin/live", (route) =>
    route.fulfill({ json: { ...live, rows, openChats: 2 } }),
  );
  await page.route("**/api/admin/live/hello", (route) => {
    said.push(route.request().postDataJSON());
    const state = {
      can: true,
      said: "waiting",
      conversationId: null,
      openChat: null,
    };
    rows = rows.map((row) =>
      row.id === ada.id ? { ...row, hello: state as never } : row,
    );
    return route.fulfill({ status: 202, json: state });
  });
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 0,
      },
    }),
  );
  // The admin says it's open, for the bubble's "We're here".
  const here = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/admin/support/here",
  );
  await page.goto("/admin");
  await here;
  await expect(
    page.getByRole("link", { name: /^Open chats\s*2 conversations waiting/ }),
  ).toHaveAttribute("href", "/admin/support");

  await page.goto("/admin/live");
  const table = page.getByRole("table", { name: "On the site now" });
  const first = table.getByRole("row").nth(1);
  const second = table.getByRole("row").nth(2);
  await expect(second).toContainText("No chat here");
  await first.getByRole("button", { name: "Say hi" }).click();
  const words = page.getByRole("textbox", { name: /^Say hi to Ada Lovelace/ });
  await expect(words).toHaveValue("Hi! Anything we can help you with?");
  await words.fill("Need a hand choosing a plan?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(first).toContainText("Waiting for their tab");
  expect(said).toEqual([
    { visitor: ada.id, body: "Need a hand choosing a plan?" },
  ]);
  await expectNoSideways(page);
});
