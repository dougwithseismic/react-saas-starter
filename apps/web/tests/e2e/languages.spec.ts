import {
  type Page as BrowserPage,
  expect,
  type Route,
  test,
} from "@playwright/test";
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Localised site pages (PRD 54). The API is stubbed; the routes, audit and
// sitemap are tested against a database in apps/server.
const now = "2026-11-29T10:00:00.000Z";
const footerPage = siteTemplate.find((page) => page.slug === "site-footer");

async function signedInAdmin(page: BrowserPage) {
  await stubShell(page);
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 0,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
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
  // The agent tool that saves translations, off as it starts.
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "save_page_translation",
            title: "Save a page translation",
            description: "Saves a translation draft.",
            audience: "admin",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, destructiveHint: false },
            enabled: false,
            mode: "off",
            writes: true,
            defaultDescription: "Saves a translation draft.",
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
}

test("an admin adds a language and makes it the second one", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  await page.route("**/api/admin/site/settings", (route) =>
    route.fulfill({
      json: {
        name: "",
        summary: "",
        shareImage: "",
        robots: "",
        googleVerification: "",
        updatedAt: null,
        defaults: { name: "Acme", summary: "" },
      },
    }),
  );
  await page.route("**/api/admin/site/redirects*", (route) =>
    route.fulfill({ json: [] }),
  );
  let languages = {
    defaultLanguage: "en",
    languages: [] as string[],
    updatedAt: null as string | null,
  };
  const saves: unknown[] = [];
  await page.route("**/api/admin/site/languages", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      languages = { ...body, updatedAt: now };
    }
    await route.fulfill({ json: languages });
  });

  await page.goto("/admin/site/languages");
  await expect(page.getByText("None yet. Add one to translate")).toBeVisible();
  await expect(page.getByLabel("Default language")).toContainText("English");

  await page.getByLabel("Add a language").click();
  await page.getByRole("option", { name: "French · Français" }).click();
  await page.getByRole("button", { name: "Add language" }).click();
  await expect(page.getByText(/French added/)).toBeVisible();
  const list = page.getByRole("list", { name: "Other languages" });
  await expect(list).toContainText("French");
  await expect(list).toContainText("/fr/…");
  expect(saves).toEqual([{ defaultLanguage: "en", languages: ["fr"] }]);
  if (test.info().project.name === "desktop")
    await page.screenshot({
      path: test.info().outputPath("site-languages.png"),
      fullPage: true,
    });

  // Removing one keeps its translations.
  await page.getByRole("button", { name: "Remove French" }).click();
  await expect(page.getByText(/Its translations are kept/)).toBeVisible();
  expect(saves.at(-1)).toEqual({ defaultLanguage: "en", languages: [] });
  expect(errors).toEqual([]);
});

