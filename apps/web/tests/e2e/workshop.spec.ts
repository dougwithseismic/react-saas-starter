import { expect, type Page, test } from "@playwright/test";
import {
  type DesignManifest,
  type DesignRecord,
  defaultSiteStyles,
  type SiteStylesState,
} from "@repo/contracts";

// The workshop (PRD 108, part A): a component alone in Admin → Design, at
// three widths, in all its states, in iframes on the app's own origin. The
// API is stubbed like design.spec.ts; which states each component has is
// tested in tests/workshop.test.tsx.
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

const record = (id: string, file: string, group = "Kit"): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group,
    file,
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
  };
};
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [
    record("route:/admin", "apps/web/src/features/admin/shell.tsx"),
    record(
      "block:PageHero",
      "apps/web/src/features/site/blocks/pages/hero.tsx",
    ),
    // One group, the Button first: on screen at the start, on a phone too.
    ...["Button", "Badge", "Alert", "Switch", "Checkbox", "Avatar"].map(
      (name) => record(`ui:${name}`, `packages/ui/src/components/${name}.tsx`),
    ),
  ],
};

async function signedIn(page: Page, role = "admin") {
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
          role,
          createdAt: now,
          updatedAt: now,
        },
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
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  // A site block's frame draws with the template's styles when the site
  // has none saved.
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Each state's button in a frame: its background and shadow as drawn. */
const buttonLook = (page: Page, title: string) =>
  page
    .frameLocator(`iframe[title="${title}"]`)
    .locator("main")
    .evaluate((main) => {
      const look = (state: string) => {
        const button = main.querySelector(
          `[data-workshop-state="${state}"] button`,
        );
        if (!button) return null;
        const style = getComputedStyle(button);
        return { background: style.backgroundColor, ring: style.boxShadow };
      };
      return {
        default: look("default"),
        hover: look("hover"),
        focus: look("focus"),
      };
    });

