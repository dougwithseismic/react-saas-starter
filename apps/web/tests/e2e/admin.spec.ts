import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { starterPageContent } from "@repo/contracts";

// The API is stubbed: these runs prove the admin screens and the editor.
// Authorization, validation and publishing are tested against a database in
// apps/server.
const now = "2026-11-20T10:00:00.000Z";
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

async function signedIn(page: BrowserPage, role: "user" | "admin") {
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
          email: `${role}@example.com`,
          emailVerified: true,
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

const overview = {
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
};

test("someone who isn't an admin is told so", async ({ page }) => {
  await signedIn(page, "user");
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Admins only" }),
  ).toBeVisible();
});

test("an admin searches users and changes a role", async ({ page }) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/admin/experiments/dashboard", (route) =>
    route.fulfill({
      json: {
        days: [],
        activity: [],
        counts: { draft: 0, running: 0, paused: 0, completed: 0 },
        record: { completed: 0, shipped: 0 },
        experiments: [],
      },
    }),
  );
  const ada = {
    id: "user_ada",
    name: "Ada Lovelace",
    email: "ada@example.com",
    emailVerified: true,
    role: "user",
    createdAt: now,
    organisations: 1,
  };
  let role = "user";
  const searches: (string | null)[] = [];
  await page.route("**/api/admin/users?*", (route) => {
    searches.push(new URL(route.request().url()).searchParams.get("q"));
    return route.fulfill({
      json: { users: [{ ...ada, role }], total: 1, page: 1, pageSize: 50 },
    });
  });
  await page.route(`**/api/admin/users/${ada.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      expect(route.request().postDataJSON()).toEqual({ role: "admin" });
      role = "admin";
    }
    return route.fulfill({
      json: {
        ...ada,
        role,
        memberships: [
          {
            organisationId: "org_1",
            name: "Analytical",
            slug: "analytical",
            role: "owner",
          },
        ],
        activeSessions: 1,
        lastSeenAt: now,
      },
    });
  });

  await page.goto("/admin");
  await expect(page.getByRole("link", { name: /Users/ })).toBeVisible();
  await page.getByRole("link", { name: /Users/ }).click();
  await page.getByPlaceholder("Search").fill("ada");
  await expect.poll(() => searches.at(-1)).toBe("ada");
  await page.getByRole("row", { name: /Ada Lovelace/ }).click();
  await expect(page).toHaveURL(/selected=user_ada/);
  await expect(page.getByText("Analytical")).toBeVisible();
  await page.getByRole("radio", { name: "Admin" }).click();
  await expect.poll(() => role).toBe("admin");
});

test("an admin edits a page in place, it saves itself, and publishes", async ({
  page,
}) => {
  await signedIn(page, "admin");
  let draft = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Pricing"),
  };
  const summary = () => {
    const { description: _d, content: _c, ...rest } = draft;
    return rest;
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [summary()] } }),
  );
  const saves: unknown[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body, hasUnpublishedChanges: true };
    }
    return route.fulfill({ json: draft });
  });
  await page.route(`**/api/admin/pages/${draft.id}/publish`, (route) => {
    draft = {
      ...draft,
      status: "published",
      hasUnpublishedChanges: false,
      publishedAt: now,
    };
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const heading = page.locator('[data-block="heading"]');
  await expect(heading).toHaveText("Pricing");
  await expect(page.getByRole("status")).toHaveText("Saved");

  // Double-click to type into the heading; clicking away commits it.
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Simple pricing");
  await page.keyboard.press("Enter");
  await expect(heading).toHaveText("Simple pricing");
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  const saved = saves.at(-1) as {
    content: Record<string, { props: { text?: string } }>;
  };
  expect(
    Object.values(saved.content).some(
      (node) => node.props.text === "Simple pricing",
    ),
  ).toBe(true);
  await expect(page.getByRole("status")).toHaveText("Saved");

  // The layer tree selects; the style panel edits the selection. Both panels
  // need a wide screen, as in Framer.
  if (test.info().project.name === "desktop") {
    await page.getByRole("tab", { name: "Layers" }).click();
    await page
      .getByRole("navigation", { name: "Layers" })
      .getByRole("button", { name: /^Button/ })
      .click();
    await page.getByLabel("Label").fill("Start free");
    await page.getByLabel("Label").blur();
    await expect(page.locator('[data-block="button"]')).toHaveText(
      "Start free",
    );
  }

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "View live" })).toHaveAttribute(
    "href",
    "/pricing",
  );
});

test("a published page renders for visitors at its own address, without editing", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const published = (slug: string, title: string) => ({
    slug,
    title,
    description: `${title} description`,
    content: starterPageContent(title),
    publishedAt: now,
  });
  const requested: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      requested.push(path ?? "");
      if (path === "/pricing")
        return route.fulfill({
          json: {
            page: published("pricing", "Pricing"),
            header: null,
            footer: null,
          },
        });
      if (path === "/not-found")
        return route.fulfill({
          json: {
            page: published("not-found", "Page not found"),
            header: null,
            footer: null,
          },
        });
      return route.fulfill({
        status: 404,
        json: { message: "That page doesn't exist" },
      });
    },
  );
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Pricing");
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute(
    "href",
    "/sign-up",
  );
  await page.getByRole("heading", { level: 1 }).dblclick();
  await expect(page.locator("[contenteditable]")).toHaveCount(0);

  await page.goto("/missing");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  expect(requested).toEqual(["/pricing", "/missing", "/not-found"]);
});

test("old /p/ addresses move to the page's own address", async ({ page }) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        status: 404,
        json: { message: "That page doesn't exist" },
      }),
  );
  await page.goto("/p/pricing");
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(
    page.getByRole("heading", { name: "There is no site yet" }),
  ).toBeVisible();
});

test("an admin edits the live page in place and publishes it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const published = {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: starterPageContent("Pricing"),
    publishedAt: now,
  };
  let draft = {
    ...published,
    id: "page_1",
    status: "published",
    hasUnpublishedChanges: false,
    updatedAt: now,
    updatedBy: "user_e2e",
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({ json: { page: published, header: null, footer: null } }),
  );
  await page.route("**/api/admin/pages", (route) => {
    const { description: _d, content: _c, ...summary } = draft;
    return route.fulfill({ json: { pages: [summary] } });
  });
  const saves: { content: typeof draft.content }[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body, hasUnpublishedChanges: true };
    }
    return route.fulfill({ json: draft });
  });
  let publishes = 0;
  await page.route(`**/api/admin/pages/${draft.id}/publish`, (route) => {
    publishes += 1;
    draft = { ...draft, hasUnpublishedChanges: false, publishedAt: now };
    return route.fulfill({ json: draft });
  });

  await page.goto("/pricing");
  await page.getByRole("button", { name: "Edit page" }).click();
  const editing = page.getByRole("toolbar", { name: "Editing" });
  await expect(editing.getByRole("status")).toHaveText("Published");

  const heading = page.getByRole("heading", { level: 1, name: "Pricing" });
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Simple pricing");
  await page.keyboard.press("Enter");
  await expect(editing.getByRole("status")).toHaveText(
    "Draft saved, not published",
  );
  expect(
    Object.values(saves.at(-1)?.content ?? {}).some(
      (node) => node.props.text === "Simple pricing",
    ),
  ).toBe(true);

  await editing.getByRole("button", { name: "Publish" }).click();
  await expect(editing.getByRole("status")).toHaveText("Published");
  expect(publishes).toBe(1);
  await editing.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("toolbar", { name: "Admin" })).toBeVisible();
});

test("editing tools need the server to agree the visitor is an admin", async ({
  page,
}) => {
  const published = {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: starterPageContent("Pricing"),
    publishedAt: now,
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({ json: { page: published, header: null, footer: null } }),
  );
  const adminCalls: string[] = [];
  await page.route("**/api/admin/**", (route) => {
    adminCalls.push(route.request().url());
    return route.fulfill({ status: 403, json: { message: "Admins only" } });
  });

  // A member never asks.
  await signedIn(page, "user");
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Admin" })).toHaveCount(0);
  expect(adminCalls).toEqual([]);

  // A session claiming admin that the server refuses gets nothing either.
  await page.unroute("**/api/auth/get-session*");
  await signedIn(page, "admin");
  await page.reload();
  await expect.poll(() => adminCalls.length).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Edit page" })).toHaveCount(0);
});
