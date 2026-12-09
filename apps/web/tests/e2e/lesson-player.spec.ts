import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type CourseProgress,
  courseTotals,
  demoClipId,
  type LessonChapter,
  type MediaManifest,
  type PageContent,
  type PublicCourse,
  type PublicModule,
  sampleCourse,
  sampleLessonClip,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The lesson player on phones (PRD 128), against a stubbed API. A
// student's library video: the speed (kept for the next lesson), skips,
// the chapters (links in the page, current as it plays), J/K/L and < >,
// Listen (its files as audio, from the same second) and the lock screen's
// buttons; leaving the tab and coming back picks up a place saved on
// another device. A visitor's YouTube lesson: a `?t=` link starts it there,
// and the controls drive YouTube's player by message. Both fit a phone.
// Media is faked: play, pause, time and speed on the page's elements, and
// YouTube's player is a page that answers its messages. The sample
// course's free lesson, as the template has it, plays its own clip once
// it's recorded, with the chapters an admin gives it.
const now = "2026-12-01T10:00:00.000Z";
const videoId = "c".repeat(32);
const posterId = "d".repeat(32);
const youtube = "dQw4w9WgXcQ";

const modules: PublicModule[] = [
  {
    id: "mod_1",
    title: "Find the customer",
    lessons: [
      {
        id: "lesson_1",
        title: "Pick the customer",
        path: "/courses/growth/pick",
        minutes: 8,
        preview: true,
      },
      {
        id: "lesson_2",
        title: "Price on value",
        path: "/courses/growth/price",
        minutes: 9,
        preview: false,
      },
    ],
  },
];
const course: PublicCourse = {
  id: "course_growth",
  slug: "growth",
  title: "Growth for challengers",
  summary: "Win the right customer.",
  about: "",
  cover: null,
  teachers: [],
  outcomes: [],
  faq: [],
  followUp: null,
  access: { free: true, email: false, plans: [], feature: null, level: null },
  seoTitle: "",
  seoDescription: "",
  modules,
  totals: courseTotals(modules),
  updatedAt: now,
};
const chapters: LessonChapter[] = [
  { at: 0, title: "Welcome" },
  { at: 135, title: "Pricing on value" },
  { at: 300, title: "Questions" },
];

const media: MediaManifest = {
  [videoId]: {
    width: null,
    height: null,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.webm`,
    srcset: "",
    video: {
      sources: [
        { src: `/media/${videoId}/original.webm`, type: "video/webm" },
        { src: `/media/${videoId}/original.mp4`, type: "video/mp4" },
      ],
      poster: `/media/${posterId}/original.jpg`,
      captions: null,
      uploadedAt: now,
    },
  },
  [posterId]: {
    width: 1600,
    height: 900,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${posterId}/960.webp`,
    srcset: `/media/${posterId}/960.webp 960w`,
  },
};

