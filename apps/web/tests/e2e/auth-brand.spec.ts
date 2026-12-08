import { expect, type Page, test } from "@playwright/test";
import {
  type PageContent,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// The sign-in pages carry the site's own brand (the header's mark and
// name) and words that fit any site; a paid plan's promises show only with
// a plan chosen, and the heading says what the visitor is on the way to.
// The API is stubbed.
const now = "2026-12-01T10:00:00.000Z";
const brand = "Fern & Co";
const summary = "Courses and a community for people who grow things.";

/** The template's header with an owner's own name in it. */
function header(): PageContent {
  const template = siteTemplate.find((page) => page.slug === "site-header");
  if (!template) throw new Error("The template has no header");
  const content = templateContent(template);
  for (const node of Object.values(content))
    if (node.type.resolvedName === "SiteNav") node.props.brand = brand;
  return content;
}

async function site(
  page: Page,
  {
    fails = false,
    wait,
    sold = ["pro", "team"],
  }: { fails?: boolean; wait?: Promise<void>; sold?: string[] } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  // The starter's demo (DEMO_EMAIL set): its plans are samples.
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({ json: { sold, yearly: sold, samples: true } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    async (route) => {
      await wait;
      if (fails)
        return route.fulfill({
          status: 500,
          json: { error: { message: "Down" } },
        });
      return route.fulfill({
        json: {
          page: {
            slug: "home",
            title: "Home",
            description: summary,
            content: starterPageContent("Home"),
            publishedAt: now,
          },
          header: {
            slug: "site-header",
            title: "Header",
            description: "",
            content: header(),
            publishedAt: now,
          },
          footer: null,
        },
      });
    },
  );
  // Every name the brand link ever showed, from before the app starts.
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as { brandsSeen?: string[] }).brandsSeen = seen;
    new MutationObserver(() => {
      const link = document.querySelector("[data-site-brand]");
      if (!link) return;
      const text = link.textContent ?? "";
      if (seen.at(-1) !== text) seen.push(text);
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  return errors;
}

const brandsSeen = (page: Page) =>
  page.evaluate(() => (window as { brandsSeen?: string[] }).brandsSeen ?? []);
const logo = (page: Page) => page.locator("[data-site-brand]");
/** The starter's own logo, which these pages used to show. */
const oldLogo = (page: Page) => page.locator('svg path[d^="M8 1.5 14 5v6"]');
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("sign-up carries the site's brand from its first paint, and words that fit any site", async ({
  page,
  isMobile,
}) => {
  // The header arrives late: the page waits for it instead of drawing
  // another logo first.
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const errors = await site(page, { wait });
  const loading = page.goto("/sign-up");
  await page.waitForTimeout(700);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await expect(logo(page)).toHaveCount(0);
  release();
  await loading;

  await expect(
    page.getByRole("heading", { level: 1, name: "Create your account" }),
  ).toBeVisible();
  await expect(logo(page)).toHaveText(brand);
  await expect(logo(page)).toHaveAccessibleName(`${brand}, home`);
  await expect(logo(page)).toHaveAttribute("href", "/");
  // It never showed anything else: not the starter's name, nor nothing.
  expect(await brandsSeen(page)).toEqual([brand]);
  await expect(oldLogo(page)).toHaveCount(0);
  await expect(page.getByText("WithSeismic Starter")).toHaveCount(0);

  // Words for any site: no team tool's.
  await expect(page.getByText("It's free and takes a minute.")).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveAttribute(
    "placeholder",
    "you@example.com",
  );
  await expect(page.getByText("Work email")).toHaveCount(0);
  await expect(page.getByText("Cancel any time")).toHaveCount(0);
  await expect(page.getByText("Free plan forever")).toHaveCount(0);
  await expect(page.getByText(/credit card/i)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Good to know" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Design system" })).toHaveCount(
    0,
  );
  // The page's own Terms link, after the one in the form's agreement.
  await expect(
    page.getByRole("link", { name: "Terms", exact: true }).last(),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Privacy", exact: true }),
  ).toBeVisible();

  // Beside the form: the site's own name and words, nothing invented.
  const panel = page.getByRole("complementary", { name: `About ${brand}` });
  if (isMobile) await expect(panel).toBeHidden();
  else {
    await expect(panel).toContainText(brand);
    await expect(panel).toContainText(summary);
  }
  await expect(page.getByText("Maya Fischer")).toHaveCount(0);
  await expect(page.getByText(/2,400\+ teams/)).toHaveCount(0);
  await expect(page.getByText("Stripe billing with free trials")).toHaveCount(
    0,
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("with a paid plan chosen, sign-up names the plan, says it is the demo's sample, and that it can be cancelled", async ({
  page,
}) => {
  const errors = await site(page);
  const back = "/guides/know-your-numbers?paywall-plan=pro";
  await page.goto(`/sign-up?redirect=${encodeURIComponent(back)}`);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Create your account to try Pro",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Sample plan: this is how your customers would subscribe. Your account comes first, then checkout for Pro.",
    ),
  ).toBeVisible();
  const points = page.getByRole("list", { name: "Good to know" });
  await expect(points.getByRole("listitem")).toHaveText([
    "Checkout is the next step",
    "Cancel any time",
  ]);
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(logo(page)).toHaveText(brand);
  // Yearly, when that's what they chose.
  await page.goto(
    `/sign-up?redirect=${encodeURIComponent("/pricing?paywall-plan=team&paywall-interval=year")}`,
  );
  await expect(
    page.getByText(
      "Your account comes first, then checkout for Team, billed yearly.",
    ),
  ).toBeVisible();
  // Signing in instead keeps the destination, and says where it leads.
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\?redirect=/);
  await expect(
    page.getByText("Sign in to carry on to checkout for Team, a sample plan."),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("a paywall's plan says checkout even with nothing sold: it goes back to its page, not Billing", async ({
  page,
}) => {
  const errors = await site(page, { sold: [] });
  const plans = page.waitForResponse("**/api/billing/plans");
  const back = "/guides/know-your-numbers?paywall-plan=pro";
  await page.goto(`/sign-up?redirect=${encodeURIComponent(back)}`);
  await plans;
  await expect(
    page.getByText(
      "Sample plan: this is how your customers would subscribe. Your account comes first, then checkout for Pro.",
    ),
  ).toBeVisible();
  await expect(page.getByText(/then Billing/)).toHaveCount(0);
  // A pricing card's plan, with nothing sold, does wait in Billing.
  await page.goto(
    `/sign-up?redirect=${encodeURIComponent("/organisation/billing?plan=pro")}`,
  );
  await expect(
    page.getByText(/Your account comes first, then Billing, with Pro picked\./),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("on the way to the community or a course, the pages say what they're joining", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/sign-up?redirect=%2Fcommunity");
  await expect(
    page.getByRole("heading", { level: 1, name: "Join the community" }),
  ).toBeVisible();
  await expect(
    page.getByText("Create your account to post, reply and follow what's new."),
  ).toBeVisible();
  await expect(page.getByText("Cancel any time")).toHaveCount(0);
  await expect(page.getByText("Work email")).toHaveCount(0);
  await expect(logo(page)).toHaveText(brand);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fcommunity/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Welcome back" }),
  ).toBeVisible();
  await expect(
    page.getByText("Sign in to get back to the community."),
  ).toBeVisible();

  await page.goto(
    `/sign-up?redirect=${encodeURIComponent("/courses/writing-for-the-web")}`,
  );
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Create your account to start learning",
    }),
  ).toBeVisible();
  await expect(page.getByText("Cancel any time")).toHaveCount(0);
  // A redirect that wouldn't be followed words nothing.
  await page.goto(
    `/sign-up?redirect=${encodeURIComponent("https://evil.example/community")}`,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Create your account" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("sign-in, the password pages and the two-factor step share the brand, in the dark too", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "ui-preferences",
      JSON.stringify({ state: { theme: "dark" }, version: 0 }),
    );
  });
  const errors = await site(page);
  for (const [path, heading] of [
    ["/sign-in", "Welcome back"],
    ["/forgot-password", "Reset your password"],
    ["/reset-password?token=abc", "Choose a new password"],
    ["/two-factor", /./],
  ] as const) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
    await expect(logo(page), path).toHaveText(brand);
    await expect(oldLogo(page), path).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Design system" }),
      path,
    ).toHaveCount(0);
    expect(await brandsSeen(page), path).toEqual([brand]);
  }
  // The mark is drawn in the page's own ink, so it shows on dark.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const colours = await logo(page).evaluate((link) => {
    const mark = link.querySelector("span");
    return {
      mark: mark ? getComputedStyle(mark).backgroundColor : "",
      page: getComputedStyle(document.body).backgroundColor,
      hole: mark?.firstElementChild
        ? getComputedStyle(mark.firstElementChild).backgroundColor
        : "",
    };
  });
  expect(colours.mark).not.toBe(colours.page);
  expect(colours.mark).not.toBe(colours.hole);
  expect(errors).toEqual([]);
});

test("when the site's header can't be read, the mark shows alone: never another brand", async ({
  page,
}) => {
  await site(page, { fails: true });
  await page.goto("/sign-up");
  await expect(
    page.getByRole("heading", { level: 1, name: "Create your account" }),
  ).toBeVisible();
  await expect(logo(page)).toHaveAccessibleName("Home");
  await expect(logo(page)).toHaveText("");
  await expect(logo(page).locator("span").first()).toBeVisible();
  await expect(oldLogo(page)).toHaveCount(0);
  await expect(page.getByText("WithSeismic Starter")).toHaveCount(0);
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
});
