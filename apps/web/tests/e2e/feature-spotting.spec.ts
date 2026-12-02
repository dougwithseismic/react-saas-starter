import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  featureHref,
  liveSummary,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// Feature spotting (PRD 106): `?spot=1`, the footer's switch or the
// Features menu's outlines each feature on the page, names it with a link
// to its page, counts and lists them in a bar, and Escape or Turn off ends
// it, without moving anything on the page. The site's header and footer
// come from the template, around a plain page. The API is stubbed.
const now = "2026-12-02T10:00:00.000Z";
const part = (slug: string, title: string) => {
  const page = siteTemplate.find((row) => row.slug === slug);
  return (
    page && {
      slug,
      title,
      description: "",
      content: templateContent(page),
      publishedAt: now,
    }
  );
};

async function site(page: BrowserPage, path = "/pricing") {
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
          header: part("site-header", "Header"),
          footer: part("site-footer", "Footer"),
        },
      }),
  );
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  return errors;
}

// The footer's sign-up card is the Audience feature.
const audience = liveSummary("audience");
const bar = (page: BrowserPage) =>
  page.getByRole("region", { name: "Feature spotting" });
/** Where an element is on the page, wherever it's scrolled to. */
const onPage = (page: BrowserPage, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      x: box.left + window.scrollX,
      y: box.top + window.scrollY,
      width: box.width,
      height: box.height,
    };
  });

test("?spot=1 outlines the features on the page, lists them, and Escape turns it off without moving the page", async ({
  page,
  isMobile,
}) => {
  test.skip(!audience, "The catalogue lists Audience as live");
  const errors = await site(page, "/pricing?spot=1");
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).getByRole("status")).toContainText(/\d+ features?/);
  await expect(page.locator(".spot-box").first()).toBeAttached();
  const on = await onPage(page, "h1");
  const label = page.locator(".spot-label", { hasText: audience?.name });
  if (isMobile) {
    // On a phone the names would cover what they mark: the list says.
    await expect(label).toBeHidden();
  } else {
    await expect(label).toBeVisible();
    await expect(label).toHaveAttribute(
      "href",
      audience ? featureHref(audience) : "",
    );
  }

  await bar(page).getByRole("button", { name: "List them" }).click();
  const list = bar(page).getByRole("list");
  await expect(list.getByRole("link", { name: "Page editor" })).toBeVisible();
  await expect(
    list.getByRole("link", { name: audience?.name ?? "" }),
  ).toHaveAttribute("href", audience ? featureHref(audience) : "");
  // Show takes the page to it; on a phone the sheet closes so it's seen.
  await list
    .getByRole("listitem")
    .filter({ hasText: audience?.name ?? "" })
    .getByRole("button", { name: /^Show/ })
    .click();
  await expect(page.locator(`[data-spot="audience"]`)).toBeInViewport();
  if (isMobile) await expect(list).toBeHidden();

  // Escape closes the list first, then turns spotting off.
  if (await list.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(bar(page)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  await expect(page.locator(".spot-box")).toHaveCount(0);
  await expect(page).toHaveURL(/\/pricing$/);
  // The outlines were drawn over the page: nothing on it moved.
  expect(await onPage(page, "h1")).toEqual(on);
  expect(errors).toEqual([]);
});

test("the footer's What's built in? switch turns it on and off in the address", async ({
  page,
}) => {
  const errors = await site(page);
  const toggle = page
    .locator(".site-footer")
    .getByRole("switch", { name: "What's built in?" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Nothing of it loads until it's on.
  await expect(bar(page)).toHaveCount(0);

  await toggle.click();
  await expect(page).toHaveURL(/\?spot=1$/);
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(bar(page)).toBeVisible();
  // The bar never covers the end of the page: there's room under it.
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const switchBox = await toggle.boundingBox();
  const barBox = await bar(page).boundingBox();
  expect(switchBox && barBox && switchBox.y + switchBox.height).toBeLessThan(
    barBox?.y ?? 0,
  );

  await bar(page).getByRole("button", { name: "Turn off" }).click();
  await expect(bar(page)).toBeHidden();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(errors).toEqual([]);
});

test("the Features menu turns it on, and its Escape closes the menu before spotting", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The drawer replaces the mega menu on phones");
  const errors = await site(page);
  const features = page.getByRole("button", { name: "Features" });
  await features.click();
  await expect(features).toHaveAttribute("aria-expanded", "true");
  const toggle = page
    .locator(".nav-fm")
    .getByRole("switch", { name: "What's built in?" });
  await expect(toggle).toBeInViewport();
  await toggle.click();
  await expect(page).toHaveURL(/\?spot=1$/);
  await expect(bar(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(features).toHaveAttribute("aria-expanded", "false");
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  expect(errors).toEqual([]);
});
