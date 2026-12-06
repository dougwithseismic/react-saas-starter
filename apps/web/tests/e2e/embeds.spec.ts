import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  embedErrors,
  type PageComponentName,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";

// Embeds, tabs, an accordion, a slideshow and a lightbox on a live page
// (PRD 79). The API is stubbed, and so are YouTube's poster and player, so
// nothing here leaves the machine. SHOTS_DIR saves screenshots.
const now = "2026-11-30T10:00:00.000Z";
const video = "dQw4w9WgXcQ";
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function content(): PageContent {
  const page = starterPageContent("Embeds");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: ["Section", "Tabs", "Accordion", "Slideshow", "Item"].includes(
        name,
      ),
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
  const text = (id: string, value: string, parent: string) =>
    add(id, "Text", { text: value, preset: "body", tag: "p" }, parent);
  add(
    "video",
    "VideoEmbed",
    { url: `https://youtu.be/${video}`, title: "Product tour" },
    "hero",
  );
  add("tabs", "Tabs", {}, "hero");
  for (const [at, label] of ["Overview", "Features", "Pricing"].entries()) {
    add(`tab${at}`, "Item", { label }, "tabs");
    text(`tab${at}-text`, `${label} panel`, `tab${at}`);
  }
  add("faq", "Accordion", {}, "hero");
  for (const [at, label] of ["What does it cost?", "Can I cancel?"].entries()) {
    add(`q${at}`, "Item", { label }, "faq");
    text(`q${at}-text`, `Answer ${at + 1}`, `q${at}`);
  }
  add("slides", "Slideshow", { label: "Our office" }, "hero");
  for (const [at, src] of ["desk", "lounge", "facade"].entries()) {
    add(`slide${at}`, "Item", {}, "slides");
    add(
      `slide${at}-image`,
      "Image",
      {
        src: `/site/${src}.webp`,
        style: { desktop: { aspectRatio: "16 / 9" } },
      },
      `slide${at}`,
    );
  }
  for (const [at, [src, alt]] of [
    ["about", "The team at work"],
    ["corridor", "The corridor"],
  ].entries())
    add(
      `photo${at}`,
      "Image",
      { src: `/site/${src}.webp`, alt, lightbox: true },
      "hero",
    );
  return page;
}

/**
 * A map, an HTML embed and a video on the page's light section, and again
 * on a dark one. The HTML grows to its content and can shrink itself.
 */
function consentContent(): PageContent {
  const page = starterPageContent("Embeds");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: name === "Section",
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
    "dark",
    "Section",
    {
      style: {
        desktop: {
          paddingTop: 64,
          paddingBottom: 64,
          paddingInline: "wrap",
          gap: 24,
          background: "#111111",
          color: "#fefefe",
        },
      },
    },
    "ROOT",
  );
  for (const [suffix, parent] of [
    ["", "hero"],
    ["-dark", "dark"],
  ] as const) {
    add(
      `map${suffix}`,
      "MapEmbed",
      { place: "10 Downing Street, London" },
      parent,
    );
    add(
      `html${suffix}`,
      "HtmlEmbed",
      {
        title: "Newsletter sign-up",
        fit: true,
        html: '<div id="box" style="height:600px;background:#eee8e1"></div><button id="shrink" onclick="document.getElementById(\'box\').style.height=\'120px\'">Shrink</button>',
      },
      parent,
    );
    add(
      `video${suffix}`,
      "VideoEmbed",
      { url: `https://youtu.be/${video}`, title: "Product tour" },
      parent,
    );
  }
  return page;
}

type Consent = { mode: string; regional: boolean; required: boolean };

async function stub(
  page: Page,
  {
    consent = { mode: "off", regional: false, required: false },
    build = content,
  }: { consent?: Consent; build?: () => PageContent } = {},
) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 204 })
      : route.fulfill({ json: consent }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "embeds",
            title: "Embeds",
            description: "",
            content: build(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
        },
      }),
  );
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<p>Player</p>",
    }),
  );
  await page.route("https://www.google.com/maps**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Map</p>" }),
  );
}

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  // A smooth scroll or an image still arriving settles first.
  await page.waitForTimeout(800);
  await page.screenshot({
    path: `${dir}/${name}-${test.info().project.name}.png`,
    animations: "disabled",
  });
}

