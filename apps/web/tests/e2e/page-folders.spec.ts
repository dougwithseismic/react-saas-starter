import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type PageSummary,
  type PageTemplate,
  passwordFolderOf,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Page folders, bulk actions and duplicates (PRD 80, part G), and folder
// passwords and page templates (part H), against a stubbed API that applies
// what the panel sends. Moving, redirects, passwords and the refusals are
// tested against a database in apps/server.
const now = "2026-11-30T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const summary = (id: string, change: Partial<PageSummary> = {}) =>
  ({
    id: `page_${id.replaceAll("/", "_")}`,
    slug: id,
    title: id,
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    draftedByAgent: false,
    passwordProtected: false,
    passwordFolder: null,
    importedFrom: null,
    ...change,
  }) satisfies PageSummary;

type Sent = { path: string; body: unknown };

/** The site's pages, as the stubbed API keeps them, and what was sent to it. */
async function stubPages(
  page: BrowserPage,
  start: PageSummary[],
  {
    folderPasswords: lockedAtStart = [],
    templates: templatesAtStart = [],
  }: { folderPasswords?: string[]; templates?: PageTemplate[] } = {},
) {
  let pages = start;
  let folderPasswords = lockedAtStart;
  let templates = templatesAtStart;
  const sent: Sent[] = [];
  const detail = (item: PageSummary) => ({
    ...item,
    description: "",
    content: starterPageContent(item.title),
    headCode: "",
    shareImage: "",
    noindex: false,
    inSiteSearch: true,
  });
  const listed = () =>
    pages.map((item) => ({
      ...item,
      passwordFolder: passwordFolderOf(item.slug, new Set(folderPasswords)),
    }));
  // Registered first, so the routes below win for their own paths.
  await page.route("**/api/admin/pages/*", (route) => {
    const id = route.request().url().split("/").at(-1) ?? "";
    const found = listed().find((item) => item.id === id);
    if (route.request().method() !== "GET" || !found) return route.fallback();
    return route.fulfill({ json: detail(found) });
  });
  await page.route("**/api/admin/pages", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        title: string;
        slug: string;
        templateId?: string;
      };
      sent.push({ path: "create", body });
      const created = summary(body.slug, {
        title: body.title,
        status: "draft",
        hasUnpublishedChanges: true,
        publishedAt: null,
      });
      pages = [...pages, created];
      return route.fulfill({ status: 201, json: detail(created) });
    }
    return route.fulfill({ json: { pages: listed(), folderPasswords } });
  });
  await page.route("**/api/admin/page-folders/password", (route) => {
    const body = route.request().postDataJSON() as {
      folder: string;
      password: string | null;
    };
    sent.push({ path: "folder-password", body });
    folderPasswords =
      body.password === null
        ? folderPasswords.filter((folder) => folder !== body.folder)
        : [...new Set([...folderPasswords, body.folder])];
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/admin/page-templates", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: { templates } });
    const body = route.request().postDataJSON() as {
      pageId: string;
      name: string;
      description?: string;
    };
    sent.push({ path: "save-template", body });
    const saved: PageTemplate = {
      id: `template_${templates.length + 1}`,
      name: body.name,
      description: body.description ?? "",
      sections: ["Hero"],
      createdAt: now,
      updatedAt: now,
    };
    templates = [saved, ...templates];
    return route.fulfill({ status: 201, json: saved });
  });
  await page.route("**/api/admin/page-templates/*", (route) => {
    const id = route.request().url().split("/").at(-1) ?? "";
    const method = route.request().method();
    if (method === "DELETE") {
      sent.push({ path: "delete-template", body: id });
      templates = templates.filter((item) => item.id !== id);
      return route.fulfill({ status: 204, body: "" });
    }
    const change = route.request().postDataJSON() as Partial<PageTemplate>;
    sent.push({ path: "update-template", body: { id, ...change } });
    templates = templates.map((item) =>
      item.id === id ? { ...item, ...change } : item,
    );
    return route.fulfill({
      json: templates.find((item) => item.id === id),
    });
  });
  await page.route("**/api/admin/pages/move", (route) => {
    const body = route.request().postDataJSON() as {
      moves: { id: string; slug: string }[];
    };
    sent.push({ path: "move", body });
    pages = pages.map((item) => {
      const move = body.moves.find((entry) => entry.id === item.id);
      return move ? { ...item, slug: move.slug } : item;
    });
    return route.fulfill({
      json: {
        pages: pages.filter((item) =>
          body.moves.some((entry) => entry.id === item.id),
        ),
      },
    });
  });
  await page.route("**/api/admin/pages/bulk", (route) => {
    const body = route.request().postDataJSON() as {
      ids: string[];
      action: "publish" | "unpublish" | "delete";
    };
    sent.push({ path: "bulk", body });
    // A page with nothing on it can't be published.
    const failed = body.ids
      .filter((id) => body.action === "publish" && id === "page_blog_empty")
      .map((id) => ({ id, message: "Add something to the page first." }));
    const done = body.ids.filter((id) => !failed.some((f) => f.id === id));
    pages =
      body.action === "delete"
        ? pages.filter((item) => !done.includes(item.id))
        : pages.map((item) =>
            done.includes(item.id)
              ? {
                  ...item,
                  status: body.action === "publish" ? "published" : "draft",
                  publishedAt: body.action === "publish" ? now : null,
                }
              : item,
          );
    return route.fulfill({ json: { done, failed } });
  });
  await page.route("**/api/admin/pages/*/duplicate", (route) => {
    const id = route.request().url().split("/").at(-2) ?? "";
    const source = pages.find((item) => item.id === id);
    if (!source) return route.fulfill({ status: 404, json: {} });
    sent.push({ path: "duplicate", body: id });
    const copy = summary(`${source.slug}-copy`, {
      title: `${source.title} (copy)`,
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null,
    });
    pages = [...pages, copy];
    return route.fulfill({ status: 201, json: detail(copy) });
  });
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  return sent;
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  // A row's live preview runs the app in a frame. When page.goto cuts it
  // short, WebKit reports its fetches as access-control failures and its
  // half-loaded chunks as failed imports; neither is one.
  const cutShort = (text: string) =>
    text.endsWith("due to access control checks.") ||
    text.includes("TypeError: Importing a module script failed.");
  page.on("pageerror", (error) => {
    if (!cutShort(error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      message.type() === "error" &&
      !text.startsWith("Failed to load resource:") &&
      !cutShort(text)
    )
      errors.push(text);
  });
  await stubShell(page);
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
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 6,
        publishedPages: 5,
      },
    }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
});

