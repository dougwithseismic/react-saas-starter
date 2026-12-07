import {
  type Page as BrowserPage,
  expect,
  type Locator,
  test,
} from "@playwright/test";
import { type PageContent, starterPageContent } from "@repo/contracts";

// The editor's speed (PRD 77, part A): copy and paste across pages and
// sites, duplicate, group, rename and lock in Layers (and on a phone), what
// a lock keeps still, dragging several rows, zoom, quick actions, the
// shortcuts sheet and the layer menu. The API is stubbed: these runs prove
// the editor; saving a draft is tested in apps/server.
const now = "2026-12-01T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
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
});

function draft(id: string, slug: string, title: string, content: PageContent) {
  return {
    id,
    slug,
    title,
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content,
  };
}

const about = (() => {
  const content = starterPageContent("About us");
  (content.cta?.props as Record<string, unknown>).label = "Book a demo";
  return content;
})();
/** A Text layer for the pages below. */
function text(words: string, parent: string) {
  return {
    type: { resolvedName: "Text" as const },
    isCanvas: false,
    props: { text: words, tag: "p", preset: "body" },
    displayName: "Text",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent,
  };
}
/** A padded Stack, named in Layers. */
function stack(name: string, parent: string, nodes: string[], locked = false) {
  return {
    type: { resolvedName: "Stack" as const },
    isCanvas: true,
    props: {
      style: { desktop: { paddingTop: 24, paddingBottom: 24, gap: 12 } },
    },
    displayName: "Stack",
    custom: locked
      ? { displayName: name, locked: true }
      : { displayName: name },
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  };
}
// The starter section, then a second one ("More") holding a locked stack
// ("Box") and an open one ("Row"), and a layer loose on the page.
const lab = (() => {
  const content = starterPageContent("Plans");
  const hero = content.hero as PageContent[string];
  content.ROOT = { ...(content.ROOT as PageContent[string]) };
  content.ROOT.nodes = ["hero", "more", "loose"];
  content.more = {
    ...hero,
    custom: { displayName: "More" },
    nodes: ["box", "fine", "row"],
  };
  content.box = stack("Box", "more", ["inner"], true);
  content.inner = text("Inside the box", "box");
  content.fine = text("Fine print", "more");
  content.row = stack("Row", "more", ["chip"]);
  content.chip = text("A chip", "row");
  content.loose = text("Loose words", "ROOT");
  return content;
})();
const pages = [
  draft("page_pricing", "pricing", "Pricing", starterPageContent("Plans")),
  draft("page_about", "about", "About", about),
  draft("page_lab", "lab", "Lab", lab),
];
type Draft = (typeof pages)[number];

/** The editor's reads, answered; saves keep the content they send. */
async function stubEditor(page: BrowserPage) {
  const saved = new Map<string, Draft>(pages.map((each) => [each.id, each]));
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [...saved.values()] } }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  for (const each of pages)
    await page.route(`**/api/admin/pages/${each.id}`, (route) => {
      const current = saved.get(each.id) as Draft;
      if (route.request().method() !== "GET") {
        const body = route.request().postDataJSON() as {
          content?: PageContent;
        };
        if (body.content)
          saved.set(each.id, { ...current, content: body.content });
      }
      return route.fulfill({ json: saved.get(each.id) });
    });
  return saved;
}

const frame = (page: BrowserPage) => page.locator(".page-editor-frame");
const layers = (page: BrowserPage) =>
  page.getByRole("navigation", { name: "Layers" });
const style = (page: BrowserPage) =>
  page.getByRole("complementary", { name: "Style" });
/** The page's call to action on the canvas (its label is written twice). */
const cta = (page: BrowserPage, label = "Get started") =>
  frame(page).getByRole("link", { name: label });
const row = (page: BrowserPage, name: string | RegExp) =>
  layers(page).getByRole("button", { name });

/** Every row's words in Layers, top to bottom. */
const rowOrder = (page: BrowserPage) =>
  layers(page)
    // The rows themselves, not the Hide and Lock buttons of the one
    // pointed at.
    .locator("[data-layer]")
    .evaluateAll((rows) => rows.map((each) => each.textContent ?? ""));
/** The saved children of a layer, by their words or names. */
function savedChildren(saved: Map<string, Draft>, pageId: string, id: string) {
  const content = saved.get(pageId)?.content ?? {};
  return (content[id]?.nodes ?? []).map((child) => {
    const node = content[child];
    const given = node?.custom?.displayName;
    return typeof given === "string"
      ? given
      : String(
          node?.props.text ?? node?.props.label ?? node?.type.resolvedName,
        );
  });
}
/** A toast's words. */
const toastSays = (page: BrowserPage, words: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: words });

async function open(page: BrowserPage, id = "page_pricing") {
  await page.goto(`/admin/pages/${id}/edit`);
  await expect(frame(page).getByRole("heading", { level: 1 })).toBeVisible();
}

