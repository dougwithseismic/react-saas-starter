import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  formQuestionCount,
  type OverlayAudience,
  type OverlayRules,
  type OverlaySettings,
  type OverlaySiteRules,
  type OverlayStarter,
  type OverlaySummary,
  overlaySettingsOf,
  overlayStarterContent,
  type PageContent,
  type SiteOverlay,
  type SiteVisitor,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Who sees an overlay and when (PRD 88, part B), against a stubbed API. A
// visitor: a rule for returning visitors from a campaign waits for their
// return and never asks the server, while a signed-in rule asks it once;
// the higher priority opens first and quiet time holds the next back
// (every tab is the same visit) while a link still opens it; a top banner
// that makes room keeps it only when the page opening is all that opens
// it, and waits its turn by priority; `?overlay=`, the developer call and
// its event open one by name, fetched when the page doesn't carry it,
// focus goes back where it was, and analytics hears what opened it and how
// it closed; a layer's anchor opens one by click or keyboard, while a link
// inside it still goes; closing it after its form was sent isn't counted
// as a close; and on a phone a quick flick back up, or coming back to the
// tab after a while, counts as heading to leave. An admin: a three-part
// rule, explained by "Would it show?"; the list's priority and quiet time.
// A viewer reads it all and changes nothing. The verdict itself is unit
// tested in apps/server, the visit and the room's first paint in apps/web.
const now = "2026-11-30T10:00:00.000Z";
const formId = "form_news";

const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        {
          id: "femail",
          key: "email",
          type: "email",
          label: "Email",
          required: true,
        },
      ],
    },
  ],
  settings: {
    ...defaultFormSettings,
    submitLabel: "Subscribe",
    successTitle: "Check your inbox",
  },
};

const noTriggers: OverlaySettings["triggers"] = {
  load: false,
  exitIntent: false,
  delay: null,
  scroll: null,
  view: null,
  idle: null,
  visitPages: null,
  siteTime: null,
  click: null,
  afterForm: null,
  countries: [],
};
const always: OverlaySettings["frequency"] = {
  cap: "always",
  days: 7,
  closes: null,
  closeWait: null,
  stopWhen: "sent",
};

function overlay(
  starter: OverlayStarter,
  {
    id,
    name,
    title,
    priority,
    change,
  }: {
    id: string;
    name: string;
    title: string;
    priority?: number;
    change: (settings: OverlaySettings) => OverlaySettings;
  },
): SiteOverlay {
  const content = overlayStarterContent(starter, { title, formId });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings = change(start);
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  return { id, name, title, settings, content, targeted: true, priority };
}

/** One that opens as the page does, every time, for these people. */
const onLoad =
  (audience?: OverlayAudience) =>
  (settings: OverlaySettings): OverlaySettings => ({
    ...settings,
    triggers: { ...noTriggers, load: true },
    frequency: always,
    ...(audience ? { audience } : {}),
  });

const newsletter = overlay("newsletter", {
  id: "page_overlay_news",
  name: "newsletter",
  title: "Newsletter",
  priority: 1,
  change: (settings) => ({ ...settings, triggers: noTriggers }),
});

/** The Offers page: a button links the newsletter. */
function offersPage(change?: (page: PageContent) => void): PageContent {
  const page = starterPageContent("Offers");
  page.open = {
    type: { resolvedName: "Button" },
    isCanvas: false,
    props: {
      label: "Get the newsletter",
      href: "#overlay-newsletter",
      variant: "accent",
    },
    displayName: "Button",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  page.hero?.nodes.push("open");
  change?.(page);
  return page;
}

type Sent = { name: string; properties: Record<string, unknown> };

/**
 * A visitor's stubbed site, for every tab of the browser: the page, the
 * overlays it carries and the site-wide rules; overlays by name; the
 * server's facts about the visitor; and the analytics sent.
 */
async function visit(
  context: BrowserContext,
  overlays: SiteOverlay[],
  {
    rules,
    visitor = null,
    published = [],
    page: change,
    asking = false,
    regional = false,
  }: {
    rules?: OverlaySiteRules;
    visitor?: SiteVisitor | null;
    published?: SiteOverlay[];
    page?: (page: PageContent) => void;
    /** The cookie banner asks first, as a site that asks before tracking. */
    asking?: boolean;
    /**
     * Only where the law asks (with `asking`): the server says whether it
     * asks this visitor, a moment after the page opens.
     */
    regional?: boolean;
  } = {},
) {
  const seen = { visitor: 0, byName: [] as string[], events: [] as Sent[] };
  // Analytics posts with its fetch fallback, whose body every browser
  // here shows (WebKit hides a beacon's).
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "sendBeacon", {
      configurable: true,
      value: () => false,
    });
  });
  context.on("request", (request) => {
    if (new URL(request.url()).pathname !== "/api/events") return;
    try {
      const body = JSON.parse(request.postData() ?? "{}") as {
        events?: Sent[];
      };
      seen.events.push(...(body.events ?? []));
    } catch {
      /* Not a batch. */
    }
  });
  await context.route("**/api/events", (route) =>
    route.fulfill({ status: 204 }),
  );
  await context.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await context.route("**/api/site/consent", async (route) => {
    if (regional) await new Promise((done) => setTimeout(done, 1_500));
    return route.fulfill({
      json: asking
        ? { mode: "opt-in", regional, required: true }
        : { mode: "off", regional: false, required: false },
    });
  });
  // The server writes the mode into every page; the dev server doesn't.
  if (asking)
    await context.route(
      (url) => url.pathname === "/offers",
      async (route) => {
        if (route.request().resourceType() !== "document")
          return route.fallback();
        const response = await route.fetch();
        const html = (await response.text()).replace(
          "</head>",
          `<meta name="site-consent" content="opt-in${regional ? " regional" : ""}"></head>`,
        );
        return route.fulfill({ response, body: html });
      },
    );
  await context.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "offers",
            title: "Offers",
            description: "",
            content: offersPage(change),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          overlays,
          ...(rules ? { overlayRules: rules } : {}),
        },
      }),
  );
  await context.route("**/api/site/visitor", (route) => {
    seen.visitor++;
    if (!visitor) return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ json: visitor });
  });
  await context.route(/\/api\/site\/overlays\/[^/]+$/, (route) => {
    const name = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").pop() ?? "",
    );
    seen.byName.push(name);
    const found = published.find((item) => item.name === name);
    if (!found)
      return route.fulfill({
        status: 404,
        json: { error: "There's no published overlay by that name" },
      });
    return route.fulfill({ json: found });
  });
  await context.route(`**/api/forms/${formId}`, (route) =>
    route.fulfill({
      json: {
        id: formId,
        slug: "newsletter",
        status: "live",
        definition,
        turnstileSiteKey: null,
      },
    }),
  );
  await context.route(`**/api/forms/${formId}/submissions`, (route) =>
    route.fulfill({ json: { ok: true, id: "sub_1" } }),
  );
  return seen;
}