test("embeds, tabs, an accordion, a slideshow and a lightbox work by mouse and keyboard", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const players: string[] = [];
  page.on("request", (request) => {
    if (/youtube/.test(request.url())) players.push(request.url());
  });
  await stub(page);
  await page.goto("/embeds");
  await expect(
    page.getByRole("heading", { level: 1, name: "Embeds" }),
  ).toBeVisible();
  // Nothing on the page is wider than the screen.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await shot(page, "embeds");

  // A video is a poster until it's played; then the privacy host's player.
  const play = page.getByRole("button", { name: "Play video: Product tour" });
  await expect(play).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(players).toEqual([]);
  await play.click();
  const player = page.locator("iframe[title='Product tour']");
  // Its message API on and its own controls off: the site's player draws
  // them and measures the view (PRD 132).
  await expect(player).toHaveAttribute(
    "src",
    new RegExp(
      `^https://www\\.youtube-nocookie\\.com/embed/${video}\\?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=http[^&]+&controls=0&disablekb=1&iv_load_policy=3&fs=0$`,
    ),
  );
  await expect(play).toHaveCount(0);

  // Tabs: arrows move between them and show their panels; Home and End.
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(3);
  await expect(page.getByRole("tabpanel")).toHaveText("Overview panel");
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveText("Features panel");
  await expect(page.getByText("Overview panel")).toBeHidden();
  await page.keyboard.press("End");
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveText("Pricing panel");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tabpanel")).toBeFocused();

  // The accordion: the first answer starts open; one open at a time.
  const cost = page.getByRole("button", { name: "What does it cost?" });
  const cancel = page.getByRole("button", { name: "Can I cancel?" });
  await expect(cost).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Answer 1")).toBeVisible();
  await expect(page.getByText("Answer 2")).toBeHidden();
  await cancel.click();
  await expect(cancel).toHaveAttribute("aria-expanded", "true");
  await expect(cost).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("Answer 2")).toBeVisible();
  await expect(page.getByText("Answer 1")).toBeHidden();
  await cancel.press("Enter");
  await expect(cancel).toHaveAttribute("aria-expanded", "false");

  // The slideshow: arrows and dots move it, and it loops round.
  const slideshow = page.getByRole("region", { name: "Our office" });
  const dot = (n: number) =>
    slideshow.getByRole("button", { name: `Go to slide ${n}` });
  await slideshow.scrollIntoViewIfNeeded();
  await expect(dot(1)).toHaveAttribute("aria-current", "true");
  const next = slideshow.getByRole("button", { name: "Next slide" });
  await next.click();
  await expect(dot(2)).toHaveAttribute("aria-current", "true");
  await next.click();
  await expect(dot(3)).toHaveAttribute("aria-current", "true");
  await next.click();
  await expect(dot(1)).toHaveAttribute("aria-current", "true");
  await slideshow.getByRole("button", { name: "Previous slide" }).click();
  await expect(dot(3)).toHaveAttribute("aria-current", "true");
  await dot(2).click();
  await expect(dot(2)).toHaveAttribute("aria-current", "true");
  await expect(
    slideshow.getByRole("button", { name: "Play slideshow" }),
  ).toHaveCount(0);
  await shot(page, "slideshow");

  // A mouse drags the strip: past half a slide, it snaps to the next one
  // when let go, and is no longer marked as dragging.
  if (!isMobile) {
    const strip = slideshow.locator(".lp-slides-track");
    const area = await strip.boundingBox();
    if (!area) throw new Error("The strip has no box");
    const y = area.y + area.height / 2;
    const x = area.x + area.width * 0.8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1)
      await page.mouse.move(x - (area.width * 0.6 * step) / 12, y);
    await expect(strip).toHaveAttribute("data-dragging", "");
    await page.mouse.up();
    await expect(strip).not.toHaveAttribute("data-dragging");
    await expect(dot(3)).toHaveAttribute("aria-current", "true");
    await expect
      .poll(() =>
        strip.evaluate((element) => {
          const third =
            element.querySelectorAll<HTMLElement>(":scope > .lp-slide")[2];
          return Math.abs(element.scrollLeft - (third?.offsetLeft ?? -999));
        }),
      )
      .toBeLessThan(2);
  }

  // The lightbox: full screen, arrows through the section's images,
  // Escape and the close button, and focus back on the image.
  const first = page.getByRole("button", {
    name: "Open image full screen: The team at work",
  });
  await first.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(dialog.getByRole("img")).toHaveAttribute(
    "alt",
    "The team at work",
  );
  await expect(dialog.getByText("1 / 2")).toBeVisible();
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box?.width).toBe(viewport?.width);
  await shot(page, "lightbox");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("img")).toHaveAttribute("alt", "The corridor");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("img")).toHaveAttribute(
    "alt",
    "The team at work",
  );
  // Focus stays in the dialog.
  for (let press = 0; press < 4; press += 1) await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest("dialog[open]")),
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(first).toBeFocused();
  await first.click();
  await page.getByRole("button", { name: "Next image" }).click();
  await expect(dialog.getByRole("img")).toHaveAttribute("alt", "The corridor");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Open image full screen: The corridor",
    }),
  ).toBeFocused();
  expect(errors).toEqual([]);
});

