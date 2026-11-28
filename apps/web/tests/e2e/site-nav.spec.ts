import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// The site header from the template, around a plain page. The API is stubbed.
const now = "2026-11-20T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");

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
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: headerPage && {
            slug: "site-header",
            title: "Header",
            description: "",
            content: templateContent(headerPage),
            publishedAt: now,
          },
          footer: null,
        },
      }),
  );
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  return errors;
}

test("the header's mega menus open on hover, switch, and close on Escape", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The drawer replaces the mega menu on phones");
  const errors = await site(page);
  const product = page.getByRole("button", { name: "Product" });
  const auth = page.getByRole("link", { name: /Authentication/ });

  await expect(product).toHaveAttribute("aria-expanded", "false");
  await product.hover();
  await expect(product).toHaveAttribute("aria-expanded", "true");
  await expect(auth).toBeVisible();
  await expect(auth).toHaveAttribute("href", "/features/authentication");
  await expect(page.getByRole("link", { name: /All features/ })).toBeVisible();

  await page.getByRole("button", { name: "Resources" }).hover();
  await expect(
    page.getByRole("link", { name: /Deploy to Railway/ }),
  ).toBeVisible();
  await expect(auth).toBeHidden();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Resources" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // From the keyboard: ArrowDown opens a menu and moves into it.
  await product.focus();
  await page.keyboard.press("ArrowDown");
  await expect(auth).toBeFocused();
  expect(errors).toEqual([]);
});

test("on phones the drawer folds each menu open", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Desktop shows the mega menu");
  const errors = await site(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  const product = page.getByRole("button", { name: "Product" });
  await expect(product).toHaveAttribute("aria-expanded", "false");
  await product.click();
  await expect(product).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("link", { name: /Authentication/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Pricing", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close menu" }).click();
  await expect(product).toBeHidden();
  expect(errors).toEqual([]);
});

test("an old address of a renamed page lands on its new one, keeping the query", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const sitePage = (slug: string, title: string) => ({
    page: {
      slug,
      title,
      description: title,
      content: starterPageContent(title),
      publishedAt: now,
    },
    header: null,
    footer: null,
  });
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      if (path === "/team")
        return route.fulfill({ json: sitePage("team", "Team") });
      if (path === "/not-found")
        return route.fulfill({ json: sitePage("not-found", "Not found") });
      return route.fulfill({
        status: 404,
        json: {
          error: { code: "NOT_FOUND", message: "That page doesn't exist" },
        },
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/pages/moved",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: { to: path === "/about" ? "/team" : null },
      });
    },
  );
  await page.goto("/about?utm_source=mail");
  await expect(
    page.getByRole("heading", { level: 1, name: "Team" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/team\?utm_source=mail$/);

  // An address that was never a page still says so.
  await page.goto("/nowhere");
  await expect(
    page.getByRole("heading", { level: 1, name: "Not found" }),
  ).toBeVisible();
});
