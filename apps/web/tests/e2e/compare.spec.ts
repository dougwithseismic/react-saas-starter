import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// The comparison, alternatives and case study pages of the site template,
// served from a stubbed API with the template's header and footer.
const now = "2026-11-29T10:00:00.000Z";
const template = (slug: string) => {
  const page = siteTemplate.find((item) => item.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return page;
};
const stored = (slug: string) => {
  const page = template(slug);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description ?? "",
    content: templateContent(page),
    publishedAt: now,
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
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: {
          page: stored((path ?? "/").slice(1)),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      });
    },
  );
  return errors;
}

test("a comparison shows every row and narrows to where the two differ", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/compare/starter-vs-building-it-yourself");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /The starter vs building it yourself/,
    }),
  ).toBeVisible();
  const table = page.getByRole("table", {
    name: "The starter compared with Building it yourself",
  });
  const rows = table.getByRole("row");
  await expect(rows).toHaveCount(12); // the header and 11 rows
  await expect(table.getByText("Weeks of work")).toBeVisible();

  await page.getByRole("button", { name: /Where they differ \(10\)/ }).click();
  await expect(rows).toHaveCount(11);
  await expect(
    table.getByRole("rowheader", { name: /yours to change and keep/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "The starter is ahead on 8, Building it yourself on 2. The other one is the same on both.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "All 11" }).click();
  await expect(rows).toHaveCount(12);

  await expect(
    page.getByRole("heading", { name: "Build it yourself if…" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("the alternatives page ranks the options and marks ours", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/alternatives");
  const options = page.locator("ol > li");
  await expect(options).toHaveCount(5);
  await expect(options.first()).toContainText("That's us");
  await expect(options.first()).toContainText("Selling a product soon");
  await options
    .last()
    .getByRole("link", { name: /Compare it/ })
    .click();
  await expect(page).toHaveURL(/\/compare\/starter-vs-building-it-yourself$/);
  expect(errors).toEqual([]);
});

test("a case study shows its figures, chapters and quote", async ({ page }) => {
  const errors = await site(page);
  await page.goto("/customers/this-site");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "How this site runs on the starter it sells",
    }),
  ).toBeVisible();
  for (const chapter of ["The problem", "What we did", "The result"])
    await expect(
      page.getByRole("heading", { level: 2, name: chapter }),
    ).toBeVisible();
  await expect(
    page.locator("#main-content").getByText("Railway", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("blockquote")).toContainText("never with a deploy");
  // Only the editor says a story is waiting for approval.
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(errors).toEqual([]);
});
