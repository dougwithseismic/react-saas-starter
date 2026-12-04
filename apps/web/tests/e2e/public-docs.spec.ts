import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type DocPage,
  type DocSummary,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

// Public docs (PRD 40) from a stubbed API: the index, its search, a doc with
// the sidebar and contents, and moving between docs.
const now = "2026-11-29T10:00:00.000Z";
const part = (slug: string) => {
  const found = siteTemplate.find((item) => item.slug === slug);
  if (!found) throw new Error(`No template page ${slug}`);
  return {
    slug,
    title: found.title,
    description: found.description ?? "",
    content: templateContent(found),
    publishedAt: now,
  };
};
const summary = (
  slug: string,
  title: string,
  section: string,
  order: number,
): DocSummary => ({
  slug,
  title,
  summary: `What to know about ${title.toLowerCase()}.`,
  section,
  order,
  updatedAt: now,
});
const docs = [
  summary("introduction", "What's in the starter", "Get started", 1),
  summary("run-locally", "Run it locally", "Get started", 2),
  summary("billing", "Plans and billing", "Billing", 20),
];
const sections = [
  { name: "Get started", docs: docs.slice(0, 2) },
  { name: "Billing", docs: docs.slice(2) },
];
const filler = Array.from(
  { length: 6 },
  (_, i) =>
    `Paragraph ${i + 1} explains a detail at some length so the page scrolls.`,
).join("\n\n");
const markdown = (title: string) =>
  `${title} in short.\n\n## Before you start\n\n${filler}\n\n## Set it up\n\n${filler}\n\n## Test mode\n\nUse a test card in test mode.\n\n${filler}`;
const pageFor = (slug: string): DocPage | null => {
  const at = docs.findIndex((doc) => doc.slug === slug);
  const doc = docs[at];
  if (!doc) return null;
  return {
    doc: { ...doc, markdown: markdown(doc.title), headings: [], source: "" },
    sections,
    previous: docs[at - 1] ?? null,
    next: docs[at + 1] ?? null,
  };
};

async function site(page: BrowserPage) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: part("home"),
          header: part("site-header"),
          footer: part("site-footer"),
          experiments: [],
        },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/docs"),
    (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/docs")
        return route.fulfill({
          json: { sections, updatedAt: "2026-11-28T16:30:00.000Z" },
        });
      if (url.pathname === "/api/docs/changes")
        return route.fulfill({
          json: {
            updatedAt: "2026-11-28T16:30:00.000Z",
            changes: [
              {
                slug: "billing",
                title: "Plans and billing",
                section: "Billing",
                date: "2026-11-28T16:30:00.000Z",
                line: "Plans include usage",
                added: false,
              },
            ],
          },
        });
      if (url.pathname === "/api/docs/search") {
        const q = (url.searchParams.get("q") ?? "").toLowerCase();
        const results = q.includes("test card")
          ? [
              {
                slug: "billing",
                title: "Plans and billing",
                section: "Billing",
                heading: { depth: 2, text: "Test mode", id: "test-mode" },
                excerpt: "Use a test card in test mode.",
                matches: 1,
              },
            ]
          : [];
        return route.fulfill({ json: { results } });
      }
      const found = pageFor(url.pathname.split("/").pop() ?? "");
      return found
        ? route.fulfill({ json: found })
        : route.fulfill({
            status: 404,
            json: { error: { message: "No doc with that slug" } },
          });
    },
  );
  return errors;
}

test("a visitor sees when the docs changed and what changed", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/docs");
  await expect(page.getByText("Last changed 28 Nov 2026")).toBeVisible();
  await page.getByRole("link", { name: "What changed", exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/changes$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "What changed in the docs" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Follow in a feed reader" }),
  ).toHaveAttribute("href", "/docs/changes/rss.xml");
  await page.getByRole("link", { name: /Plans and billing/ }).click();
  await expect(page).toHaveURL(/\/docs\/billing$/);
  expect(errors).toEqual([]);
});

test("a visitor searches the docs and lands on the matching section", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/docs");
  await expect(
    page.getByRole("heading", { level: 1, name: "How the starter works" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Get started" }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search 3 docs" })
    .fill("test card");
  await expect(page).toHaveURL(/\?q=test\+card$/);
  const result = page.getByRole("link", { name: /Plans and billing/ });
  await expect(result).toContainText("Use a test card in test mode.");
  await expect(result.locator("mark").first()).toHaveText(/test/i);
  await result.click();
  await expect(page).toHaveURL(/\/docs\/billing#test-mode$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Plans and billing" }),
  ).toBeVisible();

  await page.goto("/docs?q=nothing%20matches");
  await expect(
    page.getByText("No docs mention “nothing matches”"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show every doc" }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Billing" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a doc shows every doc beside it and leads to the next", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/docs/run-locally");
  await expect(
    page.getByRole("heading", { level: 1, name: "Run it locally" }),
  ).toBeVisible();
  const wide = test.info().project.name === "desktop";
  if (!wide) await page.getByText("All docs · Get started").click();
  const nav = page
    .getByRole("navigation", { name: "All docs", exact: true })
    .filter({
      visible: true,
    });
  await expect(
    nav.getByRole("link", { name: "Run it locally" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link")).toHaveCount(3);
  if (wide) {
    const contents = page.getByRole("navigation", { name: "On this page" });
    await expect(contents.getByRole("link")).toHaveCount(3);
    // "/" jumps to the sidebar's search.
    await page.locator("main h1").click();
    await page.keyboard.press("/");
    await expect(
      page.getByRole("searchbox", { name: "Search the docs" }).filter({
        visible: true,
      }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
  }

  const pager = page.getByRole("navigation", {
    name: "Previous and next docs",
  });
  await expect(pager).toContainText("What's in the starter");
  await pager.getByRole("link", { name: /Plans and billing/ }).click();
  await expect(page).toHaveURL(/\/docs\/billing$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Plans and billing" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a doc that isn't there offers the docs and a search", async ({
  page,
}) => {
  await site(page);
  await page.goto("/docs/missing");
  await expect(
    page.getByRole("heading", { level: 1, name: "That doc isn't here" }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search the docs" })
    .fill("test card");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/docs\?q=test\+card$/);
  await expect(
    page.getByRole("link", { name: /Plans and billing/ }),
  ).toBeVisible();
});
