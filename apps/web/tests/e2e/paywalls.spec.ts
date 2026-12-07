import { expect, type Page, test } from "@playwright/test";
import {
  lockedPageNode,
  type OverlaySummary,
  overlaySettingsOf,
  overlayStarterContent,
  overlayStarterSettings,
  type PageAccessSetting,
  type PageComponentName,
  type PageContent,
  type PaywallSummary,
  type SitePaywall,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Members-only content (PRD 94, part A), against a stubbed API. A visitor:
// the paywall stands where the locked part was, in place or over the page
// (a sheet on phones), and holds focus when it's over the page; a plan's
// button signs them up, comes back through onboarding to the plan's
// checkout, and after checkout the page opens where they were (or, after a
// cancelled checkout, stays put; a slow webhook gets a Refresh). Who pays
// is said, and a checkout that can't start says why. A page with two locks
// over it opens one dialog, with a way home. A new account from social or
// magic-link sign-up comes back the same way. An admin:
// the paywall gallery and its Design settings, the Locked block and
// Viewing as in the page editor, and a page's and a folder's Access. What
// the server holds back, and who passes, are tested against a database in
// apps/server.
const now = "2026-12-01T10:00:00.000Z";

const node = (
  name: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  isCanvas = false,
) => ({
  type: { resolvedName: name },
  isCanvas,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

type Starter = "paywall-keep-reading" | "paywall-members";
function paywall(id: string, starter: Starter, title: string): SitePaywall {
  const settings = overlayStarterSettings(starter);
  return {
    id,
    name: id,
    title,
    settings,
    content: overlayStarterContent(starter, { title, settings }),
  };
}
const inPlace = paywall("page_pw_in", "paywall-keep-reading", "Keep reading");
const overPage = paywall("page_pw_over", "paywall-members", "Members only");

const sectionStyle = {
  desktop: {
    paddingTop: 96,
    paddingBottom: 96,
    paddingInline: "wrap",
    gap: 16,
    alignItems: "flex-start",
  },
  phone: { paddingTop: 48, paddingBottom: 48 },
};
const words =
  "Revenue grew in every region this quarter. Most of it came from customers who moved to a yearly plan, and churn fell for the third quarter running.";

/** A section with a heading and a paragraph. */
function section(content: PageContent, id: string, heading: string) {
  content[id] = node(
    "Section",
    { style: sectionStyle },
    "ROOT",
    [`${id}-h`, `${id}-p`],
    true,
  );
  content[`${id}-h`] = node(
    "Text",
    { text: heading, tag: "h2", preset: "h2" },
    id,
  );
  content[`${id}-p`] = node(
    "Text",
    { text: words, tag: "p", preset: "lg" },
    id,
  );
}

/**
 * The report as the server sends it: to a visitor who passes, everything;
 * to one who doesn't, a sealed Locked block (no children) where the
 * members' part was, or for a page lock, the first section and the page's
 * own sealed lock.
 */
function report(lock: "block" | "page", open: boolean): PageContent {
  const content: PageContent = {
    ROOT: node("Page", {}, null, [], true),
  };
  const add = (id: string, heading: string) => {
    section(content, id, heading);
    content.ROOT?.nodes.push(id);
  };
  add("hero", "Quarterly report");
  if (lock === "page" && !open) {
    content[lockedPageNode] = node(
      "Locked",
      {
        rule: { plans: ["team"] },
        paywall: overPage.id,
        otherwise: "paywall",
        sealed: true,
        page: true,
      },
      "ROOT",
      [],
      true,
    );
    content.ROOT?.nodes.push(lockedPageNode);
    return content;
  }
  add("regions", "By region");
  add("plans", "By plan");
  if (lock === "page") {
    add("numbers", "The members' numbers");
    return content;
  }
  content.box = node(
    "Locked",
    open
      ? { rule: { paid: true }, paywall: null, otherwise: "paywall" }
      : {
          rule: { paid: true },
          paywall: inPlace.id,
          otherwise: "paywall",
          sealed: true,
        },
    "ROOT",
    open ? ["numbers", "teams", "outlook"] : [],
    true,
  );
  content.ROOT?.nodes.push("box");
  if (!open) return content;
  content.numbers = node(
    "Text",
    { text: "The members' numbers", tag: "h2", preset: "h2" },
    "box",
  );
  // A members' part longer than a screen, as a real one is.
  section(content, "teams", "Team by team");
  section(content, "outlook", "The outlook");
  for (const id of ["teams", "outlook"])
    (content[id] as { parent: string }).parent = "box";
  return content;
}

type Sent = { name: string; properties: Record<string, unknown> };
const user = (onboarded: boolean, role = "user") => ({
  id: "user_reader",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: false,
  onboardedAt: onboarded ? "2026-12-01T10:05:00.000Z" : null,
  role,
  createdAt: now,
  updatedAt: now,
});
const session = (onboarded: boolean, role = "user") => ({
  session: {
    id: "session_reader",
    userId: "user_reader",
    activeOrganizationId: "org_reader",
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  },
  user: user(onboarded, role),
});

/**
 * A reader's stubbed site: the report, locked until Stripe's webhook would
 * have run (`state.paid`), the sign-up and onboarding calls, the paywall's
 * checkout and the check the page makes on the way back.
 */
async function reader(page: Page, lock: "block" | "page") {
  const state = {
    signedIn: false,
    onboarded: false,
    paid: false,
    events: [] as Sent[],
    checkouts: [] as Record<string, unknown>[],
    workspaces: [] as string[],
    checks: 0,
    // The check (counted from 1) on which access arrives.
    opensOn: Number.POSITIVE_INFINITY,
    // Which workspace a checkout bills, as the server says.
    payer: {
      workspace: { id: "org_reader", name: "Ada's" } as {
        id: string;
        name: string;
      } | null,
      workspaces: 1,
      reason: null as string | null,
      billing: null as string | null,
    },
    // The 409 a checkout answers with, if any.
    refusal: null as { code: string; message: string } | null,
    // The plans checkout sells yearly (GET /api/billing/plans).
    yearly: ["pro", "team"],
  };
  // Analytics posts with its fetch fallback, whose body every browser
  // here shows (WebKit hides a beacon's).
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "sendBeacon", {
      configurable: true,
      value: () => false,
    });
  });
  // On the context, so a batch sent as the page unloads is seen too.
  page.context().on("request", (request) => {
    if (new URL(request.url()).pathname !== "/api/events") return;
    try {
      const body = JSON.parse(request.postData() ?? "{}") as {
        events?: Sent[];
      };
      state.events.push(...(body.events ?? []));
    } catch {
      /* Not a batch. */
    }
  });
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      json: {
        magicLink: false,
        passkey: false,
        twoFactor: false,
        social: [],
        emailVerification: false,
        passwordReset: true,
      },
    }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    state.signedIn
      ? route.fulfill({ json: session(state.onboarded) })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/auth/sign-up/email", (route) => {
    state.signedIn = true;
    return route.fulfill({ json: { token: null, user: user(false) } });
  });
  await page.route("**/api/auth/update-user", (route) => {
    state.onboarded = true;
    return route.fulfill({ json: { status: true } });
  });
  // The workspace a new reader names on the way to checkout.
  await page.route("**/api/auth/organization/check-slug", (route) =>
    route.fulfill({ json: { status: true } }),
  );
  const workspace = (name: string) => ({
    id: "org_reader",
    name,
    slug: "adas-team",
    logo: null,
    metadata: null,
    createdAt: now,
  });
  await page.route("**/api/auth/organization/create", (route) => {
    const { name } = route.request().postDataJSON() as { name: string };
    state.workspaces.push(name);
    return route.fulfill({ json: { ...workspace(name), members: [] } });
  });
  await page.route("**/api/auth/organization/set-active", (route) =>
    route.fulfill({ json: workspace(state.workspaces.at(-1) ?? "Ada's") }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "report",
            title: "Quarterly report",
            description: "",
            content: report(lock, state.paid),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: true,
          ...(state.paid
            ? {}
            : { paywalls: [lock === "page" ? overPage : inPlace] }),
        },
      }),
  );
  await page.route("**/api/site/paywall-payer", (route) =>
    route.fulfill({ json: state.payer }),
  );
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({ json: { yearly: state.yearly } }),
  );
  await page.route("**/api/site/paywall-checkout", (route) => {
    state.checkouts.push(route.request().postDataJSON());
    if (state.refusal)
      return route.fulfill({
        status: 409,
        json: { error: { ...state.refusal, requestId: "req_e2e" } },
      });
    return route.fulfill({
      json: {
        url: new URL(
          "/stripe-checkout-e2e?session=cs_test_paywall",
          route.request().url(),
        ).href,
      },
    });
  });
  // Stripe's checkout page, as far as these tests go.
  await page.route("**/stripe-checkout-e2e*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Checkout</title><h1>Test checkout</h1>",
    }),
  );
  await page.route("**/api/site/page-access*", (route) => {
    state.checks += 1;
    if (state.checks >= state.opensOn) state.paid = true;
    return route.fulfill({
      json: {
        open: state.paid,
        signedIn: state.signedIn,
        closed: state.paid ? [] : [lock === "page" ? lockedPageNode : "box"],
      },
    });
  });
  return state;
}

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

