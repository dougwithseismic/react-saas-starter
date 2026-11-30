import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type PageComponentName,
  type PageContent,
  type Styles,
  starterPageContent,
} from "@repo/contracts";

// Hover and pressed states and scroll effects (PRD 79, part B), on a live
// page and in the editor. The API is stubbed, so nothing leaves the machine.
const now = "2026-11-30T10:00:00.000Z";
const white = "rgb(240, 240, 240)";
const orange = "rgb(255, 85, 0)";

function content(): PageContent {
  const page = starterPageContent("States");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: name === "Stack",
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    page[parent]?.nodes.push(id);
  };
  add(
    "go",
    "Button",
    {
      label: "Try it",
      href: "#states",
      variant: "light",
      style: {
        desktop: { background: white, color: "rgb(17, 17, 17)" },
        hover: { background: orange, scale: 1.05 },
        pressed: { scale: 0.95 },
        transition: { duration: 0.2, easing: "ease-out" },
      } satisfies Styles,
    },
    "hero",
  );
  // Room below the fold, then a card that slides in from the right.
  add("room", "Stack", { style: { desktop: { minHeight: "150vh" } } }, "hero");
  add(
    "card",
    "Stack",
    {
      style: {
        desktop: {
          width: "100%",
          minHeight: 240,
          background: "#dde",
          opacity: 0.9,
        },
        scroll: {
          type: "transform",
          from: { x: 400, opacity: 0 },
          range: "enter",
        },
      } satisfies Styles,
    },
    "hero",
  );
  add("after", "Stack", { style: { desktop: { minHeight: "100vh" } } }, "hero");
  return page;
}

async function stub(page: Page) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "states",
            title: "States",
            description: "",
            content: content(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
        },
      }),
  );
}

const css = (locator: Locator, property: string) =>
  locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
const supportsScrollTimelines = (page: Page) =>
  page.evaluate(() => CSS.supports("animation-timeline: view()"));
const pageOverflows = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
// SHOTS_DIR saves screenshots of the Style panel.
async function shot(locator: Locator, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await locator.screenshot({ path: `${dir}/${name}.png` });
}

