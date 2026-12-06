import { expect, type Page, test } from "@playwright/test";
import {
  type PageComponentName,
  type PageContent,
  type Styles,
  starterPageContent,
} from "@repo/contracts";

// The Style panel's spacing and size controls and the canvas's measurements
// (PRD 130, part A), what Layers shows of the tree (part B), and the border,
// shadow, type and optional rows (part C). The API is stubbed, so nothing
// leaves the machine.
const now = "2026-12-06T10:00:00.000Z";

function content(): PageContent {
  const page = starterPageContent("Inspector");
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
    "box",
    "Stack",
    {
      style: {
        desktop: { padding: 24, gap: 16, width: 400, background: "#dde" },
      } satisfies Styles,
    },
    "hero",
  );
  add("pic", "Image", { src: "/site/hero.webp", alt: "A hero" }, "hero");
  add("room", "Spacer", { style: { desktop: { height: 24 } } }, "hero");
  add("one", "Text", { text: "First", tag: "p" }, "box");
  add("two", "Text", { text: "Second", tag: "p" }, "box");
  return page;
}

async function open(page: Page) {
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
  const state = {
    draft: {
      id: "page_inspector",
      slug: "inspector",
      title: "Inspector",
      description: "",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null as string | null,
      updatedAt: now,
      updatedBy: "user_e2e",
      content: content(),
    },
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [state.draft] } }),
  );
  await page.route(`**/api/admin/pages/${state.draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      state.draft = { ...state.draft, ...route.request().postDataJSON() };
    return route.fulfill({ json: state.draft });
  });
  await page.goto(`/admin/pages/${state.draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const saved = (id = "box") =>
    (state.draft.content[id]?.props.style ?? {}) as Styles;
  const props = (id: string) => state.draft.content[id]?.props ?? {};
  const inside = (id: string) => state.draft.content[id]?.nodes ?? [];
  return { saved, props, inside };
}

// SHOTS_DIR saves screenshots of the editor with the measurements showing.
async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

const settled = (page: Page) =>
  expect(page.getByRole("status")).toHaveText("Saved");

test.beforeEach(() => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
});

test("padding goes from one value to four sides and back, and undo takes one step", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Stack/ }).click();
  const box = page.locator('[data-block="stack"]').first();

  const padding = page.getByRole("textbox", { name: "Padding", exact: true });
  await expect(padding).toHaveValue("24");
  await page.getByRole("button", { name: "Padding for each side" }).click();
  for (const side of ["top", "right", "bottom", "left"])
    await expect(
      page.getByRole("textbox", { name: `Padding ${side}` }),
    ).toHaveValue("24");
  // One side changes on the canvas at once, and the value is now four.
  const top = page.getByRole("textbox", { name: "Padding top" });
  await top.fill("40");
  await top.press("Enter");
  await expect(box).toHaveCSS("padding-top", "40px");
  await expect(box).toHaveCSS("padding-left", "24px");
  await shot(page, "inspector-sides");
  await settled(page);
  expect(saved().desktop).toMatchObject({
    paddingTop: 40,
    paddingRight: 24,
    paddingBottom: 24,
    paddingLeft: 24,
  });
  expect(saved().desktop?.padding).toBeUndefined();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box).toHaveCSS("padding-top", "24px");
  await top.fill("32");
  await top.press("Enter");
  await expect(box).toHaveCSS("padding-top", "32px");

  // Back to one value: one key again, the sides gone.
  await page
    .getByRole("button", { name: "One padding for every side" })
    .click();
  await expect(padding).toHaveValue("32");
  await expect(box).toHaveCSS("padding-left", "32px");
  await settled(page);
  expect(saved().desktop?.padding).toBe(32);
  for (const key of [
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "paddingInline",
    "paddingBlock",
  ] as const)
    expect(saved().desktop?.[key]).toBeUndefined();
});

test("a section in the site container shows its sides and keeps the container", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();
  // Top and bottom are set, the sides follow the container: four fields.
  await expect(page.getByRole("textbox", { name: "Padding top" })).toHaveValue(
    "132",
  );
  await expect(
    page.getByRole("textbox", { name: "Padding left" }),
  ).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Container" })).toHaveText(
    "Site container",
  );
  const bottom = page.getByRole("textbox", { name: "Padding bottom" });
  await bottom.fill("80");
  await bottom.press("Enter");
  await settled(page);
  expect(saved("hero").desktop).toMatchObject({
    paddingTop: 132,
    paddingBottom: 80,
    paddingInline: "wrap",
  });
});