/** Waits long enough for an automatic trigger that would fire to have. */
const settle = (page: Page) => page.waitForTimeout(1_000);

/**
 * Half an hour on without a page view: the next page, in any tab, starts
 * the browser's next visit.
 */
const endVisit = (page: Page) =>
  page.evaluate(() => {
    const visit = JSON.parse(localStorage.getItem("site-visit") ?? "{}");
    localStorage.setItem(
      "site-visit",
      JSON.stringify({ ...visit, lastActive: Date.now() - 31 * 60_000 }),
    );
  });

/** What analytics heard, by event name. */
const heard = (seen: { events: Sent[] }, name: string) =>
  seen.events
    .filter((event) => event.name === name)
    .map((event) => event.properties);

test("a rule for returning visitors from a campaign waits for their return, without asking the server", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const back = overlay("launch", {
    id: "page_overlay_back",
    name: "welcome-back",
    title: "Welcome back",
    change: onLoad({
      match: "all",
      conditions: [
        { type: "visitor", not: false, value: "returning" },
        {
          type: "utm",
          not: false,
          key: "campaign",
          op: "is",
          value: "launch",
        },
      ],
    }),
  });
  const seen = await visit(context, [back]);
  // The first visit, from the campaign: not yet.
  await page.goto("/offers?utm_campaign=launch");
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(page);
  await expect(page.getByRole("dialog", { name: "Welcome back" })).toHaveCount(
    0,
  );
  // A new tab is the same visit: still their first.
  const tab = await context.newPage();
  await tab.goto("/offers?utm_campaign=launch");
  await expect(
    tab.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(tab);
  await expect(tab.getByRole("dialog", { name: "Welcome back" })).toHaveCount(
    0,
  );
  // Half an hour later they're back, without the campaign: still no.
  await endVisit(tab);
  const plain = await context.newPage();
  await plain.goto("/offers");
  await expect(
    plain.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(plain);
  await expect(plain.getByRole("dialog", { name: "Welcome back" })).toHaveCount(
    0,
  );
  // Back again another time, from the campaign: it opens.
  await endVisit(plain);
  const again = await context.newPage();
  await again.goto("/offers?utm_campaign=launch");
  await expect(
    again.getByRole("dialog", { name: "Welcome back" }),
  ).toBeVisible();
  // Its rule is decided in the browser: the server is never asked.
  expect(seen.visitor).toBe(0);
  expect(errors).toEqual([]);
});

test("a rule for signed-in visitors asks the server once, and follows its answer", async ({
  page,
  context,
}) => {
  const members = overlay("launch", {
    id: "page_overlay_members",
    name: "members",
    title: "Members' offer",
    change: onLoad({
      match: "all",
      conditions: [{ type: "signedIn", not: false }],
    }),
  });
  const seen = await visit(context, [members], {
    visitor: {
      country: null,
      countryHeader: false,
      signedIn: true,
      plan: null,
      trial: false,
      ordered: false,
      freeDelivery: null,
    },
  });
  await page.goto("/offers");
  await expect(
    page.getByRole("dialog", { name: "Members' offer" }),
  ).toBeVisible();
  expect(seen.visitor).toBe(1);

  // Signed out, it stays shut.
  const other = await context.browser()?.newContext();
  if (!other) throw new Error("A second browser profile");
  const out = await visit(other, [members], {
    visitor: {
      country: null,
      countryHeader: false,
      signedIn: false,
      plan: null,
      trial: false,
      ordered: false,
      freeDelivery: null,
    },
  });
  const outside = await other.newPage();
  await outside.goto("/offers");
  await expect(
    outside.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await expect.poll(() => out.visitor).toBe(1);
  await settle(outside);
  await expect(
    outside.getByRole("dialog", { name: "Members' offer" }),
  ).toHaveCount(0);
  await other.close();
});

const first = overlay("launch", {
  id: "page_overlay_first",
  name: "first",
  title: "First up",
  priority: 0,
  change: onLoad(),
});
const second = overlay("newsletter", {
  id: "page_overlay_news",
  name: "newsletter",
  title: "Newsletter",
  priority: 1,
  change: onLoad(),
});

test("the higher priority opens first, and the next follows once it closes", async ({
  page,
  context,
}) => {
  // The page carries them in any order: priority decides.
  await visit(context, [second, first]);
  await page.goto("/offers");
  const one = page.getByRole("dialog", { name: "First up" });
  await expect(one).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(one).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Newsletter" })).toBeVisible();
});

test("quiet time keeps it to one a visit, and a link still opens the next", async ({
  page,
  context,
}) => {
  await visit(context, [second, first], {
    rules: { quiet: "visit", minutes: 10, timeZone: "UTC" },
  });
  await page.goto("/offers");
  const one = page.getByRole("dialog", { name: "First up" });
  await expect(one).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(one).toBeHidden();
  await settle(page);
  const next = page.getByRole("dialog", { name: "Newsletter" });
  await expect(next).toHaveCount(0);
  // A reload is the same visit: still quiet.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // So is a new tab.
  const tab = await context.newPage();
  await tab.goto("/offers");
  await expect(
    tab.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(tab);
  await expect(tab.getByRole("dialog")).toHaveCount(0);
  await tab.close();
  // Links always open theirs.
  await page.getByRole("link", { name: "Get the newsletter" }).click();
  await expect(next).toBeVisible();
});

/** A top banner that makes room, opened by the page or after a delay. */
const topBanner = (
  triggers: Partial<OverlaySettings["triggers"]>,
  priority = 1,
  scroll: OverlaySettings["banner"]["scroll"] = "stays",
) =>
  overlay("top-bar", {
    id: "page_overlay_bar",
    name: "launch-bar",
    title: "Launch bar",
    priority,
    change: (settings) => ({
      ...settings,
      position: "top",
      banner: { scroll, push: true },
      triggers: { ...noTriggers, ...triggers },
      frequency: always,
    }),
  });

/** A corner card that opens after a second, like the return-visit nudge. */
const nudge = overlay("newsletter", {
  id: "page_overlay_nudge",
  name: "welcome-back",
  title: "Welcome back",
  priority: 2,
  change: (settings) => ({
    ...settings,
    kind: "corner",
    position: "bottom-right",
    triggers: { ...noTriggers, delay: 1 },
    frequency: always,
  }),
});
/** A modal that opens as the page does, once in this browser. */
const firstOnce = overlay("launch", {
  id: "page_overlay_first",
  name: "first",
  title: "First up",
  priority: 0,
  change: (settings) => ({
    ...onLoad()(settings),
    frequency: { ...always, cap: "once" },
  }),
});

test("a banner opens beside the page's overlay: neither waits for the other, and quiet time leaves the banner be", async ({
  page,
  context,
}) => {
  // Quiet time allows one overlay a visit, and the modal outranks the
  // banner.
  const seen = await visit(
    context,
    [topBanner({ load: true }), nudge, firstOnce],
    { rules: { quiet: "visit", minutes: 10, timeZone: "UTC" } },
  );
  await page.goto("/offers");
  // The banner opens over the room the page kept for it, and doesn't take
  // the page's one place for an overlay: the modal opens with it.
  const bar = page.getByRole("region", { name: "Launch bar" });
  await expect(bar).toBeVisible();
  await expect(page.locator("[data-overlay-room]:not([hidden])")).toHaveCount(
    1,
  );
  const modal = page.getByRole("dialog", { name: "First up" });
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  // The modal took this visit's turn: the corner card doesn't follow it.
  await settle(page);
  // On a phone the corner card is a bottom sheet over a backdrop: a dialog.
  const corner = page.getByRole(
    test.info().project.name === "mobile" ? "dialog" : "region",
    { name: "Welcome back" },
  );
  await expect(corner).toHaveCount(0);
  await expect(bar).toBeVisible();
  // Both opened as the page did, in either order.
  const shown = () =>
    heard(seen, "overlay_shown")
      .map((event) => `${event.overlay} ${event.trigger}`)
      .sort();
  await expect
    .poll(shown)
    .toEqual([`${firstOnce.id} load`, "page_overlay_bar load"].sort());
  // The next visit: the banner as the page opens, and the corner card
  // after its wait, beside it. The banner neither held the page's one
  // place nor started quiet time.
  await endVisit(page);
  await page.reload();
  await expect(bar).toBeVisible();
  await expect(corner).toBeVisible({ timeout: 5_000 });
  await expect(bar).toBeVisible();
  await expect
    .poll(shown)
    .toEqual(
      [
        `${firstOnce.id} load`,
        "page_overlay_bar load",
        "page_overlay_bar load",
        "page_overlay_nudge delay",
      ].sort(),
    );
});

test("a top banner that scrolls away opens over the room the page kept for it, at its size", async ({
  page,
  context,
}) => {
  await visit(context, [topBanner({ load: true }, 1, "away")]);
  await page.goto("/offers");
  const bar = page.getByRole("region", { name: "Launch bar" });
  await expect(bar).toBeVisible();
  // The room is as tall as the banner, and the header sits below it: the
  // page doesn't move as it opens (a room of 0 let the header jump).
  const height = (await bar.boundingBox())?.height ?? 0;
  expect(height).toBeGreaterThan(0);
  const room = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>("[data-overlay-room]");
    return {
      height: element?.offsetHeight ?? 0,
      offset: document.documentElement.style.getPropertyValue(
        "--site-banner-offset",
      ),
    };
  });
  expect(Math.abs(room.height - height)).toBeLessThan(2);
  expect(Math.abs(Number.parseFloat(room.offset) - height)).toBeLessThan(2);
});

test("while the cookie banner asks, a top banner opens over its kept room and the rest wait for the answer", async ({
  page,
  context,
}) => {
  await visit(context, [topBanner({ load: true }, 1, "away"), firstOnce], {
    asking: true,
  });
  await page.goto("/offers");
  const cookies = page.getByRole("region", { name: "Cookies" });
  await expect(cookies).toBeVisible();
  // The page kept the bar's room as it opened: the bar opens over it now,
  // rather than leave an empty band above the header until an answer.
  const bar = page.getByRole("region", { name: "Launch bar" });
  await expect(bar).toBeVisible();
  await expect(page.locator("[data-overlay-room]:not([hidden])")).toHaveCount(
    1,
  );
  // The modal waits for the visitor's answer.
  const modal = page.getByRole("dialog", { name: "First up" });
  await page.waitForTimeout(600);
  await expect(modal).toBeHidden();
  await cookies.getByRole("button", { name: "Decline" }).click();
  await expect(modal).toBeVisible();
});

test("where the cookie banner asks by region, a popup waits for the server to say, then for the answer", async ({
  page,
  context,
}) => {
  await visit(context, [firstOnce], { asking: true, regional: true });
  await page.goto("/offers");
  // Before the server says whether the banner asks this visitor, nothing
  // opens by itself: no popup over a banner about to appear.
  const modal = page.getByRole("dialog", { name: "First up" });
  const cookies = page.getByRole("region", { name: "Cookies" });
  await page.waitForTimeout(800);
  await expect(modal).toBeHidden();
  await expect(cookies).toBeVisible();
  await page.waitForTimeout(600);
  await expect(modal).toBeHidden();
  await cookies.getByRole("button", { name: "Decline" }).click();
  await expect(modal).toBeVisible();
  // One at a time: the cookie banner has gone.
  await expect(cookies).toBeHidden();
});

test("a banner is drawn once over its room, and closed for good the next page loads no overlay code while a link still opens one", async ({
  page,
  context,
}) => {
  const closesOnce = overlay("top-bar", {
    id: "page_overlay_bar",
    name: "launch-bar",
    title: "Launch bar",
    priority: 1,
    change: (settings) => ({
      ...settings,
      position: "top",
      banner: { scroll: "stays", push: true },
      triggers: { ...noTriggers, load: true },
      frequency: { ...always, closes: 1 },
    }),
  });
  const seen = await visit(context, [closesOnce, newsletter]);
  const loads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/overlays/runtime")) loads.push(request.url());
  });
  await page.goto("/offers");
  const bar = page.getByRole("region", { name: "Launch bar" });
  await expect(bar).toBeVisible();
  // Opened over the room the page kept, it's drawn there once: the room
  // keeps its height and lets its copy go.
  const room = page.locator("[data-overlay-room]");
  await expect(room).toHaveCount(1);
  await expect(room.locator(".site-overlay-box")).toHaveCount(0);
  const height = (await bar.boundingBox())?.height ?? 0;
  expect(
    Math.abs(
      (await room.evaluate((el) => (el as HTMLElement).offsetHeight)) - height,
    ),
  ).toBeLessThan(2);
  expect(loads.length).toBeGreaterThan(0);
  const shown = () =>
    heard(seen, "overlay_shown").map((event) => event.trigger);
  await expect.poll(shown).toEqual(["load"]);
  await bar.getByRole("button", { name: "Close" }).click();
  await expect(bar).toBeHidden();

  // Closed once is closed for good: the next page keeps no room for it,
  // and nothing else can open by itself, so no overlay code loads.
  loads.length = 0;
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(page);
  await expect(room).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  expect(loads).toEqual([]);
  // A link to one still opens it, loading the code then.
  await page.getByRole("link", { name: "Get the newsletter" }).click();
  await expect(page.getByRole("dialog", { name: "Newsletter" })).toBeVisible();
  expect(loads.length).toBeGreaterThan(0);
  await expect.poll(shown).toEqual(["load", "click"]);
});