const site = () => [
  summary("pricing", { title: "Pricing" }),
  summary("home", { title: "Home" }),
  summary("blog/launch", { title: "Launch" }),
  summary("blog/empty", {
    title: "Empty",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
  }),
  summary("blog/2026/recap", { title: "Recap" }),
  summary("site-header", { title: "Header" }),
];

test("pages sit in folders that close, and renaming a folder moves its pages", async ({
  page,
}) => {
  const sent = await stubPages(page, site());
  await page.goto("/admin/pages");
  const table = page.getByRole("table");
  const rows = table.getByRole("row");
  // Home first, then by name with folders beside pages, shared parts last.
  await expect(rows.nth(1)).toContainText("Home");
  await expect(rows.nth(2)).toContainText("blog");
  await expect(rows.nth(2)).toContainText("2 of 3 published");
  await expect(rows.nth(3)).toContainText("2026");
  await expect(rows.nth(4)).toContainText("Recap");
  await expect(rows.last()).toContainText("Header");
  await expect(
    table.getByRole("checkbox", { name: "Select Header" }),
  ).toHaveCount(0);
  // Rows here have no live previews: each would boot the app (PRD 107,
  // part B). Admin → Design's rows and this page's Grid draw them.
  await expect(table.locator("[data-preview]")).toHaveCount(0);

  const blog = rows.nth(2);
  await blog.getByText("blog", { exact: true }).click();
  await expect(blog).toHaveAttribute("aria-expanded", "false");
  await expect(table.getByText("Launch", { exact: true })).toBeHidden();
  await blog.press("ArrowRight");
  await expect(table.getByText("Launch", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "Rename folder" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Its 3 pages move with it.");
  await dialog.getByLabel("Folder").fill("News");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Folder renamed to /news/")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "move",
    body: {
      moves: [
        { id: "page_blog_launch", slug: "news/launch" },
        { id: "page_blog_empty", slug: "news/empty" },
        { id: "page_blog_2026_recap", slug: "news/2026/recap" },
      ],
      // A rename: the folder's password, if any, goes with it.
      folder: { from: "blog", to: "news" },
    },
  });
  await expect(table.getByText("/news/2026/recap")).toBeVisible();
});

