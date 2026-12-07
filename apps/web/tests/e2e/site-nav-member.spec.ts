import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  signedInAttribute,
  signedInHintKey,
  siteTemplate,
  starterCode,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// The site header's button: "Get the code" for a visitor, "Your account"
// for someone signed in, on the bar and in the phone menu (a phone's bar
// keeps the visitor's only). Both are in the
// page; `<html data-signed-in>` (set before the first paint from a hint
// this browser keeps) shows one, and each read of the session corrects it.
// The API is stubbed.
const now = "2026-12-01T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");

const sessionOf = (role: "user" | "admin") => ({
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
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

async function site(
  page: Page,
  {
    session = null,
    hint = false,
    hold,
    landing = { path: "/home", landing: "home", ready: true },
  }: {
    session?: ReturnType<typeof sessionOf> | null;
    /** This browser already knows someone is signed in. */
    hint?: boolean;
    /** The session answers only once this resolves. */
    hold?: Promise<void>;
    landing?: { path: string; landing: string; ready: boolean };
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", async (route) => {
    await hold;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(session),
    });
  });
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: landing }),
  );
  await page.route("**/api/community/notifications/count", (route) =>
    route.fulfill({ json: { active: false, unread: 0, messages: 0 } }),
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
  await page.addInitScript(
    ({ key, value }) => {
      if (value) localStorage.setItem(key, "1");
      // Whether each button was ever on show, from before the app starts.
      const seen = { cta: false, member: false };
      (window as { buttonsSeen?: typeof seen }).buttonsSeen = seen;
      const shown = (selector: string) =>
        [...document.querySelectorAll<HTMLElement>(selector)].some(
          (element) => element.getClientRects().length > 0,
        );
      const look = () => {
        seen.cta ||= shown(".nav-cta a");
        seen.member ||= shown(".nav-member a");
        requestAnimationFrame(look);
      };
      look();
    },
    { key: signedInHintKey, value: hint },
  );
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  return errors;
}

const seen = (page: Page) =>
  page.evaluate(
    () =>
      (window as { buttonsSeen?: { cta: boolean; member: boolean } })
        .buttonsSeen,
  );
const storedHint = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), signedInHintKey);

/**
 * The header's buttons where this screen shows them: the visitor's on the
 * bar at every width, and on a phone someone signed in finds theirs in the
 * menu.
 */
async function buttons(page: Page, isMobile: boolean) {
  if (isMobile) {
    const burger = page.getByRole("button", { name: "Open menu" });
    if (await burger.isVisible()) await burger.click();
  }
  const header = page.getByRole("banner");
  // Exact: the menu's "Terms & privacy" item mentions "your account" too.
  return {
    cta: header
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Get the code", exact: true }),
    member: header.getByRole("link", { name: "Your account", exact: true }),
  };
}

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Not on screen");
  return found;
};

test("on a phone the visitor's Get the code is on the bar beside the menu, and the name gives way", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's bar");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const errors = await site(page);
    const bar = page
      .getByRole("banner")
      .getByRole("navigation", { name: "Main" });
    const cta = bar.getByRole("link", { name: "Get the code", exact: true });
    await expect(cta).toBeVisible();
    const brand = await box(bar.getByRole("link", { name: "Home" }));
    const button = await box(cta);
    const burger = await box(page.getByRole("button", { name: "Open menu" }));
    expect(brand.x + brand.width).toBeLessThanOrEqual(button.x);
    expect(button.x + button.width).toBeLessThanOrEqual(burger.x);
    expect(burger.x + burger.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    // Someone signed in has theirs in the menu, not on the phone's bar.
    await expect(
      bar.getByRole("link", { name: "Your account", exact: true }),
    ).toBeHidden();
    expect(errors).toEqual([]);
  }
});

test("a visitor sees Get the code, and never Your account", async ({
  page,
  isMobile,
}) => {
  const errors = await site(page);
  const { cta, member } = await buttons(page, isMobile);
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", starterCode);
  await expect(member).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute(signedInAttribute);
  // The session has answered by now (signed out), and nothing swapped.
  await page.waitForLoadState("networkidle");
  expect(await seen(page)).toEqual({ cta: true, member: false });
  expect(await storedHint(page)).toBeNull();
  expect(errors).toEqual([]);
});

test("someone signed in sees Your account from the first paint, before the session is read, and never Get the code", async ({
  page,
  isMobile,
}) => {
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const errors = await site(page, {
    session: sessionOf("user"),
    hint: true,
    hold,
  });
  // The session hasn't answered: the hint alone decides the first paint.
  await expect(page.locator("html")).toHaveAttribute(signedInAttribute, "");
  const { cta, member } = await buttons(page, isMobile);
  await expect(member).toBeVisible();
  await expect(cta).toBeHidden();
  // Until it's known who they are, it opens the app.
  await expect(member).toHaveAttribute("href", "/dashboard");
  release();
  // A member goes where a sign-in from the site lands: members' home.
  await expect(member).toHaveAttribute("href", "/home");
  await expect(member).toBeVisible();
  await expect(cta).toBeHidden();
  expect(await seen(page)).toEqual({ cta: false, member: true });
  expect(await storedHint(page)).toBe("1");
  expect(errors).toEqual([]);
});

test("Your account opens the app for staff, and for members when that's the owner's choice", async ({
  page,
  isMobile,
}) => {
  await site(page, { session: sessionOf("admin"), hint: true });
  let { member } = await buttons(page, isMobile);
  await expect(member).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(member).toHaveAttribute("href", "/dashboard");

  // Members' home isn't ready, or sign-ins land in the app.
  for (const landing of [
    { path: "/home", landing: "home", ready: false },
    { path: "/home", landing: "app", ready: true },
  ]) {
    await page.unrouteAll({ behavior: "wait" });
    await site(page, { session: sessionOf("user"), hint: true, landing });
    ({ member } = await buttons(page, isMobile));
    await expect(member).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(member).toHaveAttribute("href", "/dashboard");
  }
});

test("a first visit after signing in elsewhere, and a stale hint, are both put right once the session is read", async ({
  page,
  isMobile,
}) => {
  // Signed in, but this browser has no hint yet (its first page since).
  const errors = await site(page, { session: sessionOf("user") });
  let { cta, member } = await buttons(page, isMobile);
  await expect(member).toBeVisible();
  await expect(cta).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute(signedInAttribute, "");
  expect(await storedHint(page)).toBe("1");

  // Signed out since (in another browser, or the session ran out): the
  // hint is stale, and the session's answer clears it.
  await page.unrouteAll({ behavior: "wait" });
  await site(page, { session: null });
  ({ cta, member } = await buttons(page, isMobile));
  await expect(cta).toBeVisible();
  await expect(member).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute(signedInAttribute);
  expect(await storedHint(page)).toBeNull();
  expect(errors).toEqual([]);
});