test("a reader meets the paywall in place, signs up, pays, and the page opens where they were", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const phone = test.info().project.name === "mobile";
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await reader(page, "block");
  await page.goto("/report");

  // In place of the members' part, the text above fading into it.
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(
    wall.getByRole("heading", { name: "Subscribe to keep reading" }),
  ).toBeVisible();
  await expect(page.getByText("The members' numbers")).toHaveCount(0);
  await expect(page.locator(".site-locked .site-paywall-fade")).toHaveCount(1);
  await expect(wall).toContainText("any of our paid plans");
  const pro = wall.getByRole("link", { name: "Choose Pro" });
  await expect(pro).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=pro")}`,
  );
  await expect(wall.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in?redirect=%2Freport",
  );
  // Side by side on a computer, one above the other on a phone.
  const [first, second] = await Promise.all(
    [0, 1].map((at) =>
      wall.locator(".site-paywall-plan").nth(at).boundingBox(),
    ),
  );
  if (!first || !second) throw new Error("Two plans");
  if (phone) expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  else expect(Math.abs(second.y - first.y)).toBeLessThan(2);
  expect(await overflowsSideways(page)).toBe(false);

  // Signed out, a plan's button signs them up first, then comes back.
  // Chromium sends the events a leaving page flushes out of Playwright's
  // sight, so the click's own visit is held until they've gone out with
  // the next batch, then made by hand.
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element).closest("a");
        if (!link) return;
        event.preventDefault();
        document.documentElement.dataset.heldVisit =
          link.getAttribute("href") ?? "";
      },
      { capture: true, once: true },
    );
  });
  await pro.click();
  await expect
    .poll(() => state.events.map((event) => event.name), { timeout: 12_000 })
    .toEqual(expect.arrayContaining(["paywall_shown", "paywall_clicked"]));
  expect(
    state.events.find((event) => event.name === "paywall_clicked")?.properties,
  ).toMatchObject({ paywall: inPlace.id, target: "plan", plan: "pro" });
  const place = (await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("paywall-place") ?? "null"),
  )) as { path: string; top: number; start: number };
  expect(place.path).toBe("/report");
  expect(place.top).toBeGreaterThan(100);
  // Where the paywall starts: the members' part takes its place.
  const start = await wall.evaluate((box) =>
    Math.round(
      (box.closest(".site-locked") ?? box).getBoundingClientRect().top +
        window.scrollY,
    ),
  );
  expect(Math.abs(place.start - start)).toBeLessThan(2);
  const held = await page.evaluate(
    () => document.documentElement.dataset.heldVisit,
  );
  expect(held).toBe(await pro.getAttribute("href"));
  await page.goto(held ?? "");
  await expect(page).toHaveURL(/\/sign-up\?/);

  await page.getByLabel("Name").fill("Ada");
  await page.getByLabel("Email", { exact: true }).fill("ada@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a long passphrase of words");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  expect(new URL(page.url()).searchParams.get("redirect")).toBe(
    "/report?paywall-plan=pro",
  );
  // On the way to checkout, onboarding is only the workspace it bills,
  // then straight back.
  await expect(
    page.getByRole("heading", { name: "Name your workspace" }),
  ).toBeVisible();
  await expect(page.getByLabel("Organisation name")).toHaveValue("Ada's team");
  await page.getByRole("button", { name: "Continue to checkout" }).click();

  // Back on the page, signed in: on to the plan's checkout.
  await expect(page).toHaveURL(/\/stripe-checkout-e2e/);
  expect(state.workspaces).toEqual(["Ada's team"]);
  expect(state.onboarded).toBe(true);
  expect(state.checkouts).toHaveLength(1);
  expect(state.checkouts[0]).toMatchObject({
    plan: "pro",
    paywall: inPlace.id,
    path: "/report",
  });

  // Back from Stripe. Only the webhook opens it: the page asks until it has.
  state.checks = 0;
  state.opensOn = 2;
  await page.goto("/report?paywall=done");
  await expect(
    page.getByRole("status").filter({ hasText: "Subscription started" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "You're in. Enjoy the rest." }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByRole("heading", { name: "The members' numbers" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Keep reading" })).toHaveCount(
    0,
  );
  await expect(page).toHaveURL(/\/report$/);
  // Where they were: at the start of what was locked, a little of the
  // text above still in view, if they'd scrolled into the paywall.
  // (Or as far down as the page goes.)
  const end = await page.evaluate(() =>
    Math.floor(document.documentElement.scrollHeight - window.innerHeight),
  );
  const back = Math.min(place.top, Math.max(0, place.start - 120), end);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBeGreaterThan(back - 4);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBeLessThan(
    back + 4,
  );
  await expect(
    page.getByRole("heading", { name: "The members' numbers" }),
  ).toBeInViewport();
  expect(
    await page.evaluate(() => sessionStorage.getItem("paywall-place")),
  ).toBeNull();
  expect(errors).toEqual([]);
});

test("over the page, the paywall is a dialog that holds focus and can't be closed; a sheet on phones", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await reader(page, "page");
  await page.goto("/report");

  const dialog = page.getByRole("dialog", { name: "Members only" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(
    dialog.getByRole("heading", { name: "Quarterly report is for members" }),
  ).toBeVisible();
  await expect(dialog).toContainText("Team");
  // The first section shows behind it, faded; nothing after it arrived.
  await expect(
    page.getByRole("heading", { name: "Quarterly report", exact: true }),
  ).toBeAttached();
  await expect(page.getByText("By region")).toHaveCount(0);
  await expect(page.locator(".site-overlay-backdrop")).toBeVisible();
  // No close button, and Escape doesn't close it.
  await expect(dialog.getByRole("button", { name: "Close" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  // Focus goes in, goes round its controls and stays.
  await expect
    .poll(() =>
      page.evaluate(() =>
        document
          .querySelector('[role="dialog"]')
          ?.contains(document.activeElement),
      ),
    )
    .toBe(true);
  for (let at = 0; at < 6; at += 1) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() =>
        document
          .querySelector('[role="dialog"]')
          ?.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.style.overflow === "hidden",
    ),
  ).toBe(true);
  // Reduced motion: it's there at once.
  expect(
    await dialog.evaluate((box) => getComputedStyle(box).animationName),
  ).toBe("none");

  // A card on a computer, a sheet at the bottom on a phone.
  const root = page.locator(".site-locked .site-overlay-root");
  await expect(root).toHaveAttribute("data-layout", phone ? "sheet" : "card");
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("A box");
  if (phone) {
    expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThan(2);
    expect(box.width).toBeGreaterThan(viewport.width - 2);
  } else expect(box.width).toBeLessThanOrEqual(560);
  expect(await overflowsSideways(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("a cancelled checkout leaves the page as it was", async ({ page }) => {
  const state = await reader(page, "block");
  state.signedIn = true;
  state.onboarded = true;
  await page.goto("/report?paywall=cancelled");
  await expect(page).toHaveURL(/\/report$/);
  await expect(
    page.getByRole("region", { name: "Keep reading" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(state.checks).toBe(0);
});

test("a slow webhook gets a note and a Refresh that opens the page", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const state = await reader(page, "block");
  state.signedIn = true;
  state.onboarded = true;
  await page.goto("/report?paywall=done");
  await expect(
    page.getByRole("status").filter({ hasText: "Subscription started" }),
  ).toBeVisible();
  const slow = page
    .getByRole("status")
    .filter({ hasText: "Access can take a minute to arrive" });
  await expect(slow).toBeVisible({ timeout: 30_000 });
  // The webhook has run by the time they ask again.
  state.opensOn = state.checks + 1;
  await slow.getByRole("button", { name: "Refresh" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "You're in. Enjoy the rest." }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByRole("heading", { name: "The members' numbers" }),
  ).toBeVisible();
});

test("signed in, the paywall says which workspace pays", async ({ page }) => {
  const state = await reader(page, "block");
  state.signedIn = true;
  state.onboarded = true;
  state.payer = { ...state.payer, workspaces: 2 };
  await page.goto("/report");
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(wall).toContainText("Billed to Ada's");
  // Straight to checkout: a button, not a sign-up link.
  await wall.getByRole("button", { name: "Choose Pro" }).click();
  await expect(page).toHaveURL(/\/stripe-checkout-e2e/);
  expect(state.checkouts[0]).toMatchObject({ plan: "pro", path: "/report" });
});

test("the paywall sells a plan yearly, through sign-up to checkout", async ({
  page,
}) => {
  const state = await reader(page, "block");
  await page.goto("/report");
  const wall = page.getByRole("region", { name: "Keep reading" });
  const plan = (name: string) =>
    wall
      .locator(".site-paywall-plan")
      .filter({ hasText: new RegExp(`^${name}`) });
  await expect(plan("Pro").locator(".site-paywall-plan-price")).toHaveText(
    "£15 a month",
  );
  await wall.getByRole("radio", { name: "Yearly" }).check();
  await expect(plan("Pro").locator(".site-paywall-plan-price")).toHaveText(
    "£150 a year · Save 16%",
  );
  await expect(plan("Team").locator(".site-paywall-plan-price")).toHaveText(
    "£80 a seat a year · Save 16%",
  );
  // Signed out, sign-up comes back to the yearly checkout.
  await expect(wall.getByRole("link", { name: "Choose Pro" })).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=pro&paywall-interval=year")}`,
  );
  expect(await overflowsSideways(page)).toBe(false);

  // Back signed in, the checkout picks up yearly, and the address is tidied.
  state.signedIn = true;
  state.onboarded = true;
  await page.goto("/report?paywall-plan=team&paywall-interval=year");
  await expect(page).toHaveURL(/\/stripe-checkout-e2e/);
  expect(state.checkouts).toHaveLength(1);
  expect(state.checkouts[0]).toMatchObject({
    plan: "team",
    interval: "year",
    path: "/report",
  });

  // Signed in on the page: Yearly, then the plan's button.
  await page.goto("/report");
  await wall.getByRole("radio", { name: "Yearly" }).check();
  await wall.getByRole("button", { name: "Choose Pro" }).click();
  await expect(page).toHaveURL(/\/stripe-checkout-e2e/);
  expect(state.checkouts[1]).toMatchObject({
    plan: "pro",
    interval: "year",
    path: "/report",
  });
});

test("without a yearly price in Stripe, the paywall sells monthly only", async ({
  page,
}) => {
  const state = await reader(page, "block");
  // Pro and Team have yearly labels, but checkout can't charge a year.
  state.yearly = [];
  await page.goto("/report");
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(
    wall
      .locator(".site-paywall-plan")
      .filter({ hasText: /^Pro/ })
      .locator(".site-paywall-plan-price"),
  ).toHaveText("£15 a month");
  await expect(wall.getByRole("radio", { name: "Yearly" })).toHaveCount(0);
  await expect(wall).not.toContainText("a year");
  await expect(wall.getByRole("link", { name: "Choose Pro" })).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent("/report?paywall-plan=pro")}`,
  );
});

test("back from sign-up, a checkout that can't start says why", async ({
  page,
}) => {
  const state = await reader(page, "block");
  state.signedIn = true;
  state.onboarded = true;
  // Their workspace already pays: the plan changes in its billing.
  state.refusal = {
    code: "ALREADY_SUBSCRIBED",
    message: "Ada's already has a subscription. Change its plan in billing.",
  };
  state.payer = {
    ...state.payer,
    reason: "already-subscribed",
    billing: "/organisation/billing?organisationId=org_reader",
  };
  await page.goto("/report?paywall-plan=pro");
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "already has a subscription" });
  await expect(alert).toBeVisible();
  await expect(
    alert.getByRole("link", { name: "Open billing" }),
  ).toHaveAttribute("href", "/organisation/billing?organisationId=org_reader");
  await expect(page).toHaveURL(/\/report$/);
  const wall = page.getByRole("region", { name: "Keep reading" });
  await expect(wall).toContainText(
    "Ada's already has a subscription. Its plan changes in billing.",
  );
  await expect(wall.getByRole("link", { name: "Choose Pro" })).toHaveAttribute(
    "href",
    "/organisation/billing?organisationId=org_reader",
  );

  // No workspace of their own: they name one first, then come back.
  state.refusal = {
    code: "NO_WORKSPACE",
    message: "You need a workspace of your own to subscribe.",
  };
  state.payer = {
    workspace: null,
    workspaces: 0,
    reason: "no-workspace",
    billing: null,
  };
  await page.goto("/report?paywall-plan=pro");
  await expect(page).toHaveURL(
    `/onboarding?step=workspace&redirect=${encodeURIComponent("/report?paywall-plan=pro")}`,
  );
});

test("two locks over the page open one dialog, with a way back home", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await reader(page, "page");
  // A Locked block that would show its paywall over the page too, above
  // the page's own lock.
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const content = report("page", false);
      content.teamBox = node(
        "Locked",
        {
          rule: { plans: ["team"] },
          paywall: overPage.id,
          otherwise: "paywall",
          sealed: true,
        },
        "ROOT",
        [],
        true,
      );
      content.ROOT?.nodes.splice(1, 0, "teamBox");
      return route.fulfill({
        json: {
          page: {
            slug: "report",
            title: "Quarterly report",
            description: "",
            content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: true,
          paywalls: [overPage],
        },
      });
    },
  );
  await page.goto("/report");
  const dialog = page.getByRole("dialog", { name: "Members only" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // The block shows only its place.
  await expect(page.locator(".site-locked-place")).toHaveCount(1);
  await expect(page.locator(".site-locked-place")).toContainText(
    "Members only.",
  );
  // A way out of a dialog that can't be closed.
  const home = dialog.getByRole("link", { name: "Back to the home page" });
  await expect(home).toHaveAttribute("href", "/");
});

test("a new account from social or magic-link sign-in comes back to the paywall", async ({
  page,
}) => {
  await stubShell(page);
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      json: {
        magicLink: true,
        passkey: false,
        twoFactor: false,
        social: ["github"],
        emailVerification: false,
        passwordReset: true,
      },
    }),
  );
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/auth/sign-in/social", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 400,
      json: { code: "E2E", message: "Not in this test" },
    });
  });
  await page.route("**/api/auth/sign-in/magic-link", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: true } });
  });
  const back = "/report?paywall-plan=pro";
  await page.goto(`/sign-in?redirect=${encodeURIComponent(back)}`);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect.poll(() => sent.length).toBe(1);
  await page.getByRole("button", { name: /email me a link instead/i }).click();
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect.poll(() => sent.length).toBe(2);
  const origin = new URL(page.url()).origin;
  for (const body of sent)
    expect(body.newUserCallbackURL).toBe(
      `${origin}/onboarding?redirect=${encodeURIComponent(back)}`,
    );
});

/* Admin ----------------------------------------------------------------- */

async function admin(page: Page) {
  // Whatever the editor asks that these tests don't answer (comments,
  // presence, the schedule) finds nothing. Routes added later win.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        ...session(true, "admin"),
        user: { ...user(true, "admin"), name: "Grace" },
      },
    }),
  );
}

function draftPage(id: string, slug: string, title: string, content: unknown) {
  return {
    id,
    slug,
    title,
    description: "",
    status: "draft" as "draft" | "published",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: content as PageContent,
    access: null as PageAccessSetting | null,
    accessFolder: null as { folder: string; access: PageAccessSetting } | null,
  };
}
type Draft = ReturnType<typeof draftPage>;

const summaryOf = (draft: Draft, isDefault: boolean): PaywallSummary => ({
  id: draft.id,
  title: draft.title,
  status: draft.status,
  display:
    overlaySettingsOf(draft.content)?.paywall.display === "page"
      ? "page"
      : "inline",
  isDefault,
  namesPlan: JSON.stringify(draft.content).includes("{plan}"),
  week: { shows: 0, conversions: 0, clicks: 0 },
  updatedAt: now,
});

/** Admin's stubbed pages and paywalls; `state` holds what was saved. */
async function adminSite(page: Page, pages: Draft[]) {
  await admin(page);
  const state = {
    pages,
    paywalls: [] as Draft[],
    defaultPaywall: null as string | null,
    created: null as unknown,
    access: [] as { id: string; body: unknown }[],
    folders: [] as { folder: string; access: PageAccessSetting }[],
    folderSaves: [] as unknown[],
    defaults: [] as unknown[],
  };
  const all = () => [...state.pages, ...state.paywalls];
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({
      json: {
        pages: state.pages.map(({ content: _, ...rest }) => ({
          ...rest,
          draftedByAgent: false,
          passwordProtected: false,
          passwordFolder: null,
          importedFrom: null,
        })),
        folderPasswords: [],
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const found = all().find((each) => each.id === id);
    if (!found) return route.fulfill({ status: 404, json: {} });
    if (route.request().method() === "PATCH")
      Object.assign(found, route.request().postDataJSON());
    return route.fulfill({ json: found });
  });
  await page.route(/\/api\/admin\/pages\/[^/]+\/access$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    const body = route.request().postDataJSON() as {
      access: PageAccessSetting | null;
    };
    state.access.push({ id, body });
    const found = all().find((each) => each.id === id);
    if (found) found.access = body.access;
    return route.fulfill({
      json: { access: body.access, accessFolder: found?.accessFolder ?? null },
    });
  });
  await page.route("**/api/admin/page-folders/access", (route) => {
    const body = route.request().postDataJSON() as {
      folder: string;
      access: PageAccessSetting | null;
    };
    state.folderSaves.push(body);
    state.folders = state.folders.filter((each) => each.folder !== body.folder);
    if (body.access)
      state.folders.push({ folder: body.folder, access: body.access });
    return route.fulfill({ json: body });
  });
  await page.route("**/api/admin/paywalls", (route) =>
    route.fulfill({
      json: {
        paywalls: state.paywalls.map((each) =>
          summaryOf(each, each.id === state.defaultPaywall),
        ),
      },
    }),
  );
  await page.route("**/api/admin/paywalls/locked", (route) =>
    route.fulfill({
      json: {
        pages: [],
        folders: state.folders,
        defaultPaywall: state.defaultPaywall,
      },
    }),
  );
  await page.route("**/api/admin/paywalls/default", (route) => {
    const body = route.request().postDataJSON() as { paywall: string | null };
    state.defaults.push(body);
    state.defaultPaywall = body.paywall;
    return route.fulfill({ json: body });
  });
  return state;
}

const reportDraft = (content: PageContent) =>
  draftPage("page_report", "report", "Quarterly report", content);

/** A published paywall made from a starter. */
function paywallDraft(id: string, starter: Starter, title: string) {
  const settings = overlayStarterSettings(starter);
  return {
    ...draftPage(
      id,
      `overlays/${id}`,
      title,
      overlayStarterContent(starter, { title, settings }),
    ),
    status: "published" as const,
    hasUnpublishedChanges: false,
    publishedAt: now,
  };
}

test("an admin starts a paywall from the gallery and sets how it shows", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page, []);
  const made = draftPage(
    "page_pw",
    "overlays/subscribe-to-keep-reading",
    "Subscribe to keep reading",
    overlayStarterContent("paywall-keep-reading", {
      settings: overlayStarterSettings("paywall-keep-reading"),
    }),
  );
  const summary = (): OverlaySummary => ({
    id: made.id,
    name: "subscribe-to-keep-reading",
    title: made.title,
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: now,
    settings: overlaySettingsOf(made.content),
    scheduledAt: null,
    goal: "convert",
    week: { shows: 0, conversions: 0 },
  });
  await page.route("**/api/admin/overlays", (route) => {
    if (route.request().method() === "POST") {
      state.created = route.request().postDataJSON();
      state.paywalls = [made];
      return route.fulfill({ status: 201, json: summary() });
    }
    return route.fulfill({
      json: { overlays: state.paywalls.length ? [summary()] : [] },
    });
  });
  await page.route(`**/api/admin/overlays/${made.id}/checks`, (route) =>
    route.fulfill({ json: { linked: false, missingTargets: [], forms: [] } }),
  );

  // The gallery's paywalls: five starting points, the last for "Free with
  // your email" (part B).
  await page.goto("/admin/overlays/new?kind=paywall");
  const cards = page
    .getByRole("region", { name: "Starting points" })
    .getByRole("listitem");
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toContainText("Paywall");
  await expect(cards.last()).toContainText("Free with your email");
  await page
    .getByRole("button", { name: "Use this: Subscribe to keep reading" })
    .click();
  await expect
    .poll(() => state.created)
    .toEqual({ starter: "paywall-keep-reading" });
  await expect(page).toHaveURL(/\/admin\/pages\/page_pw\/edit/);
  await expect(page.getByRole("status")).toHaveText("Saved");

  // Its own blocks to insert, and no Locked block inside a paywall.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByRole("button", { name: /^Plans/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Locked/ })).toHaveCount(0);

  // How it shows: in place, or over the page. It has no opening rules.
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("tab", { name: "Overlay" }).click();
  await expect(panel.getByRole("radio", { name: "Corner" })).toHaveCount(0);
  await expect(panel.getByText("Opens when")).toHaveCount(0);
  await panel.getByRole("radio", { name: "Over the page" }).click();
  await expect
    .poll(() => overlaySettingsOf(made.content)?.paywall.display)
    .toBe("page");
  await expect(
    panel.getByRole("switch", { name: "Fade what's above it" }),
  ).toHaveCount(0);
  await panel.getByRole("radio", { name: "In place" }).click();
  await expect
    .poll(() => overlaySettingsOf(made.content)?.paywall.display)
    .toBe("inline");
  // The site's default: what locks without their own choice show.
  await panel.getByRole("switch", { name: "The site's default" }).click();
  await expect.poll(() => state.defaults).toEqual([{ paywall: "page_pw" }]);
  await expect(
    panel.getByRole("switch", { name: "The site's default" }),
  ).toBeChecked();
  expect(errors).toEqual([]);
});

test("an admin locks a section with the Locked block and checks both sides with Viewing as", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const content = report("block", true);
  const draft = reportDraft(content);
  const state = await adminSite(page, [draft]);
  const shown = paywallDraft(
    "page_pw_in",
    "paywall-keep-reading",
    "Keep reading",
  );
  state.paywalls = [shown];
  state.defaultPaywall = shown.id;
  const locks = () =>
    Object.values(draft.content).filter(
      (each) => each.type.resolvedName === "Locked",
    );

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const canvas = page.locator(".page-editor-frame");
  const block = canvas.locator('[data-block="locked"]').first();
  await expect(block).toHaveAttribute("data-locked-view", "open");
  await expect(block.locator(".site-locked-badge")).toHaveText("Any paid plan");
  await expect(
    canvas.getByRole("heading", { name: "The members' numbers" }),
  ).toBeVisible();

  // Everyone: the paywall stands in its place.
  const viewing = page.getByRole("button", { name: "Viewing as: Has access" });
  await viewing.click();
  await page.getByRole("menuitemradio", { name: "Everyone" }).click();
  await expect(block).toHaveAttribute("data-locked-view", "locked");
  await expect(
    block.getByRole("heading", { name: "Subscribe to keep reading" }),
  ).toBeVisible();
  await expect(
    canvas.getByRole("heading", { name: "The members' numbers" }),
  ).toHaveCount(0);
  // Pro passes any paid plan; Free doesn't.
  await page.getByRole("button", { name: "Viewing as: Everyone" }).click();
  await page.getByRole("menuitemradio", { name: "Pro" }).click();
  await expect(block).toHaveAttribute("data-locked-view", "open");
  await page.getByRole("button", { name: "Viewing as: Pro" }).click();
  await page.getByRole("menuitemradio", { name: "Signed in (Free)" }).click();
  await expect(block).toHaveAttribute("data-locked-view", "locked");
  // Only a way of looking: nothing changed.
  expect(locks()).toHaveLength(1);

  // A new Locked block: any account, with a heading and a line inside.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers
    .getByRole("button", { name: /^Section/ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: /^Locked/ }).click();
  await expect.poll(() => locks().length).toBe(2);
  const added = () => locks().find((each) => each.nodes.length === 2);
  expect(added()?.props.rule).toEqual({ signedIn: true });
  // Free passes "Signed in", so it shows its blocks.
  await expect(
    canvas.getByRole("heading", { name: "For members" }),
  ).toBeVisible();
  // Its settings: any paid plan now, and Free meets its paywall.
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("combobox", { name: "Who can see it" }).click();
  await page.getByRole("option", { name: "Any paid plan" }).click();
  await expect.poll(() => added()?.props.rule).toEqual({ paid: true });
  await expect(panel).toContainText("any paid plan");
  await expect(
    canvas.getByRole("heading", { name: "For members" }),
  ).toHaveCount(0);
  // Layers marks it with who it opens for.
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(
    layers
      .getByRole("img", { name: "Locked. For members on any paid plan." })
      .first(),
  ).toBeVisible();
  // Nothing instead of a paywall.
  await panel.getByRole("radio", { name: "Nothing" }).click();
  await expect.poll(() => added()?.props.otherwise).toBe("hide");
  await expect(canvas.getByText("Hidden from these visitors")).toBeVisible();
  await expect(
    layers.getByRole("img", {
      name: "Locked. For members on any paid plan. Hidden from everyone else.",
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("an admin makes a page members-only from Page settings", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const draft = reportDraft(report("page", true));
  const state = await adminSite(page, [draft]);
  state.paywalls = [
    paywallDraft("page_pw_over", "paywall-members", "Members only"),
  ];
  state.defaultPaywall = "page_pw_over";

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(panel).toContainText("Everyone can see it");
  // Nothing locked yet: no Viewing as.
  await expect(page.getByRole("button", { name: /^Viewing as/ })).toHaveCount(
    0,
  );

  await panel.getByRole("button", { name: "Make it members-only" }).click();
  const dialog = page.getByRole("dialog", { name: "Who can see /report" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: /^These plans/ }).click();
  await dialog.getByRole("checkbox", { name: "Team" }).click();
  await expect(dialog).toContainText("Pro or Team");
  await dialog.getByRole("checkbox", { name: "Pro" }).click();
  await dialog.getByRole("combobox", { name: "Shown above it" }).click();
  await page.getByRole("option", { name: "The first 2 sections" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.access).toEqual([
    {
      id: draft.id,
      body: {
        access: { rule: { plans: ["team"] }, paywall: null, visible: 2 },
      },
    },
  ]);
  await expect(
    page.getByText("/report is members-only: Team", { exact: true }),
  ).toBeVisible();
  await expect(panel).toContainText("Members only: Team");
  await expect(panel).toContainText(
    "The first 2 sections show above the paywall.",
  );

  // Locked now, so Viewing as appears; Everyone sees two sections and the
  // paywall under them.
  await page.getByRole("button", { name: "Viewing as: Has access" }).click();
  await page.getByRole("menuitemradio", { name: "Everyone" }).click();
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.locator("[data-viewing-locked]")).toHaveCount(1);
  await expect(
    canvas.getByRole("heading", { name: "By region" }),
  ).toBeVisible();
  await expect(canvas.getByRole("heading", { name: "By plan" })).toBeHidden();
  await expect(
    canvas.getByRole("heading", { name: "Quarterly report is for members" }),
  ).toBeVisible();
  // A Team member sees it all.
  await page.getByRole("button", { name: "Viewing as: Everyone" }).click();
  await page.getByRole("menuitemradio", { name: "Team" }).click();
  await expect(canvas.locator("[data-viewing-locked]")).toHaveCount(0);
  await expect(canvas.getByRole("heading", { name: "By plan" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an admin gives a locked page free reads and early access, on the site's clock", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  // PRD 94, part B: the lead-ins, picked in the site's time zone.
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const draft = reportDraft(report("page", true));
  draft.access = { rule: { paid: true }, paywall: null, visible: 1 };
  const state = await adminSite(page, [draft]);
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "Europe/London",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("button", { name: "Change who can see it" }).click();
  const dialog = page.getByRole("dialog", { name: "Who can see /report" });
  const leadIns = dialog.getByRole("group", { name: "Lead-ins" });
  await leadIns.getByRole("checkbox", { name: "Free reads" }).check();
  await leadIns.getByRole("checkbox", { name: "Early access" }).check();
  // The date is the site's: its zone beside it, the moment in words.
  await expect(
    leadIns.getByRole("link", { name: "Europe/London" }),
  ).toBeVisible();
  await leadIns.getByLabel("Open to everyone from").fill("2026-12-15T09:00");
  await expect(leadIns).toContainText(
    "09:00 GMT on 15 December 2026, on the site's clock.",
  );
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.access.at(-1)).toEqual({
    id: draft.id,
    body: {
      access: {
        rule: { paid: true },
        paywall: null,
        visible: 1,
        meter: true,
        opensAt: "2026-12-15T09:00:00.000Z",
      },
    },
  });
  await expect(panel).toContainText("Free reads count");
  await expect(panel).toContainText(
    "Open to everyone from 09:00 GMT on 15 December 2026",
  );
  expect(errors).toEqual([]);
});

test("Pay to unlock has no free reads, even switched from a lock that had them", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  // PRD 94, part C follow-up: a read would open the whole page that's sold.
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const draft = reportDraft(report("page", true));
  draft.access = {
    rule: { email: true },
    paywall: null,
    visible: 1,
    meter: true,
  };
  await adminSite(page, [draft]);
  const sold: unknown[] = [];
  await page.route(`**/api/admin/pages/${draft.id}/unlock`, async (route) => {
    if (route.request().method() === "PUT") {
      sold.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          access: {
            rule: { products: ["prod_report"] },
            paywall: null,
            visible: 1,
          },
          accessFolder: null,
          unlock: {
            productId: "prod_report",
            price: 900,
            status: "active",
            selling: true,
            sold: 0,
          },
          currency: "gbp",
        },
      });
    }
    return route.fulfill({ json: { unlock: null, currency: "gbp" } });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("button", { name: "Change who can see it" }).click();
  const dialog = page.getByRole("dialog", { name: "Who can see /report" });
  const leadIns = dialog.getByRole("group", { name: "Lead-ins" });
  await expect(
    leadIns.getByRole("checkbox", { name: "Free reads" }),
  ).toBeChecked();
  await dialog.getByRole("radio", { name: /^Pay to unlock/ }).click();
  await expect(
    leadIns.getByRole("checkbox", { name: "Free reads" }),
  ).toHaveCount(0);
  await expect(
    leadIns.getByRole("checkbox", { name: "Early access" }),
  ).toBeVisible();
  await dialog.getByRole("textbox", { name: "Price" }).fill("9");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sold).toEqual([{ price: 900, paywall: null, visible: 1 }]);
  expect(errors).toEqual([]);
});

test("an admin makes a folder members-only from Admin → Pages", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const guide = draftPage("page_guides_setup", "guides/setup", "Setup", {});
  const other = draftPage(
    "page_guides_billing",
    "guides/billing",
    "Billing",
    {},
  );
  const state = await adminSite(page, [guide, other]);

  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "/guides/ actions" }).click();
  await page.getByRole("menuitem", { name: "Make it members-only" }).click();
  const dialog = page.getByRole("dialog", { name: "Who can see /guides/" });
  await expect(dialog).toContainText("pages added later");
  await dialog.getByRole("radio", { name: /^Signed in/ }).click();
  await expect(dialog).toContainText("Free with an account.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.folderSaves).toEqual([
    {
      folder: "guides",
      access: { rule: { signedIn: true }, paywall: null, visible: 1 },
    },
  ]);
  await expect(
    page.getByText("/guides/ is members-only: Signed in", { exact: true }),
  ).toBeVisible();
  // The folder's row says so, and its menu changes it.
  await expect(
    page.getByRole("row").filter({ hasText: "guides" }).first(),
  ).toContainText("Members");
  await page.getByRole("button", { name: "/guides/ actions" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Change who can see it" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