test("an admin ticks pages, publishes, moves and deletes them together", async ({
  page,
}) => {
  const sent = await stubPages(page, site());
  await page.goto("/admin/pages");
  const table = page.getByRole("table");
  const bar = page.getByRole("toolbar", { name: "Selected pages" });
  await expect(bar).toBeHidden();

  // Shift-click ticks every page between this tick and the last.
  await table.getByRole("checkbox", { name: "Select Launch" }).click();
  await table
    .getByRole("checkbox", { name: "Select Recap" })
    .click({ modifiers: ["Shift"] });
  await expect(bar).toContainText("3 selected");
  await page.screenshot({ path: test.info().outputPath("page-folders.png") });
  await expect(
    table.getByRole("checkbox", {
      name: "Select every page in /blog/",
      exact: true,
    }),
  ).toBeChecked();
  await expect(
    table.getByRole("checkbox", { name: "Select every page shown" }),
  ).toHaveAttribute("data-state", "indeterminate");

  // One page can't be published; the others are, and it stays ticked.
  await bar.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("2 pages published")).toBeVisible();
  await expect(
    page.getByText("1 page not published: Add something to the page first."),
  ).toBeVisible();
  await expect(bar).toContainText("1 selected");
  expect(sent.at(-1)).toEqual({
    path: "bulk",
    body: {
      ids: ["page_blog_launch", "page_blog_empty", "page_blog_2026_recap"],
      action: "publish",
    },
  });

  await table.getByRole("checkbox", { name: "Select Pricing" }).click();
  await bar.getByRole("button", { name: "Move to folder" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Folder" }).click();
  await page.getByRole("option", { name: "New folder…" }).click();
  await dialog.getByLabel("New folder").fill("Case Studies");
  await expect(dialog).toContainText("/pricing → /case-studies/pricing");
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("2 pages moved to /case-studies/")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "move",
    body: {
      moves: [
        { id: "page_pricing", slug: "case-studies/pricing" },
        { id: "page_blog_empty", slug: "case-studies/empty" },
      ],
    },
  });
  await expect(bar).toBeHidden();

  await table
    .getByRole("checkbox", { name: "Select every page in /case-studies/" })
    .click();
  await bar.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("2 pages deleted")).toBeVisible();
  await expect(table.getByText("case-studies")).toHaveCount(0);
  await expect(table.getByText("Pricing")).toHaveCount(0);

  // Every page shown, but never the header.
  await table
    .getByRole("checkbox", { name: "Select every page shown" })
    .click();
  await expect(bar).toContainText("3 selected");
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(bar).toBeHidden();
});