test("a top banner that waits for a delay keeps no room, and opens when it's up", async ({
  page,
  context,
}) => {
  const seen = await visit(context, [topBanner({ delay: 2 })]);
  await page.goto("/offers");
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  // Nothing holds a room for it, and it hasn't opened with the page.
  await expect(page.locator("[data-overlay-room]")).toHaveCount(0);
  const bar = page.getByRole("region", { name: "Launch bar" });
  await expect(bar).toHaveCount(0);
  await expect(bar).toBeVisible({ timeout: 5_000 });
  await expect
    .poll(() => heard(seen, "overlay_shown").map((event) => event.trigger))
    .toEqual(["delay"]);
});

test("its address, the developer call and its event open one by name, and analytics hears how", async ({
  page,
  context,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A link to it in a closed menu comes first on the page: focus never
  // goes back there.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const hidden = document.createElement("a");
      hidden.href = "#overlay-newsletter";
      hidden.textContent = "Newsletter, in a closed menu";
      hidden.style.visibility = "hidden";
      document.body.prepend(hidden);
    });
  });
  // The page carries none: it's fetched by name, once.
  const seen = await visit(context, [], {
    published: [newsletter],
    page: (content) => {
      content.plans = {
        type: { resolvedName: "Button" },
        isCanvas: false,
        props: { label: "See plans", href: "/pricing", variant: "accent" },
        displayName: "Button",
        custom: {},
        hidden: false,
        nodes: [],
        linkedNodes: {},
        parent: "hero",
      };
      content.hero?.nodes.push("plans");
    },
  });
  await page.goto("/offers?overlay=newsletter");
  const dialog = page.getByRole("dialog", { name: "Newsletter" });
  await expect(dialog).toBeVisible();
  expect(seen.byName).toEqual(["newsletter"]);
  // Focus goes back to the first link to it.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Get the newsletter" }),
  ).toBeFocused();

  // Opened from code, focus goes back to where it was.
  const plans = page.getByRole("link", { name: "See plans" });
  await plans.focus();
  await page.evaluate(() =>
    (
      window as unknown as { site: { overlays: { open(name: string): void } } }
    ).site.overlays.open("newsletter"),
  );
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(plans).toBeFocused();
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("site:open-overlay", { detail: { name: "newsletter" } }),
    ),
  );
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(seen.byName).toEqual(["newsletter"]);

  // A name nothing is published under opens nothing and breaks nothing.
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("site:open-overlay", { detail: "missing" }),
    ),
  );
  await expect.poll(() => seen.byName).toEqual(["newsletter", "missing"]);
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // overlay_shown says what opened it, on which page, the device and where
  // the visit came from (PRD 88, part C); overlay_closed says how it closed.
  const named = (name: string) =>
    seen.events.filter((event) => event.name === name);
  await expect
    .poll(() => named("overlay_closed").length, { timeout: 15_000 })
    .toBe(3);
  const shownOn = {
    path: "/offers",
    device: isMobile ? "phone" : "desktop",
    source: "direct",
  };
  expect(named("overlay_shown").map((event) => event.properties)).toEqual([
    { overlay: newsletter.id, trigger: "address", ...shownOn },
    { overlay: newsletter.id, trigger: "api", ...shownOn },
    { overlay: newsletter.id, trigger: "api", ...shownOn },
  ]);
  expect(named("overlay_closed").map((event) => event.properties.how)).toEqual([
    "escape",
    "button",
    "escape",
  ]);
  expect(errors).toEqual([]);
});

