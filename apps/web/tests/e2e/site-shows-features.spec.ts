import { expect, type Page, test } from "@playwright/test";
import {
  defaultMembersHome,
  featureByKey,
  featureHref,
  newsletterPath,
  sitemap,
} from "@repo/contracts";
import { stored, stub } from "./clip-fixtures";

// The site shows itself off (PRD 106, part B): the community on the home
// page, the newsletter in the header's Resources menu and the footer, and
// members' home's own feature page, from the template. The API is stubbed.

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** `stub`, with the template's footer too. */
async function withFooter(page: Page) {
  await stub(page);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const slug = path === "/" ? "home" : (path ?? "/").slice(1);
      return route.fulfill({
        json: {
          page: stored(slug),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
          personalised: false,
          media: {},
        },
      });
    },
  );
}

test("the home page shows the community, and a free account comes back to it", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await stub(page);
  await page.goto("/");
  const heading = page.getByRole("heading", {
    name: "Ask, share and hear from the team",
  });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toBeVisible();
  const section = page.locator("section", { has: heading });
  await expect(
    section.getByRole("link", { name: "Join with a free account" }),
  ).toHaveAttribute(
    "href",
    `${sitemap.signUp}?redirect=${encodeURIComponent(sitemap.community)}`,
  );
  await expect(
    section.getByRole("link", { name: "How it works" }),
  ).toHaveAttribute("href", "/features/community");
  // Its mark is the band under it.
  await expect(
    page.getByRole("link", { name: /Built with Community/ }),
  ).toHaveAttribute("href", "/features/community");
  expect(errors).toEqual([]);
});

test("the header's Resources menu and the footer link the newsletter", async ({
  page,
  isMobile,
}) => {
  const errors = watchErrors(page);
  await withFooter(page);
  await page.goto("/pricing");
  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Resources" }).click();
  } else {
    await page.getByRole("button", { name: "Resources" }).hover();
  }
  // The Features menu links the newsletter's feature page; Resources links
  // the newsletter itself.
  await expect(
    page
      .getByRole("link", { name: /^Newsletter/ })
      .filter({ hasText: "Every issue on the web" }),
  ).toHaveAttribute("href", newsletterPath);
  if (isMobile) await page.getByRole("button", { name: "Close menu" }).click();
  else await page.keyboard.press("Escape");
  await expect(
    page.getByRole("contentinfo").locator(`a[href="${newsletterPath}"]`),
  ).toHaveText("Newsletter");
  expect(errors).toEqual([]);
});

test("members' home has its own feature page, whose Try it makes an account that lands there", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const home = featureByKey("members-home");
  if (!home) throw new Error("No members' home feature");
  await stub(page);
  await page.goto(featureHref(home));
  await expect(
    page.locator(".fh").getByRole("heading", { level: 1, name: home.name }),
  ).toBeVisible();
  await expect(
    page.locator("#demo").getByRole("link", { name: "Make a free account" }),
  ).toHaveAttribute(
    "href",
    `${sitemap.signUp}?redirect=${encodeURIComponent(defaultMembersHome.path)}`,
  );
  expect(errors).toEqual([]);
});