test("duplicating a page opens the copy, and a page started in a folder is in it", async ({
  page,
}) => {
  const sent = await stubPages(page, site());
  await page.goto("/admin/pages");
  const table = page.getByRole("table");
  await table.getByRole("row", { name: /Launch/ }).click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByText("Duplicated as /blog/launch-copy")).toBeVisible();
  expect(sent.at(-1)).toEqual({ path: "duplicate", body: "page_blog_launch" });
  await expect(page).toHaveURL(/selected=page_blog_launch-copy/);
  await expect(
    page.getByRole("heading", { name: "Launch (copy)" }),
  ).toBeVisible();

  // The header has no address, so it can't be copied or moved.
  await page.goto("/admin/pages?selected=page_site-header");
  await expect(page.getByRole("heading", { name: "Header" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(0);
  await page.goto("/admin/pages");

  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "New page here" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("New page in /blog/");
  await dialog.getByLabel("Title").fill("Hello World");
  await expect(dialog.getByLabel("Address")).toHaveValue("blog/hello-world");
});

test("a folder asks for a password, says which pages ask, and lets it go (PRD 80, part H)", async ({
  page,
}) => {
  const sent = await stubPages(
    page,
    site().map((item) =>
      // The recap has its own password, which wins over the folder's.
      item.slug === "blog/2026/recap"
        ? { ...item, passwordProtected: true }
        : item,
    ),
  );
  await page.goto("/admin/pages");
  const table = page.getByRole("table");
  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "Ask for a password" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Ask for a password for /blog/");
  await expect(dialog).toContainText("Its 2 pages ask for it");
  await expect(dialog).toContainText(
    "1 page with its own password, or in a folder inside with one, asks for that instead.",
  );
  const field = dialog.getByLabel("Password", { exact: true });
  await expect(field).toBeFocused();

  // Too short is refused before anything is sent.
  await field.fill("abc");
  await field.press("Enter");
  await expect(dialog.getByText("Use at least 4 characters.")).toBeVisible();
  expect(sent).toEqual([]);

  await field.fill("team-only");
  await page.screenshot({
    path: test.info().outputPath("folder-password.png"),
  });
  await dialog.getByRole("button", { name: "Ask for it" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("/blog/ now asks for a password")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "folder-password",
    body: { folder: "blog", password: "team-only" },
  });
  // Home, then the blog folder.
  const blog = table.getByRole("row").nth(2);
  await expect(blog.getByText("Asks for a password")).toBeAttached();
  const launch = table.getByRole("row", { name: /Launch/ });
  await expect(launch.getByText("Password")).toBeVisible();

  // The inspector says whose password a page asks for.
  await launch.click();
  await expect(page.getByText("/blog/'s", { exact: true })).toBeVisible();

  // Moving a page out of the folder says it stops asking.
  await page.getByRole("button", { name: "Move to folder" }).click();
  const move = page.getByRole("dialog");
  await move.getByRole("combobox", { name: "Folder" }).click();
  await page.getByRole("option", { name: "Top level (/)" }).click();
  await expect(move.getByRole("note")).toContainText(
    "/blog/launch won't ask for /blog/'s password. Anyone can see it after the move.",
  );
  await move.getByRole("button", { name: "Cancel" }).click();
  // On a phone the details cover the list's right side, the folder's menu
  // with it: close them, as someone would.
  await page.getByRole("button", { name: "Close details" }).click();

  // Renaming says the password goes with it.
  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "Rename folder" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Its password goes with it.",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .click();

  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "Remove password" }).click();
  const remove = page.getByRole("alertdialog");
  await expect(remove).toContainText(
    "Anyone can see the published page that asks for it at once",
  );
  await remove.getByRole("button", { name: "Remove password" }).click();
  await expect(page.getByText("/blog/ is open to anyone again")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "folder-password",
    body: { folder: "blog", password: null },
  });
  await expect(launch.getByText("Password")).toHaveCount(0);
});

test("a /shop folder made before the store can ask for a password and be renamed out of its way, not into another reserved name (PRD 93)", async ({
  page,
}) => {
  const sent = await stubPages(page, [
    summary("home", { title: "Home" }),
    summary("shop", { title: "Our old shop" }),
    summary("shop/sale", { title: "Sale" }),
  ]);
  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "/shop/ actions" }).click();
  await page.getByRole("menuitem", { name: "Ask for a password" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password", { exact: true }).fill("team-only");
  await dialog.getByRole("button", { name: "Ask for it" }).click();
  await expect(page.getByText("/shop/ now asks for a password")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "folder-password",
    body: { folder: "shop", password: "team-only" },
  });

  await page.getByRole("button", { name: "/shop/ actions" }).click();
  await page.getByRole("menuitem", { name: "Rename folder" }).click();
  const rename = page.getByRole("dialog");
  await rename.getByLabel("Folder").fill("products");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(
    rename.getByText("The app already uses that address"),
  ).toBeVisible();
  expect(sent.at(-1)?.path).toBe("folder-password");
  await rename.getByLabel("Folder").fill("old-shop");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(rename).toBeHidden();
  await expect(page.getByText("Folder renamed to /old-shop/")).toBeVisible();
  const moved = sent.at(-1) as {
    path: string;
    body: { moves: { id: string; slug: string }[]; folder: unknown };
  };
  expect(moved.path).toBe("move");
  expect(moved.body.folder).toEqual({ from: "shop", to: "old-shop" });
  expect(
    moved.body.moves.map((each) => `${each.id} ${each.slug}`).sort(),
  ).toEqual(["page_shop old-shop", "page_shop_sale old-shop/sale"]);
});

