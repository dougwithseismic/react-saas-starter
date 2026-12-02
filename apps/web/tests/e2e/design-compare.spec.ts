import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type ComparePageSideData,
  defaultSiteStyles,
  type Page,
  type PageContent,
  type PageVersionSummary,
  type SiteStylesState,
  starterPageContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// Compare (PRD 110, part A): a page's draft against what's live, and a
// saved version against the draft, drawn live in two iframes on the app's
// own origin. Side by side, as a slider and as an overlay with Difference,
// from the keyboard, and on a phone. The API is stubbed; who may read a
// side and what each side holds is tested against a database in
// apps/server/tests/integration/compare.test.ts, and the URL, the shortcuts
// and the stage's arithmetic in tests/design-compare.test.ts.
const now = "2026-12-02T10:00:00.000Z";
const errors = new WeakMap<BrowserPage, string[]>();

/**
 * A page long enough to scroll: the starter's hero with the heading given,
 * then seven more sections the same on every side.
 */
function tallPage(heading: string): PageContent {
  const content = structuredClone(starterPageContent(heading));
  (content.ROOT as { props: object }).props = {
    background: "#ffffff",
    color: "#111111",
    nav: "light",
  };
  const root = content.ROOT as { nodes: string[] };
  for (let index = 1; index <= 7; index += 1) {
    const id = (name: string) => `${name}_${index}`;
    content[id("hero")] = {
      ...structuredClone(content.hero),
      nodes: [id("heading"), id("intro")],
    } as PageContent[string];
    content[id("heading")] = {
      ...structuredClone(content.heading),
      props: { text: `Section ${index}`, tag: "h2", preset: "h2" },
      parent: id("hero"),
    } as PageContent[string];
    content[id("intro")] = {
      ...structuredClone(content.intro),
      parent: id("hero"),
    } as PageContent[string];
    root.nodes.push(id("hero"));
  }
  return content;
}

const settings = {
  description: "",
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
};
const draftPage: Page = {
  id: "page_pricing",
  slug: "pricing",
  title: "Pricing and plans",
  status: "published",
  hasUnpublishedChanges: true,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
  ...settings,
  content: tallPage("Simple pricing"),
};
const versions: PageVersionSummary[] = [
  {
    id: "version_2",
    number: 2,
    slug: "pricing",
    createdAt: now,
    publishedBy: { id: "user_e2e", name: "Grace" },
    changes: { added: 0, changed: 1, removed: 0, moved: 0, fields: [] },
    summary: "Changed 1 block",
    live: true,
  },
  {
    id: "version_1",
    number: 1,
    slug: "pricing",
    createdAt: now,
    publishedBy: null,
    changes: {
      added: 0,
      changed: 0,
      removed: 0,
      moved: 0,
      fields: [],
      baseline: true,
    },
    summary: "Live before history began",
    live: false,
  },
];
const side = (
  kind: ComparePageSideData["kind"],
  heading: string,
): ComparePageSideData => ({
  kind,
  page: {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: tallPage(heading),
    publishedAt: now,
    noindex: true,
  },
  header: null,
  footer: null,
  styles: defaultSiteStyles,
});
const sides: Record<string, ComparePageSideData> = {
  draft: side("draft", "Simple pricing"),
  live: side("live", "Plans for teams"),
  "v.version_2": side("version", "Plans for teams"),
  "v.version_1": side("version", "Plans for everyone"),
};

