import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  countInstances,
  instancesByVariant,
  type PageContent,
  siteTemplate,
  templateComponents,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The site template's sample components (PRD 78, parts A2 and B3), as the
// read-only demo account meets them: the about page's cards, hero and
// Let's talk section are their instances, Insert → Components shows them
// with live thumbnails, and Edit component opens one on its own canvas. The
// API is stubbed with the template's own page and components, as a site
// the site patch brought up to the template has them; nothing is written.
const now = "2026-12-03T10:00:00.000Z";
const about = siteTemplate.find((page) => page.slug === "about");
if (!about) throw new Error("The template has no about page");
const content: PageContent = templateContent(about, { sampleSections: true });
const draft = {
  id: "page_about",
  slug: "about",
  title: about.title,
  description: about.description,
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: null,
  content,
};
const components = templateComponents.map(({ id, name, data }) => ({
  id,
  name,
  ...data,
  updatedAt: now,
  updatedBy: null,
  publishedAt: now,
  hasUnpublishedChanges: false,
}));

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

/** The viewer's session and the site's API; returns what was sent. */
async function stubViewer(page: BrowserPage) {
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
  // Anything but a read, to any of the site's APIs.
  const writes: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/") &&
      !["GET", "HEAD", "OPTIONS"].includes(request.method())
    )
      writes.push(`${request.method()} ${url.pathname}`);
  });
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_demo",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_demo",
          name: "Jordan",
          email: "demo@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "viewer",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft], folderPasswords: [] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );
  await page.route(/\/api\/admin\/pages\/page_about\/presence/, (route) =>
    route.fulfill({ json: { people: [], updatedAt: now } }),
  );
  await page.route("**/api/admin/components", (route) =>
    route.fulfill({
      json: {
        components: components.map((component) => ({
          ...component,
          usage: [
            {
              id: draft.id,
              title: draft.title,
              path: "/about",
              instances: countInstances(content, component.id),
              variants: instancesByVariant(content, component.id),
              live: true,
            },
          ],
          elsewhere: {
            liveTests: 0,
            draftTests: 0,
            audiences: 0,
            templates: 0,
          },
        })),
      },
    }),
  );
  await page.route(/\/api\/admin\/components\/[^/]+$/, (route) => {
    const id = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").at(-1) ?? "",
    );
    const component = components.find((each) => each.id === id);
    return component
      ? route.fulfill({ json: component })
      : route.fulfill({
          status: 404,
          json: { error: { code: "NOT_FOUND", message: "Not found" } },
        });
  });
  await page.route(/\/api\/admin\/components\/[^/]+\/presence/, (route) =>
    route.fulfill({ json: { people: [], updatedAt: now } }),
  );
  await page.route(/\/api\/admin\/components\/[^/]+\/versions$/, (route) =>
    route.fulfill({ json: { versions: [] } }),
  );
  return { writes };
}

test("the demo viewer finds the sample components in Insert, and opens one read-only", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Drives the editor's side panels, which a phone folds away",
  );
  const { writes } = await stubViewer(page);
  await page.goto(`/admin/pages/${draft.id}/edit`);
  const canvas = page.locator(".page-editor-frame");
  // The about page's cards, hero and Let's talk, drawn from the components.
  await expect(canvas.getByText("Typed end to end")).toBeVisible();
  await expect(canvas.getByText("Pages without a deploy")).toBeVisible();
  await expect(
    canvas.getByText(/The story behind\s*the WithSeismic Starter/),
  ).toBeVisible();
  await expect(canvas.getByText("Ready to build your product")).toBeVisible();

  // Insert → Components: both, each with its main drawn as a thumbnail.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByText("No components yet")).toHaveCount(0);
  const feature = page.getByRole("button", { name: "Add Feature card" });
  const stat = page.getByRole("button", { name: "Add Stat card" });
  await expect(feature).toBeVisible();
  await expect(stat).toBeVisible();
  await expect(feature.getByText("Checked on the server")).toBeVisible();
  await expect(feature).toContainText("2 variants · On 1 page");
  await expect(stat.getByText("Commission an affiliate earns")).toBeVisible();
  await expect(stat).toContainText("5 variants · On 1 page");
  // Page hero has No mark and Mark: its main hides the mark.
  for (const [name, variants] of [
    ["Let's talk", 2],
    ["Page hero", 3],
  ] as const)
    await expect(
      page.getByRole("button", { name: `Add ${name}` }),
    ).toContainText(`${variants} variants · On 1 page`);
  await feature.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: test.info().outputPath("sample-components-insert.png"),
  });

  // A card on the page is an instance: Edit component opens its canvas,
  // with its variant and something on it.
  await canvas.getByText("Typed end to end").click();
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(panel.getByText("Feature card")).toBeVisible();
  await panel.getByRole("button", { name: "Edit component" }).click();
  const variants = page.getByRole("toolbar", { name: "Variants" });
  await expect(variants).toBeVisible();
  await expect(variants.getByRole("button", { name: "Default" })).toBeVisible();
  await expect(
    variants.getByRole("button", { name: "Highlighted" }),
  ).toBeVisible();
  await expect(canvas.getByText("Checked on the server")).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("sample-components-canvas.png"),
  });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(variants).toBeHidden();
  await expect(canvas.getByText("Typed end to end")).toBeVisible();

  // The hero is an instance too, and its two-line title shows with its
  // line break, in a box a blur can't flatten.
  await canvas.getByText(/The story behind\s*the WithSeismic Starter/).click();
  await expect(panel.getByText("Page hero")).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Title" })).toHaveValue(
    "The story behind\nthe WithSeismic Starter",
  );

  // Looking around wrote nothing.
  expect(writes).toEqual([]);
});