/** Selects a block on the canvas, as a click does. */
async function select(target: Locator, modifiers?: ("Shift" | "Meta")[]) {
  await target.click({ modifiers });
}

test.describe("on a desktop", () => {
  test.skip(
    ({ isMobile }) => isMobile,
    "The keys and Layers are the wide editor's",
  );

  test("copied layers paste onto another page through the clipboard", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const saved = await stubEditor(page);
    await open(page);
    await select(cta(page));
    await expect(style(page)).toContainText("Button");
    await page.keyboard.press("ControlOrMeta+c");
    // The system clipboard holds them, with their words for other apps.
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("Get started");

    // Another page, loaded afresh: only the system clipboard has them now.
    await open(page, "page_about");
    await select(frame(page).getByRole("heading", { level: 1 }));
    await page.keyboard.press("ControlOrMeta+v");
    // After the selection, selected, beside the page's own button.
    const pasted = cta(page);
    await expect(pasted).toBeVisible();
    await expect(cta(page, "Book a demo")).toBeVisible();
    await expect(style(page)).toContainText("Button");
    await expect(row(page, /Get started/)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const order = await layers(page)
      .locator("[data-layer]")
      .evaluateAll((rows) => rows.map((each) => each.textContent ?? ""));
    const at = (text: string) => order.findIndex((each) => each.includes(text));
    expect(at("Get started")).toBe(at("About us") + 1);
    // Saved with a fresh id, not the one it had on Pricing.
    await expect
      .poll(
        () => {
          const content = saved.get("page_about")?.content ?? {};
          return Object.entries(content)
            .filter(([, node]) => node.props.label === "Get started")
            .map(([id]) => id);
        },
        { timeout: 10_000 },
      )
      .toEqual([expect.not.stringMatching(/^cta$/)]);
    // One undo step takes it back off.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(pasted).toHaveCount(0);
  });

  test("text from elsewhere pastes as a Text layer, its lines kept", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const saved = await stubEditor(page);
    await open(page);
    await select(frame(page).getByRole("heading", { level: 1 }));
    const words = "First line\nSecond line\n\nA new paragraph";
    await page.evaluate((text) => navigator.clipboard.writeText(text), words);
    await page.keyboard.press("ControlOrMeta+v");
    // A new Text layer after the selection, selected, its lines as they were.
    const pasted = frame(page).getByText("First line");
    await expect(pasted).toBeVisible();
    await expect(style(page)).toContainText("Text");
    await expect(row(page, /First line/)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const order = await layers(page)
      .locator("[data-layer]")
      .evaluateAll((rows) => rows.map((each) => each.textContent ?? ""));
    const at = (text: string) => order.findIndex((each) => each.includes(text));
    expect(at("First line")).toBe(at("Plans") + 1);
    await expect
      .poll(
        () =>
          Object.values(saved.get("page_pricing")?.content ?? {}).some(
            (node) =>
              node.type.resolvedName === "Text" && node.props.text === words,
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    // One undo takes it off; an empty clipboard says there's nothing to paste.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(pasted).toHaveCount(0);
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.keyboard.press("ControlOrMeta+v");
    await expect(
      page.getByText("Nothing to paste. Copy layers or text first."),
    ).toBeVisible();
  });

  test("⌘D duplicates two layers, and they say so in the panel", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    const heading = frame(page).getByRole("heading", { level: 1 });
    await select(heading);
    await select(cta(page), ["Shift"]);
    await expect(style(page)).toContainText("2 layers selected");
    await page.keyboard.press("ControlOrMeta+d");
    await expect(frame(page).getByRole("heading", { level: 1 })).toHaveCount(2);
    await expect(cta(page)).toHaveCount(2);
    // The copies are selected; ⌘Z takes both back in one step.
    await expect(style(page)).toContainText("2 layers selected");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(frame(page).getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(cta(page)).toHaveCount(1);
  });

  test("an area drawn from the empty canvas selects what it touches", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;
    const heading = frame(page).getByRole("heading", { level: 1 });
    const drag = async (cancel: boolean) => {
      // Begun beside the page, on the empty canvas, once the fit settles.
      let box = (await heading.boundingBox()) as Box;
      let start = { x: 0, y: 0 };
      await expect
        .poll(async () => {
          box = (await heading.boundingBox()) as Box;
          const edge = (await frame(page).boundingBox()) as Box;
          start = { x: edge.x - 12, y: box.y - 12 };
          return page.evaluate(({ x, y }) => {
            const at = document.elementFromPoint(x, y);
            return at instanceof HTMLElement && at.dataset.canvas === "true";
          }, start);
        })
        .toBe(true);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(box.x + 40, box.y + box.height + 24, { steps: 6 });
      await expect(page.locator("[data-marquee]")).toHaveCount(1);
      if (cancel) await page.keyboard.press("Escape");
      await page.mouse.up();
    };
    await drag(false);
    await expect(style(page)).toContainText("2 layers selected");
    await expect(row(page, /Plans/)).toHaveAttribute("aria-pressed", "true");
    await expect(row(page, /Say who/)).toHaveAttribute("aria-pressed", "true");
    // Escape mid-drag puts the selection back.
    await cta(page).click();
    await expect(row(page, /Get started/)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await drag(true);
    await expect(page.locator("[data-marquee]")).toHaveCount(0);
    await expect(row(page, /Get started/)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(row(page, /Plans/)).toHaveAttribute("aria-pressed", "false");
  });

  test("an area drawn to the canvas's side scrolls the canvas", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    const zoom = page.getByRole("button", { name: /^Zoom/ });
    await page.keyboard.press("ControlOrMeta+1");
    await page.keyboard.press("ControlOrMeta+Equal");
    await page.keyboard.press("ControlOrMeta+Equal");
    await expect(zoom).toHaveAccessibleName("Zoom: 200%");
    const canvas = () =>
      page.evaluate(() => {
        const scroller = document
          .querySelector(".page-editor-frame")
          ?.closest(".overflow-auto") as HTMLElement;
        const view = scroller.getBoundingClientRect();
        return {
          left: view.left,
          top: view.top,
          height: scroller.clientHeight,
          scrollTop: scroller.scrollTop,
        };
      });
    // From the top, beside the page, on the empty canvas.
    await page.evaluate(() =>
      document
        .querySelector(".page-editor-frame")
        ?.closest(".overflow-auto")
        ?.scrollTo(0, 0),
    );
    const view = await canvas();
    const start = { x: view.left + 15, y: view.top + 120 };
    await expect
      .poll(() =>
        page.evaluate(({ x, y }) => {
          const at = document.elementFromPoint(x, y);
          return at instanceof HTMLElement && at.dataset.canvas === "true";
        }, start),
      )
      .toBe(true);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(view.left + 120, view.top + view.height - 6, {
      steps: 6,
    });
    await expect(page.locator("[data-marquee]")).toHaveCount(1);
    await expect
      .poll(async () => (await canvas()).scrollTop)
      .toBeGreaterThan(100);
    // The area keeps its start on the page, so it grows past the canvas.
    await expect
      .poll(() =>
        page
          .locator("[data-marquee]")
          .evaluate((box) =>
            Number.parseFloat((box as HTMLElement).style.height),
          ),
      )
      .toBeGreaterThan(view.height);
    // Away from the side, it stops.
    await page.mouse.move(view.left + 120, view.top + view.height / 2, {
      steps: 2,
    });
    await expect
      .poll(async () => {
        const before = (await canvas()).scrollTop;
        await new Promise((done) => setTimeout(done, 150));
        return (await canvas()).scrollTop - before;
      })
      .toBe(0);
    await page.mouse.up();
    await expect(page.locator("[data-marquee]")).toHaveCount(0);
    await expect(row(page, /^Section/)).toHaveAttribute("aria-pressed", "true");
  });

  test("the arrows walk the layers and ⌥↑/⌥↓ move them", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    const pressed = (name: RegExp) =>
      expect(row(page, name)).toHaveAttribute("aria-pressed", "true");
    // From the button on the page, even with the link focused.
    await cta(page).click();
    await pressed(/Get started/);
    await page.keyboard.press("ArrowUp");
    await pressed(/Say who/);
    await page.keyboard.press("ArrowUp");
    await pressed(/Plans/);
    await page.keyboard.press("Escape");
    await pressed(/^Section/);
    await page.keyboard.press("Enter");
    await pressed(/Plans/);
    await page.keyboard.press("Alt+ArrowDown");
    const order = () =>
      layers(page)
        .locator("[data-layer]")
        .evaluateAll((rows) => rows.map((each) => each.textContent ?? ""));
    await expect
      .poll(async () =>
        (await order()).filter((text) => /Plans|Say who/.test(text)),
      )
      .toEqual([
        expect.stringMatching(/Say who/),
        expect.stringMatching(/Plans/),
      ]);
    await pressed(/Plans/);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () =>
        (await order()).filter((text) => /Plans|Say who/.test(text)),
      )
      .toEqual([
        expect.stringMatching(/Plans/),
        expect.stringMatching(/Say who/),
      ]);
  });

  test("layers group into a stack and back out", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    // ⌘/Ctrl-click in Layers adds a layer.
    await row(page, /Plans/).click();
    await row(page, /Say who this page/).click({
      modifiers: ["ControlOrMeta"],
    });
    await expect(style(page)).toContainText("2 layers selected");
    await page.keyboard.press("ControlOrMeta+Alt+g");
    const group = row(page, "Group");
    await expect(group).toHaveAttribute("aria-pressed", "true");
    // The two sit inside it, one level in.
    const indent = async (locator: Locator) =>
      Number.parseFloat(
        await locator.evaluate(
          (element) => getComputedStyle(element).paddingLeft,
        ),
      );
    expect(await indent(row(page, /Plans/))).toBeGreaterThan(
      await indent(group),
    );
    await page.keyboard.press("ControlOrMeta+Alt+Shift+g");
    await expect(group).toHaveCount(0);
    await expect(style(page)).toContainText("2 layers selected");
    expect(await indent(row(page, /Plans/))).toBe(
      await indent(row(page, /Get started/)),
    );
  });

  test("Layers renames and locks a layer", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    await row(page, /Get started/).dblclick();
    const name = layers(page).getByRole("textbox", { name: "Layer name" });
    await expect(name).toBeFocused();
    await name.fill("Main call");
    await name.press("Enter");
    await expect(row(page, /Main call/)).toBeFocused();
    await expect(style(page)).toContainText("Main call");

    // Locked: the canvas passes a click on to its parent.
    await page.keyboard.press("ControlOrMeta+Shift+l");
    await expect(
      row(page, /Main call/).getByRole("img", { name: "Locked" }),
    ).toBeVisible();
    await select(cta(page));
    await expect(style(page)).not.toContainText("Main call");
    await expect(style(page)).toContainText("Section");

    // The layer menu in Layers unlocks it.
    await row(page, /Main call/).click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Layer" });
    await menu.getByRole("menuitem", { name: /Unlock/ }).click();
    await expect(
      row(page, /Main call/).getByRole("img", { name: "Locked" }),
    ).toHaveCount(0);
    await select(cta(page));
    await expect(style(page)).toContainText("Main call");
  });

  test("the keys zoom the canvas, not the page", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    const zoom = page.getByRole("button", { name: /^Zoom/ });
    await expect(zoom).toHaveAccessibleName(/^Zoom: fit/);
    await page.keyboard.press("ControlOrMeta+1");
    await expect(zoom).toHaveAccessibleName("Zoom: 100%");
    await page.keyboard.press("ControlOrMeta+Equal");
    await expect(zoom).toHaveAccessibleName("Zoom: 150%");
    await page.keyboard.press("ControlOrMeta+Minus");
    await expect(zoom).toHaveAccessibleName("Zoom: 100%");
    await page.keyboard.press("ControlOrMeta+0");
    await expect(zoom).toHaveAccessibleName(/^Zoom: fit/);
    // ⌘/Ctrl and the wheel zoom the canvas too.
    await page.locator(".page-editor-frame").hover();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -200);
    await page.keyboard.up("Control");
    await expect(zoom).not.toHaveAccessibleName(/^Zoom: fit/);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(
      1,
    );
  });

  test("zooming keeps every edge of the page in reach, and fit and 100% put it in place", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    const zoom = page.getByRole("button", { name: /^Zoom/ });
    // The page on the canvas, and how far each edge can scroll into view.
    const measure = () =>
      page.evaluate(() => {
        const frame = document.querySelector(
          ".page-editor-frame",
        ) as HTMLElement;
        const scroller = frame.closest(".overflow-auto") as HTMLElement;
        const view = scroller.getBoundingClientRect();
        const right = view.left + scroller.clientWidth;
        const bottom = view.top + scroller.clientHeight;
        const now = frame.getBoundingClientRect();
        const scale = now.width / 1440;
        const here = { left: scroller.scrollLeft, top: scroller.scrollTop };
        scroller.scrollTo(0, 0);
        const first = frame.getBoundingClientRect();
        scroller.scrollTo(scroller.scrollWidth, scroller.scrollHeight);
        const last = frame.getBoundingClientRect();
        scroller.scrollTo(here.left, here.top);
        return {
          width: now.width,
          inView: scroller.clientWidth,
          scrollLeft: here.left,
          // The spot of the page in the canvas's middle, in page pixels.
          spot: (view.left + scroller.clientWidth / 2 - now.left) / scale,
          sides: [now.left - view.left, right - now.right],
          // How much of the page shows.
          seen:
            Math.max(
              0,
              Math.min(right, now.right) - Math.max(view.left, now.left),
            ) *
            Math.max(
              0,
              Math.min(bottom, now.bottom) - Math.max(view.top, now.top),
            ),
          // Each edge, scrolled as far as it goes: inside the canvas.
          reach: [
            first.left - view.left,
            first.top - view.top,
            right - last.right,
            bottom - last.bottom,
          ],
        };
      });
    type Measure = Awaited<ReturnType<typeof measure>>;
    const inReach = (now: Measure) => {
      for (const gap of now.reach) expect(gap).toBeGreaterThanOrEqual(0);
    };
    const press = async (key: string) => {
      const last = await measure();
      await page.keyboard.press(key);
      await expect
        .poll(async () => (await measure()).width)
        .not.toBe(last.width);
      return { last, now: await measure() };
    };
    // Fit: the whole width, in the middle.
    const fit = await measure();
    inReach(fit);
    expect(fit.width).toBeLessThanOrEqual(fit.inView);
    expect(
      Math.abs((fit.sides[0] ?? 0) - (fit.sides[1] ?? 0)),
    ).toBeLessThanOrEqual(1);
    // Each step in, to 400%, keeps the middle where it was and every edge in reach.
    const label = async () => (await zoom.getAttribute("aria-label")) ?? "";
    while ((await label()) !== "Zoom: 400%") {
      const { last, now } = await press("ControlOrMeta+Equal");
      inReach(now);
      if (last.width > last.inView && now.width > now.inView)
        expect(Math.abs(now.spot - last.spot)).toBeLessThan(1.5);
    }
    // ⌘0 fits it again, in the middle; ⌘1 shows it at its size, the middle kept.
    await page.keyboard.press("ControlOrMeta+0");
    await expect(zoom).toHaveAccessibleName(/^Zoom: fit/);
    const again = await measure();
    expect(again.width).toBeCloseTo(fit.width, 0);
    expect(again.scrollLeft).toBe(0);
    const { now: actual } = await press("ControlOrMeta+1");
    await expect(zoom).toHaveAccessibleName("Zoom: 100%");
    expect(actual.width).toBeCloseTo(1440, 0);
    expect(Math.abs(actual.spot - fit.spot)).toBeLessThan(1.5);
    inReach(actual);
    // From 10%, where the canvas's middle is past the page, zooming in keeps
    // the page in view.
    while ((await label()) !== "Zoom: 10%") await press("ControlOrMeta+Minus");
    const { now: back } = await press("ControlOrMeta+Equal");
    expect(back.seen).toBeGreaterThan(0);
    inReach(back);
  });

  test("quick actions add a block by name", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    await select(frame(page).getByRole("heading", { level: 1 }));
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Quick actions" });
    await expect(palette).toBeVisible();
    await palette.getByRole("combobox").fill("add divid");
    await expect(palette.getByRole("option").first()).toContainText(
      "Add Divider",
    );
    await page.keyboard.press("Enter");
    await expect(palette).toBeHidden();
    await expect(row(page, /Divider/)).toHaveAttribute("aria-pressed", "true");
    await expect(style(page)).toContainText("Divider");

    // ⌘K is quick actions here, so the admin's search is one step on.
    const search = page.getByRole("dialog", { name: "Search" });
    await expect(search).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill("search the admin");
    await page.keyboard.press("Enter");
    await expect(palette).toBeHidden();
    await expect(search).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
  });

  test("? opens the keyboard shortcuts", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    const help = page.getByRole("button", { name: "Keyboard shortcuts" });
    await page.keyboard.press("?");
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Group in a stack");
    await expect(sheet).toContainText("Quick actions");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await help.click();
    await expect(sheet).toBeVisible();
  });

  test("off a Mac the keys read Ctrl, and zoom never reads Ctrl++", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "platform", {
        get: () => "Win32",
      });
      Object.defineProperty(Navigator.prototype, "userAgentData", {
        get: () => ({ platform: "Windows" }),
      });
    });
    await stubEditor(page);
    await open(page);
    // The zoom menu.
    await page.getByRole("button", { name: /^Zoom/ }).click();
    const zoomMenu = page.getByRole("menu");
    for (const [item, keys] of [
      ["Zoom in", "Ctrl +"],
      ["Zoom out", "Ctrl −"],
      ["Zoom to fit", "Ctrl 0"],
      ["Zoom to 100%", "Ctrl 1"],
    ])
      await expect(
        zoomMenu.getByRole("menuitem", { name: new RegExp(`^${item}`) }),
      ).toHaveText(`${item}${keys}`);
    await page.keyboard.press("Escape");
    // The shortcuts sheet and quick actions show keycaps.
    await page.keyboard.press("?");
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    const caps = (term: string) =>
      sheet
        .locator("dt", { hasText: new RegExp(`^${term}$`) })
        .locator("xpath=following-sibling::dd[1]")
        .locator("kbd");
    await expect(caps("Zoom in")).toHaveText(["Ctrl", "+"]);
    await expect(caps("Zoom out")).toHaveText(["Ctrl", "−"]);
    await expect(caps("Undo")).toHaveText(["Ctrl", "Z"]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Quick actions" });
    await palette.getByRole("combobox").fill("zoom out");
    await expect(palette.getByRole("option").first().locator("kbd")).toHaveText(
      ["Ctrl", "−"],
    );
    await page.keyboard.press("Escape");
    // The layer menu and the toolbar's tooltips.
    await frame(page)
      .getByRole("heading", { level: 1 })
      .click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Layer" });
    await expect(
      menu.getByRole("menuitem", { name: /^Copy(?! style)/ }),
    ).toHaveText("CopyCtrl+C");
    await expect(
      menu.getByRole("menuitem", { name: /^Group in a stack/ }),
    ).toHaveText("Group in a stackCtrl+Alt+G");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Keyboard shortcuts" }).hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Keyboard shortcuts (?) · Quick actions (Ctrl+K)",
    );
  });

  test("the canvas's layer menu works from the keyboard", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    const heading = frame(page).getByRole("heading", { level: 1 });
    await heading.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Layer" });
    await expect(menu).toBeVisible();
    for (const item of [
      "Copy",
      "Cut",
      "Paste",
      "Duplicate",
      "Group in a stack",
      "Rename",
      "Lock",
      "Delete",
    ])
      await expect(
        // "Copy" and "Paste", not "Copy style" and "Paste style".
        menu.getByRole("menuitem", { name: new RegExp(`^${item}(?! style)`) }),
      ).toBeVisible();
    // Ungroup only takes a stack.
    await expect(
      menu.getByRole("menuitem", { name: /^Ungroup/ }),
    ).toBeDisabled();
    // The menu takes focus as it opens; the arrows then walk its items.
    await expect(menu).toBeFocused();
    for (const item of ["Copy", "Cut", "Paste", "Duplicate"]) {
      await page.keyboard.press("ArrowDown");
      await expect(
        menu.getByRole("menuitem", {
          name: new RegExp(`^${item}(?! style)`),
        }),
      ).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();
    await expect(frame(page).getByRole("heading", { level: 1 })).toHaveCount(2);
  });

  test("shortcuts wait while someone types", async ({ page }) => {
    await stubEditor(page);
    await open(page);
    // The page's own settings: click the empty canvas, then the title.
    await select(frame(page).getByRole("heading", { level: 1 }));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    const title = style(page).getByRole("textbox", { name: "Title" });
    await title.click();
    await title.press("End");
    await page.keyboard.type("?");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("ControlOrMeta+d");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(title).toHaveValue("Pricing");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(frame(page).getByRole("heading", { level: 1 })).toHaveCount(1);
    // Nor while editing text on the canvas (where the heading reads as a
    // textbox, so it's found by its tag).
    const heading = frame(page).locator("h1");
    await heading.dblclick();
    await expect(heading).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("Backspace");
    await expect(heading).toHaveText("Plan");
    await expect(heading).toHaveCount(1);
  });

  test("a drag in Layers carries every selected row, and one undo puts them back", async ({
    page,
  }) => {
    const saved = await stubEditor(page);
    await open(page, "page_lab");
    const hero = () =>
      rowOrder(page).then((rows) =>
        rows.filter((each) => /Plans|Say who|Get started/.test(each)),
      );
    await row(page, /Plans/).click();
    await row(page, /Get started/).click({ modifiers: ["ControlOrMeta"] });
    await expect(style(page)).toContainText("2 layers selected");
    // Dropped on the lower half of "Say who": both go after it, in order.
    const below = async (target: Locator) => {
      const box = await target.boundingBox();
      return { x: 40, y: (box?.height ?? 30) - 4 };
    };
    const intro = row(page, /Say who/);
    await row(page, /Plans/).dragTo(intro, {
      targetPosition: await below(intro),
    });
    await expect
      .poll(() => savedChildren(saved, "page_lab", "hero"), { timeout: 10_000 })
      .toEqual([
        "Say who this page is for and what they can do here.",
        "Plans",
        "Get started",
      ]);
    await expect(style(page)).toContainText("2 layers selected");
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(hero)
      .toEqual([
        expect.stringMatching(/Plans/),
        expect.stringMatching(/Say who/),
        expect.stringMatching(/Get started/),
      ]);

    // Never into itself: a section dropped on its own heading stays.
    const before = await rowOrder(page);
    await row(page, /^Section/).dragTo(row(page, /Plans/));
    expect(await rowOrder(page)).toEqual(before);

    // A locked layer in the selection stays where it is; the rest go.
    await row(page, /Fine print/).click();
    await row(page, /^Box/).click({ modifiers: ["ControlOrMeta"] });
    const heading = row(page, /Plans/);
    await row(page, /Fine print/).dragTo(heading, {
      targetPosition: { x: 40, y: 4 },
    });
    await expect
      .poll(() => savedChildren(saved, "page_lab", "hero"), { timeout: 10_000 })
      .toEqual([
        "Fine print",
        "Plans",
        "Say who this page is for and what they can do here.",
        "Get started",
      ]);
    expect(savedChildren(saved, "page_lab", "more")).toEqual(["Box", "Row"]);
    // Grabbed itself, it says why it stays.
    await row(page, /^Box/).dragTo(heading, {
      targetPosition: { x: 40, y: 4 },
    });
    await expect(toastSays(page, "Box is locked, so it stays")).toBeVisible();
    await expect
      .poll(() => savedChildren(saved, "page_lab", "more"))
      .toEqual(["Box", "Row"]);
  });

  test("a lock keeps a layer still on the canvas: no drag, no drop, no paste inside", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const saved = await stubEditor(page);
    await open(page, "page_lab");
    const fine = frame(page).getByText("Fine print");
    const heading = frame(page).getByRole("heading", { level: 1 });
    const inner = frame(page).getByText("Inside the box");

    // Craft drags the whole selection: with the locked Box in it, no drag.
    await row(page, /^Box/).click();
    await select(fine, ["Shift"]);
    await expect(style(page)).toContainText("2 layers selected");
    await fine.dragTo(heading);
    await expect(toastSays(page, "Box is locked, so it stays")).toBeVisible();
    expect(savedChildren(saved, "page_lab", "more")).toEqual([
      "Box",
      "Fine print",
      "Row",
    ]);

    // Dropped over the locked Box's text, the heading lands beside the Box.
    await select(heading);
    await heading.dragTo(inner);
    await expect
      .poll(() => savedChildren(saved, "page_lab", "more"), { timeout: 10_000 })
      .toContain("Plans");
    expect(savedChildren(saved, "page_lab", "box")).toEqual(["Inside the box"]);
    await page.keyboard.press("ControlOrMeta+z");

    // A paste with the Box selected goes beside it, as an insert does.
    await row(page, /Fine print/).click();
    await page.keyboard.press("ControlOrMeta+c");
    await row(page, /^Box/).click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect
      .poll(() => savedChildren(saved, "page_lab", "more"), { timeout: 10_000 })
      .toEqual(["Box", "Fine print", "Fine print", "Row"]);
    await row(page, /^Box/).click();
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Quick actions" });
    await palette.getByRole("combobox").fill("add divid");
    await page.keyboard.press("Enter");
    await expect
      .poll(() => savedChildren(saved, "page_lab", "more"), { timeout: 10_000 })
      .toEqual(["Box", "Divider", "Fine print", "Fine print", "Row"]);
    expect(savedChildren(saved, "page_lab", "box")).toEqual(["Inside the box"]);

    // A layer inside it can't be duplicated (the copy would go in the Box).
    await row(page, /Inside the box/).click();
    await page.keyboard.press("ControlOrMeta+d");
    await expect(
      toastSays(page, "Box is locked, so nothing can go inside it"),
    ).toBeVisible();
    await expect(inner).toHaveCount(1);

    // The settings panel's delete keeps it too; Layers' menu can delete it.
    await row(page, /^Box/).click();
    await style(page).getByRole("button", { name: "Delete Box" }).click();
    await expect(
      toastSays(page, "Box is locked, so it can't be deleted here"),
    ).toBeVisible();
    await expect(row(page, /^Box/)).toHaveCount(1);
  });

  test("⌘V twice puts both copies beside the original, never one inside another", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const saved = await stubEditor(page);
    await open(page, "page_lab");
    await row(page, /^Row/).click();
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect(row(page, /^Row/)).toHaveCount(2);
    await page.keyboard.press("ControlOrMeta+v");
    await expect(row(page, /^Row/)).toHaveCount(3);
    await expect
      .poll(() => savedChildren(saved, "page_lab", "more"), { timeout: 10_000 })
      .toEqual(["Box", "Fine print", "Row", "Row", "Row"]);
    const content = saved.get("page_lab")?.content ?? {};
    for (const id of content.more?.nodes ?? [])
      if (content[id]?.custom?.displayName === "Row")
        expect(savedChildren(saved, "page_lab", id)).toEqual(["A chip"]);
  });

  test("layers copied on another site paste with their media addresses whole", async ({
    page,
  }) => {
    const saved = await stubEditor(page);
    await page.route("https://other.test/**", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await open(page);
    await select(frame(page).getByRole("heading", { level: 1 }));
    const copied = {
      v: 1,
      roots: ["photo"],
      nodes: {
        photo: {
          type: { resolvedName: "Image" },
          isCanvas: false,
          props: { src: "/media/m1/photo.jpg", alt: "The team" },
          displayName: "Image",
          custom: { displayName: { not: "a name" } },
          hidden: false,
          nodes: [],
          linkedNodes: {},
          parent: null,
        },
      },
      source: { pageId: "page_elsewhere", origin: "https://other.test" },
    };
    // A paste as the browser hands it over, from the other site's copy.
    await page.evaluate((json) => {
      const data = new DataTransfer();
      data.setData("application/x-site-layers+json", json);
      document.body.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, JSON.stringify(copied));
    // Its odd name is dropped: the block's own shows.
    await expect(row(page, /^Image/)).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(
        () =>
          Object.values(saved.get("page_pricing")?.content ?? {})
            .filter((node) => node.type.resolvedName === "Image")
            .map((node) => [node.props.src, node.custom]),
        { timeout: 10_000 },
      )
      .toEqual([["https://other.test/media/m1/photo.jpg", {}]]);
  });

  test("Space presses a focused button; it pans only from the page", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    const canvas = await frame(page).boundingBox();
    if (!canvas) throw new Error("No canvas");
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + 200);
    // The pointer over the canvas, focus on a toolbar button: Space presses it.
    await page.getByRole("button", { name: "Phone width" }).focus();
    await page.keyboard.press("Space");
    await expect(frame(page)).toHaveCSS("width", "390px");
    // A Layers row too.
    await row(page, /Get started/).focus();
    await page.keyboard.press("Space");
    await expect(row(page, /Get started/)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("a right-click while typing keeps the browser's menu, not the layer menu", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    const menu = page.getByRole("menu", { name: "Layer" });
    await row(page, /Get started/).dblclick();
    const name = layers(page).getByRole("textbox", { name: "Layer name" });
    await name.click({ button: "right" });
    // Give a menu the moment it would take to open.
    await page.waitForTimeout(300);
    await expect(menu).toHaveCount(0);
    await expect(name).toBeVisible();
    await name.press("Escape");
    // Found by its tag: while it's edited it reads as a textbox.
    const heading = frame(page).locator("h1");
    await heading.dblclick();
    await expect(heading).toBeFocused();
    await heading.click({ button: "right" });
    await page.waitForTimeout(300);
    await expect(menu).toHaveCount(0);
  });

  test("a layer menu opened from the keyboard acts on the focused row, then hands focus back", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page);
    // Pressed with the pointer: Plans. Focused from the keyboard: the button.
    await row(page, /Plans/).click();
    const button = row(page, /Get started/);
    await button.focus();
    // ⇧F10 or the menu key: a contextmenu event on the focused row.
    await button.dispatchEvent("contextmenu");
    const menu = page.getByRole("menu", { name: "Layer" });
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    // The row it opened on is selected, and has focus again.
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toBeFocused();
    await button.dispatchEvent("contextmenu");
    await menu.getByRole("menuitem", { name: /^Rename/ }).click();
    const name = layers(page).getByRole("textbox", { name: "Layer name" });
    await expect(name).toHaveValue("Button");
    await expect(name).toBeFocused();
  });

  test("a layer loose on the page can't be grouped into a stack there", async ({
    page,
  }) => {
    await stubEditor(page);
    await open(page, "page_lab");
    await row(page, /Loose words/).click();
    await page.keyboard.press("ControlOrMeta+Alt+g");
    await expect(
      toastSays(page, "Layers on the page itself can't be grouped"),
    ).toBeVisible();
    await expect(row(page, /^Group/)).toHaveCount(0);
  });
});