test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a frame going
    // away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
  // Entrances settle at once, so both sides draw the same at any moment.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stubShell(page);
  // Every frame runs the app and asks too: the routes cover them as well.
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
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({
      json: {
        draft: defaultSiteStyles,
        published: defaultSiteStyles,
        changed: false,
        publishedAt: now,
        updatedAt: now,
      } satisfies SiteStylesState,
    }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draftPage], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) =>
    route.fulfill({ json: draftPage }),
  );
  await page.route("**/api/admin/pages/page_pricing/versions", (route) =>
    route.fulfill({ json: { versions, keep: 100 } }),
  );
  // One version, as the history dialog opens it.
  await page.route("**/api/admin/pages/page_pricing/versions/*", (route) => {
    const found = versions.find(
      (item) => item.id === route.request().url().split("/").at(-1),
    );
    if (!found) return route.fulfill({ status: 404, json: {} });
    const { live: _live, ...summary } = found;
    return route.fulfill({
      json: {
        ...summary,
        ...settings,
        title: "Pricing",
        content: sides[`v.${found.id}`]?.page.content,
      },
    });
  });
  await page.route("**/api/admin/compare/pages/page_pricing/*", (route) => {
    const found = sides[route.request().url().split("/").at(-1) ?? ""];
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({
          status: 404,
          json: { error: { message: "That version doesn't exist any more" } },
        });
  });
  // What the page editor reads besides the page.
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const box = (page: BrowserPage, which: "before" | "after") =>
  page.locator(`[data-compare-box="${which}"]`);
/** A side's window, to scroll it and read where it is. */
const sideFrame = (page: BrowserPage, which: "before" | "after") =>
  box(page, which)
    .locator("iframe")
    .elementHandle()
    .then((element) => element?.contentFrame());
async function scrollOf(page: BrowserPage, which: "before" | "after") {
  const frame = await sideFrame(page, which);
  return frame?.evaluate(() => Math.round(window.scrollY));
}
/**
 * Each side boots a whole copy of the app in its frame. A side just picked
 * gets a new box a moment after the URL changes, while the old one still
 * reads ready: name it (its frame's title after "Before: " or "After: ")
 * and it's that side's box that's waited for.
 */
async function ready(
  page: BrowserPage,
  sides: { before?: string; after?: string } = {},
) {
  const booted = { timeout: 15_000 };
  for (const which of ["before", "after"] as const) {
    const label = sides[which];
    const title = `${which === "before" ? "Before" : "After"}: ${label}`;
    const side = label
      ? box(page, which).filter({
          has: page.locator(`iframe[title="${title}"]`),
        })
      : box(page, which);
    await expect(side).toHaveAttribute("data-status", "ready", booted);
  }
}

/** What the pair draws, inside the edges of the frames' box. */
async function framed(page: BrowserPage) {
  const area = await box(page, "after").boundingBox();
  if (!area) throw new Error("No frame");
  return page.screenshot({
    clip: {
      x: area.x + 2,
      y: area.y + 2,
      width: area.width - 4,
      height: area.height - 4,
    },
  });
}

/**
 * A screenshot decoded in the page: its top-left pixel's colour, and how
 * many of its pixels aren't near black.
 */
async function pixels(page: BrowserPage, png: Buffer) {
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(
      new Blob([bytes], { type: "image/png" }),
    );
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.drawImage(bitmap, 0, 0);
    const { data: rgba } = context.getImageData(
      0,
      0,
      bitmap.width,
      bitmap.height,
    );
    let lit = 0;
    for (let index = 0; index < rgba.length; index += 4)
      if (
        Math.max(rgba[index] ?? 0, rgba[index + 1] ?? 0, rgba[index + 2] ?? 0) >
        48
      )
        lit += 1;
    return {
      corner: Array.from(rgba.slice(0, 3)),
      lit,
      total: rgba.length / 4,
    };
  }, png.toString("base64"));
}

