import { expect, type Locator, type Page, test } from "@playwright/test";
import type { DesignManifest, DesignRecord } from "@repo/contracts";

// Feature components in the workshop (PRD 108, part C1): the app's own
// pieces from apps/web/src/features, drawn live from their workshop files
// in Components, in their own view and on a screen's map. The API is
// stubbed like workshop.spec.ts; which components have a workshop, and that
// each state draws without the network, is tested in
// tests/feature-workshops.test.tsx.
const now = "2026-12-02T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a live card's
    // frame going away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const record = (
  id: string,
  file: string,
  group: string,
  more: Partial<DesignRecord> = {},
): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  const name = code.split(".").at(-1) as string;
  return {
    id,
    kind,
    name,
    code: name,
    group,
    file,
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
    ...more,
  };
};
const list = "apps/web/src/features/admin/list.tsx";
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [
    record("route:/admin", "apps/web/src/features/admin/shell.tsx", "Admin", {
      path: "/admin",
    }),
    record(
      "route:/admin/users",
      "apps/web/src/features/admin/users.tsx",
      "Admin",
      {
        path: "/admin/users",
        parent: "route:/admin",
        module: "apps/web/src/features/admin/users.tsx",
        renders: ["feature:ListToolbar", "feature:Pager", "ui:Button"],
      },
    ),
    record("ui:Button", "packages/ui/src/components/button.tsx", "Kit"),
    record("feature:ListToolbar", list, "Admin", {
      uses: 25,
      props: [
        { name: "title", type: "string", optional: false },
        { name: "total", type: "number | undefined", optional: true },
      ],
    }),
    record("feature:Pager", list, "Admin", { uses: 12 }),
    record("feature:admin.Tile", list, "Admin", { uses: 15 }),
    record(
      "feature:AnswersHero",
      "apps/web/src/features/answers/ui.tsx",
      "Answers",
      { uses: 7 },
    ),
  ],
};

async function signedIn(page: Page) {
  // Every frame runs the app and asks too: the routes cover them as well.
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
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "UTC",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/paywalls/locked", (route) =>
    route.fulfill({ json: { pages: [], folders: [], defaultPaywall: null } }),
  );
  // The screen's own preview isn't what's tested: a stand-in draws it.
  await page.route(
    (url) => url.pathname === "/admin/users",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Users</title><p>The users screen</p>",
      }),
  );
}

/**
 * A card's or preview's snapshot (snapshots.ts) once it has loaded: the
 * workshop state as its frame draws it, a picture of some size.
 */
async function drawnSnapshot(within: Locator, title: string) {
  const image = within.locator(`img[alt="${title}"][data-snapshot-ready]`);
  await expect(image).toBeVisible({ timeout: 30_000 });
  const size = await image.evaluate((each: HTMLImageElement) => ({
    width: each.naturalWidth,
    height: each.naturalHeight,
  }));
  expect(size.width).toBeGreaterThan(100);
  expect(size.height).toBeGreaterThan(20);
  await expect(within.locator("iframe")).toHaveCount(0);
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("Components lists feature components under their own kind, drawn from their live state, and opens one", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/admin/design");
  await page.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: "Feature components · 4" }).click();
  await expect(page).toHaveURL(/kind=feature/);
  await expect(
    page.getByRole("list", { name: "Feature components: Admin" }),
  ).toBeVisible();
  await expect(page.locator('[data-record="ui:Button"]')).toHaveCount(0);

  const toolbar = page.locator('[data-record="feature:ListToolbar"]');
  await expect(toolbar).toContainText("In 25 files");
  // A snapshot of its default state, drawn by the workshop's frame.
  await drawnSnapshot(toolbar, "ListToolbar, live");
  // A name two files export is told apart by its folder, and still draws.
  const tile = page.locator('[data-record="feature:admin.Tile"]');
  await drawnSnapshot(tile, "Tile, live");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await toolbar.getByRole("link", { name: "Open ListToolbar" }).click();
  await expect(page).toHaveURL(
    /\/admin\/design\/c\/feature(%3A|:)ListToolbar$/,
  );
  await expect(
    page.getByRole("heading", { name: "ListToolbar" }),
  ).toBeVisible();
  await expect(page.getByText(`${list}:1`)).toHaveCount(1);
});