test("the canvas shades padding and gaps with their pixels, and shows the size", async ({
  page,
}) => {
  await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Stack/ }).click();

  // Whatever the zoom, the badge is in layout pixels.
  const size = page.locator('[data-measure="size"]');
  await expect(size).toHaveText(/^400 × \d+$/);
  await page.keyboard.press("ControlOrMeta+1");
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect(
    page.getByRole("button", { name: /^Zoom/ }),
  ).toHaveAccessibleName("Zoom: 150%");
  await expect(size).toHaveText(/^400 × \d+$/);

  await page.getByRole("textbox", { name: "Padding", exact: true }).hover();
  const bands = page.locator('[data-measure="padding"]');
  await expect(bands).toHaveCount(4);
  for (const band of await bands.all())
    await expect(band).toHaveAttribute("data-size", "24");
  await shot(page, "inspector-padding");

  await page.getByRole("textbox", { name: "Gap", exact: true }).hover();
  const gaps = page.locator('[data-measure="gap"]');
  await expect(gaps).toHaveCount(1);
  await expect(gaps).toHaveAttribute("data-size", "16");
  await shot(page, "inspector-gap");
  await expect(bands).toHaveCount(0);

  // Away from the rows, the shading goes after a moment.
  await page.getByRole("status").hover();
  await expect(gaps).toHaveCount(0);

  // A new selection never starts with the last one's shading.
  await page.getByRole("textbox", { name: "Padding", exact: true }).hover();
  await expect(bands).toHaveCount(4);
  await layers.getByRole("button", { name: /^Button/ }).click();
  await page.waitForTimeout(1000);
  await expect(page.locator("[data-measure][data-side]")).toHaveCount(0);
});

test("gap steps with the keys and follows its slider", async ({ page }) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Stack/ }).click();
  const box = page.locator('[data-block="stack"]').first();
  const gap = page.getByRole("textbox", { name: "Gap", exact: true });
  await gap.focus();
  await gap.press("ArrowUp");
  await expect(gap).toHaveValue("17");
  await gap.press("Shift+ArrowUp");
  await expect(gap).toHaveValue("27");
  await expect(box).toHaveCSS("row-gap", "27px");
  // The slider stops at 200; the field doesn't.
  await gap.fill("240");
  await gap.press("Enter");
  await expect(box).toHaveCSS("row-gap", "240px");
  await page.getByRole("slider", { name: "Gap slider" }).fill("48");
  await expect(gap).toHaveValue("48");
  await settled(page);
  expect(saved().desktop?.gap).toBe(48);
});

test("width shows what the layer measures and takes a sizing mode", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Stack/ }).click();
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  const sizing = page.getByRole("combobox", { name: "Width sizing" });
  await expect(width).toHaveValue("400");
  await expect(sizing).toHaveText("Fixed");
  // Height isn't set: the field shows the measured pixels.
  await expect(
    page.getByRole("textbox", { name: "Height", exact: true }),
  ).toHaveAttribute("placeholder", /^\d+(\.\d)?$/);

  await sizing.click();
  await page.getByRole("option", { name: "Fill" }).click();
  await settled(page);
  expect(saved().desktop?.width).toBe("100%");
  await expect(width).toHaveValue("");
  await expect(width).toHaveAttribute("placeholder", /^\d+(\.\d)?$/);

  await sizing.click();
  await page.getByRole("option", { name: "Fit" }).click();
  await settled(page);
  expect(saved().desktop?.width).toBe("fit-content");

  await sizing.click();
  await page.getByRole("option", { name: "Auto" }).click();
  await settled(page);
  expect(saved().desktop?.width).toBeUndefined();
});

