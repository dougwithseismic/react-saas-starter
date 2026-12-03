import { expect, type Page, test } from "@playwright/test";
import {
  type DesignManifest,
  type DesignPage,
  type DesignRecord,
  type PageContent,
  type PageSummary,
  pageComponentNames,
} from "@repo/contracts";
import { stubRenderer } from "./shell";

// Admin → Design (PRD 107, parts A and B). The API is stubbed with a
// manifest the size of the starter's; the generator, the pages' state, the
// drafts and admin access are tested in apps/server
// (tests/unit/design-manifest.test.ts and tests/integration/design.test.ts).
// The previews are live: a page's draft draws in the page itself, an app
// screen's frame runs the app, and the cards' snapshots are drawn by a
// frame that runs it too, so the stubs cover them as well.
const now = "2026-12-02T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a live card's
    // frame going away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const record = (
  id: string,
  extra: Partial<DesignRecord> = {},
): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group: "Kit",
    file: "packages/ui/src/components/kit.tsx",
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
    ...extra,
  };
};

const kitNames = ["Button", "Badge", "Select", "SearchField", "Segmented"];
const ui = [
  ...kitNames,
  ...Array.from({ length: 125 }, (_, index) => `Kit${index}`),
].map((name, index) =>
  record(`ui:${name}`, {
    group: `kit-${index % 13}`,
    file: `packages/ui/src/components/kit-${index % 13}.tsx`,
    line: index + 1,
    uses: index % 4,
  }),
);
const blocks = pageComponentNames.map((name, index) =>
  record(`block:${name}`, {
    name: name.replace(/(?<=[a-z])(?=[A-Z])/g, " "),
    group: index < 20 ? "Layout" : "Site sections",
    file: "apps/web/src/features/editor/components.tsx",
    line: index + 10,
  }),
);
const routes = [
  record("route:__root__", { name: "Root", code: "Root", group: "Root" }),
  record("route:/admin", {
    path: "/admin",
    parent: "route:__root__",
    group: "Admin",
    code: "AdminShell",
    module: "apps/web/src/features/admin/shell.tsx",
  }),
  record("route:/admin/users", {
    path: "/admin/users",
    parent: "route:/admin",
    group: "Admin",
    code: "AdminUsersPage",
    module: "apps/web/src/features/admin/users.tsx",
    renders: ["ui:Button", "ui:Badge", "ui:SearchField"],
  }),
  ...Array.from({ length: 105 }, (_, index) =>
    record(`route:/app/screen-${index}`, {
      path: `/app/screen-${index}`,
      parent: "route:__root__",
      group: "App",
      code: `Screen${index}`,
      renders: ["ui:Button"],
    }),
  ),
];
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [...routes, ...blocks, ...ui],
};

const node = (
  id: string,
  block: string,
  depth: number,
  label: string | null = null,
) => ({ id, block, label, parent: depth ? "ROOT" : null, depth });

const sitePage = (slug: string, extra: Partial<DesignPage>): DesignPage => ({
  id: `page_${slug}`,
  slug,
  title: slug,
  path: `/${slug}`,
  part: false,
  status: "published",
  hasUnpublishedChanges: false,
  publishAt: null,
  unpublishAt: null,
  locked: false,
  password: false,
  experiments: 0,
  nodes: [],
  ...extra,
});

const pages: DesignPage[] = [
  sitePage("home", {
    title: "Home",
    path: "/",
    nodes: [node("ROOT", "Page", 0), node("hero", "HomeHero", 1)],
  }),
  sitePage("pricing", {
    title: "Pricing",
    locked: true,
    experiments: 1,
    nodes: [
      node("ROOT", "Page", 0),
      node("hero", "PageHero", 1),
      node("plans", "PricingPlans", 1),
      node("faq", "FaqList", 1),
      node("team", "PricingPlans", 1, "Team plans"),
    ],
  }),
  sitePage("site-header", {
    title: "Header",
    path: "/",
    part: true,
    nodes: [node("ROOT", "Page", 0), node("nav", "SiteNav", 1)],
  }),
];

/** The pages table's row for a page. */
const summaryOf = (each: DesignPage): PageSummary => ({
  id: each.id,
  slug: each.slug,
  title: each.title,
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: null,
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
});