test("the editor's Compare button opens the draft against what's live, side by side, as a slider and as an overlay", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The phone's layout has its own test");
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(
    page.getByRole("heading", { level: 1, name: "Simple pricing" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Compare", exact: true }).click();

  // Live before the draft, side by side at a desktop's width, all in the
  // URL.
  await expect(page).toHaveURL(/\/admin\/design\/compare\?/);
  await expect(page).toHaveURL(/page=page_pricing/);
  await expect(page).toHaveURL(/before=live/);
  await expect(page).toHaveURL(/after=draft/);
  await expect(page).toHaveURL(/mode=side/);
  await expect(page).toHaveURL(/width=1280/);
  await ready(page);
  await expect(
    page.getByRole("heading", { name: "Compare · Pricing and plans" }),
  ).toBeVisible();
  const before = page.frameLocator('iframe[title="Before: Live"]');
  const after = page.frameLocator('iframe[title="After: Draft"]');
  await expect(
    before.getByRole("heading", { level: 1, name: "Plans for teams" }),
  ).toBeVisible();
  await expect(
    after.getByRole("heading", { level: 1, name: "Simple pricing" }),
  ).toBeVisible();
  // Both at the same width, next to each other.
  const left = await box(page, "before").boundingBox();
  const right = await box(page, "after").boundingBox();
  expect(left && right && right.x >= left.x + left.width).toBe(true);
  for (const which of ["before", "after"] as const)
    await expect(box(page, which).locator("iframe")).toHaveCSS(
      "width",
      "1280px",
    );

  // Scrolling one scrolls the other.
  const live = await sideFrame(page, "before");
  await live?.evaluate(() =>
    window.scrollTo({ top: 900, behavior: "instant" }),
  );
  await expect.poll(() => scrollOf(page, "after")).toBe(900);

  // The slider: the same place on both, the draft to the right of the
  // handle, and the frames kept where they were.
  await page.getByRole("radio", { name: "Slider" }).click();
  await expect(page).toHaveURL(/mode=slider/);
  await expect(box(page, "after")).toHaveCSS(
    "clip-path",
    "inset(0px 0px 0px 50%)",
  );
  expect(await scrollOf(page, "before")).toBe(900);
  expect(await scrollOf(page, "after")).toBe(900);
  const handle = page.getByRole("slider", {
    name: "Live on the left, Draft on the right",
  });
  await handle.focus();
  await handle.press("ArrowLeft");
  await handle.press("Shift+ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", "39");
  await expect(page).toHaveURL(/split=39/);
  // Dragged three quarters of the way across.
  const stage = await box(page, "after").boundingBox();
  const knob = await handle.boundingBox();
  if (!stage || !knob) throw new Error("No stage");
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width * 0.75, knob.y + 10, {
    steps: 8,
  });
  await page.mouse.up();
  const split = () => Number(new URL(page.url()).searchParams.get("split"));
  await expect.poll(split).toBeCloseTo(75, 0);
  await expect(box(page, "after")).toHaveCSS(
    "clip-path",
    `inset(0px 0px 0px ${split()}%)`,
  );

  // The overlay: the draft over live at the opacity picked, then
  // Difference, where what's unchanged goes black.
  await page.getByRole("radio", { name: "Overlay" }).click();
  await expect(page).toHaveURL(/mode=overlay/);
  await expect(box(page, "after")).toHaveCSS("opacity", "0.5");
  expect(await scrollOf(page, "after")).toBe(900);
  await page.getByRole("switch", { name: "Difference" }).click();
  await expect(page).toHaveURL(/diff=true/);
  await expect(box(page, "after")).toHaveCSS("mix-blend-mode", "difference");
  await expect(box(page, "after")).toHaveCSS("opacity", "1");

  // At the top, the headings differ and the rest is the same.
  await live?.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => scrollOf(page, "after")).toBe(0);
  const changed = await pixels(page, await framed(page));
  expect(changed.corner).toEqual([0, 0, 0]);
  expect(changed.lit).toBeGreaterThan(0);
  // The draft against itself is black throughout.
  await page.getByRole("combobox", { name: "Before" }).click();
  await page.getByRole("option", { name: "Draft" }).click();
  await expect(page).toHaveURL(/before=draft/);
  await ready(page, { before: "Draft" });
  const same = await pixels(page, await framed(page));
  expect(same.lit).toBe(0);
});