test("a feature component at three widths in every state, its simple props edited live", async ({
  page,
}) => {
  // Three frames, then one, then the props panel's: each boots the app.
  test.setTimeout(90_000);
  await signedIn(page);
  await page.goto("/admin/design/c/feature:ListToolbar");
  for (const width of [390, 768, 1280])
    await expect(
      page.locator(`iframe[title="ListToolbar at ${width} px"][data-ready]`),
    ).toBeVisible({ timeout: 30_000 });
  const frame = page.frameLocator('iframe[title="ListToolbar at 390 px"]');
  for (const state of ["default", "actions", "searched", "plain"])
    await expect(frame.getByRole("region", { name: state })).toBeVisible();
  await expect(
    frame
      .getByRole("region", { name: "actions" })
      .getByRole("button", { name: "New product" }),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // One state, one width, dark.
  await page.getByRole("combobox", { name: "State" }).click();
  await page.getByRole("option", { name: "searched" }).click();
  await expect(page).toHaveURL(/state=searched/);
  await page.getByRole("radio", { name: "768" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page).toHaveURL(/theme=dark/);
  const single = page.frameLocator(
    'iframe[title="ListToolbar, searched at 768 px"]',
  );
  await expect(single.locator("html")).toHaveAttribute("data-theme", "dark", {
    timeout: 30_000,
  });
  await expect(single.getByRole("searchbox")).toHaveValue("grace");

  // The props panel edits the state's title and count in the frame.
  await page.goto(
    "/admin/design/c/feature:ListToolbar?state=default&width=768&panel=props",
  );
  const drawn = page.frameLocator(
    'iframe[title="ListToolbar, default at 768 px"]',
  );
  await expect(drawn.getByRole("heading", { name: "Users" })).toBeVisible({
    timeout: 30_000,
  });
  // Its label says it's changed once it is.
  const title = page.getByRole("textbox", { name: /^(Changed )?title$/ });
  await expect(title).toHaveValue("Users", { timeout: 30_000 });
  await title.fill("Members");
  await title.blur();
  await expect(drawn.getByRole("heading", { name: "Members" })).toBeVisible();
  await expect(page).toHaveURL(/props=/);
  // The search handler is the workshop file's: shown, never edited.
  await expect(page.getByText("Kept as the workshop file sets it")).toHaveCount(
    1,
  );
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(drawn.getByRole("heading", { name: "Users" })).toBeVisible();
});

test("a screen's map draws the feature components it uses from their workshop files", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "A phone's map is tested in design.spec.ts",
  );
  await signedIn(page);
  await page.goto("/admin/design?view=pages&page=route:/admin/users");
  const map = page.getByRole("region", { name: "Map of /admin/users" });
  await expect(map.locator("[data-map-card]")).toHaveCount(4);
  const toolbar = map.locator('[data-map-card="feature:ListToolbar"]');
  await expect(toolbar).toContainText("Feature");
  await expect(toolbar.locator("[data-preview]")).toHaveAttribute(
    "data-preview-state",
    "ready",
    { timeout: 60_000 },
  );
  await drawnSnapshot(toolbar.locator("[data-preview]"), "ListToolbar");
  await expect(
    map.locator('[data-map-card="feature:Pager"] [data-preview]'),
  ).toHaveCount(1);

  // Its Explorer lists them as components; a double-click opens one.
  await page.getByRole("button", { name: "Select ListToolbar" }).dblclick();
  await expect(page).toHaveURL(/\/admin\/design\/c\/feature(%3A|:)ListToolbar/);
});

test("feature components and their view fit a phone's width", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await page.goto("/admin/design?kind=feature");
  await expect(
    page.locator('[data-record="feature:ListToolbar"]'),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/admin/design/c/feature:AnswersHero?state=long");
  await expect(
    page.locator('iframe[title="AnswersHero, long at 390 px"][data-ready]'),
  ).toBeVisible({ timeout: 30_000 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const control of [
    page.getByRole("combobox", { name: "State" }),
    page.getByRole("radio", { name: "All" }),
    page.getByRole("radio", { name: "Dark" }),
  ]) {
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }
  if (testInfo.project.name === "mobile")
    await page.screenshot({
      path: testInfo.outputPath("workshop-feature-phone.png"),
    });
});
