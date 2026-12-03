import { expect, type Page, test } from "@playwright/test";
import {
  type DesignChanges,
  type DesignManifest,
  type DesignPage,
  type DesignRecord,
  designRecordMatches,
  type PageContent,
  pageComponentNames,
} from "@repo/contracts";
import { stubRenderer } from "./shell";

// Admin → Design's Map (PRD 107, part C). The API is stubbed with a
// manifest the size of the starter's; the route and page links it draws
// are tested in apps/server (tests/unit/design-manifest.test.ts), the
// changes route's gate in tests/unit/design-source.test.ts, and the graph
// itself in tests/design-graph.test.ts.
const now = "2026-12-03T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short by a frame going away as an
    // access-control failure; it isn't one.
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
    file: `packages/ui/src/components/${code.toLowerCase()}.tsx`,
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
    ...extra,
  };
};

const ui = [
  "Button",
  "Badge",
  "SearchField",
  ...Array.from({ length: 127 }, (_, index) => `Kit${index}`),
].map((name, index) => record(`ui:${name}`, { uses: index % 4 }));
const blocks = pageComponentNames.map((name) =>
  record(`block:${name}`, {
    name: name.replace(/(?<=[a-z])(?=[A-Z])/g, " "),
    group: "Site sections",
    file: "apps/web/src/features/editor/components.tsx",
  }),
);
const routes = [
  record("route:__root__", { name: "Root", code: "Root", group: "Root" }),
  record("route:/admin", {
    path: "/admin",
    parent: "route:__root__",
    group: "Admin",
    code: "AdminShell",
    file: "apps/web/src/routes/admin.tsx",
  }),
  record("route:/admin/users", {
    path: "/admin/users",
    parent: "route:/admin",
    group: "Admin",
    code: "AdminUsersPage",
    file: "apps/web/src/routes/admin/users.tsx",
    renders: ["ui:Button", "ui:Badge", "ui:SearchField"],
    links: ["route:/app/screen-1"],
  }),
  ...Array.from({ length: 105 }, (_, index) =>
    record(`route:/app/screen-${index}`, {
      path: `/app/screen-${index}`,
      parent: "route:__root__",
      group: "App",
      code: `Screen${index}`,
      file: `apps/web/src/routes/app/screen-${index}.tsx`,
      renders: ["ui:Button"],
    }),
  ),
];
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [...routes, ...blocks, ...ui],
};

const node = (id: string, block: string, depth: number) => ({
  id,
  block,
  label: null,
  parent: depth ? "ROOT" : null,
  depth,
});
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
    links: ["/pricing", "/admin/users"],
  }),
  sitePage("pricing", {
    title: "Pricing",
    nodes: [
      node("ROOT", "Page", 0),
      node("hero", "PageHero", 1),
      node("plans", "PricingPlans", 1),
      node("faq", "FaqList", 1),
    ],
    links: ["/"],
  }),
  sitePage("site-header", {
    title: "Header",
    path: "/",
    part: true,
    nodes: [node("ROOT", "Page", 0), node("nav", "SiteNav", 1)],
    links: ["/", "/pricing"],
  }),
];

// Renders: each page's blocks, each route under its layout, each route's
// components. Links: the pages' and /admin/users'.
const renderCount = 1 + 3 + 1 + 2 + 105 + 3 + 105;
const linkCount = 2 + 1 + 2 + 1;
const nodeCount = pages.length + blocks.length + routes.length + ui.length;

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
          { text: `${each.title}: ${item.block}`, tag: "h2" },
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

async function signedIn(
  page: Page,
  {
    role = "admin",
    changes = null,
  }: { role?: "admin" | "viewer"; changes?: DesignChanges | null } = {},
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
          role,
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
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages } }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/design/pages/*/draft", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const found = pages.find((each) => each.id === id);
    await route.fulfill(
      found
        ? { json: draftOf(found) }
        : { status: 404, json: { error: "Not found" } },
    );
  });
  // A development server answers an admin on this machine; stubbed here.
  await page.route("**/api/admin/design/changes", (route) =>
    route.fulfill(
      changes
        ? { json: changes }
        : { status: 404, json: { error: "Not found" } },
    ),
  );
}

