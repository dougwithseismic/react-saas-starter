import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  featureGroupInfo,
  featureHref,
  featuresIn,
  liveFeatures,
  liveGroups,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// The site header from the template, around a plain page. The API is stubbed.
const now = "2026-11-20T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");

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
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  return errors;
}

const signIn = /^Sign-in and accounts/;

test("the Features menu lists every live feature by group, and the menus switch and close on Escape", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The drawer replaces the mega menu on phones");
  const errors = await site(page);
  const features = page.getByRole("button", { name: "Features" });
  const menu = page.locator(".nav-fm");
  const auth = menu.getByRole("link", { name: signIn });

  await expect(features).toHaveAttribute("aria-expanded", "false");
  // The menu's links aren't on the page until it first opens.
  await expect(page.locator(".nav-fm-item")).toHaveCount(0);
  await features.hover();
  await expect(features).toHaveAttribute("aria-expanded", "true");
  await expect(auth).toBeVisible();
  // On /pricing no feature is the current page.
  await expect(menu.locator("[aria-current]")).toHaveCount(0);
  await expect(auth).toHaveAttribute("href", "/features/authentication");
  // Every group heads its own list, and every live feature is in one.
  for (const group of liveGroups)
    await expect(
      menu.getByRole("list", { name: featureGroupInfo[group].name }),
    ).toHaveCount(1);
  await expect(menu.locator(".nav-fm-item")).toHaveCount(liveFeatures.length);
  await expect(menu.getByRole("link", { name: /^Store/ })).toHaveAttribute(
    "href",
    "/features/store",
  );
  await expect(menu.getByRole("link", { name: /^Courses/ })).toHaveAttribute(
    "href",
    "/features/courses",
  );
  await expect(
    menu.getByRole("link", { name: "All features" }),
  ).toHaveAttribute("href", "/features");
  await expect(
    menu.getByRole("link", { name: "Watch the demos" }),
  ).toHaveAttribute("href", "/demos");

  await page.getByRole("button", { name: "Resources" }).hover();
  await expect(page.getByRole("link", { name: /^Add a plan/ })).toBeVisible();
  await expect(auth).toBeHidden();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Resources" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // From the keyboard: ArrowDown opens the menu on its first feature, and
  // Escape closes it with focus back on the button.
  const first = featuresIn(liveGroups[0] ?? "build")[0];
  await features.focus();
  await page.keyboard.press("ArrowDown");
  await expect(features).toHaveAttribute("aria-expanded", "true");
  await expect(
    menu.locator(`a[href="${first ? featureHref(first) : ""}"]`),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(features).toHaveAttribute("aria-expanded", "false");
  await expect(features).toBeFocused();
  expect(errors).toEqual([]);
});

test("on phones the drawer folds each group of features open, without running off the screen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Desktop shows the mega menu");
  const errors = await site(page);
  const burger = page.getByRole("button", { name: "Open menu" });
  await burger.click();
  const features = page.getByRole("button", { name: "Features" });
  await expect(features).toHaveAttribute("aria-expanded", "false");
  await features.click();
  await expect(features).toHaveAttribute("aria-expanded", "true");

  // Each group is its own fold, closed until it's tapped.
  const build = page.getByRole("button", {
    name: new RegExp(`^${featureGroupInfo.build.name}`),
  });
  const run = page.getByRole("button", {
    name: new RegExp(`^${featureGroupInfo.run.name}`),
  });
  await expect(build).toHaveAttribute("aria-expanded", "false");
  await run.click();
  await expect(run).toHaveAttribute("aria-expanded", "true");
  const auth = page.getByRole("link", { name: signIn });
  await expect(auth).toBeVisible();
  await expect(auth).toHaveAttribute("href", "/features/authentication");
  // Targets a thumb can hit.
  const box = await auth.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  const runBox = await run.boundingBox();
  expect(runBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(
    page.getByRole("link", { name: "Watch the demos" }),
  ).toHaveAttribute("href", "/demos");

  // Nothing runs off the side, at this width or the narrowest phones':
  // not the page, and not the open drawer, which clips what it holds.
  const drawer = page.locator(".nav-drawer");
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(wide, `${width}px`).toBeLessThanOrEqual(0);
    const inside = await drawer.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    );
    expect(inside, `the drawer at ${width}px`).toBeLessThanOrEqual(0);
  }

  await expect(
    page.getByRole("link", { name: "Pricing", exact: true }),
  ).toBeVisible();
  // Escape closes the drawer and puts focus back on its button.
  await auth.focus();
  await page.keyboard.press("Escape");
  await expect(features).toBeHidden();
  await expect(burger).toBeFocused();
  expect(errors).toEqual([]);
});

test("on a feature's page, the menu marks its entry as the current page", async ({
  page,
  isMobile,
}) => {
  const errors = await site(page, "/features/authentication");
  const features = page.getByRole("button", { name: "Features" });
  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await features.click();
    await page
      .getByRole("button", {
        name: new RegExp(`^${featureGroupInfo.run.name}`),
      })
      .click();
  } else await features.hover();
  const auth = page.getByRole("link", { name: signIn });
  await expect(auth).toBeVisible();
  await expect(auth).toHaveAttribute("aria-current", "page");
  // Only that one.
  await expect(
    page.locator('header a[aria-current="page"][href^="/features/"]'),
  ).toHaveCount(1);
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

test("a page stays on screen while the next one loads, not a blank one", async ({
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
  // The next page's data waits until the test lets it through.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/api/pages",
    async (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      if (path === "/team") {
        await held;
        return route.fulfill({ json: sitePage("team", "Team") });
      }
      // Its button goes to the next page, as a block's own link would.
      const pricing = sitePage("pricing", "Pricing");
      const button = pricing.page.content.cta;
      if (button)
        button.props = {
          ...button.props,
          label: "Meet the team",
          href: "/team",
        };
      return route.fulfill({ json: pricing });
    },
  );
  await page.goto("/pricing");
  const pricing = page.getByRole("heading", { level: 1, name: "Pricing" });
  await expect(pricing).toBeVisible();
  await page.getByRole("link", { name: "Meet the team" }).click();
  // The address moves at once; the page on screen stays until the next
  // one's data is in. It used to blank (the app's dark background) here.
  await expect(page).toHaveURL(/\/team$/);
  await page.waitForTimeout(400);
  await expect(pricing).toBeVisible();
  release();
  await expect(
    page.getByRole("heading", { level: 1, name: "Team" }),
  ).toBeVisible();
});
