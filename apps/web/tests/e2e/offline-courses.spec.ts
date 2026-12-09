import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type BrowserContext,
  expect,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import {
  type CourseProgress,
  courseTotals,
  type MediaManifest,
  type OfflinePlan,
  type PageContent,
  type PublicCourse,
  type PublicModule,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Saving a course for offline (PRD 137), against a stubbed API with the
// site's service worker on. A member saves the course from the player's
// syllabus (its size first, videos opted in), the network goes, and a
// saved lesson opens in the same player, marked Saved; they finish it, and
// the tick waits. Back online it's sent once and the syllabus shows it.
// What's saved is listed on /account/offline, where it's removed. The
// worker answers a saved video's byte range offline. Chromium only:
// Playwright drives service workers' network there alone.
const now = "2026-12-01T10:00:00.000Z";
const opens = "2026-12-20T09:00:00.000Z";
const imageId = "a".repeat(32);
const videoId = "b".repeat(32);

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
        preview: false,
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
  {
    id: "mod_2",
    title: "Grow",
    lessons: [
      {
        id: "lesson_3",
        title: "Ask for referrals",
        path: "/courses/growth/refer",
        minutes: 6,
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
  access: {
    free: false,
    email: false,
    plans: ["pro"],
    feature: null,
    level: null,
  },
  seoTitle: "",
  seoDescription: "",
  modules,
  totals: courseTotals(modules),
  updatedAt: now,
};

const media: MediaManifest = {
  [imageId]: {
    width: 1600,
    height: 900,
    alt: "A price tag",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${imageId}/960.webp`,
    srcset: `/media/${imageId}/480.webp 480w, /media/${imageId}/960.webp 960w`,
  },
  [videoId]: {
    width: null,
    height: null,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.mp4`,
    srcset: "",
    video: {
      sources: [
        { src: `/media/${videoId}/original.webm`, type: "video/webm" },
        { src: `/media/${videoId}/original.mp4`, type: "video/mp4" },
      ],
      poster: `/media/${imageId}/960.webp`,
      captions: null,
      uploadedAt: now,
    },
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

function lessonContent(heading: string): PageContent {
  return {
    ROOT: node("Page", {}, null, ["body"], true),
    body: node("Section", {}, "ROOT", ["h", "image", "video", "p"], true),
    h: node("Text", { text: heading, tag: "h2", preset: "h2" }, "body"),
    image: node(
      "Image",
      { src: `/media/${imageId}/original.webp`, alt: "A price tag" },
      "body",
    ),
    video: node(
      "VideoEmbed",
      { title: "The lesson", src: `/media/${videoId}/original.mp4` },
      "body",
    ),
    p: node("Text", { text: "Then write it down." }, "body"),
  } as PageContent;
}

const lessons = modules.flatMap((one) =>
  one.lessons.map((lesson) => ({ ...lesson, moduleId: one.id })),
);

function pageFor(path: string) {
  const lesson = lessons.find((one) => one.path === path);
  return {
    page: {
      slug: path.slice(1),
      title: lesson?.title ?? course.title,
      description: "",
      content: lessonContent(
        lesson ? `${lesson.title}: the lesson` : course.title,
      ),
      publishedAt: now,
    },
    header: null,
    footer: null,
    experiments: [],
    personalised: false,
    paywalled: false,
    signedIn: true,
    media,
    course: lesson
      ? {
          kind: "lesson",
          course,
          lesson: { id: lesson.id, moduleId: lesson.moduleId, chapters: [] },
        }
      : { kind: "course", course },
  };
}

const plan: OfflinePlan = {
  course: {
    id: course.id,
    slug: course.slug,
    title: course.title,
    path: "/courses/growth",
  },
  module: null,
  outline: "outline-1",
  lessons: lessons
    .filter((one) => one.id !== "lesson_3")
    .map((one) => ({
      id: one.id,
      moduleId: one.moduleId,
      title: one.title,
      path: one.path,
      version: now,
      quiz: null,
    })),
  timed: [{ id: "lesson_3", title: "Ask for referrals", opensAt: opens }],
};

const session = {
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
};

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const clip = Buffer.alloc(1000, 7);

/**
 * The API, stubbed on the context so the service worker's requests are
 * answered too. `offline` makes every stub fail as the network would.
 */
async function site(page: Page, context: BrowserContext) {
  const state = {
    offline: false,
    completed: new Set<string>(),
    writes: [] as { lesson: string; body: { complete?: boolean } }[],
  };
  const progress = (): CourseProgress => ({
    signedIn: true,
    state: "open",
    plans: ["pro"],
    enrolled: true,
    enrolledAt: now,
    completed: [...state.completed],
    positions: {},
    resume: null,
    completedAt: null,
    opensAt: { lesson_3: opens },
    quizzes: {},
  });
  const on = (
    match: string | ((url: URL) => boolean),
    handle: (route: Route) => Promise<void>,
  ) =>
    context.route(match, (route) =>
      state.offline ? route.abort("internetdisconnected") : handle(route),
    );
  await stubShell(page);
  await on("**/api/events", (route) => route.fulfill({ status: 204 }));
  await on("**/api/comments/**", (route) =>
    route.fulfill({ json: { comments: [], total: 0, next: null } }),
  );
  await on("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await on("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session }),
  );
  await on(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: pageFor(
          new URL(route.request().url()).searchParams.get("path") ?? "/",
        ),
      }),
  );
  await on("**/api/site/page-access*", (route) =>
    route.fulfill({ json: { open: true, signedIn: true, closed: [] } }),
  );
  await on("**/api/courses/growth/offline*", (route) =>
    route.fulfill({
      json: plan,
      headers: { "Cache-Control": "private, no-store" },
    }),
  );
  await on("**/api/courses/growth/progress", (route) =>
    route.fulfill({ json: progress() }),
  );
  await on("**/api/courses/lessons/*/open", (route) =>
    route.fulfill({ json: progress() }),
  );
  await on("**/api/courses/lessons/*/progress", (route) => {
    const lesson =
      new URL(route.request().url()).pathname.split("/")[4] ?? "lesson";
    const body = route.request().postDataJSON() as { complete?: boolean };
    state.writes.push({ lesson, body });
    if (body.complete === true) state.completed.add(lesson);
    if (body.complete === false) state.completed.delete(lesson);
    return route.fulfill({ json: progress() });
  });
  await on(
    (url) => url.pathname.startsWith("/media/"),
    (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith(".mp4"))
        return route.fulfill({
          contentType: "video/mp4",
          body: clip,
          headers: { "Content-Length": String(clip.length) },
        });
      if (/\.(webp|jpg)$/.test(path))
        return route.fulfill({ contentType: "image/png", body: pixel });
      return route.fulfill({ status: 404 });
    },
  );
  return state;
}

