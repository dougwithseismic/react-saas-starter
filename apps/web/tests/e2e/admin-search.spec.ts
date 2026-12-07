import { type Page as BrowserPage, expect, test } from "@playwright/test";

// Finding anything in the admin with ⌘K (PRD 139). The API is stubbed: the
// records search's access rules are tested against a database in
// apps/server (admin-search.test.ts).
const now = "2026-12-07T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});

async function signedIn(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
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
  // The page the bar opens on.
  await page.route("**/api/admin/site/redirects*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/site/redirect-rules"),
    (route) => route.fulfill({ json: { redirects: [] } }),
  );
  await page.route("**/api/admin/site/consent", (route) =>
    route.fulfill({
      json: {
        mode: "opt-in",
        regional: false,
        text: "",
        policyUrl: "",
        updatedAt: now,
        countryKnown: false,
      },
    }),
  );
}

const ada = {
  id: "user_ada",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  role: "user",
  banned: false,
  createdAt: now,
  organisations: 1,
};

/** The records search, answering an email with that person. */
async function records(page: BrowserPage) {
  const asked: string[] = [];
  await page.route("**/api/admin/search?*", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    asked.push(q);
    const person = q.includes("ada@");
    return route.fulfill({
      json: {
        q,
        groups: person
          ? [
              {
                kind: "people",
                hits: [
                  {
                    id: ada.id,
                    kind: "people",
                    title: ada.name,
                    detail: ada.email,
                    href: `/admin/users?selected=${ada.id}`,
                  },
                ],
                more: false,
                seeAll: `/admin/users?q=${encodeURIComponent(q)}`,
              },
            ]
          : [],
      },
    });
  });
  return asked;
}

async function openBar(page: BrowserPage, phone: boolean) {
  if (phone)
    await page.getByRole("button", { name: "Search", exact: true }).click();
  else await page.keyboard.press("ControlOrMeta+K");
  const bar = page.getByRole("dialog", { name: "Search" });
  await expect(bar).toBeVisible();
  return bar;
}

// The bar as it settles, not halfway through fading in.
const shot = (page: BrowserPage, name: string, path: string) =>
  page.screenshot({ path: `${path}/${name}.png`, animations: "disabled" });

test("typing cookie lands on the cookie banner, glowing", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "mobile";
  await signedIn(page);
  await records(page);
  await page.goto("/admin/site/redirects");
  await expect(
    page.getByRole("heading", { name: "Renamed pages" }),
  ).toBeVisible();

  const bar = await openBar(page, phone);
  await bar.getByRole("combobox").fill("cookie");
  const first = bar.getByRole("option").first();
  await expect(first).toContainText("Cookie banner");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await shot(page, "typing-cookie", testInfo.outputPath());
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/admin\/site\/cookies\?find=consent$/);
  const card = page.locator('[data-find="consent"]');
  await expect(card).toHaveAttribute("data-found", "");
  await expect(card).toBeInViewport();
  // Focus is in the card, not back on whatever opened the bar.
  await expect
    .poll(() =>
      card.evaluate((element) => element.contains(document.activeElement)),
    )
    .toBe(true);
  await expect(card).not.toHaveAttribute("data-found", { timeout: 4000 });

  // It's remembered, first when the box is empty.
  await openBar(page, phone);
  const recent = page.getByRole("group", { name: "Recent" });
  await expect(recent.getByRole("option").first()).toContainText(
    "Cookie banner",
  );
  await shot(page, "empty-with-recents", testInfo.outputPath());
});

test("an email finds that person", async ({ page }, testInfo) => {
  const phone = testInfo.project.name === "mobile";
  await signedIn(page);
  const asked = await records(page);
  await page.route("**/api/admin/users?*", (route) =>
    route.fulfill({
      json: { users: [ada], total: 1, page: 1, pageSize: 50 },
    }),
  );
  await page.route(`**/api/admin/users/${ada.id}`, (route) =>
    route.fulfill({
      json: {
        ...ada,
        memberships: [],
        activeSessions: 1,
        lastSeenAt: now,
        banReason: null,
        banExpires: null,
        twoFactorEnabled: false,
        passkeys: 0,
        sessions: [],
      },
    }),
  );
  await page.goto("/admin/site/redirects");
  await expect(
    page.getByRole("heading", { name: "Renamed pages" }),
  ).toBeVisible();

  const bar = await openBar(page, phone);
  const email = "ada@example.com";
  await bar.getByRole("combobox").pressSequentially(email, { delay: 15 });
  const people = bar.getByRole("group", { name: "People" });
  await expect(
    people.getByRole("option", { name: /Ada Lovelace/ }),
  ).toBeVisible();
  // Asked once typing paused, not once a key.
  expect(asked.at(-1)).toBe(email);
  expect(asked.length).toBeLessThan(email.length / 2);
  await shot(page, "typing-email", testInfo.outputPath());

  await people.getByRole("option", { name: /Ada Lovelace/ }).click();
  await expect(page).toHaveURL(/\/admin\/users\?selected=user_ada/);
});

test("on a phone the bar fills the screen without scrolling sideways", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "A phone's layout");
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await records(page);
  await page.goto("/admin/site/redirects");
  await expect(
    page.getByRole("heading", { name: "Renamed pages" }),
  ).toBeVisible();

  const bar = await openBar(page, true);
  const box = await bar.boundingBox();
  expect(
    [box?.x, box?.y, box?.width, box?.height].map((n) => Math.round(n ?? -1)),
  ).toEqual([0, 0, 390, 844]);
  await bar.getByRole("combobox").fill("redirct");
  await expect(bar.getByRole("option").first()).toContainText("Redirects");
  const sideways = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : -1,
    };
  });
  expect(sideways).toEqual({ page: 0, dialog: 0 });
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(bar).toBeHidden();
});