/** A page's draft: each block it places drawn as a line naming it. */
function draftOf(each: DesignPage) {
  const placed = each.nodes.filter((item) => item.id !== "ROOT");
  const layer = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0,
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  const content = {
    ROOT: layer(
      "Page",
      {},
      null,
      placed.map((item) => item.id),
    ),
    ...Object.fromEntries(
      placed.map((item) => [
        item.id,
        layer(
          "Text",
          { text: `${each.title}: ${item.label ?? item.block}`, tag: "h2" },
          "ROOT",
        ),
      ]),
    ),
  } as PageContent;
  return {
    page: {
      slug: each.slug,
      title: each.title,
      description: "",
      content,
      publishedAt: now,
    },
    header: null,
    footer: null,
  };
}

async function signedInAdmin(
  page: Page,
  {
    drawn = manifest,
    site = pages,
  }: { drawn?: DesignManifest; site?: DesignPage[] } = {},
) {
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
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: pages.length,
        publishedPages: pages.length,
      },
    }),
  );
  // The admin bar asks whether the site is live.
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "UTC",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: drawn }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: site } }),
  );
  // Pages is the admin's pages table (part B).
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({
      json: { pages: site.map(summaryOf), folderPasswords: [] },
    }),
  );
  await page.route("**/api/admin/paywalls/locked", (route) =>
    route.fulfill({ json: { pages: [], folders: [], defaultPaywall: null } }),
  );
  // A draft draws with the template's styles when the site has none saved.
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/design/pages/*/draft", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const found = site.find((each) => each.id === id);
    await route.fulfill(
      found
        ? { json: draftOf(found) }
        : { status: 404, json: { error: "Not found" } },
    );
  });
  // The manifest's made-up screens aren't the app's: stand-ins draw them.
  await page.route(/\/app\/screen-\d+$/, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Screen</title><p>A screen</p>",
    }),
  );
}

/**
 * Every frame gets a page of its own instead of the app: blank, or one that
 * says it's drawn after `drawnAfter` ms, as a draft's frame does. For tests
 * of the layout, the search or the frames' turns, not of what a frame draws:
 * each frame booting the dev server's app is slow on CI's runners, and it
 * takes the CPU those tests time. Call it after `signedInAdmin`.
 */