test("a click or a key on a layer with its anchor id opens it, and a link inside it still goes", async ({
  page,
  context,
}) => {
  const deal = overlay("launch", {
    id: "page_overlay_deal",
    name: "deal",
    title: "Today's deal",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, click: "deal" },
    }),
  });
  await visit(context, [deal], {
    page: (content) => {
      if (!content.hero) return;
      content.hero.props = { ...content.hero.props, anchor: "deal" };
      content.plans = {
        type: { resolvedName: "Button" },
        isCanvas: false,
        props: { label: "See plans", href: "/pricing", variant: "accent" },
        displayName: "Button",
        custom: {},
        hidden: false,
        nodes: [],
        linkedNodes: {},
        parent: "hero",
      };
      content.hero.nodes.push("plans");
    },
  });
  await page.goto("/offers");
  const layer = page.locator("#deal");
  await expect(layer).toBeVisible();
  // A section isn't a control: it becomes a button a keyboard reaches.
  await expect(layer).toHaveAttribute("role", "button");
  await expect(layer).toHaveAttribute("tabindex", "0");
  await expect(layer).toHaveAttribute("aria-haspopup", "dialog");
  await settle(page);
  // Nothing opens it by itself.
  const dialog = page.getByRole("dialog", { name: "Today's deal" });
  await expect(dialog).toHaveCount(0);
  // Enter (or Space) on it opens it; focus comes back to it on close.
  await layer.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(layer).toBeFocused();
  await page.keyboard.press(" ");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // A click anywhere on it opens it.
  await layer.locator("h1").click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // A link inside it goes where it goes, and opens nothing. (Inside a
  // button its role is hidden from the accessibility tree, so by its href.)
  await layer.locator('a[href="/pricing"]').click();
  await expect(page).toHaveURL(/\/pricing$/);
  await settle(page);
  await expect(dialog).toHaveCount(0);
});

