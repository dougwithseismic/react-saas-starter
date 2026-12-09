import { expect, type Page, test } from "@playwright/test";
import {
  type AdminCourse,
  type AdminCourseList,
  type CourseFunnel,
  type CourseProgress,
  type CourseStudents,
  courseTotals,
  defaultFormSettings,
  type FormDefinition,
  lockedPageNode,
  type OwnCertificate,
  type PageContent,
  type PublicCertificate,
  type PublicCourse,
  type PublicForm,
  type PublicModule,
  type QuizResult,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Courses (PRD 99, part A), against a stubbed API. A visitor on a lesson
// the course doesn't open for them gets the course's offer in its place
// (the server sent none of the lesson), in the player's frame with the
// syllabus; a student gets the lesson, marks it complete and the count
// moves. An admin: the course list, the outline, and an Access save that
// changes the access and nothing else. Part B1: a lesson on a timer says
// when it opens, a quiz lesson completes when its quiz is passed, and the
// Students tab and the outline's timing fit a phone. Part B2: finishing
// earns a certificate, whose page shows what it says (and an unknown link
// says so); the Analytics tab shows the funnel, the lesson most people stop
// at and the revenue, its window in the address. Who passes, what's sealed,
// the enrolment, progress, certificate and funnel rules are tested against
// a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";
// Part B2: a certificate's link, as the server makes them.
const certificateId = "Zk3v9QpLmN2xR7tYb4WcAe";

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
    ],
  },
  {
    id: "mod_2",
    title: "Price it",
    lessons: [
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

/** The lesson as the server sends it: sealed, or the whole of it. */
function lesson(open: boolean): PageContent {
  if (!open)
    return {
      ROOT: node("Page", {}, null, [lockedPageNode], true),
      [lockedPageNode]: node(
        "Locked",
        {
          rule: { signedIn: true },
          paywall: null,
          otherwise: "paywall",
          sealed: true,
          page: true,
          course: course.id,
        },
        "ROOT",
        [],
        true,
      ),
    } as PageContent;
  return {
    ROOT: node("Page", {}, null, ["body"], true),
    body: node("Section", {}, "ROOT", ["body-h"], true),
    "body-h": node(
      "Text",
      { text: "Set the price on value", tag: "h2", preset: "h2" },
      "body",
    ),
  } as PageContent;
}

const progressOf = (
  signedIn: boolean,
  completed: string[],
): CourseProgress => ({
  signedIn,
  state: signedIn ? "open" : "sign-in",
  plans: [],
  enrolled: signedIn,
  enrolledAt: signedIn ? now : null,
  completed,
  positions: {},
  resume: null,
  completedAt: null,
});

const session = (role: "user" | "admin") => ({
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
    role,
    createdAt: now,
    updatedAt: now,
  },
});

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

async function learner(
  page: Page,
  signedIn: boolean,
  {
    // Signed in, on a free-with-email course, with an address that isn't
    // verified: the lesson stays sealed and the offer asks to verify it.
    unverified = false,
    // Part B1: the lesson is on a timer that opens then (sealed till then).
    opensAt = undefined as string | undefined,
    // Part B1: the lesson is completed by passing this quiz.
    quizFormId = undefined as string | undefined,
    // Part B2: the course gives certificates, and these lessons are done.
    certificates = false,
    done = [] as string[],
  } = {},
) {
  const state = {
    completed: [...done],
    // Lessons ever completed: a certificate counts the first time.
    firstDone: new Set(done),
    writes: [] as unknown[],
    certificate: null as OwnCertificate | null,
    issued: [] as unknown[],
  };
  const open = signedIn && !unverified && !opensAt;
  const timed: PublicCourse = {
    ...course,
    ...(certificates ? { certificates: true } : {}),
    modules: course.modules.map((module) => ({
      ...module,
      lessons: module.lessons.map((one) =>
        one.id !== "lesson_2"
          ? one
          : {
              ...one,
              ...(opensAt
                ? { release: { after: "enrolment" as const, days: 3 } }
                : {}),
              // The form is named only in the progress of someone the
              // lesson is open to.
              ...(quizFormId ? { completeWhen: "quiz" as const } : {}),
            },
      ),
    })),
  };
  const shown: PublicCourse = unverified
    ? {
        ...course,
        access: {
          free: false,
          email: true,
          plans: [],
          feature: null,
          level: null,
        },
      }
    : timed;
  const user = session("user");
  const progress = (completed: string[]): CourseProgress =>
    unverified
      ? {
          ...progressOf(true, completed),
          state: "verify",
          enrolled: false,
          enrolledAt: null,
        }
      : {
          ...progressOf(signedIn, completed),
          ...(opensAt ? { opensAt: { lesson_2: opensAt } } : {}),
          ...(quizFormId && open ? { quizzes: { lesson_2: quizFormId } } : {}),
          ...(certificates
            ? {
                completedAt:
                  completed.length === course.totals.lessons ? now : null,
                certificate: state.certificate,
                everyLessonDone: course.modules
                  .flatMap((module) => module.lessons)
                  .every((one) => state.firstDone.has(one.id)),
              }
            : {}),
        };

  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  // Comments (PRD 101, part B) are tested in comments.spec.ts: none here.
  await page.route("**/api/comments/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({
          json: { ...user, user: { ...user.user, emailVerified: !unverified } },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "courses/growth/price",
            title: "Price on value",
            description: "",
            content: lesson(open),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: !open,
          signedIn,
          course: {
            kind: "lesson",
            course: shown,
            lesson: { id: "lesson_2", moduleId: "mod_2" },
          },
        },
      }),
  );
  await page.route("**/api/site/page-access*", (route) =>
    route.fulfill({
      json: { open, signedIn, closed: open ? [] : ["x"] },
    }),
  );
  await page.route("**/api/courses/growth/progress", (route) =>
    route.fulfill({ json: progress(state.completed) }),
  );
  await page.route("**/api/courses/lessons/lesson_2/open", (route) =>
    route.fulfill({ json: progress(state.completed) }),
  );
  await page.route("**/api/courses/lessons/lesson_2/progress", (route) => {
    const body = route.request().postDataJSON() as {
      complete?: boolean;
      seconds?: number;
    };
    state.writes.push(body);
    if (body.complete === true) {
      state.completed = [
        ...state.completed.filter((id) => id !== "lesson_2"),
        "lesson_2",
      ];
      state.firstDone.add("lesson_2");
    }
    if (body.complete === false)
      state.completed = state.completed.filter((id) => id !== "lesson_2");
    return route.fulfill({ json: progress(state.completed) });
  });
  await page.route("**/api/courses/growth/certificate", (route) => {
    const body = route.request().postDataJSON() as { name?: string };
    state.issued.push(body);
    state.certificate = {
      id: certificateId,
      name: body.name ?? "Ada",
      issuedAt: now,
    };
    return route.fulfill({ json: state.certificate });
  });
  return state;
}

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** The lesson this browser kept for the offline page, if any. */
const offlineLesson = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("offline-lesson") ?? "null"),
  );