/**
 * Every frame but a site page's draft gets a page of its own that says
 * it's drawn: these tests are of the Map, not of what a frame draws
 * (design.spec and workshop.spec). Pricing's draft boots the app, once.
 */
async function stubFrames(page: Page) {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (
      request.isNavigationRequest() &&
      request.frame() !== page.mainFrame() &&
      !request.url().includes("page=page_pricing")
    )
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Frame</title><script>setTimeout(() => parent.postMessage({ source: "workshop", type: "size", height: 800 }, location.origin), 30);</script>${stubRenderer}`,
      });
    return route.fallback();
  });
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const card = (page: Page, id: string) =>
  page.locator(`[data-map-card="${id}"]`);
const live = { timeout: 30_000 };

test("the Map draws every page, block, route and component, joined by what renders and links to what, live once zoomed in", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await signedIn(page);
  await stubFrames(page);
  await page.goto("/admin/design?view=map");

  const map = page.getByRole("region", { name: "Map of the product" });
  await expect(map).toBeVisible();
  await expect(map.locator("[data-map-card]")).toHaveCount(nodeCount);
  for (const title of [
    "Site pages",
    "Site blocks",
    "Layouts",
    "App screens",
    "UI kit",
  ])
    await expect(map.getByRole("heading", { name: title })).toBeAttached();
  await expect(page.getByRole("status")).toHaveText(
    `${nodeCount} nodes · ${renderCount + linkCount} lines`,
  );
  await expect(map.locator('[data-edges="renders"]')).toHaveAttribute(
    "data-count",
    String(renderCount),
  );
  await expect(map.locator('[data-edges="links"]')).toHaveAttribute(
    "data-count",
    String(linkCount),
  );

  // It opens zoomed in at the top left: the site's pages draw live, a few
  // dozen frames at most, Pricing's draft as the page editor has it.
  await expect(page.locator("[data-live-hint]")).toHaveCount(0);
  await expect(
    card(page, "site:home").locator("[data-preview]"),
  ).toHaveAttribute("data-preview-state", "ready", live);
  await expect(
    card(page, "site:pricing")
      .locator("[data-draft-preview]")
      .getByText("Pricing: FaqList"),
  ).toBeVisible(live);
  const previews = await page.locator("[data-preview]").count();
  expect(previews).toBeGreaterThan(3);
  expect(previews).toBeLessThan(90);
  // Far off, a node rests: what it is, no frame.
  await expect(card(page, "ui:Button").locator("[data-resting]")).toContainText(
    "Used in 0 files",
  );

  // Zoomed out to see it all, nothing draws live until zoomed back in.
  await page.getByRole("button", { name: /^Zoom: / }).click();
  await page.getByRole("menuitem", { name: "Zoom to fit" }).click();
  await expect(page.locator("[data-live-hint]")).toHaveText(
    "Zoom in to draw them live",
  );
  await expect(page.locator("[data-preview]")).toHaveCount(0);
  const fitted = await page
    .getByRole("button", { name: /^Zoom: / })
    .getAttribute("aria-label");

  // Where the view was left is kept for this admin.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(map.locator("[data-map-card]")).toHaveCount(nodeCount);
  await expect(page.getByRole("button", { name: /^Zoom: / })).toHaveAttribute(
    "aria-label",
    fitted ?? "",
  );

  // The site or the app alone, and one kind of line.
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "The site" }).click();
  await expect(page).toHaveURL(/scope=site/);
  await expect(map.locator("[data-map-card]")).toHaveCount(
    pages.length + blocks.length,
  );
  await expect(map.locator('[data-edges="links"]')).toHaveAttribute(
    "data-count",
    "4",
  );
  await page.getByRole("combobox", { name: "Lines" }).click();
  await page.getByRole("option", { name: "Links to" }).click();
  await expect(page).toHaveURL(/edges=links/);
  await expect(map.locator('[data-edges="renders"]')).toHaveCount(0);
  await expect(map.locator('[data-edges="links"]')).toHaveCount(1);
  if (testInfo.project.name === "desktop")
    await page.screenshot({ path: testInfo.outputPath("design-graph.png") });
});

test("a node selected lights what it's joined to and opens what it is", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await signedIn(page);
  await stubFrames(page);
  // Named in the address, it's brought into view.
  await page.goto("/admin/design?view=map&node=route:/admin/users");
  const users = card(page, "route:/admin/users");
  await expect(users).toHaveAttribute("data-selected", "true");
  await expect(users).toBeInViewport();
  // Its layout, its components and the screen it links to are lit; the
  // rest fade, and its lines are drawn over theirs.
  for (const id of [
    "route:/admin",
    "ui:Button",
    "ui:SearchField",
    "route:/app/screen-1",
    "site:home",
  ])
    await expect(card(page, id).locator("[data-dim]")).toHaveCount(0);
  await expect(card(page, "ui:Kit3").locator("[data-dim]")).toHaveCount(1);
  await expect(page.locator('[data-edges="selected"]')).toHaveAttribute(
    "data-count",
    "6",
  );
  const actions = page.getByRole("region", { name: "/admin/users: actions" });
  await expect(
    actions.getByRole("link", { name: "Open its map" }),
  ).toHaveAttribute(
    "href",
    /^\/admin\/design\?view=pages&page=route(%3A|:)(%2F|\/)admin(%2F|\/)users$/,
  );
  await expect(
    actions.getByRole("link", { name: "Open the screen" }),
  ).toHaveAttribute("href", "/admin/users");
  // Without a development server's answer, no editor actions.
  await expect(
    actions.getByRole("link", { name: "Open in editor" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  await expect(page).not.toHaveURL(/node=/);
  await expect(card(page, "ui:Kit3").locator("[data-dim]")).toHaveCount(0);

  // The search fades what it doesn't find; Enter selects the first found.
  const search = page.getByLabel("Search the map");
  await search.fill("Pricing");
  // The Pricing page, and the records Components would find.
  const found =
    1 +
    manifest.records.filter((each) => designRecordMatches(each, "pricing"))
      .length;
  await expect(page.getByRole("status")).toHaveText(`${found} of ${nodeCount}`);
  await search.press("Enter");
  await expect(page).toHaveURL(/node=site(%3A|:)pricing/);
  const pricing = page.getByRole("region", { name: "Pricing: actions" });
  await expect(
    pricing.getByRole("link", { name: "Edit in page editor" }),
  ).toHaveAttribute("href", "/admin/pages/page_pricing/edit");
  await expect(
    pricing.getByRole("link", { name: "Open its map" }),
  ).toHaveAttribute("href", /page=site(%3A|:)pricing/);
  await search.fill("");

  // A component's actions; a double-click opens its view.
  if (testInfo.project.name === "mobile") {
    await card(page, "block:PricingPlans").getByRole("button").first().tap();
  } else {
    await card(page, "block:PricingPlans").getByRole("button").first().click();
  }
  const plans = page.getByRole("region", { name: "Pricing Plans: actions" });
  await expect(
    plans.getByRole("link", { name: "Open in component view" }),
  ).toHaveAttribute(
    "href",
    /^\/admin\/design\/c\/block(%3A|:)PricingPlans\?state=default$/,
  );
  await expect(plans.getByRole("link", { name: "Show usage" })).toHaveAttribute(
    "href",
    /uses=block(%3A|:)PricingPlans/,
  );
  if (testInfo.project.name === "desktop") {
    await card(page, "block:PricingPlans")
      .getByRole("button")
      .first()
      .dblclick();
    await expect(page).toHaveURL(
      /\/admin\/design\/c\/block(%3A|:)PricingPlans/,
    );
  }
});

test("a node dragged stays where it was put, for this admin, until Reset layout", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "A finger pans instead");
  await signedIn(page);
  await stubFrames(page);
  await page.goto("/admin/design?view=map");
  const home = card(page, "site:home");
  const before = await home.boundingBox();
  if (!before) throw new Error("Home isn't drawn");
  const grip = { x: before.x + 30, y: before.y + 14 };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 40, grip.y + 160, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await home.boundingBox())?.y ?? before.y)
    .toBeGreaterThan(before.y + 100);
  await expect(page).not.toHaveURL(/node=/);
  const reset = page.getByRole("button", { name: "Reset layout" });
  await expect(reset).toBeVisible();
  await page.reload();
  await expect(reset).toBeVisible();
  await expect
    .poll(async () => (await home.boundingBox())?.y ?? before.y)
    .toBeGreaterThan(before.y + 100);
  await reset.click();
  await expect(reset).toHaveCount(0);
  await expect
    .poll(async () => Math.round((await home.boundingBox())?.y ?? 0))
    .toBe(Math.round(before.y));
});

test("on a development server an admin sees which nodes changed since main, and opens them in the editor", async ({
  page,
}) => {
  await signedIn(page, {
    changes: {
      root: "/Users/grace/starter",
      base: "0123456789abcdef0123456789abcdef01234567",
      files: [
        { file: "apps/web/src/routes/admin/users.tsx", status: "changed" },
        { file: "packages/ui/src/components/badge.tsx", status: "new" },
      ],
    },
  });
  await stubFrames(page);
  await page.goto("/admin/design?view=map&node=route:/admin/users");
  await expect(page.locator("[data-dev-legend]")).toContainText("2");
  await expect(
    card(page, "route:/admin/users").locator('[data-change="changed"]'),
  ).toHaveText("Changed");
  await expect(
    card(page, "ui:Badge").locator('[data-change="new"]'),
  ).toHaveText("New");
  await expect(card(page, "ui:Button").locator("[data-change]")).toHaveCount(0);
  const actions = page.getByRole("region", { name: "/admin/users: actions" });
  await expect(
    actions.getByRole("link", { name: "Open in editor" }),
  ).toHaveAttribute(
    "href",
    "vscode://file/Users/grace/starter/apps/web/src/routes/admin/users.tsx:1",
  );
  await expect(
    actions.getByRole("button", { name: "Copy path" }),
  ).toBeVisible();
});

test("the demo account never asks what changed", async ({ page }) => {
  let asked = 0;
  await signedIn(page, { role: "viewer" });
  await page.route("**/api/admin/design/changes", (route) => {
    asked += 1;
    return route.fulfill({ status: 403, json: { error: "No" } });
  });
  await stubFrames(page);
  await page.goto("/admin/design?view=map");
  await expect(page.locator("[data-map-card]")).toHaveCount(nodeCount);
  await expect(page.locator("[data-dev-legend]")).toHaveCount(0);
  expect(asked).toBe(0);
});

test("the Map fits a phone: its controls in reach, the canvas pans, the page never scrolls sideways", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await stubFrames(page);
  await page.goto("/admin/design?view=map");
  await expect(page.locator("[data-map-card]")).toHaveCount(nodeCount);
  // It opens drawing live on a phone too.
  await expect(page.locator("[data-live-hint]")).toHaveCount(0);
  await expect(card(page, "site:home").locator("[data-preview]")).toHaveCount(
    1,
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const control of [
    page.getByRole("radio", { name: "Map" }),
    page.getByRole("combobox", { name: "Show" }),
    page.getByRole("combobox", { name: "Lines" }),
    page.getByLabel("Search the map"),
    page.getByRole("button", { name: "Zoom in" }),
  ])
    await expect(control).toBeInViewport({ ratio: 1 });
  await card(page, "site:pricing").getByRole("button").first().click();
  const actions = page.getByRole("region", { name: "Pricing: actions" });
  await expect(actions).toBeVisible();
  const menu = await actions.boundingBox();
  expect(menu?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("design-graph.png") });
});