test("the Button at three widths in every state, hover and focus forced, all of it in the URL", async ({
  page,
}) => {
  // The app boots in a frame three times over: the three widths (together,
  // three of the four loading turns), the one frame a state opens, and that
  // frame again after the reload. Under load each boot on the dev server can
  // take most of the twenty seconds a frame gets, more than 30 s in all.
  test.setTimeout(90_000);
  await signedIn(page);
  await page.goto("/admin/design/c/ui:Button");
  await expect(page.getByRole("heading", { name: "Button" })).toBeVisible();
  // Where it's declared, from the design manifest (wide screens show it).
  await expect(
    page.getByText("packages/ui/src/components/Button.tsx:1"),
  ).toHaveCount(1);
  for (const width of [390, 768, 1280])
    await expect(
      page.locator(`iframe[title="Button at ${width} px"][data-ready]`),
    ).toBeVisible({ timeout: 30_000 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Hover and focus show forced, on a phone too.
  const frame = page.frameLocator('iframe[title="Button at 390 px"]');
  for (const state of ["default", "hover", "focus", "disabled", "loading"])
    await expect(frame.getByRole("region", { name: state })).toBeVisible();
  await expect
    .poll(async () => {
      const look = await buttonLook(page, "Button at 390 px");
      return (
        look.hover?.background !== look.default?.background &&
        look.focus?.ring !== look.default?.ring
      );
    })
    .toBe(true);

  // A click on a state's name focuses it; one width; dark.
  await frame.getByRole("button", { name: "hover", exact: true }).click();
  await expect(page).toHaveURL(/state=hover/);
  await page.getByRole("radio", { name: "768" }).click();
  await expect(page).toHaveURL(/width=768/);
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page).toHaveURL(/theme=dark/);
  await expect(page.locator("iframe")).toHaveCount(1);
  const single = page.frameLocator('iframe[title="Button, hover at 768 px"]');
  // A new frame: it hears the theme once it has booted.
  await expect(single.locator("html")).toHaveAttribute("data-theme", "dark", {
    timeout: 30_000,
  });
  await expect(single.getByRole("region", { name: "hover" })).toBeVisible();
  await expect(single.getByRole("region", { name: "default" })).toHaveCount(0);

  // A reload keeps the state, the width and the theme.
  await page.reload();
  await expect(page.getByRole("combobox", { name: "State" })).toHaveText(
    "hover",
  );
  await expect(page.getByRole("radio", { name: "768" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(single.locator("html")).toHaveAttribute("data-theme", "dark", {
    timeout: 30_000,
  });
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(single.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // The handle beside one width sets any other, from the keyboard too.
  const handle = page.getByRole("separator", { name: "Frame width" });
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/width=778/);
  await expect(page.getByLabel("Custom width in pixels")).toHaveValue("778");
  await page.getByLabel("Custom width in pixels").fill("500");
  await page.getByLabel("Custom width in pixels").press("Enter");
  await expect(page).toHaveURL(/width=500/);
  await expect(
    page.locator('iframe[title="Button, hover at 500 px"]'),
  ).toBeVisible();
});

test("a component drawn outside the flow opens at one width, and its frames per state load near the screen", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/admin/design/c/ui:SelectTrigger");
  await expect(page.getByRole("radio", { name: "390" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const frame = (state: string) =>
    page.locator(`iframe[title="SelectTrigger, ${state} at 390 px"]`);
  await expect(frame("default")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  // The last state is far below: its frame waits until it's near, and the
  // first lets go once it's far above.
  await expect(frame("disabled")).toHaveCount(0);
  await page
    .getByRole("region", { name: "disabled", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(frame("disabled")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  await expect(frame("default")).toHaveCount(0);

  // All three widths, asked for.
  await page.getByRole("radio", { name: "All" }).click();
  await expect(page).toHaveURL(/width=all/);
  const widths = page
    .getByRole("region", { name: "disabled", exact: true })
    .locator("figure");
  await expect(widths).toHaveCount(3);
  await widths.last().scrollIntoViewIfNeeded();
  await expect(
    page.locator('iframe[title="SelectTrigger, disabled at 1280 px"]'),
  ).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  expect(await page.locator("iframe").count()).toBeLessThanOrEqual(12);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a site block draws from the block catalogue's example on the page background picked", async ({
  page,
}, testInfo) => {
  await signedIn(page);
  await page.goto("/admin/design/c/block:PageHero?state=example&width=1280");
  await expect(page.getByRole("heading", { name: "PageHero" })).toBeVisible();
  const frame = page.frameLocator(
    'iframe[title="PageHero, example at 1280 px"]',
  );
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible({ timeout: 30_000 });

  const background = page.getByRole("textbox", {
    name: "Page background",
    exact: true,
  });
  await background.fill("#101820");
  await background.press("Enter");
  await expect(page).toHaveURL(/bg=%23101820/);
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Every state: the Insert tab's default, the example and the schema's empty.
  await page.getByRole("combobox", { name: "State" }).click();
  await page.getByRole("option", { name: "All states · 3" }).click();
  await expect(page).not.toHaveURL(/state=/);
  const all = page.frameLocator('iframe[title="PageHero at 1280 px"]');
  for (const state of ["default", "example", "empty"])
    await expect(all.getByRole("region", { name: state })).toBeAttached({
      timeout: 30_000,
    });
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("workshop-hero.png") });
  // The template's styles have no dark mode, so there's no theme to pick.
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveCount(0);
});

test("a site block shows the site's dark mode where it has one", async ({
  page,
}) => {
  await signedIn(page);
  const draft = {
    ...defaultSiteStyles,
    dark: true,
    colors: defaultSiteStyles.colors.map((color) =>
      color.id === "page" ? { ...color, dark: "#0b0b0b" } : color,
    ),
  };
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({
      json: {
        draft,
        published: draft,
        changed: false,
        publishedAt: null,
        updatedAt: null,
      } satisfies SiteStylesState,
    }),
  );
  await page.goto("/admin/design/c/block:PageHero?state=example&width=1280");
  const frame = page.frameLocator(
    'iframe[title="PageHero, example at 1280 px"]',
  );
  const pageColor = () =>
    frame
      .locator(".site")
      .first()
      .evaluate((site) => getComputedStyle(site).getPropertyValue("--page"));
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect.poll(pageColor).toBe("#ffffff");

  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page).toHaveURL(/theme=dark/);
  await expect.poll(pageColor).toBe("#0b0b0b");
});

test("Components cards draw once zoomed in, from a snapshot of the live state, and open the component's view", async ({
  page,
}, testInfo) => {
  await signedIn(page);
  // One kind fits the canvas at 100%, past the zoom cards draw live at.
  await page.goto("/admin/design?kind=ui");
  const button = page.locator('[data-record="ui:Button"]');
  // The workshop's default state, drawn by the snapshot renderer's frame.
  const snapshot = button.locator(
    'img[alt="Button, live"][data-snapshot-ready]',
  );
  await expect(snapshot).toBeVisible({ timeout: 30_000 });
  expect(
    await snapshot.evaluate((image: HTMLImageElement) => image.naturalWidth),
  ).toBeGreaterThan(100);
  await expect(button.locator("iframe")).toHaveCount(0);
  // Nothing in a thumbnail takes focus or a click.
  await expect(button.locator("[data-live-render]")).toHaveAttribute(
    "inert",
    "",
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Zoomed out, they stop.
  for (let step = 0; step < 3; step++)
    await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(
    page.locator("[data-live-render] img, [data-live-render] iframe"),
  ).toHaveCount(0);

  const open = button.getByRole("link", { name: "Open Button" });
  if (testInfo.project.name === "desktop") {
    // A pan with the middle button ends without a click, and doesn't take
    // the next one: Enter on a card opens it.
    const canvas = await page
      .getByRole("region", { name: "Components", exact: true })
      .boundingBox();
    if (!canvas) throw new Error("The canvas isn't on screen");
    const from = { x: canvas.x + canvas.width - 40, y: canvas.y + 40 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(from.x - 60, from.y + 40, { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await open.focus();
    await page.keyboard.press("Enter");
  } else await open.click();
  await expect(page).toHaveURL(/\/admin\/design\/c\/ui:Button$/);
  await expect(page.getByRole("heading", { name: "Button" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Design" }).click();
  await expect(page).toHaveURL(/\/admin\/design$/);
});

test("a site block that reveals as it scrolls into view is pictured with all of it shown", async ({
  page,
}) => {
  await signedIn(page);
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({
      json: {
        ...manifest,
        records: [
          record(
            "block:ServicesGrid",
            "apps/web/src/features/site/blocks/home/services.tsx",
          ),
        ],
      },
    }),
  );
  await page.goto("/admin/design?kind=block");
  const snapshot = page.locator(
    '[data-record="block:ServicesGrid"] img[data-snapshot-ready]',
  );
  await expect(snapshot).toBeVisible({ timeout: 30_000 });
  // The renderer's frame is never on screen, so nothing in it scrolls into
  // view: the picture would be the block's background alone.
  const drawn = await snapshot.evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return 0;
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const channel = (at: number) => data[at] ?? 0;
    let differ = 0;
    let all = 0;
    for (let at = 0; at < data.length; at += 16) {
      all += 1;
      const off =
        Math.abs(channel(at) - channel(0)) +
        Math.abs(channel(at + 1) - channel(1)) +
        Math.abs(channel(at + 2) - channel(2));
      if (off > 30) differ += 1;
    }
    return differ / all;
  });
  expect(drawn).toBeGreaterThan(0.05);
});

test("a record with no workshop says where to look instead; a route opens its screen", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/admin/design/c/ui:Nope");
  await expect(
    page.getByText("There's no component called “ui:Nope” in the workshop."),
  ).toBeVisible();
  // A route with a parameter has no one address to draw.
  await page.goto(
    `/admin/design/c/${encodeURIComponent("route:/admin/users/$userId")}`,
  );
  await expect(
    page.getByRole("link", { name: "Open it in Pages" }),
  ).toBeVisible();
  // One at a fixed address opens its screen (PRD 111, part B), its map a
  // click away.
  await page.goto("/admin/design/c/route:%2Fadmin");
  await page.getByRole("link", { name: "Its map" }).click();
  await expect(page).toHaveURL(/view=pages/);
  // Its map (PRD 107, part B).
  await expect(
    page.getByRole("region", { name: "Map of /admin" }),
  ).toBeVisible();
});

test("the view doesn't wait for the design manifest", async ({ page }) => {
  await signedIn(page);
  // Until a build writes it, the server has no manifest to give.
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ status: 503, json: { error: "No design manifest" } }),
  );
  await page.goto("/admin/design/c/ui:Badge");
  await expect(
    page.locator('iframe[title="Badge at 390 px"][data-ready]'),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("packages/ui/src/components/")).toHaveCount(0);
});

test("a member gets no frame, by address either", async ({ page }) => {
  await signedIn(page, "user");
  await page.goto("/admin/design/frame?id=ui%3AButton");
  await expect(
    page.getByRole("heading", { name: "Admins only" }),
  ).toBeVisible();
  await expect(page.locator("[data-workshop-frame]")).toHaveCount(0);
});

test("the component view fits a phone's width", async ({ page }, testInfo) => {
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await page.goto("/admin/design/c/ui:Button?state=focus");
  await expect(
    page.locator('iframe[title="Button, focus at 390 px"][data-ready]'),
  ).toBeVisible({ timeout: 30_000 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const control of [
    page.getByRole("combobox", { name: "State" }),
    page.getByRole("radio", { name: "All" }),
    page.getByLabel("Custom width in pixels"),
    page.getByRole("radio", { name: "Dark" }),
  ]) {
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("workshop-phone.png") });
});