test("closing it after its form was sent counts as sent, not as a close", async ({
  page,
  context,
}) => {
  const signup = overlay("newsletter", {
    id: "page_overlay_signup",
    name: "signup",
    title: "Join the list",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, load: true },
      // Stops after one close, but not once sent: so a reload shows
      // whether the close was counted.
      frequency: { ...always, closes: 1, stopWhen: "never" },
      afterSubmit: "success",
    }),
  });
  const seen = await visit(context, [signup]);
  await page.goto("/offers");
  const dialog = page.getByRole("dialog", { name: "Join the list" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByRole("button", { name: "Subscribe" }).click();
  await expect(dialog.getByText("Check your inbox")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  const stored = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem("site-overlay:page_overlay_signup") ?? "{}",
    ),
  );
  expect(stored.closes).toBeUndefined();
  expect(stored.done).toBe(true);
  await expect
    .poll(() => heard(seen, "overlay_closed"))
    .toEqual([{ overlay: signup.id, how: "form" }]);
  // Not a close: it still shows next time.
  await page.reload();
  await expect(dialog).toBeVisible();
  // Closed without sending, it is one, and the limit holds.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(page);
  await expect(dialog).toHaveCount(0);
});

test("on a phone, a quick flick back up after reading a third of the page is heading to leave", async ({
  page,
  context,
}) => {
  test.skip(test.info().project.name !== "mobile", "Phones only");
  const leaving = overlay("exit-offer", {
    id: "page_overlay_wait",
    name: "wait",
    title: "Before you go",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, exitIntent: true },
      frequency: always,
    }),
  });
  await visit(context, [leaving]);
  await page.goto("/offers");
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await page.evaluate(() => {
    document.body.style.minHeight = "4000px";
  });
  const dialog = page.getByRole("dialog", { name: "Before you go" });
  /** Scrolls to `from`, then to `to` a frame or two later. */
  const flick = (from: number, to: number) =>
    page.evaluate(
      async ([a, b]) => {
        const frame = () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          );
        window.scrollTo({ top: a, behavior: "instant" });
        await frame();
        window.scrollTo({ top: b, behavior: "instant" });
        await frame();
      },
      [from, to],
    );
  // A quick flick up before reading a third: nothing.
  await flick(600, 50);
  await page.waitForTimeout(500);
  await expect(dialog).toHaveCount(0);
  // Reading down, and a small step back: nothing.
  await flick(2000, 1950);
  await page.waitForTimeout(500);
  await expect(dialog).toHaveCount(0);
  // A quick flick back up: it opens.
  await flick(2100, 1500);
  await expect(dialog).toBeVisible();
});

