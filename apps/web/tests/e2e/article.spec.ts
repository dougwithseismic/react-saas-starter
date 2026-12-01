import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type PageContent,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

// The Article block (PRD 39): Markdown written in the page editor, on the
// template's guide about it, served from a stubbed API.
const now = "2026-11-29T10:00:00.000Z";
const slug = "guides/write-an-article";
const template = (name: string) => {
  const page = siteTemplate.find((item) => item.slug === name);
  if (!page) throw new Error(`No template page ${name}`);
  return page;
};
const stored = (name: string, content = templateContent(template(name))) => ({
  slug: name,
  title: template(name).title,
  description: template(name).description ?? "",
  content,
  publishedAt: now,
});

/** The guide's content with its Markdown changed. */
function withMarkdown(change: (markdown: string) => string): PageContent {
  const content = structuredClone(templateContent(template(slug)));
  for (const node of Object.values(content))
    if (node.type.resolvedName === "Article")
      node.props.markdown = change(String(node.props.markdown));
  return content;
}

async function site(page: BrowserPage, content?: PageContent) {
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
          page: stored(slug, content),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      }),
  );
  return errors;
}

test("an article reads as formatted text with its contents beside it", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto(`/${slug}`);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Write a long post in the page editor",
    }),
  ).toBeVisible();
  await expect(page.getByText(/^\d+ min read$/)).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Write it as it will look" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("a pull quote");
  await expect(page.locator("blockquote")).toContainText("Write the answer");

  const wide = test.info().project.name === "desktop";
  const contents = page
    .getByRole("navigation", { name: "On this page" })
    .filter({ visible: true });
  if (!wide) {
    // Narrower screens fold the list above the text.
    await page.getByText("On this page · 4 sections").click();
  }
  await expect(contents.getByRole("link")).toHaveCount(4);
  await contents.getByRole("link", { name: "Publish" }).click();
  await expect(page).toHaveURL(/#publish$/);
  expect(errors).toEqual([]);
});

test("HTML in an article's Markdown is never rendered", async ({ page }) => {
  const errors = await site(
    page,
    withMarkdown(
      (markdown) =>
        `<script>window.__article = 1</script>\n\n<b id="raw">bold</b> and <img src=x onerror="window.__article = 2">\n\n${markdown}`,
    ),
  );
  await page.goto(`/${slug}`);
  await expect(
    page.getByRole("heading", { level: 2, name: "Add the block" }),
  ).toBeVisible();
  expect(await page.evaluate(() => "__article" in window)).toBe(false);
  await expect(page.locator("#raw")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an admin writes the article and the canvas shows it as they type", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Layers and Style panels need a wide screen",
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
  let draft = {
    id: "page_article",
    slug,
    title: template(slug).title,
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: templateContent(template(slug)),
  };
  await page.route("**/api/admin/pages", (route) => {
    const { description: _d, content: _c, ...summary } = draft;
    return route.fulfill({ json: { pages: [summary] } });
  });
  const saves: { content?: PageContent }[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body };
    }
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /^Article/ })
    .click();
  // The panel's field shows the Markdown formatted (PRD 97).
  const box = page.getByRole("textbox", { name: "Article" });
  await expect(
    box.getByRole("heading", { level: 2, name: "Add the block" }),
  ).toBeVisible();
  await expect(
    page.getByText(/^[\d,]+ words · \d+ min read · 4 sections$/),
  ).toBeVisible();
  // Opening it, and clicking into it, changes nothing: no save, no undo step.
  await box.click();
  await page.waitForTimeout(600);
  expect(saves).toEqual([]);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // The Style panel is narrow: the toolbar fits without scrolling, the
  // less-used tools are under More, and headings are sized to the field.
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  expect(
    await toolbar
      .locator(".rich-text-tools")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await expect(toolbar.getByRole("button", { name: "Italic" })).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: "Table", exact: true }),
  ).toBeHidden();
  await toolbar.getByRole("button", { name: "More formatting" }).click();
  await expect(
    page.getByRole("menu").getByRole("menuitem", { name: /^Numbered list/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  // Focus comes back to the text a task after the menu goes.
  await expect(box).toBeFocused();
  const heading = box.getByRole("heading", { level: 2 }).first();
  expect(
    await heading.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).fontSize),
    ),
  ).toBeLessThan(24);
  expect(saves).toEqual([]);

  // To the end of the text, out of its closing quote, and a new section.
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
  );
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Questions");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ask us anything.");
  const body = page.locator(".page-editor-frame .answer-body");
  await expect(
    body.getByRole("heading", { level: 2, name: "Questions" }),
  ).toBeVisible();
  await expect(
    body.locator("p", { hasText: "Ask us anything." }),
  ).toBeVisible();
  await expect
    .poll(() =>
      saves.some((save) =>
        Object.values(save.content ?? {}).some((node) =>
          String(node.props.markdown ?? "").endsWith("Ask us anything."),
        ),
      ),
    )
    .toBe(true);
});
