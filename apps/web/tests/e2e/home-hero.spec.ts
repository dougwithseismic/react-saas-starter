import { expect, test } from "@playwright/test";
import {
  formerHomePage,
  homeHeroBadges,
  siteTemplate,
  type TemplatePage,
  templateContent,
} from "@repo/contracts";

// The home hero's feature badges, from the template. The API is stubbed.
// HomeHero opens the home page before the Operator Stack look, which sites from
// earlier releases still have, so that's the home served here.
const now = "2026-11-30T10:00:00.000Z";
const stored = (slug: string) => {
  const page: TemplatePage | undefined =
    slug === "home"
      ? formerHomePage
      : siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
};

test("the home hero links a badge to each feature's page", async ({
  page,
  isMobile,
}) => {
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
          page: stored(path === "/" ? "home" : "features/billing"),
          header: stored("site-header"),
          footer: null,
          experiments: [],
          personalised: false,
        },
      });
    },
  );
  await page.goto("/");

  const badges = page.getByRole("navigation", { name: "Features" });
  await expect(badges.getByRole("link")).toHaveCount(homeHeroBadges.length);
  for (const badge of homeHeroBadges)
    await expect(
      badges.getByRole("link", { name: badge.label }),
    ).toHaveAttribute("href", badge.href);
  await expect(page.locator(".home-hero").getByRole("searchbox")).toHaveCount(
    0,
  );

  // Measured once the self-hosted Inter has loaded: a wider fallback adds a
  // row.
  await page.evaluate(() => document.fonts.ready);
  const height = await badges.evaluate(
    (el) => el.getBoundingClientRect().height,
  );
  if (isMobile) {
    // Three rows that scroll sideways, rather than a tall stack.
    expect(height).toBeLessThan(140);
    expect(await badges.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
      true,
    );
  } else {
    // Four rows of badges on a Mac. The rows run nearly full, so Linux's
    // whole-pixel glyph widths can push one to a fifth: still a short block,
    // not a stack.
    expect(height).toBeLessThan(230);
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: test.info().outputPath("home-hero.png") });

  await badges.getByRole("link", { name: "Stripe billing" }).click();
  await expect(page).toHaveURL(/\/features\/billing$/);
  expect(errors).toEqual([]);
});