test("on a phone the editor still loads and edits", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's layout");
  await stubEditor(page);
  await open(page);
  const heading = frame(page).getByRole("heading", { level: 1 });
  await heading.tap();
  await expect(page.locator('[data-overlay="selected"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Zoom/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Keyboard shortcuts" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Phone width" }).tap();
  await expect(frame(page)).toHaveCSS("width", "390px");
});

test("on a phone the toolbar's layer menu renames the selected layer", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's layout");
  const saved = await stubEditor(page);
  await open(page);
  const actions = page.getByRole("button", { name: "Layer actions" });
  await expect(actions).toBeDisabled();
  // The toolbar, with its new button, still fits the phone's width.
  const toolbar = await page
    .getByRole("toolbar", { name: "Canvas" })
    .boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(toolbar?.x).toBeGreaterThanOrEqual(0);
  expect((toolbar?.x ?? 0) + (toolbar?.width ?? 0)).toBeLessThanOrEqual(width);
  const heading = frame(page).getByRole("heading", { level: 1 });
  await heading.tap();
  const tag = page.locator('[data-overlay="selected"]');
  await expect(tag).toContainText("Text");
  await actions.tap();
  const menu = page.getByRole("menu", { name: "Layer" });
  await menu.getByRole("menuitem", { name: "Rename" }).tap();
  const dialog = page.getByRole("dialog", { name: "Rename layer" });
  const name = dialog.getByRole("textbox", { name: "Layer name" });
  await expect(name).toHaveValue("Text");
  // The same rules as Layers: at most 100 characters, trimmed.
  await expect(name).toHaveAttribute("maxlength", "100");
  await name.fill("  Main heading  ");
  await dialog.getByRole("button", { name: "Rename" }).tap();
  await expect(dialog).toBeHidden();
  await expect(tag).toContainText("Main heading");
  await expect
    .poll(
      () => saved.get("page_pricing")?.content.heading?.custom?.displayName,
      { timeout: 10_000 },
    )
    .toBe("Main heading");
  // Emptied, it takes its block's own name back.
  await actions.tap();
  await menu.getByRole("menuitem", { name: "Rename" }).tap();
  await expect(name).toHaveValue("Main heading");
  await name.fill("");
  await dialog.getByRole("button", { name: "Rename" }).tap();
  await expect(tag).toContainText("Text");
  await expect(tag).not.toContainText("Main heading");
});