test("a radius takes each corner, and tablet edits override only tablet", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Stack/ }).click();
  const box = page.locator('[data-block="stack"]').first();

  const radius = page.getByRole("textbox", { name: "Radius", exact: true });
  await radius.fill("8");
  await radius.press("Enter");
  await page.getByRole("button", { name: "Radius for each corner" }).click();
  const corner = page.getByRole("textbox", { name: "Radius top left" });
  await expect(corner).toHaveValue("8");
  await corner.fill("20");
  await corner.press("Enter");
  await expect(box).toHaveCSS("border-top-left-radius", "20px");
  await expect(box).toHaveCSS("border-bottom-right-radius", "8px");
  await settled(page);
  expect(saved().desktop?.borderRadius).toBe("20px 8px 8px 8px");

  await page.getByRole("button", { name: "Tablet width" }).click();
  const padding = page.getByRole("textbox", { name: "Padding", exact: true });
  await padding.fill("12");
  await padding.press("Enter");
  await expect(
    page.getByRole("button", {
      name: "Reset Padding to the larger breakpoint",
    }),
  ).toBeVisible();
  await settled(page);
  expect(saved().tablet?.padding).toBe(12);
  expect(saved().desktop?.padding).toBe(24);
});

test("Layers shows how a stack runs and what each layer carries", async ({
  page,
}) => {
  await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  const row = (id: string) => layers.locator(`[data-layer="${id}"]`);
  await row("box").click();
  await expect(row("box").locator("svg.lucide-rows-3")).toBeVisible();
  // The selection's own layers are tinted.
  await expect(row("one")).toHaveAttribute("data-within", "true");
  await expect(row("cta")).not.toHaveAttribute("data-within", "true");

  await page.getByRole("radio", { name: "Horizontal" }).click();
  await expect(row("box").locator("svg.lucide-columns-3")).toBeVisible();
  await page.getByRole("radio", { name: "Wrap", exact: true }).click();
  await expect(row("box").locator("svg.lucide-grid-2x2")).toBeVisible();

  // A link is marked; a breakpoint's own styles only at that breakpoint.
  await expect(
    row("cta").getByRole("img", { name: "Links to /sign-up" }),
  ).toBeVisible();
  const own = row("hero").getByRole("img", {
    name: "Has its own styles on Tablet",
  });
  await expect(own).toHaveCount(0);
  await page.getByRole("button", { name: "Tablet width" }).click();
  await expect(own).toBeVisible();
  await row("box").hover();
  await shot(page, "inspector-layers");
});