/** A screenshot of one element and a little of the section around it. */
async function shotOf(locator: Locator, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await locator.scrollIntoViewIfNeeded();
  await locator.page().waitForTimeout(400);
  const box = await locator.boundingBox();
  if (!box) return;
  await locator.page().screenshot({
    path: `${dir}/${name}-${test.info().project.name}.png`,
    animations: "disabled",
    clip: {
      x: Math.max(0, box.x - 16),
      y: Math.max(0, box.y - 16),
      width: box.width + 32,
      height: box.height + 32,
    },
  });
}

test("maps and embeds wait for consent or their own button; a video's poster stays the site's own", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    // Playwright blocks service workers (playwright.config.ts) with a script
    // it runs in every frame; the HTML embed's sandbox, without
    // allow-same-origin, refuses that script's read of
    // navigator.serviceWorker. The error is Playwright's, not the page's.
    if (!error.message.includes("context is sandboxed"))
      errors.push(error.message);
  });
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (/ytimg|youtube|google\.com/.test(request.url()))
      elsewhere.push(request.url());
  });
  await stub(page, {
    consent: { mode: "opt-in", regional: false, required: true },
    build: consentContent,
  });
  await page.goto("/embeds");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner.getByRole("button", { name: "Accept" })).toBeVisible();

  const light = page.locator('[data-block="section"]').first();
  const dark = page.locator('[data-block="section"]').nth(1);
  const map = light.locator(".lp-map");
  const html = light.locator(".lp-html");
  const poster = light.locator(".lp-video");

  // Each says what it is, loads on its own button, and says from where.
  await expect(map.getByText("10 Downing Street, London")).toBeVisible();
  await expect(map.getByRole("button", { name: "Show map" })).toBeVisible();
  await expect(
    map.getByText("Loads from Google Maps, which may set cookies"),
  ).toBeVisible();
  await expect(
    map.getByRole("link", { name: "Open in Google Maps" }),
  ).toHaveAttribute(
    "href",
    "https://www.google.com/maps/search/?api=1&query=10%20Downing%20Street%2C%20London",
  );
  await expect(html.getByText("Newsletter sign-up")).toBeVisible();
  await expect(
    html.getByRole("button", { name: "Load content" }),
  ).toBeVisible();
  await expect(html.getByText("Runs code from other sites")).toBeVisible();
  const play = poster.getByRole("button", { name: "Play video: Product tour" });
  await expect(play).toBeVisible();
  await expect(poster.getByText("Plays from YouTube")).toBeVisible();
  await expect(poster.locator("img")).toHaveCount(0);
  // The placeholders keep the embed's size: the map its shape.
  const mapBox = await map.boundingBox();
  expect(
    Math.abs((mapBox?.width ?? 0) / (mapBox?.height ?? 1) - 16 / 9),
  ).toBeLessThan(0.02);

  // Declining keeps them waiting; nothing has come from another site.
  await banner.getByRole("button", { name: "Decline" }).click();
  await expect(banner).toHaveCount(0);
  expect(elsewhere).toEqual([]);
  for (const [section, tone] of [
    [light, "light"],
    [dark, "dark"],
  ] as const) {
    await shotOf(section.locator(".lp-map"), `consent-map-${tone}`);
    await shotOf(section.locator(".lp-html"), `consent-html-${tone}`);
    await shotOf(section.locator(".lp-video"), `consent-video-${tone}`);
  }

  // Cookie settings opens the banner again.
  await map.getByRole("link", { name: "Cookie settings" }).click();
  await expect(banner.getByRole("button", { name: "Accept" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(banner).toHaveCount(0);

  // "Show map" loads this map only, in its sandbox, and it takes focus.
  await map.getByRole("button", { name: "Show map" }).click();
  const frame = map.locator("iframe");
  await expect(frame).toHaveAttribute(
    "src",
    "https://www.google.com/maps?q=10%20Downing%20Street%2C%20London&z=14&output=embed",
  );
  await expect(frame).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",
  );
  await expect(frame).toHaveAttribute(
    "referrerpolicy",
    "strict-origin-when-cross-origin",
  );
  await expect(frame).toBeFocused();
  await expect(dark.locator(".lp-map iframe")).toHaveCount(0);

  // "Load content" runs the code in its sandbox; fitted, the embed grows
  // to the content and shrinks with it.
  await html.getByRole("button", { name: "Load content" }).click();
  await expect(html.locator("iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-popups",
  );
  await expect
    .poll(async () => (await html.boundingBox())?.height ?? 0)
    .toBeGreaterThan(600);
  await html
    .frameLocator("iframe")
    .getByRole("button", { name: "Shrink" })
    .click();
  await expect
    .poll(async () => (await html.boundingBox())?.height ?? 0)
    .toBeLessThan(200);

  // Accepting loads the rest, and the video's poster becomes YouTube's.
  await page.getByRole("link", { name: "Cookie settings" }).first().click();
  await banner.getByRole("button", { name: "Accept" }).click();
  await expect(dark.locator(".lp-map iframe")).toHaveCount(1);
  await expect(dark.locator(".lp-html iframe")).toHaveCount(1);
  await expect(poster.getByText("Plays from YouTube")).toHaveCount(0);
  await expect(poster.locator("img")).toHaveAttribute(
    "src",
    /^https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//,
  );
  expect(errors).toEqual([]);
});

test("an admin inserts tabs and a video, adds a tab, and hears when a link won't do", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert and Layers panels need a wide screen",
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
  let draft = {
    id: "page_embeds",
    slug: "embeds",
    title: "Embeds",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Embeds"),
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      draft = { ...draft, ...route.request().postDataJSON() };
    return route.fulfill({ json: draft });
  });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/youtube|ytimg|vimeo|loom|google\.com\/maps/.test(request.url()))
      requests.push(request.url());
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();

  // Tabs arrive with three tabs; the panel adds a fourth.
  await page.getByRole("button", { name: /^Tabs/ }).click();
  const tabs = page.locator('[data-block="tabs"]');
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  await page.getByRole("button", { name: "Add a tab" }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(4);
  // A tab on the canvas selects its Item and shows it.
  await tabs.getByRole("tab", { name: "Features" }).click();
  await expect(tabs.getByRole("tab", { name: "Features" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("navigation", { name: "Selected layer's parents" }),
  ).toContainText("Tabs");

  // A video: a link from anywhere else is refused in plain words.
  await page.getByRole("tab", { name: "Layers" }).click();
  await layers.getByRole("button", { name: /^Section/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: /^Video/ }).click();
  const video = page.locator('[data-block="video"]');
  await expect(video).toContainText("Paste a YouTube, Vimeo or Loom link");
  const field = page.getByLabel("Video", { exact: true });
  await field.fill("https://example.com/clip.mp4");
  await field.press("Enter");
  await expect(page.getByText(embedErrors.video)).toBeVisible();
  await field.fill("youtu.be/dQw4w9WgXcQ");
  await field.press("Enter");
  await expect(page.getByText(embedErrors.video)).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const saved = Object.values(draft.content).find(
    (node) => node.type.resolvedName === "VideoEmbed",
  );
  expect(saved?.props.url).toBe("https://youtu.be/dQw4w9WgXcQ");
  // The canvas shows the poster but never loads a player.
  await expect(video.locator("iframe")).toHaveCount(0);
  expect(requests.filter((url) => !url.includes("i.ytimg.com"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("an admin turns a video's stats on, sees this page's views or every page's, and hides them", async ({
  page,
}) => {
  const key = `youtube:${video}`;
  const asked: (string | null)[] = [];
  const stats = (path: string | null) => {
    const views = path ? 30 : 38;
    const flat = new Array(100).fill(0);
    return {
      days: 30,
      path,
      summary: {
        video: key,
        provider: "youtube",
        title: "Product tour",
        path: "/embeds",
        duration: 300,
        views,
        viewers: views,
        averageWatched: 120,
        averageCoverage: 0.4,
        averageDepth: 0.45,
        completion: 0.2,
        skipRate: 0.3,
        lastViewedAt: now,
      },
      retention: flat.map((_, slice) => 1 - slice / 100),
      replays: flat,
      skipped: flat,
      milestones: [25, 50, 75, 90, 95].map((percent) => ({
        percent,
        share: 1 - percent / 100,
      })),
      drops: [],
      peak: null,
      pages: [
        { path: "/embeds", views: 30 },
        { path: "/pricing", views: 8 },
      ],
      markers: [],
    };
  };
  await stub(page);
  await page.route(
    `**/api/videos/${encodeURIComponent(key)}/timeline`,
    (route) => route.fulfill({ json: { markers: [] } }),
  );

  // A visitor has no switch.
  await page.goto("/embeds");
  const box = page.locator(".lp-video").first();
  await expect(box).toBeVisible();
  await expect(box.getByRole("button", { name: "Stats" })).toHaveCount(0);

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
  await page.route(
    `**/api/admin/videos/${encodeURIComponent(key)}?*`,
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      asked.push(path);
      return route.fulfill({ json: stats(path) });
    },
  );
  await page.reload();

  // An admin's stats stay hidden until the switch on the video turns them on.
  const toggle = box.getByRole("button", { name: "Stats" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const panel = page.getByRole("region", { name: "Stats: Product tour" });
  await expect(panel).toHaveCount(0);
  expect(asked).toEqual([]);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(panel).toContainText("30 views");
  await expect(panel).toContainText("on this page");
  // Development's strict mode mounts the panel twice, so count pages, not
  // requests.
  expect(new Set(asked)).toEqual(new Set(["/embeds"]));

  // Every page it plays on.
  const scope = panel.getByRole("group", { name: "Whose views" });
  await expect(
    scope.getByRole("button", { name: "This page" }),
  ).toHaveAttribute("aria-pressed", "true");
  await scope.getByRole("button", { name: "All pages" }).click();
  await expect(panel).toContainText("38 views");
  await expect(panel).toContainText("on every page");
  expect(asked.at(-1)).toBeNull();

  // Hidden again, from the panel, and the focus goes back to the switch.
  await panel.getByRole("button", { name: "Hide video stats" }).click();
  await expect(panel).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toBeFocused();
});