test("on a phone, coming back to the tab after a while is heading to leave, but not after a quick look elsewhere", async ({
  page,
  context,
}) => {
  test.skip(test.info().project.name !== "mobile", "Phones only");
  const leaving = overlay("exit-offer", {
    id: "page_overlay_wait",
    name: "wait",
    title: "Before you go",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, exitIntent: true },
      frequency: always,
    }),
  });
  // The page's clock, moved on as the test says; and the tab hidden and
  // shown as the test says.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    const host = window as unknown as { skew: number; tab: string };
    host.skew = 0;
    host.tab = "visible";
    Date.now = () => real() + host.skew;
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => host.tab,
    });
  });
  await visit(context, [leaving]);
  await page.goto("/offers");
  await expect(
    page.getByRole("heading", { name: "Offers", level: 1 }),
  ).toBeVisible();
  await settle(page);
  const away = (ms: number) =>
    page.evaluate((skip) => {
      const host = window as unknown as { skew: number; tab: string };
      host.tab = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      host.skew += skip;
      host.tab = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    }, ms);
  const dialog = page.getByRole("dialog", { name: "Before you go" });
  // Five seconds away, copying a code: nothing.
  await away(5_000);
  await page.waitForTimeout(500);
  await expect(dialog).toHaveCount(0);
  // A minute away: it opens as they come back.
  await away(60_000);
  await expect(dialog).toBeVisible();
});

/* Admin ----------------------------------------------------------------- */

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
  };
}

function formDetail(): FormDetail {
  return {
    id: formId,
    name: "Newsletter",
    slug: formId,
    status: "live",
    unpublished: false,
    submissions: 0,
    newSubmissions: 0,
    lastSubmissionAt: null,
    updatedAt: now,
    publishedAt: now,
    fields: formQuestionCount(definition),
    draft: definition,
    published: definition,
    screens: {},
    publishedScreens: null,
    layout: null,
    publishedLayout: null,
    pages: [],
  };
}

/**
 * An admin's (or a viewer's) stubbed site: two published overlays, the
 * pages and the form; `state` holds what was saved.
 */
async function adminSite(
  page: Page,
  {
    role = "admin",
    audience,
  }: { role?: "admin" | "viewer"; audience?: OverlayAudience } = {},
) {
  // Whatever the editor asks that these tests don't answer finds nothing.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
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
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  const content = overlayStarterContent("newsletter", {
    title: "Newsletter signup",
    formId,
  });
  const start = overlaySettingsOf(content);
  if (audience && start && content.ROOT)
    content.ROOT.props = {
      ...content.ROOT.props,
      overlay: { ...start, audience },
    };
  const sale = overlayStarterContent("top-bar", { title: "Spring sale" });
  const state = {
    overlay: draftPage(
      "page_ovl",
      "overlays/newsletter-signup",
      "Newsletter signup",
      content,
    ),
    home: draftPage("page_home", "home", "Home", starterPageContent("Home")),
    overlays: [] as OverlaySummary[],
    rules: {
      quiet: "off",
      minutes: 10,
      timeZone: "UTC",
      order: [],
      updatedAt: null,
    } as OverlayRules,
    puts: [] as { path: string; body: unknown }[],
  };
  const summary = (
    id: string,
    name: string,
    title: string,
    from: PageContent,
  ): OverlaySummary => ({
    id,
    name,
    title,
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    settings: overlaySettingsOf(from),
    scheduledAt: null,
    goal: "announce",
    week: { shows: 0, conversions: 0 },
  });
  state.overlays = [
    summary(
      state.overlay.id,
      "newsletter-signup",
      "Newsletter signup",
      content,
    ),
    summary("page_sale", "spring-sale", "Spring sale", sale),
  ];
  state.rules.order = state.overlays.map((item) => item.id);
  await page.route("**/api/admin/overlays", (route) =>
    route.fulfill({ json: { overlays: state.overlays } }),
  );
  await page.route("**/api/admin/overlays/rules", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Partial<OverlayRules>;
      state.puts.push({ path: "rules", body });
      state.rules = { ...state.rules, ...body, updatedAt: now };
    }
    return route.fulfill({ json: state.rules });
  });
  await page.route("**/api/admin/overlays/order", (route) => {
    const body = route.request().postDataJSON() as { order: string[] };
    state.puts.push({ path: "order", body });
    state.rules = { ...state.rules, order: body.order, updatedAt: now };
    state.overlays = body.order.flatMap(
      (id) => state.overlays.find((item) => item.id === id) ?? [],
    );
    return route.fulfill({ json: state.rules });
  });
  await page.route("**/api/admin/forms", (route) =>
    route.fulfill({ json: { forms: [formDetail()] } }),
  );
  await page.route(`**/api/admin/forms/${formId}`, (route) =>
    route.fulfill({ json: formDetail() }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [state.home], folderPasswords: [] } }),
  );
  for (const key of ["overlay", "home"] as const)
    await page.route(`**/api/admin/pages/${state[key].id}`, (route) => {
      if (route.request().method() === "PATCH")
        state[key] = { ...state[key], ...route.request().postDataJSON() };
      return route.fulfill({ json: state[key] });
    });
  return state;
}