test("a row hides and locks its layer, and the search filters the tree", async ({
  page,
}) => {
  await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  const row = (id: string) => layers.locator(`[data-layer="${id}"]`);
  const box = page.locator('[data-block="stack"]').first();
  await expect(box).toBeVisible();

  await row("box").hover();
  await layers.getByRole("button", { name: "Hide layer" }).click();
  await expect(box).toBeHidden();
  await row("hero").hover();
  await expect(row("box").getByRole("img", { name: "Hidden" })).toBeVisible();
  await row("box").hover();
  await layers.getByRole("button", { name: "Show layer" }).click();
  await expect(box).toBeVisible();

  await layers.getByRole("button", { name: "Lock layer" }).click();
  await row("hero").hover();
  await expect(row("box").getByRole("img", { name: "Locked" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row("box").getByRole("img", { name: "Locked" })).toHaveCount(0);

  // Enter presses a row's button (it doesn't select the layer's first child),
  // and the selection stays where it was.
  await row("cta").click();
  await row("box").hover();
  const lock = layers.getByRole("button", { name: "Lock layer" });
  await lock.focus();
  await page.keyboard.press("Enter");
  await expect(row("box").getByRole("img", { name: "Locked" })).toBeVisible();
  await expect(row("cta")).toHaveAttribute("aria-pressed", "true");
  await layers.getByRole("button", { name: "Unlock layer" }).click();

  // A right-click on a row's button is a right-click on that row.
  await row("box").hover();
  await layers
    .getByRole("button", { name: "Hide layer" })
    .click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Layer" })).toBeVisible();
  // The menu hides the page behind it from the tree: look once it's shut.
  await page.keyboard.press("Escape");
  await expect(row("box")).toHaveAttribute("aria-pressed", "true");
  await expect(row("cta")).toHaveAttribute("aria-pressed", "false");

  // A range picked while searching takes only what the search shows.
  const search = page.getByRole("searchbox", { name: "Search layers" });
  await search.fill("text");
  await expect(row("cta")).toHaveCount(0);
  await row("heading").click();
  await row("two").click({ modifiers: ["Shift"] });
  await search.fill("");
  await expect(row("heading")).toHaveAttribute("aria-pressed", "true");
  await expect(row("cta")).toHaveAttribute("aria-pressed", "false");
  await row("hero").click();

  await search.fill("second");
  await expect(row("two")).toBeVisible();
  await expect(row("box")).toBeVisible();
  await expect(row("hero")).toBeVisible();
  await expect(row("one")).toHaveCount(0);
  await expect(row("cta")).toHaveCount(0);
  await search.fill("zzz");
  await expect(page.getByText("No layer is called that")).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(row("one")).toBeVisible();
});

test("a border and a shadow are edited by their parts", async ({ page }) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-layer="box"]').click();
  const box = page.locator('[data-block="stack"]').first();
  const panel = page.getByRole("complementary", { name: "Style" });
  // At 100%, so a border's computed width isn't the zoomed one.
  await page.keyboard.press("ControlOrMeta+1");

  await panel.getByRole("button", { name: "Add a border" }).click();
  const width = panel.getByRole("textbox", { name: "Border width" });
  await expect(width).toHaveValue("1");
  await width.fill("3");
  await width.press("Enter");
  await expect(box).toHaveCSS("border-top-width", "3px");
  await panel.getByRole("combobox", { name: "Border line" }).click();
  await page.getByRole("option", { name: "Dashed" }).click();
  await expect(box).toHaveCSS("border-top-style", "dashed");
  await settled(page);
  expect(saved().desktop?.border).toBe("3px dashed var(--line)");
  // A border on some sides only: one key a side, the shorthand gone.
  await panel.getByRole("button", { name: "Border on the top" }).click();
  await expect(box).toHaveCSS("border-top-width", "0px");
  await expect(box).toHaveCSS("border-bottom-width", "3px");
  await settled(page);
  expect(saved().desktop?.border).toBeUndefined();
  expect(saved().desktop).toMatchObject({
    borderRight: "3px dashed var(--line)",
    borderBottom: "3px dashed var(--line)",
    borderLeft: "3px dashed var(--line)",
  });
  expect(saved().desktop?.borderTop).toBeUndefined();
  // All four back on is the one value again.
  await panel.getByRole("button", { name: "Border on the top" }).click();
  await settled(page);
  expect(saved().desktop?.border).toBe("3px dashed var(--line)");
  expect(saved().desktop?.borderLeft).toBeUndefined();
  await panel.getByRole("button", { name: "Remove the border" }).click();
  await expect(box).toHaveCSS("border-top-width", "0px");
  await settled(page);
  expect(saved().desktop?.border).toBeUndefined();

  const shadow = panel.getByRole("combobox", { name: "Shadow", exact: true });
  await shadow.click();
  await page.getByRole("option", { name: "Medium" }).click();
  await expect(panel.getByRole("textbox", { name: "Shadow blur" })).toHaveValue(
    "24",
  );
  const y = panel.getByRole("textbox", { name: "Shadow y" });
  await y.fill("12");
  await y.press("Enter");
  await expect(shadow).toHaveText("Custom");
  await shot(page, "inspector-fill");
  await settled(page);
  expect(saved().desktop?.boxShadow).toBe("0 12px 24px rgb(0 0 0 / 0.12)");
  // A width typed with its unit is taken; an emptied part goes back.
  await shadow.click();
  await page.getByRole("option", { name: "Small" }).click();
  const blur = panel.getByRole("textbox", { name: "Shadow blur" });
  await blur.fill("10px");
  await blur.press("Enter");
  await expect(blur).toHaveValue("10");
  await blur.fill("");
  await blur.press("Enter");
  await expect(blur).toHaveValue("10");

  // Below desktop, None has to undo desktop's shadow, and says so.
  await page.getByRole("button", { name: "Tablet width" }).click();
  await shadow.click();
  await page.getByRole("option", { name: "None" }).click();
  await expect(shadow).toHaveText("None");
  await expect(box).toHaveCSS("box-shadow", "none");
  await settled(page);
  expect(saved().tablet?.boxShadow).toBe("none");
  expect(saved().desktop?.boxShadow).toBe("0 2px 10px rgb(0 0 0 / 0.08)");
  await panel
    .getByRole("button", { name: "Reset Shadow to the larger breakpoint" })
    .click();
  await settled(page);
  expect(saved().tablet?.boxShadow).toBeUndefined();
});