test("a visitor meets the course's offer in place of a locked lesson", async ({
  page,
}) => {
  await learner(page, false);
  await page.goto("/courses/growth/price");
  await expect(
    page.getByRole("heading", { name: "Price on value", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Part of Growth for challengers")).toBeVisible();
  await expect(page.getByText("Set the price on value")).toHaveCount(0);
  // A lesson they can't read isn't kept for the offline page.
  expect(await offlineLesson(page)).toBeNull();
  // Free with an account: sign up, coming back to this lesson.
  const join = page.getByRole("link", { name: "Enrol free" });
  await expect(join).toBeVisible();
  await expect(join).toHaveAttribute(
    "href",
    /redirect=%2Fcourses%2Fgrowth%2Fprice/,
  );
  await expect(
    page.getByRole("link", { name: /Watch a free lesson: Pick the customer/ }),
  ).toHaveAttribute("href", "/courses/growth/pick");
  // The way back to the course, whatever the width.
  await expect(
    page.getByRole("link", { name: "Growth for challengers" }).first(),
  ).toHaveAttribute("href", "/courses/growth");
  expect(await overflowsSideways(page)).toBe(false);
});

test("an account whose address isn't verified confirms it before joining the list", async ({
  page,
}) => {
  await learner(page, true, { unverified: true });
  const sent: unknown[] = [];
  await page.route("**/api/auth/send-verification-email", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: true } });
  });
  await page.goto("/courses/growth/price");
  await expect(page.getByText("Set the price on value")).toHaveCount(0);
  await expect(
    page.getByText("Confirm your email address (ada@example.com) first", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Join free" })).toHaveCount(0);
  await page.getByRole("button", { name: "Send the confirmation" }).click();
  await expect
    .poll(() => sent)
    .toEqual([
      expect.objectContaining({
        email: "ada@example.com",
        callbackURL: expect.stringContaining("/courses/growth/price"),
      }),
    ]);
  await expect(
    page.getByText("Sent. Open the link", { exact: false }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("a student marks a lesson complete and the course's count moves", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  const state = await learner(page, true);
  await page.goto("/courses/growth/price");
  await expect(page.getByText("Set the price on value")).toBeVisible();
  await expect(page.getByText("Module 2 · Lesson 1").first()).toBeVisible();
  // Kept on this device for the offline page (PRD 102, part D).
  await expect
    .poll(() => offlineLesson(page))
    .toMatchObject({
      title: "Price on value",
      course: course.title,
      path: "/courses/growth/price",
      text: expect.stringContaining("Set the price on value"),
    });
  // The frame's button on a computer, the bar's on a phone.
  await page
    .getByRole("button", { name: "Mark complete" })
    .filter({ visible: true })
    .first()
    .click();
  await expect
    .poll(() => state.writes)
    .toEqual(expect.arrayContaining([{ complete: true }]));
  await expect(
    page.getByRole("button", { name: "Completed" }).filter({ visible: true }),
  ).not.toHaveCount(0);
  if (!phone)
    await expect(
      page.getByRole("complementary").getByText("1 of 2 lessons"),
    ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Admin → Courses ---------------------------------------------------

const adminCourse: AdminCourse = {
  id: course.id,
  slug: course.slug,
  title: course.title,
  summary: course.summary,
  about: "Who it's for.",
  cover: null,
  teachers: [],
  outcomes: ["Price an offer"],
  faq: [],
  followUp: null,
  certificates: false,
  seoTitle: "",
  seoDescription: "",
  status: "published",
  access: {
    free: false,
    email: false,
    plans: ["pro"],
    feature: null,
    level: null,
  },
  modules: modules.map((module) => ({
    id: module.id,
    title: module.title,
    lessons: module.lessons.map((one) => ({
      id: one.id,
      moduleId: module.id,
      pageId: `page_${one.id}`,
      title: one.title,
      name: one.path.split("/").at(-1) ?? "",
      slug: one.path.slice(1),
      preview: one.preview,
      minutes: one.minutes,
      status: "published" as const,
      hasUnpublishedChanges: false,
    })),
  })),
  sample: false,
  enrolments: 3,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};
const list: AdminCourseList = {
  courses: [
    {
      id: course.id,
      slug: course.slug,
      title: course.title,
      status: "published",
      cover: null,
      access: adminCourse.access,
      modules: 2,
      lessons: 2,
      published: 2,
      enrolments: 3,
      completion: 1 / 3,
      sample: false,
      updatedAt: now,
    },
  ],
  pages: { course: true, list: true },
  authors: [],
};

test("an admin finds a course, reads its outline and changes only its access", async ({
  page,
}) => {
  const saves: Record<string, unknown>[] = [];
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/courses", (route) =>
    route.fulfill({ json: list }),
  );
  // The course as the last write left it: each save refetches the course,
  // and a stale copy would undo the move while the next one's menu is open.
  let current: typeof adminCourse = adminCourse;
  await page.route(`**/api/admin/courses/${course.id}`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      saves.push(body);
      current = {
        ...current,
        ...body,
        updatedAt: "2026-12-01T10:05:00.000Z",
      };
      return route.fulfill({ json: current });
    }
    return route.fulfill({ json: current });
  });
  await page.goto("/admin/courses");
  const row = page.getByRole("link", { name: course.title });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/admin/courses/${course.id}$`));
  await expect(
    page.getByRole("textbox", { name: "Lesson 2 title" }),
  ).toHaveValue("Price on value");
  await expect(
    page.getByRole("switch", { name: "Lesson 1 is a free preview" }),
  ).toBeChecked();

  // Two moves in a row, the first still on its way: the second waits and
  // is sent with the copy the first left, not taken for someone's change.
  const outlines: {
    baseUpdatedAt?: string;
    modules: { id?: string; title: string; lessons: string[] }[];
  }[] = [];
  const lessonsById = new Map(
    adminCourse.modules.flatMap((module) =>
      module.lessons.map((lesson) => [lesson.id, lesson] as const),
    ),
  );
  let saved = 0;
  await page.route(
    `**/api/admin/courses/${course.id}/outline`,
    async (route) => {
      const body = route.request().postDataJSON() as (typeof outlines)[number];
      outlines.push(body);
      saved += 1;
      if (saved === 1) await new Promise((done) => setTimeout(done, 400));
      // The outline as sent, as the server answers: an answer with the old
      // order would move the lesson back while the next move's menu is open.
      const moved = body.modules.map((module, index) => {
        const id = module.id ?? `module_${index}`;
        return {
          id,
          title: module.title,
          lessons: module.lessons.flatMap((lessonId) => {
            const lesson = lessonsById.get(lessonId);
            return lesson ? [{ ...lesson, moduleId: id }] : [];
          }),
        };
      });
      current = {
        ...current,
        modules: moved,
        updatedAt: `2026-12-01T10:0${saved}:00.000Z`,
      };
      return route.fulfill({ json: current });
    },
  );
  // Into module 2, then below its lesson: still the first lesson both times.
  for (let twice = 0; twice < 2; twice += 1) {
    await page.getByRole("button", { name: "Lesson 1 actions" }).click();
    await page.getByRole("menuitem", { name: "Move down" }).click();
  }
  await expect.poll(() => outlines.length).toBe(2);
  expect(outlines.map((body) => body.baseUpdatedAt)).toEqual([
    now,
    "2026-12-01T10:01:00.000Z",
  ]);
  await expect(page.getByText("Someone changed this course")).toHaveCount(0);

  await page.getByRole("tab", { name: "Access" }).click();
  await expect(page).toHaveURL(/tab=access/);
  await page.getByRole("checkbox", { name: /Free with an account/ }).check();
  await expect(page.getByText("Free with an account.").first()).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves.length).toBe(1);
  // The access and the copy it was made from, and none of the details.
  expect(Object.keys(saves[0] ?? {}).sort()).toEqual([
    "access",
    "baseUpdatedAt",
  ]);
  expect(saves[0]?.access).toMatchObject({ free: true });
});

// --- Part B1: timers, quizzes and students ---------------------------------

test("a lesson on a timer says when it opens, in its place and the syllabus", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  // Noon UTC: the same day wherever the browser is.
  await learner(page, true, { opensAt: "2026-12-04T12:00:00.000Z" });
  await page.goto("/courses/growth/price");
  await expect(
    page.getByRole("heading", { name: "Price on value", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Set the price on value")).toHaveCount(0);
  await expect(
    page.locator(".co-sealed[data-waiting]").getByText("Opens on 4 Dec 2026"),
  ).toBeVisible();
  // Enrolled already: no offer to enrol, and nothing to tick.
  await expect(page.getByRole("link", { name: "Enrol free" })).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: "Mark complete" })
      .filter({ visible: true }),
  ).toHaveCount(0);
  if (!phone)
    await expect(
      page.getByRole("complementary").getByText("Opens on 4 Dec 2026"),
    ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

const quizDefinition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        {
          id: "q1",
          key: "sum",
          type: "radio",
          label: "What is two plus two?",
          required: true,
          options: [
            { value: "four", label: "Four" },
            { value: "five", label: "Five" },
          ],
        },
      ],
    },
  ],
  settings: defaultFormSettings,
};

/** The server's mark for one try; a fail with tries left keeps the answer. */
const mark = (passed: boolean, attemptsLeft: number): QuizResult => ({
  score: passed ? 100 : 0,
  right: passed ? 1 : 0,
  total: 1,
  passed,
  passMark: 100,
  attemptsLeft,
  questions: [
    {
      fieldId: "q1",
      label: "What is two plus two?",
      correct: passed,
      explanation: "Count them on your fingers.",
      answer: passed ? "Four" : null,
    },
  ],
});

test("a quiz lesson stays open after a fail and completes on a pass", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  const state = await learner(page, true, { quizFormId: "form_quiz" });
  const sent: { answers: Record<string, unknown> }[] = [];
  await page.route("**/api/forms/form_quiz", (route) =>
    route.fulfill({
      json: {
        id: "form_quiz",
        slug: "check",
        status: "live",
        definition: quizDefinition,
        screens: {},
        layout: null,
        full: false,
        turnstileSiteKey: null,
        quiz: { passMark: 100, attempts: 3, questions: 1 },
      } satisfies PublicForm,
    }),
  );
  await page.route("**/api/forms/form_quiz/quiz", (route) =>
    route.fulfill({
      json: {
        signedIn: true,
        attempts: sent.length,
        attemptsLeft: 3 - sent.length,
        passed: state.completed.length > 0,
        best: sent.length ? (state.completed.length ? 100 : 0) : null,
      },
    }),
  );
  let refuseNext = true;
  await page.route("**/api/forms/form_quiz/submissions", (route) => {
    // The first try is refused (too many at once): an error in the quiz,
    // answers kept, never a thank-you.
    if (refuseNext) {
      refuseNext = false;
      return route.fulfill({
        status: 429,
        json: {
          error: {
            message:
              "Too many tries in a row. Wait a few minutes, then try again.",
          },
        },
      });
    }
    const body = route.request().postDataJSON() as {
      answers: Record<string, unknown>;
    };
    sent.push(body);
    const passed = body.answers.sum === "four";
    // The server completes the lesson on a pass.
    if (passed) state.completed = ["lesson_2"];
    return route.fulfill({
      json: {
        ok: true,
        id: `sub_${sent.length}`,
        quiz: mark(passed, 3 - sent.length),
      },
    });
  });
  await page.goto("/courses/growth/price");
  await expect(page.getByText("Set the price on value")).toBeVisible();
  // Done only by its quiz: no Mark complete anywhere.
  await expect(
    page
      .getByRole("button", { name: "Mark complete" })
      .filter({ visible: true }),
  ).toHaveCount(0);
  const quiz = page.getByRole("region", { name: "Quiz" });
  await expect(quiz.getByText("Pass mark 100%")).toBeVisible();
  await quiz.getByRole("radio", { name: "Five" }).check();
  await quiz.getByRole("button", { name: "Send" }).click();
  await expect(quiz.getByText("Too many tries in a row.")).toBeVisible();
  await expect(page.getByText("Thank you")).toHaveCount(0);
  await expect(quiz.getByRole("radio", { name: "Five" })).toBeChecked();
  await quiz.getByRole("button", { name: "Send" }).click();
  await expect(quiz.getByText("Not passed yet: 0%")).toBeVisible();
  await expect(quiz.getByText("Count them on your fingers.")).toBeVisible();
  // The answer isn't shown while they can try again.
  await expect(quiz.getByText("The answer:")).toHaveCount(0);
  expect(state.completed).toEqual([]);
  expect(state.writes).not.toContainEqual({ complete: true });
  expect(await overflowsSideways(page)).toBe(false);

  await quiz.getByRole("button", { name: "Retake the quiz" }).click();
  await quiz.getByRole("radio", { name: "Four" }).check();
  await quiz.getByRole("button", { name: "Send" }).click();
  await expect(quiz.getByText("Passed: 100%")).toBeVisible();
  await expect(page.locator(".co-sr")).toHaveText("Quiz passed. Lesson done.");
  if (!phone)
    await expect(
      page.getByRole("complementary").getByText("1 of 2 lessons"),
    ).toBeVisible();
  expect(sent.map((one) => one.answers.sum)).toEqual(["five", "four"]);
  expect(await overflowsSideways(page)).toBe(false);
});

const spring = {
  id: "cohort_spring",
  name: "Spring",
  startsAt: "2026-11-20T00:00:00.000Z",
  enrolling: true,
  students: 1,
};

/** The Students tab's answer, filtered by cohort as the server does. */
const studentsOf = (cohort: string | null): CourseStudents => {
  const everyone: CourseStudents["students"] = [
    {
      enrolmentId: "enr_1",
      userId: "user_1",
      name: "Ada Lovelace",
      email: "ada.lovelace.with.a.long.address@example.com",
      source: "admin",
      cohortId: spring.id,
      enrolledAt: "2026-11-21T09:00:00.000Z",
      lastActiveAt: "2026-11-30T09:00:00.000Z",
      completedAt: null,
      done: 1,
      quizzes: [{ lessonId: "lesson_2", best: 100, passed: true, attempts: 2 }],
    },
    {
      enrolmentId: "enr_2",
      userId: "user_2",
      name: "",
      email: "grace@example.com",
      source: "free",
      cohortId: null,
      enrolledAt: "2026-11-25T09:00:00.000Z",
      lastActiveAt: "2026-11-25T09:00:00.000Z",
      completedAt: null,
      done: 0,
      quizzes: [],
    },
  ];
  const students = everyone.filter((one) =>
    cohort === null
      ? true
      : cohort === "none"
        ? one.cohortId === null
        : one.cohortId === cohort,
  );
  return {
    students,
    total: students.length,
    lessons: 2,
    cohorts: [spring],
    quizLessons: [{ id: "lesson_2", title: "Price on value" }],
  };
};

test("an admin times a lesson and reads the course's students and cohorts", async ({
  page,
}) => {
  type Lesson = AdminCourse["modules"][number]["lessons"][number];
  const updates: Partial<Lesson>[] = [];
  let shown: AdminCourse = {
    ...adminCourse,
    cohorts: [spring],
    withoutCohort: 2,
  };
  const moves: string[] = [];
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/courses", (route) =>
    route.fulfill({ json: list }),
  );
  await page.route(`**/api/admin/courses/${course.id}`, (route) =>
    route.fulfill({ json: shown }),
  );
  await page.route(
    `**/api/admin/courses/${course.id}/lessons/lesson_2`,
    (route) => {
      const body = route.request().postDataJSON() as Partial<Lesson>;
      updates.push(body);
      shown = {
        ...shown,
        updatedAt: "2026-12-01T10:05:00.000Z",
        modules: shown.modules.map((module) => ({
          ...module,
          lessons: module.lessons.map((one) =>
            one.id === "lesson_2" ? { ...one, ...body } : one,
          ),
        })),
      };
      return route.fulfill({ json: shown });
    },
  );
  await page.route(
    `**/api/admin/courses/${course.id}/cohorts/*/cohortless`,
    (route) => {
      const cohortId = new URL(route.request().url()).pathname.split("/")[6];
      moves.push(cohortId ?? "");
      shown = { ...shown, withoutCohort: 0 };
      return route.fulfill({ json: { moved: 2, cohorts: [spring] } });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/admin/courses/${course.id}/students`,
    (route) =>
      route.fulfill({
        json: studentsOf(
          new URL(route.request().url()).searchParams.get("cohort"),
        ),
      }),
  );
  await page.goto(`/admin/courses/${course.id}`);

  // Lesson 2 opens three days after each person enrols.
  await page.getByRole("button", { name: "Lesson 2 actions" }).click();
  await page.getByRole("menuitem", { name: "When it opens…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /After they enrol/ }).click();
  await dialog.getByLabel("Days after").fill("3");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => updates.length).toBe(1);
  expect(updates[0]).toEqual({ release: { after: "enrolment", days: 3 } });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("3 days after enrolment")).toBeVisible();

  // Timed to the cohort: the two in none are counted, and moved at once.
  await page.getByRole("button", { name: "Lesson 2 actions" }).click();
  await page.getByRole("menuitem", { name: "When it opens…" }).click();
  await dialog
    .getByRole("radio", { name: /After their cohort starts/ })
    .click();
  await expect(
    dialog.getByText(
      "2 students are in no cohort: for them, this counts from when they enrolled.",
    ),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Move them there" }).click();
  await expect(page.getByText("Moved 2 students to Spring")).toBeVisible();
  expect(moves).toEqual([spring.id]);
  await expect(dialog.getByText(/in no cohort/)).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // The Students tab, at its own address.
  await page.getByRole("tab", { name: "Students" }).click();
  await expect(page).toHaveURL(/tab=students/);
  const students = page.getByRole("list", { name: "Students" });
  await expect(students.getByText("Ada Lovelace")).toBeVisible();
  await expect(students.getByText("grace@example.com")).toBeVisible();
  await expect(students.getByText("Price on value: 100% passed")).toBeVisible();
  await expect(page.getByText("Taking new enrolments")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add cohort" })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // Only the people in no cohort: in the address too.
  await page.getByRole("combobox", { name: "Show a cohort" }).click();
  await page.getByRole("option", { name: "In no cohort" }).click();
  await expect(page).toHaveURL(/cohort=none/);
  await expect(students.getByText("Ada Lovelace")).toHaveCount(0);
  await expect(students.getByText("grace@example.com")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Part B2: certificates and the funnel ----------------------------------

const certificate: PublicCertificate = {
  id: certificateId,
  name: "Ada Lovelace",
  course: { title: course.title, path: "/courses/growth" },
  teachers: ["Sam Rivera"],
  lessons: 2,
  minutes: 17,
  completedAt: now,
  issuedAt: now,
  site: { name: "Northwind", url: "https://northwind.example" },
};

/** The site around a certificate's page, signed out. */
async function certificateSite(page: Page, found: boolean) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(`**/api/certificates/*`, (route) =>
    found
      ? route.fulfill({ json: certificate })
      : route.fulfill({
          status: 404,
          json: {
            error: {
              code: "NOT_FOUND",
              message: "There's no certificate at this link",
            },
          },
        }),
  );
}

test("a student who finishes gets a certificate, and its page shows what it says", async ({
  page,
}) => {
  const state = await learner(page, true, {
    certificates: true,
    done: ["lesson_1"],
  });
  await page.goto("/courses/growth/price");
  await expect(page.getByText("Set the price on value")).toBeVisible();
  await page
    .getByRole("button", { name: "Mark complete" })
    .filter({ visible: true })
    .first()
    .click();
  const done = page.getByRole("dialog", {
    name: "You finished Growth for challengers",
  });
  await expect(done).toBeVisible();
  await expect(
    done.getByText("You've earned a certificate of completion"),
  ).toBeVisible();
  // Their account's name to start with; the name they want on it instead.
  const name = done.getByLabel("The name to put on it");
  await expect(name).toHaveValue("Ada");
  await name.fill("Ada Lovelace");
  await done.getByRole("button", { name: "Get your certificate" }).click();
  await expect.poll(() => state.issued).toEqual([{ name: "Ada Lovelace" }]);
  await expect(
    done.getByText(
      "Your certificate of completion, in the name of Ada Lovelace",
    ),
  ).toBeVisible();
  await expect(
    done.getByRole("link", { name: "Download the PDF" }),
  ).toHaveAttribute("href", `/api/certificates/${certificateId}/pdf`);
  expect(await overflowsSideways(page)).toBe(false);

  // Its page: what it says, how to check it, and nothing else about them.
  await page.route(`**/api/certificates/${certificateId}`, (route) =>
    route.fulfill({ json: certificate }),
  );
  await done.getByRole("link", { name: "View your certificate" }).click();
  await expect(page).toHaveURL(`/certificates/${certificateId}`);
  const paper = page.getByRole("article", {
    name: "Certificate of completion",
  });
  await expect(
    paper.getByRole("heading", { name: "Ada Lovelace", level: 1 }),
  ).toBeVisible();
  await expect(paper.getByRole("link", { name: course.title })).toHaveAttribute(
    "href",
    "/courses/growth",
  );
  await expect(paper.getByText("2 lessons · 17 min")).toBeVisible();
  await expect(paper.getByText("Sam Rivera")).toBeVisible();
  await expect(page.getByText("Verified certificate")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How to check it" }),
  ).toBeVisible();
  await expect(page.getByText("ada@example.com")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a certificate's link opens on its own, and an unknown one says so", async ({
  page,
}) => {
  await certificateSite(page, true);
  await page.goto(`/certificates/${certificateId}`);
  await expect(
    page.getByRole("heading", { name: "Ada Lovelace", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Download the PDF" }),
  ).toHaveAttribute("href", `/api/certificates/${certificateId}/pdf`);
  const linkedIn = page.getByRole("link", { name: "Add it to LinkedIn" });
  await expect(linkedIn).toHaveAttribute(
    "href",
    new RegExp(
      `certUrl=${encodeURIComponent(`https://northwind.example/certificates/${certificateId}`)}`,
    ),
  );
  await expect(
    page.getByRole("button", { name: "Copy the link" }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await certificateSite(page, false);
  await page.goto("/certificates/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(
    page.getByRole("heading", { name: "There's no certificate at this link" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Go to the site" }),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

const funnelOf = (days: number | null): CourseFunnel => {
  const recent = days !== null;
  // Then how many stopped at each step, and of them how many left.
  const steps: CourseFunnel["steps"] = [
    ["enrolled", null, "Enrolled", recent ? 30 : 120, 0, recent ? 4 : 20, 0],
    [
      "started",
      null,
      "Started",
      recent ? 26 : 100,
      recent ? 4 : 20,
      recent ? 4 : 16,
      0,
    ],
    [
      "lesson",
      "lesson_1",
      "Pick the customer",
      recent ? 22 : 84,
      recent ? 4 : 16,
      recent ? 13 : 54,
      recent ? 2 : 6,
    ],
    [
      "lesson",
      "lesson_2",
      "Price on value",
      recent ? 9 : 30,
      recent ? 13 : 54,
      0,
      0,
    ],
    ["completed", null, "Completed", recent ? 9 : 30, 0, recent ? 9 : 30, 1],
  ].map(([kind, lessonId, label, people, dropped, stopped, left]) => ({
    kind: kind as CourseFunnel["steps"][number]["kind"],
    lessonId: lessonId as string | null,
    label: label as string,
    people: people as number,
    share: (people as number) / (recent ? 30 : 120),
    dropped: dropped as number,
    stopped: stopped as number,
    left: left as number,
  }));
  return {
    courseId: course.id,
    days,
    since: recent ? "2026-11-02T00:00:00.000Z" : null,
    steps,
    dropOff: {
      lessonId: "lesson_2",
      label: "Price on value",
      dropped: recent ? 13 : 54,
      share: recent ? 13 / 22 : 54 / 84,
    },
    completion: recent ? 9 / 30 : 30 / 120,
    certificates: recent ? 6 : 21,
    revenue: {
      subscriptions: recent ? 5 : 18,
      trials: recent ? 1 : 3,
      mrr: [{ currency: "usd", amount: recent ? 11600 : 43500 }],
      cancelled: recent ? 1 : 4,
      renewed: recent ? 0 : 9,
      unlinked: recent ? 0 : 2,
      store: {
        orders: recent ? 2 : 6,
        refunded: recent ? 0 : 1,
        amounts: [
          {
            currency: "gbp",
            paid: recent ? 9800 : 29400,
            refunded: recent ? 0 : 4900,
            net: recent ? 9800 : 24500,
          },
        ],
      },
      students: {
        plan: recent ? 20 : 90,
        free: 0,
        email: 0,
        admin: recent ? 10 : 30,
        purchase: 0,
      },
    },
  };
};

test("an admin reads a course's funnel, where people stop and what it earned", async ({
  page,
}) => {
  const asked: (string | null)[] = [];
  const saves: Record<string, unknown>[] = [];
  let current: AdminCourse = adminCourse;
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/courses", (route) =>
    route.fulfill({ json: list }),
  );
  await page.route(`**/api/admin/courses/${course.id}`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      saves.push(body);
      current = { ...current, ...body, updatedAt: "2026-12-01T10:05:00.000Z" };
    }
    return route.fulfill({ json: current });
  });
  await page.route(
    (url) => url.pathname === `/api/admin/courses/${course.id}/funnel`,
    (route) => {
      const days = new URL(route.request().url()).searchParams.get("days");
      asked.push(days);
      return route.fulfill({ json: funnelOf(days ? Number(days) : null) });
    },
  );

  // Details: certificates on, saved with the rest.
  await page.goto(`/admin/courses/${course.id}?tab=details`);
  const give = page.getByRole("switch", {
    name: "Give a certificate of completion",
  });
  await expect(give).not.toBeChecked();
  await give.click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ certificates: true });
  await expect(give).toBeChecked();

  // Analytics: all time to start with.
  await page.getByRole("tab", { name: "Analytics" }).click();
  await expect(page).toHaveURL(/tab=analytics/);
  await expect(
    page.getByText("Everyone who has enrolled, and how far they got."),
  ).toBeVisible();
  await expect(
    page.getByText("Most people stop at Price on value"),
  ).toBeVisible();
  await expect(
    page.getByText("54 of the 84 people who reached it didn't complete it.", {
      exact: false,
    }),
  ).toBeVisible();
  const funnel = page.getByRole("list", {
    name: "From enrolling to finishing",
  });
  await expect(funnel.getByRole("listitem")).toHaveCount(5);
  const worst = funnel.locator("[data-worst]");
  await expect(worst).toHaveCount(1);
  await expect(worst).toContainText("Price on value");
  await expect(worst).toContainText("(where most people stop)");
  await expect(worst).toContainText("−54 (64%)");
  await expect(page.getByText("Given to people who finished")).toBeVisible();
  await expect(page.getByText("$435.00")).toBeVisible();
  await expect(page.getByText("15 paid, 3 trials")).toBeVisible();
  await expect(
    page.getByText("90 with a plan · 30 added by you"),
  ).toBeVisible();
  // Where people stopped and left, the store's sales and the CSV.
  await expect(funnel.getByRole("listitem").nth(2)).toContainText(
    "54 stopped here · 6 left (cancelled or refunded)",
  );
  await expect(page.getByText("£245.00")).toBeVisible();
  await expect(
    page.getByText("6 orders for the course on its own"),
  ).toBeVisible();
  const csv = page.getByRole("link", { name: "Download CSV" });
  await expect(csv).toHaveAttribute(
    "href",
    `/api/admin/courses/${course.id}/funnel/export`,
  );
  expect(await overflowsSideways(page)).toBe(false);

  // The last 30 days: in the address, and asked of the server.
  await page.getByRole("radio", { name: "30 days" }).click();
  await expect(page).toHaveURL(/days=30/);
  await expect(page.getByText(/^People who enrolled since /)).toBeVisible();
  await expect(
    page.getByText("13 of the 22 people who reached it didn't complete it.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(csv).toHaveAttribute(
    "href",
    `/api/admin/courses/${course.id}/funnel/export?days=30`,
  );
  // All time first, then 30 days (React's development double mount can
  // ask for all time twice).
  expect(asked[0]).toBeNull();
  expect(asked.at(-1)).toBe("30");
  expect([...new Set(asked)]).toEqual([null, "30"]);
  expect(await overflowsSideways(page)).toBe(false);
});