const node = (
  name: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  isCanvas = false,
) => ({
  type: { resolvedName: name },
  isCanvas,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

function lessonPage(video: Record<string, unknown>): PageContent {
  return {
    ROOT: node("Page", {}, null, ["body"], true),
    body: node("Section", {}, "ROOT", ["body-h", "video", "body-p"], true),
    "body-h": node(
      "Text",
      { text: "Set the price on value", tag: "h2", preset: "h2" },
      "body",
    ),
    video: node("VideoEmbed", { title: "The lesson", ...video }, "body"),
    "body-p": node("Text", { text: "Then write it down." }, "body"),
  } as PageContent;
}

const progressOf = (
  signedIn: boolean,
  positions: Record<string, number>,
): CourseProgress => ({
  signedIn,
  state: signedIn ? "open" : "sign-in",
  plans: [],
  enrolled: signedIn,
  enrolledAt: signedIn ? now : null,
  completed: [],
  positions,
  resume: null,
  completedAt: null,
});

/**
 * Media on the page, faked: play() and pause() take effect at once, time
 * moves only when the test says (window.__advance), and the lock screen's
 * handlers are kept in window.__session to press.
 */
const fakeMedia = `(() => {
  const states = new WeakMap();
  const playing = new Set();
  const of = (element) => {
    let state = states.get(element);
    if (!state) {
      state = { time: 0, paused: true, ready: 0, rate: 1, initial: 1 };
      states.set(element, state);
    }
    return state;
  };
  const fire = (element, type) => element.dispatchEvent(new Event(type));
  const proto = HTMLMediaElement.prototype;
  const define = (name, get, set) =>
    Object.defineProperty(proto, name, { configurable: true, get, set });
  define("currentTime", function () { return of(this).time; }, function (value) {
    const state = of(this);
    state.time = Math.max(0, Math.min(value, 600));
    fire(this, "timeupdate");
    fire(this, "seeked");
  });
  define("duration", function () { return of(this).ready ? 600 : NaN; });
  define("paused", function () { return of(this).paused; });
  define("readyState", function () { return of(this).ready; });
  define("playbackRate", function () { return of(this).rate; }, function (value) {
    const state = of(this);
    if (state.rate === value) return;
    state.rate = value;
    fire(this, "ratechange");
  });
  define("defaultPlaybackRate", function () { return of(this).initial; }, function (value) {
    of(this).initial = value;
  });
  window.__plays = [];
  proto.play = function () {
    const state = of(this);
    window.__plays.push(this.tagName.toLowerCase());
    if (!state.ready) {
      state.ready = 4;
      fire(this, "loadedmetadata");
      fire(this, "durationchange");
    }
    if (state.paused) {
      state.paused = false;
      playing.add(this);
      fire(this, "play");
      fire(this, "playing");
    }
    return Promise.resolve();
  };
  proto.pause = function () {
    const state = of(this);
    if (state.paused) return;
    state.paused = true;
    playing.delete(this);
    fire(this, "pause");
  };
  window.__advance = (seconds) => {
    for (const element of playing) {
      const state = of(element);
      state.time = Math.min(600, state.time + seconds * state.rate);
      fire(element, "timeupdate");
    }
  };
  window.__session = {};
  if (navigator.mediaSession) {
    const session = navigator.mediaSession;
    const real = session.setActionHandler.bind(session);
    session.setActionHandler = (action, handler) => {
      window.__session[action] = handler;
      try { real(action, handler); } catch {}
    };
  }
})();`;

/** YouTube's player: answers "listening" and its commands, keeps them. */
const fakeYouTube = `<!doctype html><html><body><script>
window.__commands = [];
let time = Number(new URLSearchParams(location.search).get("start") || 0);
let state = 1;
let rate = 1;
const send = (message) => parent.postMessage(JSON.stringify(message), "*");
const info = () =>
  send({ event: "infoDelivery", info: { currentTime: time, duration: 600, playerState: state, playbackRate: rate } });
addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.event === "listening") {
    send({ event: "onReady", info: null });
    info();
  } else if (message.event === "command") {
    window.__commands.push([message.func, ...(message.args || [])]);
    if (message.func === "seekTo") time = message.args[0];
    if (message.func === "pauseVideo") state = 2;
    if (message.func === "playVideo") state = 1;
    if (message.func === "setPlaybackRate") rate = message.args[0];
    info();
  }
});
</script></body></html>`;

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function site(
  page: Page,
  {
    signedIn,
    lesson,
    video,
    sample,
  }: {
    signedIn: boolean;
    lesson: "lesson_1" | "lesson_2";
    video?: Record<string, unknown>;
    /** A lesson's own content, chapters and media, in place of the stub's. */
    sample?: {
      content: PageContent;
      chapters: LessonChapter[];
      media: MediaManifest;
    };
  },
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = {
    positions: {} as Record<string, number>,
    writes: [] as { seconds?: number; complete?: boolean }[],
  };
  const found = modules[0]?.lessons.find((one) => one.id === lesson);
  if (!found) throw new Error(`No lesson ${lesson}`);
  await page.addInitScript({ content: fakeMedia });
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/comments/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({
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
              name: "Ada",
              email: "ada@example.com",
              emailVerified: true,
              onboardedAt: "2026-01-01T00:00:00.000Z",
              role: "user",
              createdAt: now,
              updatedAt: now,
            },
          },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: found.path.slice(1),
            title: found.title,
            description: "",
            content: sample?.content ?? lessonPage(video ?? {}),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: false,
          signedIn,
          media: sample?.media ?? media,
          course: {
            kind: "lesson",
            course,
            lesson: {
              id: lesson,
              moduleId: "mod_1",
              chapters: sample?.chapters ?? chapters,
            },
          },
        },
      }),
  );
  await page.route("**/api/site/page-access*", (route) =>
    route.fulfill({ json: { open: true, signedIn, closed: [] } }),
  );
  await page.route("**/api/courses/growth/progress", (route) =>
    route.fulfill({ json: progressOf(signedIn, state.positions) }),
  );
  await page.route(`**/api/courses/lessons/${lesson}/open`, (route) =>
    route.fulfill({ json: progressOf(signedIn, state.positions) }),
  );
  await page.route(`**/api/courses/lessons/${lesson}/progress`, (route) => {
    state.writes.push(route.request().postDataJSON());
    return route.fulfill({ json: progressOf(signedIn, state.positions) });
  });
  await page.route(
    (url) => url.pathname.startsWith("/media/"),
    (route) =>
      /\.(webp|jpg)$/.test(new URL(route.request().url()).pathname)
        ? route.fulfill({ contentType: "image/png", body: pixel })
        : route.fulfill({ status: 404 }),
  );
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  await page.route("https://www.youtube-nocookie.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: fakeYouTube }),
  );
  return { errors, state };
}