test("rarely used size rows wait behind the plus, and type has its own controls", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-layer="box"]').click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const max = panel.getByRole("textbox", { name: "Max width" });
  await expect(max).toHaveCount(0);
  await panel
    .getByRole("button", { name: "Add a size or position setting" })
    .click();
  await page.getByRole("menuitem", { name: "Max width" }).click();
  await max.fill("600");
  await max.press("Enter");
  await settled(page);
  expect(saved().desktop?.maxWidth).toBe(600);
  // Cleared, the row stays while the layer is selected; another layer
  // doesn't inherit it.
  await max.fill("");
  await max.press("Enter");
  await expect(max).toBeVisible();
  await layers.locator('[data-layer="hero"]').click();
  await expect(max).toHaveCount(0);

  // A row with a value shows without being added: the intro's max width.
  await layers.locator('[data-layer="intro"]').click();
  await expect(max).toHaveValue("640");
  const intro = page.locator('[data-block="text"]').nth(1);
  await expect(panel.getByText("Font", { exact: true })).toBeVisible();
  await panel.getByRole("combobox", { name: "Weight presets" }).click();
  await page.getByRole("option", { name: "Bold", exact: true }).click();
  await expect(intro).toHaveCSS("font-weight", "700");
  await panel.getByRole("radio", { name: "Underline" }).click();
  await expect(intro).toHaveCSS("text-decoration-line", "underline");
  // A size keeps its number when its unit changes.
  const size = panel.getByRole("textbox", { name: "Size", exact: true });
  await size.fill("2");
  await size.press("Enter");
  await panel.getByRole("combobox", { name: "Size unit" }).click();
  await page.getByRole("option", { name: "rem", exact: true }).click();
  await expect(size).toHaveValue("2");
  await expect(intro).toHaveCSS("font-size", "32px");
  // In rem a size below 1 is a size, not something to round up.
  await size.fill("0.875");
  await size.press("Enter");
  await expect(size).toHaveValue("0.875");
  await expect(intro).toHaveCSS("font-size", "14px");
  await size.fill("2");
  await size.press("Enter");
  const line = panel.getByRole("textbox", { name: "Line height" });
  await line.fill("1.5");
  await line.press("Enter");
  await expect(intro).toHaveCSS("line-height", "48px");
  await settled(page);
  expect(saved("intro").desktop).toMatchObject({
    fontWeight: 700,
    textDecoration: "underline",
    fontSize: "2rem",
    lineHeight: 1.5,
  });
});

test("an image is chosen by looking: its thumbnail opens the template's art and the library", async ({
  page,
}) => {
  await page.route("**/api/admin/media*", (route) =>
    route.fulfill({ json: { assets: [], total: 0, nextCursor: null } }),
  );
  const { props } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-layer="pic"]').click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const field = panel.getByRole("button", {
    name: "Image: hero. Choose another",
  });
  await expect(field.locator("img")).toHaveAttribute("src", "/site/hero.webp");
  await field.click();
  const picker = page.getByRole("dialog", { name: "Choose an image" });
  const art = picker.getByRole("region", { name: "Template art" });
  await art.getByRole("button", { name: /lounge/ }).dblclick();
  await expect(picker).toBeHidden();
  await expect(
    panel.getByRole("button", { name: "Image: lounge. Choose another" }),
  ).toBeVisible();
  await settled(page);
  expect(props("pic").src).toBe("/site/lounge.webp");

  // An address is still there, behind the row's menu.
  await panel.getByRole("button", { name: "More for image" }).click();
  await page.getByRole("menuitem", { name: "Use an address…" }).click();
  const address = panel.getByRole("textbox", { name: "Address" });
  await address.fill("https://example.com/a.png");
  await address.press("Enter");
  // Already an address: the item can't empty what was typed.
  await panel.getByRole("button", { name: "More for image" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Use an address…" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await settled(page);
  expect(props("pic").src).toBe("https://example.com/a.png");
});