async function stubFrames(
  page: Page,
  { drawnAfter }: { drawnAfter?: number } = {},
) {
  const says =
    drawnAfter === undefined
      ? ""
      : `<script>setTimeout(() => parent.postMessage({ source: "workshop", type: "size", height: 800 }, location.origin), ${drawnAfter});</script>`;
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && request.frame() !== page.mainFrame())
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Frame</title>${says}${stubRenderer}`,
      });
    return route.fallback();
  });
}

const cards = (page: Page, kind: string) =>
  page.locator(`[data-record^="${kind}:"]`);

/**
 * Types `q` into the search the way a keystroke does and returns how long
 * the canvas took to show the result, laid out.
 */
const searchTime = (page: Page, q: string) =>
  page.getByLabel("Search components").evaluate(async (input, value) => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    const start = performance.now();
    setValue?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // React renders a keystroke before the next task; then lay it out.
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.body.getBoundingClientRect();
    return performance.now() - start;
  }, q);

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// A live preview boots the app in its frame, four at a time: on a busy
// runner that takes longer than a click.
const live = { timeout: 20_000 };
// A fifth frame waits for one of the four to draw, which may take a frame's
// whole time limit (20 s, frames.ts), and then loads itself.
const queued = { timeout: 45_000 };

test("an admin sees every route, site block and UI kit component, and searches them as they type", async ({
  page,
}, testInfo) => {
  await signedInAdmin(page);
  // It times the search: the cards' frames are workshop.spec's.
  await stubFrames(page);
  await page.goto("/admin/design");

  const canvas = page.getByRole("region", { name: "Components", exact: true });
  for (const [kind, title, count] of [
    ["route", "App routes", routes.length],
    ["block", "Site blocks", blocks.length],
    ["ui", "UI kit", ui.length],
  ] as const) {
    await expect(canvas.getByRole("region", { name: title })).toBeVisible();
    await expect(cards(page, kind)).toHaveCount(count);
  }
  await expect(page.getByRole("status")).toHaveText(
    `${manifest.records.length} components`,
  );
  // A card says what it is and how often it's used, never what's in its file.
  const plans = page.locator('[data-record="block:PricingPlans"]');
  await expect(plans).toContainText("Pricing Plans");
  await expect(plans).toContainText("Site block");
  await expect(plans).toContainText("2 uses on 1 page");
  await expect(page.locator('[data-record="ui:Button"]')).toContainText(
    "Not used yet",
  );
  if (testInfo.project.name === "desktop")
    await expect(
      page
        .getByRole("navigation", { name: "Admin sections" })
        .getByRole("link", { name: "Design" }),
    ).toHaveAttribute("aria-current", "page");

  // Each keystroke narrows the canvas well inside 100 ms.
  const times: number[] = [];
  for (const q of ["P", "Pr", "Pri", "Pric", "Pricing", "PricingPlans"])
    times.push(await searchTime(page, q));
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)] ?? Infinity;
  testInfo.annotations.push({
    type: "search",
    description: `median ${median.toFixed(1)} ms, slowest ${times.at(-1)?.toFixed(1)} ms`,
  });
  expect(median).toBeLessThan(100);
  await expect(page.getByRole("status")).toHaveText(
    `1 of ${manifest.records.length}`,
  );
  await expect(plans).toBeVisible();
  await expect(page.locator('[data-record="ui:Button"]')).toBeHidden();
  await expect(canvas.getByRole("region", { name: "UI kit" })).toContainText(
    "Nothing here matches “PricingPlans”.",
  );
  await expect(page).toHaveURL(/q=PricingPlans/);

  // Escape clears it.
  const field = page.getByLabel("Search components");
  await field.press("Escape");
  await expect(page.getByRole("status")).toHaveText(
    `${manifest.records.length} components`,
  );
  await expect(page.locator('[data-record="ui:Button"]')).toBeVisible();

  // Once the URL has caught up, the box keeps what was typed, a trailing
  // space included; it takes 100 characters, as the URL does.
  await field.fill("Pricing ");
  await expect(page).toHaveURL(/q=Pricing(&|$)/);
  await expect(field).toHaveValue("Pricing ");
  await expect(field).toHaveAttribute("maxlength", "100");
  await field.press("Escape");
  await expect(page).not.toHaveURL(/q=/);

  // The kind filter keeps one column, in the URL.
  await page.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: `UI kit · ${ui.length}` }).click();
  await expect(page).toHaveURL(/kind=ui/);
  await expect(canvas.getByRole("region", { name: "UI kit" })).toBeVisible();
  await expect(canvas.getByRole("region", { name: "Site blocks" })).toHaveCount(
    0,
  );
  await expect(cards(page, "block")).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("Pages is the pages table drawn live, as a list or a grid, with the app's screens after", async ({
  page,
}, testInfo) => {
  // Each preview boots the app: slow on a phone's engine.
  test.setTimeout(60_000);
  const phone = testInfo.project.name === "mobile";
  await signedInAdmin(page);
  // A frame takes the admin's session from the page: dozens of them asking
  // the server would spend the auth rate limit the page shares.
  const framesAsking: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/api/auth/get-session") &&
      request.frame() !== page.mainFrame()
    )
      framesAsking.push(request.frame().url());
  });
  // Home's draft can't be read.
  await page.route("**/api/admin/design/pages/page_home/draft", (route) =>
    route.fulfill({
      status: 500,
      json: { error: { message: "The draft can't be read", code: "broken" } },
    }),
  );
  await page.goto("/admin/design");
  await page.getByRole("radio", { name: "Pages" }).click();
  await expect(page).toHaveURL(/view=pages/);

  // Each row has its page's draft, live; on a phone the rows keep their
  // width and the grid draws them.
  const pricing = page.locator('[data-page-row="pricing"]');
  await expect(pricing).toBeVisible();
  await expect(page.locator("[data-page-row]")).toHaveCount(pages.length);
  const thumb = pricing.locator("[data-preview]");
  if (phone) {
    await expect(thumb).toBeHidden();
    await expect(thumb.locator("iframe, [data-draft-preview]")).toHaveCount(0);
  } else {
    await expect(thumb).toHaveAttribute("data-preview-state", "ready", live);
    // Drawn in the page itself, with no frame: the top of its draft.
    await expect(thumb.locator("iframe")).toHaveCount(0);
    await expect(
      thumb.locator('[data-draft-page="page_pricing"]'),
    ).toBeAttached();
    await expect(thumb.getByText("Pricing: Team plans")).toBeVisible(live);
  }

  // The app's screens follow, by their route.
  await expect(page.locator("[data-screens-row]")).toContainText("App screens");
  await expect(
    page.getByRole("row", { name: "Open /admin/users's map" }),
  ).toBeVisible();

  // The grid, in the URL: large previews, by folder, then the screens.
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(page).toHaveURL(/layout=grid/);
  const card = page
    .locator("[data-grid-card]")
    .filter({ has: page.getByRole("button", { name: "Open Pricing's map" }) });
  await expect(card.locator("[data-preview]")).toHaveAttribute(
    "data-preview-state",
    "ready",
    live,
  );
  // One that can't be drawn says which page and why.
  const home = page
    .locator("[data-grid-card]")
    .filter({ has: page.getByRole("button", { name: "Open Home's map" }) })
    .locator("[data-preview]");
  await expect(home).toHaveAttribute("data-preview-state", "failed", live);
  await expect(home.locator('[role="alert"]')).toHaveText(
    "Couldn't draw Home: The draft can't be read",
  );
  await expect(page.locator("[data-screens-grid]")).toContainText(
    "App screens",
  );
  expect(framesAsking).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open Pricing's map" }),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("opening Pricing draws its map: the page, a card for each block, connectors, an Explorer, and actions for the one selected", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "A phone's map is tested on its own below",
  );
  // Each card boots the app in its frame, and an instance's is checked: five
  // frames, four loading at once.
  test.setTimeout(90_000);
  await signedInAdmin(page);
  await page.goto("/admin/design?view=pages&layout=grid");
  await page.getByRole("button", { name: "Open Pricing's map" }).click();
  await expect(page).toHaveURL(/page=site(%3A|:)pricing/);
  const map = page.getByRole("region", { name: "Map of Pricing" });
  await expect(map).toBeVisible();

  // The page's card and one per block: a block used twice is drawn twice,
  // each as it is on the page.
  await expect(map.locator("[data-map-card]")).toHaveCount(5);
  await expect(map.locator("[data-connector]")).toHaveCount(4);
  const plans = map.locator('[data-map-card="plans"]');
  const team = map.locator('[data-map-card="team"]');
  await expect(plans).toContainText("Pricing Plans");
  await expect(team).toContainText("Team plans");
  await expect(team.locator("[data-preview]")).toHaveAttribute(
    "data-preview-state",
    "ready",
    queued,
  );
  const teamDrawn = team.locator("[data-draft-preview]");
  await expect(teamDrawn.getByText("Pricing: Team plans")).toBeVisible(live);
  await expect(teamDrawn.getByText("Pricing: PricingPlans")).toHaveCount(0);
  await expect(
    map
      .locator('[data-map-card="ROOT"] [data-draft-preview]')
      .getByText("Pricing: FaqList"),
  ).toBeVisible(live);

  // The Explorer lists the same, and picking a row selects its card.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await expect(layers.locator("[data-explorer-row]")).toHaveCount(5);
  await layers.locator('[data-explorer-row="faq"]').click();
  await expect(page).toHaveURL(/node=faq/);
  await expect(map.locator('[data-map-card="faq"]')).toHaveAttribute(
    "data-selected",
    "true",
  );

  // Selecting a card opens what can be done with it.
  await page.getByRole("button", { name: "Select Team plans" }).click();
  await expect(page).toHaveURL(/node=team/);
  await expect(team).toHaveAttribute("data-selected", "true");
  await expect(layers.locator('[data-explorer-row="team"]')).toHaveAttribute(
    "aria-current",
    "true",
  );
  const actions = page.getByRole("region", { name: "Team plans: actions" });
  await expect(
    actions.getByRole("link", { name: "Edit in page editor" }),
  ).toHaveAttribute("href", "/admin/pages/page_pricing/edit?node=team");
  await expect(
    actions.getByRole("link", { name: "Open in component view" }),
  ).toHaveAttribute(
    "href",
    /^\/admin\/design\/c\/block(%3A|:)PricingPlans\?state=default$/,
  );
  await expect(
    actions.getByRole("link", { name: "Show all states" }),
  ).toHaveAttribute("href", /^\/admin\/design\/c\/block(%3A|:)PricingPlans$/);
  // It never covers the card it's for.
  const [menu, selected] = await Promise.all([
    actions.boundingBox(),
    team.boundingBox(),
  ]);
  if (!menu || !selected) throw new Error("The card or its menu isn't drawn");
  const overlaps =
    menu.x < selected.x + selected.width &&
    selected.x < menu.x + menu.width &&
    menu.y < selected.y + selected.height &&
    selected.y < menu.y + menu.height;
  expect(overlaps).toBe(false);
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  await expect(page).not.toHaveURL(/node=/);

  // A card dragged stays where it was put, for this admin, until reset.
  // The FAQ's card, in view since the Explorer picked it, by its title.
  const faq = map.locator('[data-map-card="faq"]');
  const [before, frame] = await Promise.all([
    faq.boundingBox(),
    map.boundingBox(),
  ]);
  if (!before || !frame) throw new Error("The card isn't drawn");
  const grip = { x: before.x + 24, y: before.y + 16 };
  expect(grip.y).toBeGreaterThan(frame.y);
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x - 120, grip.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await faq.boundingBox())?.x ?? before.x)
    .toBeLessThan(before.x - 60);
  const reset = page.getByRole("button", { name: "Reset layout" });
  await expect(reset).toBeVisible();
  await expect(page).not.toHaveURL(/node=/);
  await page.reload();
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(reset).toHaveCount(0);

  // Show usage marks the pages a block is on in the table.
  await page.getByRole("button", { name: "Select Pricing Plans" }).click();
  await page
    .getByRole("region", { name: "Pricing Plans: actions" })
    .getByRole("link", { name: "Show usage" })
    .click();
  await expect(page).toHaveURL(/uses=block(%3A|:)PricingPlans/);
  await expect(page.getByRole("status")).toContainText(
    "Pricing Plans is on 1 page and 0 app screens",
  );
  await expect(page.locator('[data-page-row="home"]')).toHaveClass(
    /opacity-40/,
  );
  await expect(page.locator('[data-page-row="pricing"]')).not.toHaveClass(
    /opacity-40/,
  );

  // An app screen's map draws the UI kit it uses from their workshop files.
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("row", { name: "Open /admin/users's map" }).click();
  const screen = page.getByRole("region", { name: "Map of /admin/users" });
  await expect(screen.locator("[data-map-card]")).toHaveCount(4);
  await expect(
    screen.locator('[data-map-card="ui:Button"] [data-preview]'),
  ).toHaveCount(1);

  // ⌘K finds on the page; a double-click opens a component's own view.
  await page.keyboard.press("ControlOrMeta+K");
  await expect(page.getByLabel("Find on this page")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Select Button" }).dblclick();
  await expect(page).toHaveURL(/\/admin\/design\/c\/ui(%3A|:)Button/);
});

/** Sixty pages of one block each. */
const sixty = Array.from({ length: 60 }, (_, index) =>
  sitePage(`page-${index}`, {
    title: `Page ${index}`,
    nodes: [node("ROOT", "Page", 0), node("hero", "PageHero", 1)],
  }),
);

/**
 * Counts the previews loading, drawn and with a frame on every change, from
 * before the app starts, keeping the most of each: read with `mostPreviews`.
 */
async function countPreviews(page: Page) {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const most = { loading: 0, frames: 0, ready: 0 };
    Object.assign(window, { __previews: most });
    const count = () => {
      const states = document.querySelectorAll("[data-preview-state]");
      let loading = 0;
      let ready = 0;
      for (const each of states) {
        const state = each.getAttribute("data-preview-state");
        if (state === "loading") loading += 1;
        if (state === "ready") ready += 1;
      }
      most.loading = Math.max(most.loading, loading);
      most.ready = Math.max(most.ready, ready);
      most.frames = Math.max(
        most.frames,
        document.querySelectorAll(
          "[data-preview] iframe, [data-preview] [data-draft-preview]",
        ).length,
      );
    };
    new MutationObserver(count).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-preview-state"],
    });
  });
}

const mostPreviews = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __previews: { loading: number; frames: number; ready: number };
        }
      ).__previews,
  );

test("sixty pages draw a few at a time: never more than four loading at once", async ({
  page,
}) => {
  // It waits for frames to load at four places down the grid.
  test.setTimeout(120_000);
  await countPreviews(page);
  await signedInAdmin(page, {
    drawn: { ...manifest, records: [...blocks, ...ui] },
    site: sixty,
  });
  // It counts the turns: each frame says it's drawn a moment after loading.
  await stubFrames(page, { drawnAfter: 250 });
  await page.goto("/admin/design?view=pages&layout=grid");
  const gridCards = page.locator("[data-grid-card]");
  await expect(gridCards).toHaveCount(60);
  // Down the grid, a few cards at a time.
  for (const at of [0, 20, 40, 59]) {
    await gridCards.nth(at).scrollIntoViewIfNeeded();
    await expect(gridCards.nth(at).locator("[data-preview]")).toHaveAttribute(
      "data-preview-state",
      "ready",
      live,
    );
  }
  const most = await mostPreviews(page);
  expect(most.loading).toBeGreaterThan(0);
  expect(most.loading).toBeLessThanOrEqual(4);
  expect(most.frames).toBeLessThanOrEqual(20);
  // Far off screen, the first ones have let their drafts go.
  await expect(
    gridCards.first().locator("iframe, [data-draft-preview]"),
  ).toHaveCount(0);
});

test("on a large screen every preview that can be seen draws, more than twenty at once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "A large screen's grid");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 2560, height: 1440 });
  await countPreviews(page);
  await signedInAdmin(page, {
    drawn: { ...manifest, records: [...blocks, ...ui] },
    site: sixty,
  });
  await stubFrames(page, { drawnAfter: 150 });
  await page.goto("/admin/design?view=pages&layout=grid");
  const gridCards = page.locator("[data-grid-card]");
  await expect(gridCards).toHaveCount(60);
  // The cards whose previews can be seen in the list that scrolls them.
  const onScreen = await gridCards.evaluateAll((cards) => {
    let box = cards[0]?.parentElement ?? null;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY))
      box = box.parentElement;
    const list = box?.getBoundingClientRect();
    const top = Math.max(0, list?.top ?? 0) + 2;
    const bottom = Math.min(innerHeight, list?.bottom ?? innerHeight) - 2;
    return cards.flatMap((card, at) => {
      const preview = card.querySelector("[data-preview]");
      const rect = preview?.getBoundingClientRect();
      return rect && rect.bottom > top && rect.top < bottom ? [at] : [];
    });
  });
  expect(onScreen.length).toBeGreaterThan(20);
  for (const at of onScreen)
    await expect(gridCards.nth(at).locator("[data-preview]")).toHaveAttribute(
      "data-preview-state",
      "ready",
      live,
    );
  const most = await mostPreviews(page);
  expect(most.ready).toBeGreaterThan(20);
  expect(most.loading).toBeLessThanOrEqual(4);
});

test("a block picked in the Explorer or named in the address is brought into view, and what it's inside closes again", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "A phone's map is tested on its own below",
  );
  test.setTimeout(60_000);
  // Taller than the screen: the last blocks start below the map's bottom.
  const guide = sitePage("guide", {
    title: "Guide",
    nodes: [
      node("ROOT", "Page", 0),
      node("box", "PricingPlans", 1, "Plans box"),
      { id: "inner", block: "FaqList", label: null, parent: "box", depth: 2 },
      ...Array.from({ length: 14 }, (_, at) =>
        node(`part-${at}`, "PageHero", 1, `Part ${at}`),
      ),
    ],
  });
  await signedInAdmin(page, { site: [...pages, guide] });
  await stubFrames(page, { drawnAfter: 100 });
  await page.goto("/admin/design?view=pages&page=site:guide");
  const map = page.getByRole("region", { name: "Map of Guide" });
  await expect(map.locator("[data-map-card]")).toHaveCount(17);
  const cardIn = async (id: string) => {
    const [card, frame] = await Promise.all([
      map.locator(`[data-map-card="${id}"]`).boundingBox(),
      map.boundingBox(),
    ]);
    if (!card || !frame) throw new Error(`${id}'s card or the map isn't drawn`);
    return { card, frame };
  };
  const whollyInView = async (id: string) => {
    const { card, frame } = await cardIn(id);
    return (
      card.x >= frame.x &&
      card.y >= frame.y &&
      card.x + card.width <= frame.x + frame.width &&
      card.y + card.height <= frame.y + frame.height
    );
  };
  const start = await cardIn("part-13");
  expect(start.card.y).toBeGreaterThan(start.frame.y + start.frame.height);

  // Picked in the Explorer, the canvas pans until it's all in view.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-explorer-row="part-13"]').click();
  await expect(page).toHaveURL(/node=part-13/);
  await expect.poll(() => whollyInView("part-13")).toBe(true);

  // Named in the address, the map opens on it.
  await page.goto("/admin/design?view=pages&page=site:guide&node=part-12");
  await expect(map.locator('[data-map-card="part-12"]')).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect.poll(() => whollyInView("part-12")).toBe(true);

  // Selected, a block inside another stays shut once what it's in is closed.
  await layers.locator('[data-explorer-row="inner"]').click();
  await expect(page).toHaveURL(/node=inner/);
  await layers.locator('[data-explorer-row="box"] > span').first().click();
  await expect(map.locator('[data-map-card="inner"]')).toHaveCount(0);
  await expect(layers.locator('[data-explorer-row="inner"]')).toHaveCount(0);
  await expect(
    map.getByRole("button", { name: "Show the 1 inside Plans box" }),
  ).toBeVisible();
});

test("Admin → Design fits a phone's width: the canvas pans, the page never scrolls sideways", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  await signedInAdmin(page);
  // It checks the layout, not what the frames draw.
  await stubFrames(page);
  await page.goto("/admin/design");
  await expect(cards(page, "ui")).toHaveCount(ui.length);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const control of [
    page.getByRole("radio", { name: "Components" }),
    page.getByRole("combobox", { name: "Kind" }),
    page.getByLabel("Search components"),
    page.getByRole("button", { name: "Zoom in" }),
  ]) {
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }

  // The pages table, as a list and as a grid, its toolbar whole.
  await page.goto("/admin/design?view=pages");
  await expect(page.locator('[data-page-row="pricing"]')).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(
    page.getByRole("button", { name: "Open Pricing's map" }),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: "New page" })).toBeInViewport({
    ratio: 1,
  });
  // Admin → Pages has the toggle and two more actions in the same row.
  await page.goto("/admin/pages?layout=grid");
  await expect(
    page.getByRole("button", { name: "Select Pricing", exact: true }),
  ).toBeVisible();
  for (const control of [
    page.getByRole("radio", { name: "Grid" }),
    page.getByRole("button", { name: "Install site template" }),
    page.getByRole("button", { name: "New page" }),
  ])
    await expect(control).toBeInViewport({ ratio: 1 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // A map pans and zooms inside its canvas, and its Explorer is a sheet.
  await page.goto("/admin/design?view=pages&page=site:pricing");
  await expect(page.locator("[data-map-card]")).toHaveCount(5);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("navigation", { name: "Layers" })).toHaveCount(0);
  await page.getByRole("button", { name: "Explorer" }).click();
  const sheet = page.getByRole("dialog", { name: "Explorer" });
  await expect(sheet).toBeVisible();
  const sheetBox = await sheet.boundingBox();
  expect((sheetBox?.x ?? -1) >= 0).toBe(true);
  expect((sheetBox?.x ?? 0) + (sheetBox?.width ?? 0)).toBeLessThanOrEqual(390);
  await sheet.locator('[data-explorer-row="team"]').click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/node=team/);
  const actions = page.getByRole("region", { name: "Team plans: actions" });
  await expect(actions).toBeVisible();
  const menu = await actions.boundingBox();
  expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("design-map.png") });
});

test("a kind with nothing in it says so only when a search finds nothing", async ({
  page,
}) => {
  await signedInAdmin(page, {
    drawn: {
      ...manifest,
      records: manifest.records.filter((record) => record.kind !== "block"),
    },
  });
  await page.goto("/admin/design");
  const blocks = page.getByRole("region", { name: "Site blocks" });
  await expect(blocks).toBeVisible();
  await expect(cards(page, "ui")).toHaveCount(ui.length);
  await expect(blocks).not.toContainText("Nothing here matches");
  await page.getByLabel("Search components").fill("Button");
  await expect(blocks).toContainText("Nothing here matches “Button”.");
});