test("an admin builds a three-part rule and Would it show? explains it", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  const audience = () => overlaySettingsOf(state.overlay.content)?.audience;
  await page.goto(`/admin/pages/${state.overlay.id}/edit?section=who`);
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(
    panel.getByText("Everyone, on every page its triggers run on."),
  ).toBeVisible();
  const add = async (label: string) => {
    await panel.getByRole("button", { name: "Add a condition" }).click();
    await page.getByRole("combobox", { name: "Search conditions" }).fill(label);
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  const rule = panel.getByRole("list", { name: "Who sees it" });

  // On a computer...
  await add("Device");
  const devices = rule.getByRole("group", { name: "Devices" });
  await devices.getByRole("button", { name: "Computer" }).click();
  await devices.getByRole("button", { name: "Phone" }).click();
  await expect(
    rule.getByRole("listitem", { name: "They're on a computer" }),
  ).toBeVisible();
  // ...back for a second visit or more...
  await add("Visit number");
  await expect(
    rule.getByRole("listitem", { name: "It's their 2nd visit or later" }),
  ).toBeVisible();
  // ...from search or email.
  await add("Source");
  await rule
    .getByRole("group", { name: "Sources" })
    .getByRole("button", { name: "Email" })
    .click();
  await expect(
    rule.getByRole("listitem", { name: "They came from search or email" }),
  ).toBeVisible();
  await expect(rule.getByRole("listitem")).toHaveCount(3);
  await expect
    .poll(() => audience()?.conditions.map((item) => item.type))
    .toEqual(["device", "visits", "source"]);
  expect(audience()?.match).toBe("all");
  // Folded, the part's heading reads it as a sentence.
  const who = panel.getByRole("button", { name: /^Who sees it/ });
  await who.click();
  await expect(who).toContainText(
    "They're on a computer, it's their 2nd visit or later and they came from search or email",
  );
  await who.click();

  // Would it show? A first visit: no, and why.
  const checker = panel.getByRole("region", { name: "Would it show?" });
  const verdict = checker.getByRole("status");
  await expect(verdict).toHaveText(
    /^No: .It's their 2nd visit or later. isn't true here\. It's their 1st visit\.$/,
  );
  // A third visit, from email: yes, with each part true.
  const visits = checker.getByRole("textbox", { name: "Visit", exact: true });
  await visits.fill("3");
  await visits.press("Enter");
  await checker.getByRole("combobox", { name: "Came from" }).click();
  await page.getByRole("option", { name: "Email" }).click();
  await expect(verdict).toHaveText(/^Yes: everything in its rule is true/);
  for (const line of [
    "They're on a computer",
    "It's their 2nd visit or later",
    "They came from search or email",
  ])
    await expect(
      checker
        .getByRole("listitem")
        .filter({ hasText: line })
        .getByRole("img", { name: "True" }),
    ).toBeVisible();
  // On a phone: no, and the line that fails says so.
  await checker.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: "Phone" }).click();
  await expect(verdict).toHaveText(
    /^No: .They're on a computer. isn't true here\. They're on a phone\.$/,
  );
  await expect(
    checker
      .getByRole("listitem")
      .filter({ hasText: "They're on a computer" })
      .getByRole("img", { name: "Not true" }),
  ).toBeVisible();

  // Any of them, and the visit turned round, reads and saves so.
  await panel
    .getByRole("radiogroup", { name: "Show when" })
    .getByRole("radio", { name: "Any match" })
    .click();
  await rule
    .getByRole("listitem", { name: "It's their 2nd visit or later" })
    .getByRole("radiogroup", { name: "Reads" })
    .getByRole("radio", { name: "Fewer" })
    .click();
  await expect(
    rule.getByRole("listitem", { name: "It's their first visit" }),
  ).toBeVisible();
  await expect.poll(() => audience()?.match).toBe("any");
  expect(audience()?.conditions[1]).toMatchObject({
    type: "visits",
    not: true,
    min: 2,
  });
  expect(errors).toEqual([]);
});