test("a page made at /glossary before the glossary says so, and no folder can move there (PRD 96)", async ({
  page,
}) => {
  const sent = await stubPages(page, [
    summary("home", { title: "Home" }),
    summary("glossary/old", { title: "Old glossary" }),
    summary("blog/launch", { title: "Launch" }),
  ]);
  await page.goto("/admin/pages");
  await page
    .getByRole("table")
    .getByText("Old glossary", { exact: true })
    .click();
  await expect(page.getByRole("note")).toHaveText(
    "The glossary now answers at this address; rename or delete this page.",
  );
  // Other pages have no such note.
  await page.getByRole("table").getByText("Launch", { exact: true }).click();
  await expect(page.getByRole("note")).toHaveCount(0);

  // The page's details close first: on a phone they cover the list.
  await page.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("button", { name: "/blog/ actions" }).click();
  await page.getByRole("menuitem", { name: "Rename folder" }).click();
  const rename = page.getByRole("dialog");
  await rename.getByLabel("Folder").fill("glossary");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(
    rename.getByText(
      "The glossary answers at /glossary and every address under it. Pick another address.",
    ),
  ).toBeVisible();
  expect(sent).toEqual([]);
});

test("a page saved as a template starts new pages, and templates are renamed and deleted (PRD 80, part H)", async ({
  page,
}) => {
  const sent = await stubPages(page, site());
  await page.goto("/admin/pages");
  const table = page.getByRole("table");

  // With none saved, New page says how to make one.
  await page.getByRole("button", { name: "New page" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /Blank/ })).toBeChecked();
  await expect(dialog).toContainText("choose Save as template");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await table.getByRole("row", { name: /Pricing/ }).click();
  await page.getByRole("button", { name: "Save as template" }).click();
  dialog = page.getByRole("dialog");
  const name = dialog.getByLabel("Name");
  await expect(name).toHaveValue("Pricing");
  await expect(name).toBeFocused();
  await name.fill("");
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog.getByText("Name the template")).toBeVisible();
  await name.fill("Pricing layout");
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText('Saved "Pricing layout" as a template'),
  ).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "save-template",
    body: { pageId: "page_pricing", name: "Pricing layout" },
  });

  // New page offers it, with its sections, and sends it. (The page's
  // details close first: on a phone they cover the list.)
  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "New page" }).click();
  dialog = page.getByRole("dialog");
  const template = dialog.getByRole("radio", { name: /Pricing layout/ });
  await expect(template).toContainText("Hero");
  await page.screenshot({
    path: test.info().outputPath("new-page-template.png"),
  });
  await dialog.getByLabel("Title").fill("Plans");

  // Renamed and deleted from Manage templates.
  await dialog.getByRole("button", { name: "Manage templates" }).click();
  const manage = page.getByRole("dialog", { name: "Page templates" });
  await manage.getByRole("button", { name: "Rename Pricing layout" }).click();
  await manage.getByLabel("Name").fill("Plans layout");
  await manage.getByLabel("Name").press("Enter");
  await expect(page.getByText('Saved "Plans layout"')).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "update-template",
    body: { id: "template_1", name: "Plans layout" },
  });
  await manage.getByRole("button", { name: "Done" }).click();
  await expect(manage).toBeHidden();

  await dialog.getByRole("radio", { name: /Plans layout/ }).click();
  await dialog.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_plans\/edit/);
  expect(sent.at(-1)).toEqual({
    path: "create",
    body: { title: "Plans", slug: "plans", templateId: "template_1" },
  });

  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "New page" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Manage templates" }).click();
  const again = page.getByRole("dialog", { name: "Page templates" });
  await again.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete template" })
    .click();
  await expect(page.getByText('Deleted "Plans layout"')).toBeVisible();
  expect(sent.at(-1)).toEqual({ path: "delete-template", body: "template_1" });
  await expect(again).toContainText("No templates left.");
});
