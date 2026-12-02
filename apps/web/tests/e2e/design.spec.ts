import { expect, type Page, test } from "@playwright/test";
import {
  type DesignManifest,
  type DesignPage,
  type DesignRecord,
  pageComponentNames,
} from "@repo/contracts";

// Admin → Design (PRD 107, part A). The API is stubbed with a manifest the
// size of the starter's; the generator, the pages' state and admin access
// are tested in apps/server (tests/unit/design-manifest.test.ts and
// tests/integration/design.test.ts).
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

async function signedInAdmin(page: Page, drawn: DesignManifest = manifest) {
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
    route.fulfill({ json: { pages } }),
  );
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

test("an admin sees every route, site block and UI kit component, and searches them as they type", async ({
  page,
}, testInfo) => {
  await signedInAdmin(page);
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

test("Pages draws Pricing with every block it places, a block used twice drawn twice", async ({
  page,
}, testInfo) => {
  await signedInAdmin(page);
  await page.goto("/admin/design");
  await page.getByRole("radio", { name: "Pages" }).click();
  await expect(page).toHaveURL(/view=pages/);
  // The home page first.
  await expect(page.getByRole("region", { name: "Page: Home" })).toBeVisible();

  await page.getByRole("combobox", { name: "Page to draw" }).click();
  await page.getByRole("option", { name: "Pricing · /pricing" }).click();
  await expect(page).toHaveURL(/page=site%3Apricing|page=site:pricing/);
  const canvas = page.getByRole("region", { name: "Page: Pricing" });
  await expect(canvas.getByRole("heading", { name: "Pricing" })).toBeVisible();
  for (const badge of ["Published", "Members only", "In 1 experiment"])
    await expect(canvas.getByText(badge, { exact: true })).toBeVisible();
  await expect(canvas.getByText("4 blocks, 3 kinds")).toBeVisible();
  const list = canvas.getByRole("list", { name: "Blocks on Pricing" });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  const plans = list.locator('[data-record="block:PricingPlans"]');
  await expect(plans).toHaveCount(2);
  await expect(plans.nth(1)).toContainText("Team plans");
  await expect(canvas.getByRole("link", { name: "Edit page" })).toHaveAttribute(
    "href",
    "/admin/pages/page_pricing/edit",
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // ⌘K opens the picker, even after a mouse opened it.
  await page.keyboard.press("ControlOrMeta+K");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);

  // An app route draws the UI kit it uses, inside its parents.
  await page.getByRole("combobox", { name: "Page to draw" }).click();
  await page
    .getByRole("option", { name: "/admin/users · AdminUsersPage" })
    .click();
  const route = page.getByRole("region", { name: "Page: /admin/users" });
  await expect(
    route.getByRole("list", { name: "Components /admin/users uses" }),
  ).toContainText("SearchField");
  await expect(cards(page, "ui")).toHaveCount(3);
  await route
    .getByRole("navigation", { name: "Inside" })
    .getByRole("button", { name: "/admin" })
    .click();
  await expect(
    page.getByRole("region", { name: "Page: /admin", exact: true }),
  ).toBeVisible();

  // The canvas zooms from its toolbar and pans by dragging its background.
  const zoom = page.getByRole("button", { name: /^Zoom: \d+%$/ });
  const before = await zoom.getAttribute("aria-label");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom).not.toHaveAttribute("aria-label", before ?? "");
  if (testInfo.project.name !== "desktop") return;
  const world = page
    .getByRole("region", { name: "Page: /admin", exact: true })
    .locator(":scope > div")
    .first();
  const start = await world.evaluate((element) => element.style.transform);
  const box = await page
    .getByRole("region", { name: "Page: /admin", exact: true })
    .boundingBox();
  if (!box) throw new Error("The canvas isn't on screen");
  const from = { x: box.x + box.width - 40, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 120, from.y - 80, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(() => world.evaluate((element) => element.style.transform))
    .not.toBe(start);
});

test("Admin → Design fits a phone's width: the canvas pans, the page never scrolls sideways", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  await signedInAdmin(page);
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

  await page.goto("/admin/design?view=pages&page=site:pricing");
  await expect(page.locator('[data-record="block:PricingPlans"]')).toHaveCount(
    2,
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const picker = await page
    .getByRole("combobox", { name: "Page to draw" })
    .boundingBox();
  expect((picker?.x ?? 0) + (picker?.width ?? 0)).toBeLessThanOrEqual(390);
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("design-pages.png") });
});

test("a kind with nothing in it says so only when a search finds nothing", async ({
  page,
}) => {
  await signedInAdmin(page, {
    ...manifest,
    records: manifest.records.filter((record) => record.kind !== "block"),
  });
  await page.goto("/admin/design");
  const blocks = page.getByRole("region", { name: "Site blocks" });
  await expect(blocks).toBeVisible();
  await expect(cards(page, "ui")).toHaveCount(ui.length);
  await expect(blocks).not.toContainText("Nothing here matches");
  await page.getByLabel("Search components").fill("Button");
  await expect(blocks).toContainText("Nothing here matches “Button”.");
});