/**
 * The syllabus: the rail on a wide screen; on a phone its sheet, opened
 * from the bar first when it's shut.
 */
async function syllabus(page: Page) {
  if ((page.viewportSize()?.width ?? 1440) >= 992)
    return page.getByRole("complementary", { name: "Syllabus" });
  const sheet = page.getByRole("dialog", { name: /: syllabus$/ });
  if (!(await sheet.isVisible()))
    await page.getByRole("button", { name: "Syllabus", exact: true }).click();
  await expect(sheet).toBeVisible();
  return sheet;
}

/** With SHOTS_DIR set (a UX pass): the page as it is, named by its width. */
async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(300);
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: join(dir, `${name}-${width}.png`) });
}

// On a wide screen, and at a phone's width (where the syllabus is a sheet).
for (const width of [1440, 390]) {
  test.describe(`offline courses at ${width}`, () => {
    test.use({
      serviceWorkers: "allow",
      viewport: { width, height: width < 992 ? 844 : 900 },
    });

    test("a saved lesson opens offline, and its tick is sent once back online", async ({
      page,
      context,
    }) => {
      test.skip(test.info().project.name !== "desktop", "Chromium only");
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const state = await site(page, context);

      await page.goto("/courses/growth/pick");
      await page.evaluate(() => navigator.serviceWorker.ready);
      // The worker answers this page's next requests.
      await page.reload();
      await expect
        .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
        .toBe(true);
      await expect(
        page.getByRole("heading", { name: "Pick the customer: the lesson" }),
      ).toBeVisible();

      // The size first: what's saved, what's left out and why.
      await (await syllabus(page))
        .getByRole("button", { name: "Save for offline" })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Save “Growth for challengers” for offline",
      });
      await expect(sheet).toContainText("2 lessons", { timeout: 30_000 });
      await expect(sheet).toContainText("about");
      await expect(sheet).toContainText("1 lesson opens later");
      await expect(sheet).toContainText("free on this phone");
      await sheet.getByRole("checkbox", { name: /Include videos/ }).check();
      await shot(page, "save-sheet");
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expect(sheet.getByRole("status")).toContainText(
        "Saved: 2 lessons",
        {
          timeout: 120_000,
        },
      );
      await shot(page, "saved");
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(sheet).toHaveCount(0);
      // On a phone, the syllabus sheet it opened from stays open.
      if (width < 992)
        await expect(
          page.getByRole("dialog", { name: /: syllabus$/ }),
        ).toBeVisible();
      await expect(
        (await syllabus(page)).getByRole("button", {
          name: "Saved on this phone",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator(".co-frame-lesson")).toContainText("Saved");

      // The signal goes mid-lesson: the app hears `offline`, every request
      // fails, and the next saved lesson still opens from the save.
      state.offline = true;
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await (await syllabus(page))
        .getByRole("link", { name: /Price on value/ })
        .click();
      await expect(
        page.getByRole("heading", { name: "Price on value: the lesson" }),
      ).toBeVisible({ timeout: 30_000 });

      // Offline: leave the app first (the dev server's client reloads the
      // page it's on when its socket drops; a blank page has nothing).
      await page.goto("about:blank");
      state.offline = true;
      await context.setOffline(true);
      await page.goto("/courses/growth/price");
      await expect(
        page.getByRole("heading", { name: "Price on value: the lesson" }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Then write it down.")).toBeVisible();
      await expect(page.locator(".co-frame-lesson")).toContainText("Saved");
      const note = page.locator(".ol-note");
      await expect(note).toContainText(
        "You're offline. This lesson is saved on this phone",
      );
      // A saved video's bytes, a range at a time, from the worker.
      const range = await page.evaluate(async (id) => {
        const response = await fetch(`/media/${id}/original.mp4`, {
          headers: { Range: "bytes=10-19" },
        });
        return {
          status: response.status,
          range: response.headers.get("Content-Range"),
          bytes: (await response.arrayBuffer()).byteLength,
        };
      }, videoId);
      expect(range).toEqual({
        status: 206,
        range: "bytes 10-19/1000",
        bytes: 10,
      });

      // Finished offline: the tick stays, and waits. (The lesson's header
      // has the button on a wide screen; on a phone, the lesson itself.)
      await page.getByRole("button", { name: "Mark complete" }).first().click();
      await expect(
        page.getByRole("button", { name: "Completed" }).first(),
      ).toBeVisible();
      await expect(note).toContainText("1 change waiting to send");
      await expect(page.locator(".co-problem")).toHaveCount(0);
      await note.scrollIntoViewIfNeeded();
      await shot(page, "offline-lesson");
      expect(state.writes).toEqual([]);

      // Back online: sent once, and the syllabus has it.
      state.offline = false;
      await context.setOffline(false);
      await expect
        .poll(() => state.writes.length, { timeout: 30_000 })
        .toBeGreaterThan(0);
      await expect(note).toHaveCount(0, { timeout: 30_000 });
      await expect(
        (await syllabus(page)).getByRole("link", { name: /Price on value/ }),
      ).toHaveAttribute("data-done", "true");
      expect(
        state.writes.filter(
          (write) =>
            write.lesson === "lesson_2" && write.body.complete === true,
        ),
      ).toHaveLength(1);

      // Everything saved, on its own page: removed there.
      await page.goto("/account/offline");
      const item = page.getByRole("listitem").filter({
        hasText: "Growth for challengers",
      });
      await expect(item).toContainText("2 lessons");
      await expect(item).toContainText("with videos");
      await shot(page, "saved-list");
      await item.getByRole("button", { name: "Remove" }).click();
      await expect(page.getByText("Nothing saved yet.")).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}
