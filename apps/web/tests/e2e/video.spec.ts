import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type DocPage,
  type MediaManifest,
  type PageComponentName,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";

// Library videos (PRD 89) on a live page and in a doc, from a stubbed API.
// The browser's play() and pause() are recorded instead of run, so the
// test needs no video file: what's checked is when the player loads,
// plays and pauses. SHOTS_DIR saves screenshots.
const now = "2026-11-30T10:00:00.000Z";
const videoId = "a".repeat(32);
const webmId = "b".repeat(32);
const posterId = "c".repeat(32);
const captionsId = "d".repeat(32);
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const media: MediaManifest = {
  [videoId]: {
    width: null,
    height: null,
    alt: "A partner copies their referral link.",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.mp4`,
    srcset: "",
    video: {
      sources: [
        { src: `/media/${webmId}/original.webm`, type: "video/webm" },
        { src: `/media/${videoId}/original.mp4`, type: "video/mp4" },
      ],
      poster: `/media/${posterId}/original.jpg`,
      captions: `/media/${captionsId}/original.vtt`,
      uploadedAt: now,
    },
  },
  [posterId]: {
    width: 1728,
    height: 1080,
    alt: "",
    focus: null,
    placeholder: null,
    color: "#1f2a44",
    src: `/media/${posterId}/1920.webp?v=1`,
    srcset: `/media/${posterId}/960.webp?v=1 960w, /media/${posterId}/1920.webp?v=1 1920w`,
  },
};

/** A tall spacer, a video, another spacer and a clip, so each starts off screen. */
function content(): PageContent {
  const page = starterPageContent("Product tour");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: false,
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "hero",
    };
    page.hero?.nodes.push(id);
  };
  add("gap1", "Spacer", { style: { desktop: { height: 1600 } } });
  add("tour", "VideoEmbed", {
    url: "",
    src: `/media/${videoId}/original.mp4`,
    title: "Refer and earn",
    ratio: "auto",
  });
  add("gap2", "Spacer", { style: { desktop: { height: 1600 } } });
  add("loop", "VideoEmbed", {
    url: "",
    src: `/media/${videoId}/original.mp4`,
    title: "The loop",
    clip: true,
  });
  add("gap3", "Spacer", { style: { desktop: { height: 1600 } } });
  return page;
}

/** play() and pause() as calls on window.__media, each video playing at once. */
const recordPlayback = `(() => {
  window.__media = [];
  const label = (element) => element.getAttribute("aria-label") || "";
  const set = (element, paused) =>
    Object.defineProperty(element, "paused", { configurable: true, get: () => paused });
  HTMLMediaElement.prototype.play = function () {
    window.__media.push({ call: "play", video: label(this), muted: this.muted });
    set(this, false);
    this.dispatchEvent(new Event("play"));
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () {
    window.__media.push({ call: "pause", video: label(this) });
    set(this, true);
    this.dispatchEvent(new Event("pause"));
  };
})();`;

type Call = { call: string; video: string; muted?: boolean };
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __media: Call[] }).__media);
const callsFor = async (page: Page, video: string) =>
  (await calls(page)).filter((each) => each.video === video);

async function stub(page: Page, doc?: DocPage) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const files: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/media/")) files.push(path);
  });
  await page.addInitScript({ content: recordPlayback });
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "product-tour",
            title: "Product tour",
            description: "",
            content: content(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          media,
        },
      }),
  );
  if (doc)
    await page.route(
      (url) => url.pathname.startsWith("/api/docs"),
      (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/api/docs")
          return route.fulfill({ json: { sections: doc.sections } });
        return route.fulfill({ json: doc });
      },
    );
  // A video's public markers (PRD 132).
  await page.route(
    (url) =>
      url.pathname.startsWith("/api/videos/") &&
      url.pathname.endsWith("/timeline"),
    (route) =>
      route.fulfill({
        json: { markers: [{ id: "m1", at: 3, label: "Your link" }] },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/media/"),
    (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith(".vtt"))
        return route.fulfill({
          contentType: "text/vtt",
          body: "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nShare your link\n",
        });
      if (/\.(webp|jpg)$/.test(path))
        return route.fulfill({ contentType: "image/png", body: pixel });
      return route.fulfill({ status: 404 });
    },
  );
  return { errors, files };
}

async function shot(locator: Locator, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await locator.scrollIntoViewIfNeeded();
  await locator.page().waitForTimeout(400);
  await locator.screenshot({
    path: `${dir}/${name}-${test.info().project.name}.png`,
    animations: "disabled",
  });
}

const videoFiles = (files: string[]) =>
  files.filter((path) => /\.(mp4|webm|vtt)$/.test(path));

test("a library video waits on its poster, loads near the screen and plays when pressed", async ({
  page,
}) => {
  const { errors, files } = await stub(page);
  await page.goto("/product-tour");
  const tour = page.locator(".lp-libvideo").first();
  const loop = page.locator(".lp-libvideo").nth(1);
  await expect(page.locator(".lp-libvideo")).toHaveCount(2);

  // Off screen: a <video preload="none"> with nothing in it, and nothing
  // fetched but (at most) posters.
  for (const player of [tour, loop]) {
    const video = player.locator("video");
    await expect(video).toHaveAttribute("preload", "none");
    await expect(video).toHaveAttribute("playsinline", "");
    await expect(video.locator("source")).toHaveCount(0);
    await expect(video.locator("track")).toHaveCount(0);
  }
  expect(videoFiles(files)).toEqual([]);

  // Near the screen, its sources and captions go in, WebM first; the
  // file itself still waits for a press.
  await tour.scrollIntoViewIfNeeded();
  const sources = tour.locator("video source");
  await expect(sources).toHaveCount(2);
  expect(
    await sources.evaluateAll((all) => all.map((s) => s.getAttribute("type"))),
  ).toEqual(["video/webm", "video/mp4"]);
  await expect(tour.locator("track")).toHaveAttribute("kind", "captions");
  await expect(tour.locator("track")).toHaveAttribute("default", "");
  await expect(loop.locator("video source")).toHaveCount(0);
  // Its own shape, from the poster.
  expect(
    await tour.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return Math.round((box.width / box.height) * 100) / 100;
    }),
  ).toBeCloseTo(1.6, 1);
  await expect(tour.locator("img.lp-libvideo-poster")).toBeVisible();
  await shot(tour, "video-poster");

  // Pressed: it plays with the site's own controls (PRD 132), not the
  // browser's, and focus moves to their Pause button.
  const play = tour.getByRole("button", { name: "Play video: Refer and earn" });
  await expect(play).toBeVisible();
  await play.click();
  await expect(play).toHaveCount(0);
  const video = tour.locator("video");
  await expect(video).not.toHaveAttribute("controls", "");
  // The controls sit in the block's box, around the player.
  const block = page.locator(".lp-video", { has: tour });
  const controls = block.getByRole("group", {
    name: "Video controls: Refer and earn",
  });
  await expect(controls.getByRole("button", { name: "Pause" })).toBeFocused();
  expect(await callsFor(page, "Refer and earn")).toContainEqual({
    call: "play",
    video: "Refer and earn",
    muted: false,
  });
  // Its public marker is a tick on the timeline.
  await expect(block.locator(".lp-player-tick")).toHaveCount(1);
  // K pauses it from the keyboard, and the button follows.
  await page.keyboard.press("k");
  await expect(controls.getByRole("button", { name: "Play" })).toBeVisible();
  expect((await callsFor(page, "Refer and earn")).at(-1)).toEqual({
    call: "pause",
    video: "Refer and earn",
  });
  await expect(tour).toHaveAttribute("data-shown", "true");
  expect(errors).toEqual([]);
});

test("a clip plays muted while it's on screen, pauses off it, and stays paused when paused", async ({
  page,
}) => {
  const { errors } = await stub(page);
  await page.goto("/product-tour");
  const loop = page.locator(".lp-libvideo").nth(1);
  await expect(loop).toHaveAttribute("data-clip", "true");
  expect(await callsFor(page, "The loop")).toEqual([]);

  await loop.scrollIntoViewIfNeeded();
  await expect
    .poll(() => callsFor(page, "The loop"))
    .toContainEqual({ call: "play", video: "The loop", muted: true });
  const video = loop.locator("video");
  expect(await video.evaluate((v: HTMLVideoElement) => v.loop && v.muted)).toBe(
    true,
  );
  await expect(video).not.toHaveAttribute("controls", "");
  const toggle = loop.getByRole("button", { name: "Pause video: The loop" });
  await expect(toggle).toBeVisible();
  await shot(loop, "video-clip");

  // Off screen it pauses; back on, it plays again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(async () => (await callsFor(page, "The loop")).at(-1)?.call)
    .toBe("pause");
  await loop.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => (await callsFor(page, "The loop")).at(-1)?.call)
    .toBe("play");

  // Paused by the visitor, it stays paused across a scroll away and back.
  await toggle.click();
  await expect(
    loop.getByRole("button", { name: "Play video: The loop" }).last(),
  ).toBeVisible();
  const paused = (await callsFor(page, "The loop")).length;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await loop.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  expect((await callsFor(page, "The loop")).slice(paused)).toEqual([]);
  expect(errors).toEqual([]);
});

test("with reduced motion a clip waits on its poster and a play button", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { errors } = await stub(page);
  await page.goto("/product-tour");
  const loop = page.locator(".lp-libvideo").nth(1);
  await loop.scrollIntoViewIfNeeded();
  await expect(loop.locator("video source")).toHaveCount(2);
  await page.waitForTimeout(400);
  expect(await callsFor(page, "The loop")).toEqual([]);
  const start = loop.locator(".lp-libvideo-start");
  await expect(start).toBeVisible();
  await expect(start).toHaveAccessibleName("Play video: The loop");
  await expect(loop.locator("img.lp-libvideo-poster")).toBeVisible();
  await shot(loop, "video-reduced-motion");
  await start.click();
  await expect
    .poll(() => callsFor(page, "The loop"))
    .toContainEqual({ call: "play", video: "The loop", muted: true });
  await expect(start).toHaveCount(0);
  expect(errors).toEqual([]);
});

const docPage: DocPage = {
  doc: {
    slug: "the-affiliate-program",
    title: "The affiliate program",
    summary: "Share a link and earn on every sale it brings.",
    section: "Grow",
    order: 30,
    updatedAt: now,
    source: "docs/public/30-the-affiliate-program.md",
    markdown: `Partners share a link and earn on every sale it brings.\n\n::video{src="media:${videoId}" title="A partner's affiliate page" clip}\n\n## Payouts\n\nPaid monthly once the balance passes the threshold.\n\n\`\`\`md\n::video{demo="affiliates"}\n\`\`\``,
    headings: [{ depth: 2, text: "Payouts", id: "payouts" }],
  },
  sections: [
    {
      name: "Grow",
      docs: [
        {
          slug: "the-affiliate-program",
          title: "The affiliate program",
          summary: "Share a link and earn on every sale it brings.",
          section: "Grow",
          order: 30,
          updatedAt: now,
        },
      ],
    },
  ],
  previous: null,
  next: null,
  media,
};

test("a doc's ::video line plays the library video in a captioned figure", async ({
  page,
}) => {
  const { errors } = await stub(page, docPage);
  await page.goto("/docs/the-affiliate-program");
  await expect(
    page.getByRole("heading", { level: 1, name: "The affiliate program" }),
  ).toBeVisible();
  const figure = page.locator("figure.doc-video");
  await expect(figure).toHaveCount(1);
  await expect(figure.locator("figcaption")).toHaveText(
    "A partner's affiliate page",
  );
  await expect(figure.locator("img.lp-libvideo-poster")).toBeVisible();
  // A directive in a code block is shown as written.
  await expect(page.locator("pre code")).toContainText(
    '::video{demo="affiliates"}',
  );
  await figure.scrollIntoViewIfNeeded();
  await expect(figure.locator("video source")).toHaveCount(2);
  await expect
    .poll(() => callsFor(page, "A partner's affiliate page"))
    .toContainEqual({
      call: "play",
      video: "A partner's affiliate page",
      muted: true,
    });
  // Nothing on the page is wider than the screen.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await shot(figure, "video-doc");
  expect(errors).toEqual([]);
});

test("a doc's ::video line plays with the site's controls, and an admin gets its stats", async ({
  page,
}) => {
  const title = "Refer and earn";
  const key = `media:${videoId}`;
  const measured: DocPage = {
    ...docPage,
    doc: {
      ...docPage.doc,
      markdown: `Partners share a link.\n\n::video{src="media:${videoId}" title="${title}"}\n\nThey're paid monthly.`,
      headings: [],
    },
  };
  const { errors } = await stub(page, measured);
  await page.goto("/docs/the-affiliate-program");
  const figure = page.locator("figure.doc-video");
  await figure.scrollIntoViewIfNeeded();

  // Pressed: the site's own controls (PRD 132), as on a site page.
  await figure.getByRole("button", { name: `Play video: ${title}` }).click();
  const controls = figure.getByRole("group", {
    name: `Video controls: ${title}`,
  });
  await expect(controls.getByRole("button", { name: "Pause" })).toBeFocused();
  await expect(figure.locator("video")).not.toHaveAttribute("controls", "");
  await expect(figure.locator(".lp-player-tick")).toHaveCount(1);
  await shot(figure, "video-doc-measured");
  // A visitor has no Stats switch.
  await expect(figure.getByRole("button", { name: "Stats" })).toHaveCount(0);

  // An admin has, and it opens this video's stats under the figure.
  const asked: string[] = [];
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
      asked.push(new URL(route.request().url()).searchParams.get("path") ?? "");
      const flat = new Array<number>(100).fill(0);
      return route.fulfill({
        json: {
          days: 30,
          path: "/docs/the-affiliate-program",
          summary: {
            video: key,
            provider: "media",
            title,
            path: "/docs/the-affiliate-program",
            duration: 60,
            views: 12,
            viewers: 9,
            averageWatched: 30,
            averageCoverage: 0.5,
            averageDepth: 0.55,
            completion: 0.25,
            skipRate: 0.1,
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
          pages: [{ path: "/docs/the-affiliate-program", views: 12 }],
          markers: [],
        },
      });
    },
  );
  await page.reload();
  await figure.scrollIntoViewIfNeeded();
  const toggle = figure.getByRole("button", { name: "Stats" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  const panel = page.getByRole("region", { name: `Stats: ${title}` });
  await expect(panel).toContainText("12 views");
  await shot(page.locator("main"), "video-doc-stats");
  expect(new Set(asked)).toEqual(new Set(["/docs/the-affiliate-program"]));
  expect(errors).toEqual([]);
});
