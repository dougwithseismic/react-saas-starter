import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { buildContent, type PageSummary } from "@repo/contracts";
import { stubShell } from "./shell";

// Agents import an existing site (PRD 66). The API is stubbed: these runs
// prove the "Imported" marker, the "Import with an agent" handoff, the
// one-step redirect and the editor's flag on images still on the old site.
// The tools, validation and redirect rules are tested against a database
// in apps/server.
const now = "2026-11-29T10:00:00.000Z";
const oldSite = "https://www.old-site.example";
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
        pages: 2,
        publishedPages: 1,
      },
    }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "import_page",
            title: "Import a page",
            description: "Recreates a page of the old site as a draft.",
            audience: "admin",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, destructiveHint: false },
            enabled: false,
            mode: "off",
            writes: true,
            defaultDescription: "Recreates a page of the old site as a draft.",
            descriptionOverride: null,
            calls: 0,
            errors: 0,
            lastCalledAt: null,
            updatedAt: null,
          },
        ],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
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

const summary = (change: Partial<PageSummary> & { id: string }) =>
  ({
    slug: change.id,
    title: change.id,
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

const imported = summary({
  id: "page_about",
  slug: "about",
  title: "About us",
  status: "draft",
  hasUnpublishedChanges: true,
  publishedAt: null,
  draftedByAgent: true,
  importedFrom: `${oldSite}/company/about-us/`,
});
const pages = [imported, summary({ id: "pricing", title: "Pricing" })];
const content = buildContent(
  [
    {
      block: "PageHero",
      props: {
        variant: "plain",
        title: "About us",
      },
    },
    {
      block: "ImageCallout",
      props: {
        image: { src: `${oldSite}/images/team-photo.jpg`, alt: "The team" },
        title: "Meet the team",
        text: "Twelve people in two cities.",
      },
    },
    {
      block: "LetsTalk",
      props: {
        image: {
          src: "https://cdn.prod.website-files.com/5f2a/office.jpg",
          alt: "Our office",
        },
        title: "Let's talk",
        cta: { label: "Contact us", href: "/contact" },
      },
    },
  ],
  { nav: "light" },
);

test("an imported page is marked, and its old address redirects in one step", async ({
  page,
}) => {
  const redirects: {
    from: string;
    to: string;
    title: string;
    createdAt: string;
  }[] = [];
  const posted: string[] = [];
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages } }),
  );
  await page.route("**/api/admin/site/redirects", (route) =>
    route.fulfill({ json: redirects }),
  );
  await page.route("**/api/admin/pages/page_about/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  await page.route("**/api/admin/pages/page_about/import-redirect", (route) => {
    posted.push(route.request().method());
    redirects.push({
      from: "/company/about-us",
      to: "/about",
      title: "About us",
      createdAt: now,
    });
    return route.fulfill({ json: { from: "/company/about-us", to: "/about" } });
  });

  await page.goto("/admin/pages");
  const table = page.getByRole("table");
  const about = table.getByRole("row", { name: /About us/ });
  await expect(about.getByText("Imported", { exact: true })).toBeVisible();
  await expect(
    about.getByTitle(`Imported from ${imported.importedFrom}`),
  ).toBeVisible();
  await expect(
    table.getByRole("row", { name: /Pricing/ }).getByText("Imported"),
  ).toHaveCount(0);
  // The agent marker gives way to the import marker.
  await expect(about.getByText("Agent", { exact: true })).toHaveCount(0);
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("pages-imported.png"),
  });

  // The details say where it came from and offer the redirect.
  await about.click();
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(
    details.getByRole("link", {
      name: "www.old-site.example/company/about-us/",
    }),
  ).toHaveAttribute("href", imported.importedFrom as string);
  await expect(
    details.getByText("/company/about-us", { exact: true }),
  ).toBeVisible();
  await details
    .getByRole("button", { name: "Redirect the old address" })
    .click();
  await expect(
    page.getByText(
      "/company/about-us will redirect to /about once you publish",
    ),
  ).toBeVisible();
  await expect(
    details.getByText("/company/about-us redirects here once you publish."),
  ).toBeVisible();
  expect(posted).toEqual(["POST"]);
});

test("Import with an agent hands over the prompt and the connect command", async ({
  page,
  isMobile,
}) => {
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages } }),
  );
  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "Import with an agent" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Import your site with an agent",
  });
  await expect(dialog).toContainText("Import my current site into this one.");
  await dialog
    .getByLabel("Your current site")
    .fill("https://www.old-site.example");
  await expect(dialog).toContainText(
    "Import my current site at https://www.old-site.example into this one.",
  );
  await expect(dialog).toContainText("Call list_blocks once");
  await expect(dialog).toContainText("Don't publish anything");
  // The tool is off: the panel says where to turn it on.
  await expect(dialog.getByText("import_page", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Off", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "Admin → Agents" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Copy the prompt" }),
  ).toBeVisible();
  await dialog.getByText("Connect Claude Code").click();
  await expect(dialog).toContainText("claude mcp add --transport http");
  await page.screenshot({
    animations: "disabled",
    path: test
      .info()
      .outputPath(`import-agent-panel${isMobile ? "-mobile" : ""}.png`),
  });
});

test("an empty site offers the import beside New page", async ({ page }) => {
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.goto("/admin/pages");
  const empty = page.getByRole("cell", { name: /No pages yet/ });
  await expect(empty).toContainText("bring your current site over");
  await empty.getByRole("button", { name: "Import with an agent" }).click();
  await expect(
    page.getByRole("dialog", { name: "Import your site with an agent" }),
  ).toBeVisible();
});

test("the editor lists images still on the old site", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The editor is a desktop tool");
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages } }),
  );
  await page.route("**/api/admin/pages/page_about", (route) =>
    route.fulfill({ json: { ...imported, description: "", content } }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.goto("/admin/pages/page_about/edit");
  await expect(
    page.getByTitle(`Imported from ${imported.importedFrom}`),
  ).toBeVisible();
  const flag = page.getByRole("region", { name: "Images on the old site" });
  await flag.getByRole("button", { name: "2 images on other sites" }).click();
  await expect(flag).toContainText(
    "These still load from the old site or its image host",
  );
  // The old host and its CDN (Webflow's here) both count.
  await expect(
    flag.getByRole("button", {
      name: /office\.jpg.*cdn\.prod\.website-files\.com/,
    }),
  ).toBeVisible();
  await expect(
    flag.getByRole("button", {
      name: /team-photo\.jpg.*www\.old-site\.example/,
    }),
  ).toBeVisible();
  await flag.getByRole("button", { name: /team-photo\.jpg/ }).click();
  // Choosing one selects its layer, whose panel holds the address.
  await expect(
    page.getByRole("navigation", { name: "Selected layer's parents" }),
  ).toContainText("Image call-out");
});