type Fake = {
  __plays: string[];
  __advance: (seconds: number) => void;
  __session: Record<string, ((details: object) => void) | null>;
};
const advance = (page: Page, seconds: number) =>
  page.evaluate((by) => (window as unknown as Fake).__advance(by), seconds);
const element = (page: Page, tag: "video" | "audio") =>
  page.evaluate((name) => {
    const found = document.querySelector<HTMLMediaElement>(
      `.co-lesson ${name}`,
    );
    return found
      ? {
          time: found.currentTime,
          paused: found.paused,
          rate: found.playbackRate,
        }
      : null;
  }, tag);
const press = (page: Page, action: string, details: object = {}) =>
  page.evaluate(
    ([name, more]) =>
      (window as unknown as Fake).__session[name as string]?.({
        action: name,
        ...(more as object),
      }),
    [action, details] as const,
  );

/** A key pressed on the page, with nothing focused. */
async function key(page: Page, name: string) {
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press(name);
}

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** Every control in the deck is at least 44px square to a thumb. */
async function targets(deck: Locator) {
  const sizes = await deck.locator("button, select, a").evaluateAll((all) =>
    all.map((one) => {
      const box = one.getBoundingClientRect();
      return Math.min(box.width, box.height);
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(44);
}

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.locator(".co-deck").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({
    path: `${dir}/${name}-${test.info().project.name}.png`,
    animations: "disabled",
  });
}

test("a student's lesson plays at their speed, skips, jumps to a chapter and keeps going as audio", async ({
  page,
}) => {
  const { errors, state } = await site(page, {
    signedIn: true,
    lesson: "lesson_2",
    video: { url: "", src: `/media/${videoId}/original.webm` },
  });
  await page.goto("/courses/growth/price");
  const deck = page.locator(".co-deck");
  const controls = deck.getByRole("group", { name: "Lesson controls" });
  await expect(controls).toBeVisible();

  // The chapters are links in the page, the first current before it plays.
  const list = deck.getByRole("navigation", { name: "Chapters" });
  await expect(list.getByRole("link")).toHaveText([
    "0:00 Welcome",
    "2:15 Pricing on value",
    "5:00 Questions",
  ]);
  await expect(
    list.getByRole("link", { name: /Pricing on value/ }),
  ).toHaveAttribute("href", "?t=135");
  await expect(list.getByRole("link", { name: /Welcome/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(await overflowsSideways(page)).toBe(false);
  await targets(deck);
  await shot(page, "lesson-deck");

  // Play from the controls: the video starts, with the lesson on the lock
  // screen.
  await controls.getByRole("button", { name: "Play" }).click();
  await expect(controls.getByRole("button", { name: "Pause" })).toBeVisible();
  expect((await element(page, "video"))?.paused).toBe(false);
  const metadata = await page.evaluate(() =>
    navigator.mediaSession?.metadata
      ? {
          title: navigator.mediaSession.metadata.title,
          artist: navigator.mediaSession.metadata.artist,
        }
      : null,
  );
  if (metadata)
    expect(metadata).toEqual({
      title: "Price on value",
      artist: "Growth for challengers",
    });

  // Skips, a chapter, the keys.
  await controls.getByRole("button", { name: "Forward 15 seconds" }).click();
  expect((await element(page, "video"))?.time).toBe(15);
  await list.getByRole("link", { name: /Pricing on value/ }).click();
  expect((await element(page, "video"))?.time).toBe(135);
  await expect(
    list.getByRole("link", { name: /Pricing on value/ }),
  ).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/\/courses\/growth\/price$/);
  await key(page, "j");
  expect((await element(page, "video"))?.time).toBe(120);
  await key(page, "l");
  await key(page, "l");
  expect((await element(page, "video"))?.time).toBe(150);

  // The speed: picked, then a step up with ">", kept for the next lesson.
  await controls.getByLabel("Speed").selectOption("1.5");
  expect((await element(page, "video"))?.rate).toBe(1.5);
  await key(page, ">");
  expect((await element(page, "video"))?.rate).toBe(1.75);
  await expect(controls.getByLabel("Speed")).toHaveValue("1.75");
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("ui-preferences") ?? "{}").state
          ?.lessonSpeed,
    ),
  ).toBe(1.75);

  // Listen: the audio carries on from the same second, at the same speed,
  // and the video stops.
  await advance(page, 10);
  const listen = controls.getByRole("button", { name: "Listen" });
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "true");
  await expect(deck.getByRole("status")).toContainText("screen off");
  const sound = await element(page, "audio");
  expect(sound?.paused).toBe(false);
  expect(sound?.time).toBeCloseTo(167.5, 1);
  expect(sound?.rate).toBe(1.75);
  expect((await element(page, "video"))?.paused).toBe(true);

  // The lock screen's buttons: the next chapter, back 15, pause.
  const session = await page.evaluate(() =>
    Object.keys((window as unknown as Fake).__session),
  );
  if (session.length) {
    await press(page, "nexttrack");
    expect((await element(page, "audio"))?.time).toBe(300);
    await press(page, "seekbackward", { seekOffset: 15 });
    expect((await element(page, "audio"))?.time).toBe(285);
    await press(page, "pause");
    expect((await element(page, "audio"))?.paused).toBe(true);
    await expect(controls.getByRole("button", { name: "Play" })).toBeVisible();
    // Pausing keeps the place.
    await expect
      .poll(() => state.writes.map((write) => write.seconds))
      .toContain(285);
  }

  // Back to the video, at the audio's second.
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "false");
  const back = await element(page, "video");
  expect(back?.time).toBe((await element(page, "audio"))?.time);
  expect(errors).toEqual([]);
});