test("a button's hover and press and a card's scroll effect run on a live page", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stub(page);
  await page.goto("/states");
  const button = page.getByRole("link", { name: "Try it" });
  await expect(button).toHaveCSS("background-color", white);
  const fine = await page.evaluate(
    () => matchMedia("(hover: hover) and (pointer: fine)").matches,
  );

  // Keyboard focus shows Hover everywhere.
  await button.focus();
  await expect(button).toHaveCSS("background-color", orange);
  await button.blur();
  await expect(button).toHaveCSS("background-color", white);

  if (fine) {
    // A mouse over it fades to Hover over the transition, then pressing
    // shrinks it.
    expect(await css(button, "transition-duration")).toContain("0.2s");
    await button.hover();
    await expect(button).toHaveCSS("background-color", orange);
    await expect(button).toHaveCSS("scale", "1.05");
    await page.mouse.down();
    await expect(button).toHaveCSS("scale", "0.95");
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await expect(button).toHaveCSS("background-color", white);
  } else {
    // A touch screen never sticks in Hover.
    await button.hover();
    await page.waitForTimeout(300);
    await expect(button).toHaveCSS("background-color", white);
  }

  // The card waits below the fold at its start, and arrives as it enters.
  // The fade is on top of its own opacity, which stays as set.
  const card = page.locator('[data-block="stack"]').nth(1);
  if (await supportsScrollTimelines(page)) {
    expect(await css(card, "animation-name")).toMatch(/-scroll$/);
    await expect(card).toHaveCSS("filter", "opacity(0)");
    await card.evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await expect(card).toHaveCSS("filter", "opacity(1)");
    await expect(card).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  }
  // With or without scroll-driven animations, its own opacity holds.
  await expect(card).toHaveCSS("opacity", "0.9");
  // Moving in from the side never widens the page.
  expect(await pageOverflows(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("visitors who reduce motion get the colour change but no moves or scroll effects", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stub(page);
  await page.goto("/states");
  const button = page.getByRole("link", { name: "Try it" });
  await button.focus();
  await expect(button).toHaveCSS("background-color", orange);
  expect(await css(button, "scale")).toBe("none");
  const card = page.locator('[data-block="stack"]').nth(1);
  expect(await css(card, "animation-name")).toBe("none");
  await expect(card).toHaveCSS("opacity", "0.9");
  await expect(card).toHaveCSS("filter", "none");
  await expect(card).toHaveCSS("transform", "none");
  expect(await pageOverflows(page)).toBe(false);
});

test("an admin gives a button a hover fill and a scroll effect, previewed on the canvas", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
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
  // The hero hides its overflow on tablets, which stops scroll effects in it.
  const content = starterPageContent("States");
  const heroStyle = content.hero?.props.style as Styles;
  heroStyle.tablet = { ...heroStyle.tablet, overflow: "hidden" };
  let draft = {
    id: "page_states",
    slug: "states",
    title: "States",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content,
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      draft = { ...draft, ...route.request().postDataJSON() };
    return route.fulfill({ json: draft });
  });
  const saved = () => draft.content.cta?.props.style as Styles | undefined;

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Button/ }).click();
  const button = page.locator('[data-block="button"]').first();
  const rest = await css(button, "background-color");

  // On the canvas a mouse over the button changes nothing.
  await button.hover();
  await page.waitForTimeout(400);
  await expect(button).toHaveCSS("background-color", rest);

  // Hover: the panel shows what it inherits, and the canvas shows the state.
  const state = page.getByRole("radiogroup", { name: "State" });
  await state.getByRole("radio", { name: "Hover" }).click();
  await expect(page.getByText("Editing Hover")).toBeVisible();
  const fill = page.getByLabel("Fill", { exact: true });
  await fill.fill(orange);
  await fill.press("Enter");
  await expect(button).toHaveCSS("background-color", orange);
  await expect(state.getByRole("radio", { name: "Hover (set)" })).toBeVisible();
  await expect.poll(() => saved()?.hover?.background).toBe(orange);
  await page.getByLabel("Duration in seconds").fill("0.5");
  await page.getByLabel("Duration in seconds").press("Enter");
  await expect.poll(() => saved()?.transition?.duration).toBe(0.5);
  const panel = page.getByRole("complementary", { name: "Style" });
  await shot(panel, "states-hover-panel");

  // Back to Default, the canvas shows the button at rest again, without the
  // transition, so edits at rest show at once.
  await state.getByRole("radio", { name: "Default" }).click();
  await expect(button).toHaveCSS("background-color", rest);
  expect(await css(button, "transition-duration")).not.toContain("0.5s");

  // A scroll effect starts as a rise and fade on entering, and plays once.
  await page.getByRole("radio", { name: "Transform" }).click();
  await expect
    .poll(() => css(button, "animation-name"), { timeout: 1500 })
    .toMatch(/-scroll/);
  await expect
    .poll(() => saved()?.scroll)
    .toEqual({
      type: "transform",
      from: { y: 80, opacity: 0 },
      range: "enter",
    });
  // The panel says what stops it, and how to fix that.
  await expect(
    page.getByText(/around this layer, hides or scrolls its overflow/),
  ).toContainText("Set its Overflow to Clip.");
  await page.getByLabel("Opacity at the start").fill("0.4");
  await page.getByLabel("Opacity at the start").press("Enter");
  await expect
    .poll(() => (saved()?.scroll as { from?: object })?.from)
    .toEqual({ y: 80, opacity: 0.4 });
  const scrolling = page.locator('[data-slot="panel-section"]', {
    has: page.getByRole("heading", { name: "While scrolling" }),
  });
  await shot(scrolling, "states-scroll-panel");
  await page.getByRole("radio", { name: "Parallax", exact: true }).click();
  await expect
    .poll(() => saved()?.scroll)
    .toEqual({ type: "parallax", speed: 0.8 });
  await page.getByRole("radio", { name: "Much slower than the page" }).click();
  await expect
    .poll(() => saved()?.scroll)
    .toEqual({ type: "parallax", speed: 0.6 });
  await shot(scrolling, "states-parallax-panel");

  // Pressed starts from Hover: its fill shows Hover's until it has its own.
  await state.getByRole("radio", { name: "Pressed" }).click();
  await expect(page.getByLabel("Fill", { exact: true })).toHaveAttribute(
    "placeholder",
    orange,
  );
  await page.getByLabel("Scale", { exact: true }).fill("0.96");
  await page.getByLabel("Scale", { exact: true }).press("Enter");
  await expect.poll(() => saved()?.pressed).toEqual({ scale: 0.96 });
  await shot(panel, "states-pressed-panel");
  // Its dot takes the value back off.
  await page.getByRole("button", { name: "Reset Scale for Pressed" }).click();
  await expect.poll(() => saved()?.pressed).toBeUndefined();
  expect(errors).toEqual([]);
});
