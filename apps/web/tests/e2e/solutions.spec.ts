import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// Use-case and integration pages of the site template (PRD 55), served from
// a stubbed API with the template's header and footer.
const now = "2026-11-29T10:00:00.000Z";
const stored = (slug: string) => {
  const page = siteTemplate.find((item) => item.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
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

test("a use-case page walks through the demo and links the docs", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/use-cases/pricing-page-tests");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "A/B test your pricing page, scored on real revenue.",
    }),
  ).toBeVisible();

  // "Try it in the demo" jumps to the steps.
  await page.getByRole("link", { name: "Try it in the demo" }).click();
  await expect(page).toHaveURL(/#demo$/);
  const demo = page.locator("#demo");
  await expect(demo.getByRole("listitem")).not.toHaveCount(0);
  await expect(
    demo.getByRole("heading", { name: "Start a new experiment" }),
  ).toBeVisible();
  await expect(
    demo.getByRole("link", { name: /Open the demo/ }),
  ).toHaveAttribute("href", "/sign-in?demo=1");
  await expect(
    demo.getByRole("link", { name: /A\/B and bandit tests/ }),
  ).toHaveAttribute("href", "/docs/ab-and-bandit-tests");

  // Related pages lead on to the next one.
  await page
    .getByRole("link", { name: /Launch an affiliate programme/ })
    .last()
    .click();
  await expect(page).toHaveURL(/\/use-cases\/affiliate-launch$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "affiliate programme",
  );
  expect(errors).toEqual([]);
});

test("an integration page shows what it connects and how to try it", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/integrations/stripe");
  await expect(
    page.getByRole("heading", { level: 1, name: /Stripe billing/ }),
  ).toBeVisible();
  await expect(page.getByText("Your app + Stripe")).toBeVisible();
  await expect(
    page.getByText("Integration", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.locator("#demo").getByRole("link", { name: /Open the demo/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Read the docs" }),
  ).toHaveAttribute("href", /^\/docs\//);
  await page
    .getByRole("button", { name: "What happens if a webhook arrives twice?" })
    .click();
  await expect(page.getByText(/a redelivered event is ignored/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("the integrations index lists every integration", async ({ page }) => {
  const errors = await site(page);
  await page.goto("/integrations");
  for (const href of [
    "/integrations/stripe",
    "/integrations/slack",
    "/integrations/mcp-clients",
    "/integrations/railway",
  ])
    await expect(page.locator(`main a[href="${href}"]`).first()).toBeVisible();
  expect(errors).toEqual([]);
});