test("until they answer, then again after 90 days: Would it show? reads how long ago", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page, {
    audience: {
      match: "all",
      conditions: [
        { type: "form", formId, not: true, when: "within", days: 90 },
      ],
    },
  });
  const audience = () => overlaySettingsOf(state.overlay.content)?.audience;
  await page.goto(`/admin/pages/${state.overlay.id}/edit?section=who`);
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  const rule = panel.getByRole("list", { name: "Who sees it" });
  await expect(
    rule.getByRole("listitem", {
      name: "They haven't sent “Newsletter” in the last 90 days",
    }),
  ).toBeVisible();

  // Never sent: it shows.
  const checker = panel.getByRole("region", { name: "Would it show?" });
  const verdict = checker.getByRole("status");
  await expect(verdict).toHaveText(/^Yes: everything in its rule is true/);
  // Sent today: it doesn't, and says when.
  await checker.getByRole("switch", { name: "Sent “Newsletter”" }).click();
  await expect(verdict).toHaveText(/They sent it just now\.$/);
  await expect(verdict).toHaveText(/^No: /);
  // A hundred days ago: it asks again.
  const days = checker.getByRole("textbox", {
    name: "Days since they sent “Newsletter”",
  });
  await days.fill("100");
  await days.press("Enter");
  await expect(verdict).toHaveText(/^Yes: everything in its rule is true/);

  // Over 30 days ago instead: reads and saves so.
  const condition = rule.getByRole("listitem").first();
  await condition.getByRole("combobox", { name: "When" }).click();
  await page.getByRole("option", { name: "Over N days ago" }).click();
  const window = condition.getByRole("textbox", { name: "Days" });
  await window.fill("30");
  await window.press("Enter");
  await expect(
    rule.getByRole("listitem", {
      name: "They haven't sent “Newsletter”, or did in the last 30 days",
    }),
  ).toBeVisible();
  await expect
    .poll(() => audience()?.conditions[0])
    .toMatchObject({ type: "form", not: true, when: "before", days: 30 });
  // Sent 100 days ago is more than 30, so turned round: no.
  await expect(verdict).toHaveText(/^No: .*They sent it 100 days ago\.$/);
  expect(errors).toEqual([]);
});

test("an admin orders the list by priority and sets quiet time", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto("/admin/overlays");
  const handle = page.getByRole("button", {
    name: "Newsletter signup: priority 1 of 2. Alt+Up or Alt+Down to move it",
  });
  await expect(handle).toBeVisible();
  // Alt+Down moves it below the sale, and saves the order.
  await handle.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect
    .poll(() => state.puts.filter((put) => put.path === "order"))
    .toEqual([{ path: "order", body: { order: ["page_sale", "page_ovl"] } }]);
  await expect(
    page.getByRole("button", {
      name: "Newsletter signup: priority 2 of 2. Alt+Up or Alt+Down to move it",
    }),
  ).toBeVisible();

  // Quiet time: one per visit, then one every 30 minutes.
  const quiet = page.getByRole("combobox", { name: "Quiet time" });
  await expect(quiet).toContainText("Off");
  await quiet.click();
  await page.getByRole("option", { name: "One per visit" }).click();
  await expect(
    page.getByText("Quiet time: one overlay per visit"),
  ).toBeVisible();
  await quiet.click();
  await page.getByRole("option", { name: "One every few minutes" }).click();
  const minutes = page.getByRole("textbox", {
    name: "Minutes between overlays",
  });
  await minutes.fill("30");
  await minutes.press("Enter");
  await expect(
    page.getByText("Quiet time: one overlay every 30 minutes"),
  ).toBeVisible();
  // Leaving the field after Enter doesn't save it twice.
  await minutes.blur();
  await page.waitForTimeout(300);
  expect(
    state.puts.filter((put) => put.path === "rules").map((put) => put.body),
  ).toEqual([
    { quiet: "visit", minutes: 10 },
    { quiet: "minutes", minutes: 10 },
    { quiet: "minutes", minutes: 30 },
  ]);
  expect(errors).toEqual([]);
});

test("a viewer browses the starters and reads every rule, changing nothing", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page, {
    role: "viewer",
    audience: {
      match: "all",
      conditions: [{ type: "device", not: false, values: ["desktop"] }],
    },
  });
  await page.goto("/admin/overlays");
  await expect(page.getByRole("link", { name: "New overlay" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Browse starters" }),
  ).toBeVisible();
  // Priority shows as a number, and quiet time can't change.
  await expect(page.getByRole("button", { name: /: priority / })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("combobox", { name: "Quiet time" }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "Browse starters" }).click();
  await expect(page).toHaveURL(/\/admin\/overlays\/new$/);
  await expect(
    page.getByRole("region", { name: "Starting points" }).getByRole("listitem"),
  ).not.toHaveCount(0);

  if (test.info().project.name !== "desktop") return;
  // The editor: its rule reads, and can't change; Would it show? still
  // answers.
  await page.goto(`/admin/pages/${state.overlay.id}/edit?section=who`);
  const panel = page.getByRole("complementary", { name: "Style" });
  const rule = panel.getByRole("list", { name: "Who sees it" });
  await expect(
    rule.getByRole("listitem", { name: "They're on a computer" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Add a condition" }),
  ).toBeDisabled();
  await expect(
    rule.getByRole("group", { name: "Devices" }).getByRole("button", {
      name: "Phone",
    }),
  ).toBeDisabled();
  const checker = panel.getByRole("region", { name: "Would it show?" });
  await expect(checker.getByRole("status")).toHaveText(/^Yes/);
  await checker.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: "Phone" }).click();
  await expect(checker.getByRole("status")).toHaveText(/^No/);
  expect(errors).toEqual([]);
});
