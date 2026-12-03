import { expect, test } from "@playwright/test";
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// Custom code on the live site (PRD 80). The API is stubbed; the server's
// side, between markers in the HTML, is tested in apps/server.
const now = "2026-11-20T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");

test("site code runs once, each page's own head code swaps as the visitor moves, and the app never runs it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Moves through the desktop header's menu");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  // The dev server's pages carry no consent tag; the server says it's off.
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const slug = path === "/pricing" ? "pricing" : "features/authentication";
      const title = path === "/pricing" ? "Pricing" : "Authentication";
      return route.fulfill({
        json: {
          page: {
            slug,
            title,
            description: title,
            content: starterPageContent(title),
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
          code: {
            siteHead:
              "<script>window.siteRuns = (window.siteRuns || 0) + 1</script>",
            siteBodyEnd: '<div id="chat-widget"></div>',
            pageHead:
              path === "/pricing"
                ? '<meta name="page-code" content="pricing">'
                : "",
          },
        },
      });
    },
  );

  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  const pageCode = page.locator('head meta[name="page-code"]');
  await expect(pageCode).toHaveAttribute("content", "pricing");
  await expect(page.locator("body > #chat-widget")).toHaveCount(1);
  expect(
    await page.evaluate(() => (window as { siteRuns?: number }).siteRuns),
  ).toBe(1);

  // Into another page without a reload: its page code goes, the site's stays.
  await page.getByRole("button", { name: "Features" }).hover();
  await page.getByRole("link", { name: /^Sign-in and accounts/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Authentication" }),
  ).toBeVisible();
  await expect(pageCode).toHaveCount(0);
  await expect(page.locator("body > #chat-widget")).toHaveCount(1);
  expect(
    await page.evaluate(() => (window as { siteRuns?: number }).siteRuns),
  ).toBe(1);

  await page.goBack();
  await expect(pageCode).toHaveAttribute("content", "pricing");
  await expect(pageCode).toHaveCount(1);

  // On into the app: it loads afresh, without the site's code. The page's
  // own Get started goes to sign-up; the header's goes to a site page, the
  // get-started showcase (PRD 106).
  await page
    .getByRole("main")
    .getByRole("link", { name: "Get started" })
    .click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.locator("body > #chat-widget")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as { siteRuns?: number }).siteRuns),
  ).toBeUndefined();
  expect(errors).toEqual([]);
});