test("coming back to the tab picks up the place saved on another device", async ({
  page,
}) => {
  const { errors, state } = await site(page, {
    signedIn: true,
    lesson: "lesson_2",
    video: { url: "", src: `/media/${videoId}/original.webm` },
  });
  await page.goto("/courses/growth/price");
  const controls = page.getByRole("group", { name: "Lesson controls" });
  await controls.getByRole("button", { name: "Play" }).click();
  await advance(page, 30);
  await controls.getByRole("button", { name: "Pause" }).click();
  await expect
    .poll(() => state.writes.map((write) => write.seconds))
    .toContain(30);

  // Meanwhile a phone listened on to 6:40.
  state.positions = { lesson_2: 400 };
  await page.evaluate(() => {
    const flip = (value: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => value,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    flip("hidden");
    flip("visible");
  });
  await expect(
    page.getByRole("status").filter({ hasText: "6:40" }),
  ).toBeVisible();
  expect((await element(page, "video"))?.time).toBe(400);
  expect(errors).toEqual([]);
});

test("a visitor's YouTube lesson starts at a ?t= link and its controls drive YouTube's player", async ({
  page,
}) => {
  const { errors } = await site(page, {
    signedIn: false,
    lesson: "lesson_1",
    video: { url: `https://www.youtube.com/watch?v=${youtube}` },
  });
  await page.goto("/courses/growth/pick?t=2m15s");
  const deck = page.locator(".co-deck");
  const controls = deck.getByRole("group", { name: "Lesson controls" });
  await expect(controls).toBeVisible();
  // YouTube's video doesn't play as audio: no Listen.
  await expect(controls.getByRole("button", { name: "Listen" })).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  await targets(deck);

  await controls.getByRole("button", { name: "Play" }).click();
  const frame = page.locator("iframe.lp-embed-frame");
  await expect(frame).toHaveAttribute("src", /[?&]start=135(&|$)/);
  await expect(frame).toHaveAttribute("src", /enablejsapi=1&origin=http/);
  // Its player says where it is: the controls follow.
  await expect(controls.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(
    deck.getByRole("link", { name: /Pricing on value/ }),
  ).toHaveAttribute("aria-current", "true");
  await expect(deck.locator(".co-deck-time")).toHaveText("2:15 / 10:00");

  await controls.getByRole("button", { name: "Forward 15 seconds" }).click();
  await controls.getByLabel("Speed").selectOption("1.25");
  await deck.getByRole("link", { name: /Questions/ }).click();
  await controls.getByRole("button", { name: "Pause" }).click();
  const player = page.frame({ url: /youtube-nocookie\.com\/embed/ });
  if (!player) throw new Error("No YouTube player");
  await expect
    .poll(() =>
      player.evaluate(
        () => (window as unknown as { __commands: unknown[] }).__commands,
      ),
    )
    .toEqual([
      ["seekTo", 150, true],
      ["setPlaybackRate", 1.25],
      ["seekTo", 300, true],
      ["pauseVideo"],
    ]);
  await expect(controls.getByRole("button", { name: "Play" })).toBeVisible();
  await expect(deck.locator(".co-deck-time")).toHaveText("5:00 / 10:00");
  await shot(page, "lesson-deck-youtube");
  expect(errors).toEqual([]);
});

test("the sample course's free lesson plays its own clip once it's recorded, with the chapters an admin gives it", async ({
  page,
}) => {
  const sample = sampleCourse.modules[0]?.lessons[0];
  if (!sample) throw new Error("No sample lesson");
  // The template gives it none: there's no clip to put them on yet.
  expect(sample.chapters).toEqual([]);
  const sampleChapters: LessonChapter[] = [
    { at: 0, title: "Why narrow wins" },
    { at: 4, title: "Score the segments you could serve" },
    { at: 8, title: "Two worked examples" },
    { at: 13, title: "Check it against the customers you have" },
  ];
  const key = sampleLessonClip(sample.name);
  const clip = demoClipId(key);
  const clipPoster = demoClipId(key, "poster");
  const clipMedia: MediaManifest = {
    [clip]: {
      width: null,
      height: null,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${clip}/original.mp4`,
      srcset: "",
      video: {
        sources: [{ src: `/media/${clip}/original.mp4`, type: "video/mp4" }],
        poster: `/media/${clipPoster}/original.jpg`,
        captions: null,
        uploadedAt: now,
      },
    },
    [clipPoster]: {
      width: 1280,
      height: 720,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${clipPoster}/960.webp`,
      srcset: `/media/${clipPoster}/960.webp 960w`,
    },
  };
  const { errors } = await site(page, {
    signedIn: false,
    lesson: "lesson_1",
    sample: {
      content: sample.content,
      chapters: sampleChapters,
      media: clipMedia,
    },
  });
  await page.goto("/courses/growth/pick");
  await expect(
    page.getByRole("heading", { level: 1, name: sample.title }),
  ).toBeVisible();
  // Its exercise worked through: the oat milk brand's scores, in a table
  // and in a spreadsheet.
  await expect(
    page.getByRole("heading", { level: 2, name: "Two worked examples" }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Independent coffee shops" }),
  ).toBeVisible();
  await expect(
    page.locator('.co-lesson img[src="/site/course-scoring-sheet.webp"]'),
  ).toHaveAttribute("alt", /=SUM\(B3:F3\)/);
  // The clip's own poster, not the lesson's picture that stood in for it.
  const video = page.locator(".co-lesson .lp-video");
  await expect(video.locator(`img[src*="${clipPoster}"]`)).toBeVisible();
  const deck = page.locator(".co-deck");
  const controls = deck.getByRole("group", { name: "Lesson controls" });
  await expect(controls).toBeVisible();
  await expect(controls.getByRole("button", { name: "Listen" })).toBeVisible();
  // Each chapter, a link to its second.
  const links = deck.getByRole("link");
  await expect(links).toHaveText(
    sampleChapters.map((chapter) => new RegExp(chapter.title)),
  );
  for (const [index, chapter] of sampleChapters.entries())
    await expect(links.nth(index)).toHaveAttribute(
      "href",
      new RegExp(`[?&]t=${chapter.at}$`),
    );
  expect(await overflowsSideways(page)).toBe(false);
  // The page's sides are the site's at this width: 24px on a phone, not
  // the desktop's 80px.
  const inset = await page
    .locator(".co-player-grid")
    .evaluate((grid) => getComputedStyle(grid).paddingLeft);
  const width = page.viewportSize()?.width ?? 0;
  expect(inset).toBe(width <= 700 ? "24px" : width <= 1120 ? "40px" : "80px");
  if (process.env.LS_SHOTS) {
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${process.env.LS_SHOTS}/lesson-player-${width <= 700 ? "390" : "desktop"}.png`,
    });
  }
  await targets(deck);
  // A chapter plays the clip from there.
  await deck.getByRole("link", { name: /Two worked examples/ }).click();
  await expect.poll(async () => (await element(page, "video"))?.time).toBe(8);
  await expect(controls.getByRole("button", { name: "Pause" })).toBeVisible();
  await shot(page, "lesson-deck-sample");
  expect(errors).toEqual([]);
});