test("the keyboard switches modes, widths and Difference, but not while typing", async ({
  page,
}) => {
  await page.goto(
    "/admin/design/compare?page=page_pricing&before=live&after=draft&mode=side&width=1280",
  );
  await ready(page);
  const frameWidth = box(page, "after").locator("iframe");

  await page.keyboard.press("2");
  await expect(page).toHaveURL(/mode=slider/);
  await page.keyboard.press("3");
  await expect(page).toHaveURL(/mode=overlay/);
  await page.keyboard.press("1");
  await expect(page).toHaveURL(/mode=side/);

  await page.keyboard.press("[");
  await expect(page).toHaveURL(/width=768/);
  await expect(frameWidth).toHaveCSS("width", "768px");
  await page.keyboard.press("[");
  await expect(page).toHaveURL(/width=390/);
  await page.keyboard.press("]");
  await expect(page).toHaveURL(/width=768/);

  // D shows the overlay with Difference on, then turns it off.
  await page.keyboard.press("d");
  await expect(page).toHaveURL(/mode=overlay/);
  await expect(page).toHaveURL(/diff=true/);
  await expect(box(page, "after")).toHaveCSS("mix-blend-mode", "difference");
  await page.keyboard.press("d");
  await expect(page).not.toHaveURL(/diff=true/);

  // From inside a frame too.
  await page
    .frameLocator('iframe[title="After: Draft"]')
    .getByRole("heading", { level: 1 })
    .click();
  await page.keyboard.press("1");
  await expect(page).toHaveURL(/mode=side/);

  // Typing a custom width switches nothing, though 3 and 2 are modes.
  const custom = page.getByRole("spinbutton", {
    name: "Custom width in pixels",
  });
  await custom.fill("");
  await custom.pressSequentially("1320");
  await custom.press("Enter");
  await expect(page).toHaveURL(/width=1320/);
  await expect(page).toHaveURL(/mode=side/);
  await expect(frameWidth).toHaveCSS("width", "1320px");
  // Both sides always draw at the same width.
  await expect(box(page, "before").locator("iframe")).toHaveCSS(
    "width",
    "1320px",
  );
});

test("a version from the history compares with the draft", async ({ page }) => {
  await page.goto(
    "/admin/pages/page_pricing/edit?history=true&version=version_1",
  );
  const dialog = page.getByRole("dialog", { name: "History" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Compare" }).click();
  await expect(page).toHaveURL(/before=v\.version_1/);
  await expect(page).toHaveURL(/after=draft/);
  await ready(page);
  await expect(
    page
      .frameLocator('iframe[title="Before: Version 1"]')
      .getByRole("heading", { level: 1, name: "Plans for everyone" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Before" })).toHaveText(
    /Version 1/,
  );

  // Swapping reloads both sides the other way round.
  await page.getByRole("button", { name: "Swap before and after" }).click();
  await expect(page).toHaveURL(/before=draft/);
  await expect(page).toHaveURL(/after=v\.version_1/);
  await ready(page, { before: "Draft", after: "Version 1" });
  await expect(
    page
      .frameLocator('iframe[title="After: Version 1"]')
      .getByRole("heading", { level: 1, name: "Plans for everyone" }),
  ).toBeVisible();
});

test("on a phone it opens on the slider, the handle in thumb's reach, and nothing runs off the side", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "A desktop opens side by side");
  await page.goto(
    "/admin/design/compare?page=page_pricing&before=live&after=draft",
  );
  await expect(page).toHaveURL(/mode=slider/);
  await expect(page).toHaveURL(/width=390/);
  await ready(page);
  await expect(
    page
      .frameLocator('iframe[title="After: Draft"]')
      .getByRole("heading", { level: 1, name: "Simple pricing" }),
  ).toBeVisible();

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("No viewport");
  // Nothing runs off the side.
  const overflowsSideways = await page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("header, main, main ~ *, header ~ *")].some(
        (element) => element.scrollWidth > element.clientWidth + 1,
      ),
  );
  expect(overflowsSideways).toBe(false);
  await expectControlsApart(page.locator("header[data-slot=top-bar]"));

  // A knob a thumb can take, low on the screen.
  const handle = page.getByRole("slider");
  const knob = await handle.boundingBox();
  if (!knob) throw new Error("No handle");
  expect(knob.width).toBeGreaterThanOrEqual(44);
  expect(knob.height).toBeGreaterThanOrEqual(44);
  expect(knob.y + knob.height).toBeGreaterThan(viewport.height * 0.7);
  expect(knob.y + knob.height).toBeLessThanOrEqual(viewport.height);

  // Half live, half the draft, at a phone's width each.
  await expect(box(page, "after")).toHaveCSS(
    "clip-path",
    "inset(0px 0px 0px 50%)",
  );
  for (const which of ["before", "after"] as const)
    await expect(box(page, which).locator("iframe")).toHaveCSS(
      "width",
      "390px",
    );
});