test("an admin translates a page by hand and publishes it at /fr", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  const source = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "Plans",
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Pricing"),
  };
  const { description: _d, content: _c, ...summary } = source;
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [summary] } }),
  );
  await page.route("**/api/admin/pages/page_1", (route) =>
    route.fulfill({ json: source }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: ["fr"], updatedAt: now },
    }),
  );
  let translation: Record<string, unknown> | null = null;
  const patches: Record<string, unknown>[] = [];
  const base = "/api/admin/pages/page_1/translations";
  await page.route(
    (url) => url.pathname.startsWith(base),
    async (route: Route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      if (path === base && method === "POST") {
        expect(request.postDataJSON()).toEqual({ language: "fr" });
        translation = {
          pageId: "page_1",
          language: "fr",
          title: source.title,
          description: source.description,
          content: source.content,
          status: "draft",
          hasUnpublishedChanges: true,
          publishedAt: null,
          updatedAt: now,
          updatedBy: "user_e2e",
        };
        return route.fulfill({ status: 201, json: translation });
      }
      if (path === base) {
        const { content: _x, description: _y, ...item } = translation ?? {};
        return route.fulfill({
          json: { translations: translation ? [item] : [] },
        });
      }
      if (path === `${base}/fr/publish`) {
        translation = {
          ...translation,
          status: "published",
          hasUnpublishedChanges: false,
          publishedAt: now,
        };
        return route.fulfill({ json: translation });
      }
      if (path === `${base}/fr` && method === "PATCH") {
        const body = request.postDataJSON();
        patches.push(body);
        translation = { ...translation, ...body, hasUnpublishedChanges: true };
        return route.fulfill({ json: translation });
      }
      if (path === `${base}/fr` && translation)
        return route.fulfill({ json: translation });
      return route.fulfill({
        status: 404,
        json: { error: { message: "No such translation" } },
      });
    },
  );

  await page.goto("/admin/pages?selected=page_1");
  const french = page
    .getByRole("list", { name: "Translations" })
    .getByRole("listitem", { name: "French" });
  await expect(french).toContainText("Not translated");
  await french.getByRole("button", { name: "Translate" }).click();

  // The editor opens on the French copy.
  await expect(page).toHaveURL(/\/admin\/pages\/page_1\/edit\?language=fr/);
  const heading = page.locator('h1[data-block="text"]');
  await expect(heading).toHaveText("Pricing");
  await expect(page.getByRole("status")).toHaveText("Saved");
  if (test.info().project.name === "desktop") {
    await expect(page.getByText("/fr/pricing").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Language: French" }),
    ).toBeVisible();
    // A connected agent translates; the panel hands over a prompt and the
    // connect command, and says the save tool is off.
    await expect(page.getByText("Translate with an agent")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Copy the prompt" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Admin → Agents" }),
    ).toBeVisible();
    await page.getByText("Connect Claude Code").click();
    await expect(
      page.getByRole("button", { name: "Copy the Claude Code command" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Account → Tokens" }),
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("translation-editor.png"),
    });
  }

  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Tarifs simples");
  await page.keyboard.press("Escape");
  await expect(heading).toHaveText("Tarifs simples");
  await expect.poll(() => patches.length).toBeGreaterThan(0);
  const saved = patches.at(-1) as {
    content: Record<string, { props: { text?: string } }>;
  };
  expect(
    Object.values(saved.content).some(
      (node) => node.props.text === "Tarifs simples",
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "View live" })).toHaveAttribute(
    "href",
    "/fr/pricing",
  );
  expect(errors).toEqual([]);
});

function sitePage(path: string, languages: "two" | "one") {
  const french = path.startsWith("/fr");
  return {
    page: {
      slug: "pricing",
      title: french ? "Tarifs" : "Pricing",
      description: french ? "Nos formules" : "Our plans",
      content: starterPageContent(french ? "Tarifs" : "Pricing"),
      publishedAt: now,
    },
    header: null,
    footer: footerPage && {
      slug: "site-footer",
      title: "Footer",
      description: "",
      content: templateContent(footerPage),
      publishedAt: now,
    },
    experiments: [],
    personalised: false,
    language: french ? "fr" : "en",
    path,
    ...(languages === "two"
      ? {
          alternates: [
            { language: "en", path: "/pricing", isDefault: true },
            { language: "fr", path: "/fr/pricing", isDefault: false },
          ],
        }
      : {}),
  };
}

async function publicSite(page: BrowserPage, languages: "two" | "one") {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      if (path !== "/pricing" && path !== "/fr/pricing")
        return route.fulfill({
          status: 404,
          json: { error: { message: "Not found" } },
        });
      return route.fulfill({ json: sitePage(path, languages) });
    },
  );
}

const siteLanguageStored = (page: BrowserPage) =>
  page.evaluate(() => {
    const raw = localStorage.getItem("ui-preferences");
    return raw ? (JSON.parse(raw).state?.siteLanguage ?? null) : null;
  });

test("a translated page says its language, links the others and switches", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await publicSite(page, "two");
  await page.goto("/fr/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tarifs" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/fr\/pricing$/,
  );
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    /\/pricing$/,
  );
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
    "href",
    /\/pricing$/,
  );

  const switcher = page.getByRole("navigation", { name: "Language" });
  await switcher.scrollIntoViewIfNeeded();
  if (test.info().project.name === "desktop")
    await switcher.screenshot({
      path: test.info().outputPath("language-switcher.png"),
    });
  await expect(
    switcher.getByRole("link", { name: "Français" }),
  ).toHaveAttribute("aria-current", "page");
  await switcher.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/:\d+\/pricing$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(switcher.getByRole("link", { name: "English" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // Checkout follows the visitor's language only from a translated page.
  await expect.poll(() => siteLanguageStored(page)).toBeNull();
  await page.goto("/fr/pricing");
  await expect.poll(() => siteLanguageStored(page)).toBe("fr");
  expect(errors).toEqual([]);
});

test("with one language there is no switcher", async ({ page }) => {
  await publicSite(page, "one");
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  // The footer renders with the page, from the same answer.
  await expect(page.getByRole("navigation", { name: "Language" })).toHaveCount(
    0,
  );
  await expect(page.locator("link[hreflang]")).toHaveCount(0);
});