test("the layer menu copies a style, selects around, moves and hides", async ({
  page,
}) => {
  const { saved, inside } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  const row = (id: string) => layers.locator(`[data-layer="${id}"]`);
  const menu = page.getByRole("menu", { name: "Layer" });
  const choose = async (id: string, name: string) => {
    await row(id).click({ button: "right" });
    await menu.getByRole("menuitem", { name }).click();
  };

  // Nothing to paste until a style is copied.
  await row("one").click({ button: "right" });
  await expect(
    menu.getByRole("menuitem", { name: "Paste style" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");

  await choose("box", "Copy style");
  // A layer with no look of its own (a Spacer here; a site section or a
  // component likewise) doesn't take a pasted one.
  await row("room").click({ button: "right" });
  await expect(
    menu.getByRole("menuitem", { name: "Paste style" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await row("room").click();
  await page.keyboard.press("ControlOrMeta+Alt+v");
  await expect(
    page.getByText("A section or a component keeps its own style"),
  ).toBeVisible();
  expect(saved("room").desktop).toEqual({ height: 24 });
  await choose("one", "Paste style");
  await settled(page);
  expect(saved("one").desktop).toMatchObject({ padding: 24, gap: 16 });
  // One undo takes the pasted style off again.
  await page.getByRole("button", { name: "Undo" }).click();
  await settled(page);
  expect(saved("one").desktop).toBeUndefined();

  // The keys do the same from Layers.
  await row("box").click();
  await page.keyboard.press("ControlOrMeta+Alt+c");
  await row("two").click();
  await page.keyboard.press("ControlOrMeta+Alt+v");
  await settled(page);
  expect(saved("two").desktop).toMatchObject({ padding: 24 });

  await choose("one", "Select parent");
  await expect(row("box")).toHaveAttribute("aria-pressed", "true");
  await choose("box", "Select first layer inside");
  await expect(row("one")).toHaveAttribute("aria-pressed", "true");

  await choose("one", "Move down");
  await settled(page);
  expect(inside("box")).toEqual(["two", "one"]);
  await row("one").click({ button: "right" });
  await expect(
    menu.getByRole("menuitem", { name: "Move down" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");

  const first = page.locator('[data-block="text"]', { hasText: "First" });
  await choose("one", "Hide");
  await expect(first).toBeHidden();
  await choose("one", "Show");
  await expect(first).toBeVisible();
  await row("one").click();
  await page.keyboard.press("ControlOrMeta+Shift+h");
  await expect(first).toBeHidden();
  await page.keyboard.press("ControlOrMeta+Shift+h");
  await expect(first).toBeVisible();
});

test("a style row's menu resets it and carries a value to another row", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-layer="box"]').click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const menu = page.getByRole("menu", { name: "Style value" });
  const label = (name: string) =>
    panel.locator('[data-slot="property-row"] label', { hasText: name });

  await label("Gap").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Copy value" }).click();
  await label("Radius").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Paste value" }).click();
  await settled(page);
  expect(saved().desktop?.borderRadius).toBe(16);

  await label("Radius").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Reset" }).click();
  await settled(page);
  expect(saved().desktop?.borderRadius).toBeUndefined();
  // Nothing to reset now.
  await label("Radius").click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Reset" })).toBeDisabled();
});

test("Insert has the template's images as tiles to add, and a tile's menu", async ({
  page,
}) => {
  const { props } = await open(page);
  await page.getByRole("tab", { name: "Insert" }).click();
  const tiles = page.locator("[data-image]");
  await expect(tiles).toHaveCount(6);
  await page.getByRole("button", { name: /^Show all \d+$/ }).click();
  expect(await tiles.count()).toBeGreaterThan(6);
  await shot(page, "inspector-insert-images");

  // A click adds an Image layer showing that picture.
  const canvas = page.locator('[data-block="image"]');
  await expect(canvas).toHaveCount(1);
  await page.getByRole("button", { name: "Add lounge as an image" }).click();
  await expect(canvas).toHaveCount(2);
  await expect(
    page.locator('img[src="/site/lounge.webp"]').last(),
  ).toBeVisible();

  // With an Image selected, a tile's menu gives it another picture.
  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("navigation", { name: "Layers" })
    .locator('[data-layer="pic"]')
    .click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page
    .getByRole("button", { name: "Add facade as an image" })
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "Image" })
    .getByRole("menuitem", { name: "Replace the selected image" })
    .click();
  await settled(page);
  expect(props("pic").src).toBe("/site/facade.webp");
  await expect(canvas).toHaveCount(2);
});

test("Insert shows the site's own public images before the template's", async ({
  page,
}) => {
  const image = (id: string, filename: string, visibility: string) => ({
    id,
    kind: "image",
    visibility,
    filename,
    mime: "image/jpeg",
    bytes: 120000,
    width: 1600,
    height: 900,
    alt: "",
    focus: null,
    folder: "",
    renditions: [],
    placeholder: null,
    color: null,
    url: `/media/${id}/original.jpg`,
    src: "/site/desk.webp",
    thumb: "/site/desk.webp",
    revision: "r1",
    uploadedBy: null,
    usedOn: [],
    video: null,
    createdAt: now,
    updatedAt: now,
  });
  const ours = image(
    "0123456789abcdef0123456789abcdef",
    "team-photo.jpg",
    "public",
  );
  const hidden = image(
    "fedcba9876543210fedcba9876543210",
    "member.jpg",
    "private",
  );
  await page.route(
    (url) => url.pathname === "/api/admin/media",
    (route) =>
      route.fulfill({
        json: {
          assets: [hidden, ours],
          total: 2,
          page: 1,
          pageSize: 12,
          folders: [],
          counts: {
            all: 2,
            image: 2,
            video: 0,
            document: 0,
            captions: 0,
            font: 0,
            audio: 0,
            other: 0,
            missingAlt: 2,
          },
          limits: { image: 0, video: 0, document: 0 },
          storage: { ready: true, kind: "disk", problem: null },
        },
      }),
  );
  await open(page);
  await page.getByRole("tab", { name: "Insert" }).click();
  const tiles = page.locator("[data-image]");
  await expect(tiles).toHaveCount(6);
  // Ours first; a private file's address is no use on a page, so it's left out.
  await expect(tiles.first()).toHaveAttribute("data-image", ours.url);
  await expect(
    page.getByRole("button", { name: "Add member as an image" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Add team-photo as an image" })
    .click();
  await expect(page.locator('[data-block="image"]')).toHaveCount(2);
});

test("a border's sides follow the breakpoint they're set on", async ({
  page,
}) => {
  const { saved } = await open(page);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.locator('[data-layer="box"]').click();
  const box = page.locator('[data-block="stack"]').first();
  const panel = page.getByRole("complementary", { name: "Style" });
  await page.keyboard.press("ControlOrMeta+1");
  await panel.getByRole("button", { name: "Add a border" }).click();
  await expect(box).toHaveCSS("border-top-width", "1px");

  // On Tablet, the top goes: Desktop keeps all four.
  await page.getByRole("button", { name: "Tablet width" }).click();
  await page.keyboard.press("ControlOrMeta+1");
  const top = panel.getByRole("button", { name: "Border on the top" });
  await expect(top).toHaveAttribute("aria-pressed", "true");
  await top.click();
  await expect(top).toHaveAttribute("aria-pressed", "false");
  await expect(box).toHaveCSS("border-top-width", "0px");
  await expect(box).toHaveCSS("border-bottom-width", "1px");
  // The control still shows the three sides, not typed rows.
  await expect(
    panel.getByRole("button", { name: "Border on the left" }),
  ).toHaveAttribute("aria-pressed", "true");
  await settled(page);
  expect(saved().desktop?.border).toBe("1px solid var(--line)");
  expect(saved().tablet).toMatchObject({
    border: "none",
    borderRight: "1px solid var(--line)",
    borderBottom: "1px solid var(--line)",
    borderLeft: "1px solid var(--line)",
  });
  // Removing it on Tablet leaves Desktop's.
  await panel.getByRole("button", { name: "Remove the border" }).click();
  await expect(box).toHaveCSS("border-bottom-width", "0px");
  await settled(page);
  expect(saved().tablet?.border).toBe("none");
  expect(saved().tablet?.borderLeft).toBeUndefined();
  expect(saved().desktop?.border).toBe("1px solid var(--line)");
});
