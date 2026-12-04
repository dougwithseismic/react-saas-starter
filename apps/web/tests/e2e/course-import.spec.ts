import { expect, type Page, test } from "@playwright/test";
import {
  type AdminCourse,
  type AdminCourseList,
  type CourseImport,
  type CourseImportCheck,
  type CourseProgress,
  type CourseTranslation,
  courseTotals,
  emptyImportCounts,
  type PageContent,
  type PublicCourse,
  type PublicModule,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Course import and translations (PRD 99, part C2), against a stubbed API:
// an admin dry-runs a Kajabi course file, imports it and reads the report;
// a student file's Invite box stays off, and says why when emails aren't
// set up; a course's translation is edited and published from its
// Translations tab; and a lesson in French shows the player in French.
// Parsing, idempotence, accounts, emails and who may call what are tested
// against a database in apps/server.
const now = "2026-12-02T10:00:00.000Z";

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

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

async function asAdmin(page: Page) {
  await stubShell(page);
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
}

const courseFile = [
  "Product,Category,Post Title,Post Body,Video URL",
  "Launch Week,Getting started,Welcome,<p>Hello</p>,https://vimeo.com/76979871",
  "Launch Week,Getting started,Your first page,<p>Write it</p>,https://fast.wistia.net/medias/abc123",
  "Launch Week,Getting started,,<p>No title</p>,",
].join("\n");

const check: CourseImportCheck = {
  platform: "kajabi",
  kind: "course",
  rows: 3,
  counts: {
    ...emptyImportCounts(),
    courses: 1,
    modules: 1,
    lessons: 2,
    skipped: 1,
  },
  queued: false,
  courses: [{ title: "Launch Week", courseId: null, modules: 1, lessons: 2 }],
  courseNames: [],
  sample: [
    {
      line: 2,
      label: "Welcome",
      action: "create",
      detail: "Getting started · video",
    },
    {
      line: 3,
      label: "Your first page",
      action: "create",
      detail:
        "Getting started. Only YouTube, Vimeo and Loom videos play in a lesson; this one is kept as a link in the lesson's text.",
    },
  ],
  problems: [
    {
      line: 4,
      message: "No lesson title, so this row was skipped.",
      skipped: true,
    },
  ],
  moreProblems: 0,
  invitesReady: false,
};
const done: CourseImport = {
  id: "import_1",
  platform: "kajabi",
  kind: "course",
  status: "done",
  courseId: "course_launch",
  courseTitle: "Launch Week",
  total: 3,
  done: 3,
  counts: check.counts,
  invite: false,
  createdAt: now,
  finishedAt: now,
  problems: [
    {
      line: 4,
      label: "Line 4",
      action: "skip",
      detail: "No lesson title, so this row was skipped.",
    },
  ],
  moreProblems: 0,
};

const courseList: AdminCourseList = {
  courses: [
    {
      id: "course_launch",
      slug: "launch-week",
      title: "Launch Week",
      status: "published",
      cover: null,
      access: {
        free: true,
        email: false,
        plans: [],
        feature: null,
        level: null,
      },
      modules: 1,
      lessons: 2,
      published: 2,
      enrolments: 0,
      completion: 0,
      sample: false,
      updatedAt: now,
    },
  ],
  pages: { course: true, list: true },
  authors: [],
};

async function importPage(page: Page) {
  await asAdmin(page);
  const sent = { checks: [] as unknown[], applies: [] as unknown[] };
  let imports: CourseImport[] = [];
  await page.route("**/api/admin/course-imports/check", (route) => {
    sent.checks.push(route.request().postDataJSON());
    const body = route.request().postDataJSON() as { kind: string };
    return route.fulfill({
      json:
        body.kind === "students"
          ? {
              ...check,
              kind: "students",
              counts: {
                ...emptyImportCounts(),
                accounts: 2,
                enrolments: 2,
                progress: 3,
              },
              courses: [
                {
                  title: "Launch Week",
                  courseId: "course_launch",
                  modules: 0,
                  lessons: 2,
                },
              ],
              sample: [],
              problems: [],
            }
          : check,
    });
  });
  await page.route(
    (url) => url.pathname === "/api/admin/course-imports",
    (route) => {
      if (route.request().method() === "POST") {
        sent.applies.push(route.request().postDataJSON());
        imports = [done];
        return route.fulfill({ json: done });
      }
      return route.fulfill({
        json: {
          imports: imports.map(({ problems, moreProblems, ...row }) => row),
        },
      });
    },
  );
  await page.route("**/api/admin/course-imports/import_1", (route) =>
    route.fulfill({ json: done }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/courses",
    (route) => route.fulfill({ json: courseList }),
  );
  return sent;
}

test("an admin dry-runs a Kajabi course file, imports it and reads the report", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/courses");
  await page.getByRole("link", { name: "Import courses" }).click();
  await expect(page).toHaveURL(/\/admin\/courses\/import$/);
  await expect(
    page.getByRole("heading", { name: "Import from Kajabi or Teachable" }),
  ).toBeVisible();
  const importButton = page.getByRole("button", {
    name: "Import",
    exact: true,
  });
  await expect(importButton).toBeDisabled();
  await page.getByLabel("Export file (CSV)").setInputFiles({
    name: "launch-week.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(courseFile),
  });
  await expect(page.getByText("Read launch-week.csv.")).toBeVisible();
  await page.getByRole("button", { name: "Check" }).click();
  // The dry run: what would come over, row by row, and nothing written.
  await expect(page.getByTestId("import-summary")).toHaveText(
    "1 course · 1 module · 2 lessons · 1 skipped",
  );
  await expect(page.getByText("Nothing has been written yet.")).toBeVisible();
  const firstRows = page.getByRole("table", { name: "The first rows" });
  await expect(firstRows.getByText("Welcome")).toBeVisible();
  const toLook = page.getByRole("table", { name: "Rows to look at" });
  await expect(toLook.getByText("Line 4")).toBeVisible();
  expect(sent.applies).toEqual([]);
  expect(sent.checks).toEqual([
    { platform: "kajabi", kind: "course", file: courseFile, invite: false },
  ]);
  expect(await overflowsSideways(page)).toBe(false);

  await importButton.click();
  await expect(page.getByTestId("import-report")).toHaveText(
    "1 course · 1 module · 2 lessons · 1 skipped",
  );
  await expect(
    page.getByRole("link", { name: "Open Launch Week" }),
  ).toHaveAttribute("href", "/admin/courses/course_launch");
  await expect(page.getByText("Earlier imports")).toBeVisible();
  expect(sent.applies).toHaveLength(1);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a student file: the course to enrol them in, and no invitations unless emails are set up", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/courses/import?platform=teachable&kind=students");
  await expect(page.getByRole("radio", { name: /Teachable/ })).toBeChecked();
  const invite = page.getByRole("checkbox", { name: "Invite them by email" });
  await expect(invite).not.toBeChecked();
  await expect(page.getByText(/nobody imported hears from you/)).toBeVisible();
  await page.getByLabel("Export file (CSV)").setInputFiles({
    name: "students.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,Email\nGrace,grace@example.com\n"),
  });
  // A course first.
  await expect(page.getByRole("button", { name: "Check" })).toBeDisabled();
  await page.getByRole("combobox", { name: "Enrol them in" }).click();
  await page.getByRole("option", { name: "Launch Week" }).click();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "2 new accounts · 2 enrolments · 3 lessons done",
  );
  await expect(invite).toBeDisabled();
  await expect(
    page.getByText(
      /Email isn't set up on the server, so no invitations can go/,
    ),
  ).toBeVisible();
  expect(sent.checks).toEqual([
    {
      platform: "teachable",
      kind: "students",
      file: "Name,Email\nGrace,grace@example.com\n",
      courseId: "course_launch",
      invite: false,
    },
  ]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("on a phone, the import page fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importPage(page);
  await page.goto("/admin/courses/import");
  await page.getByLabel("Export file (CSV)").setInputFiles({
    name: "launch-week.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(courseFile),
  });
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Translations -------------------------------------------------------------

const adminCourse: AdminCourse = {
  id: "course_launch",
  slug: "launch-week",
  title: "Launch Week",
  summary: "Ship in a week.",
  about: "",
  cover: null,
  teachers: [],
  outcomes: [],
  faq: [],
  followUp: null,
  certificates: false,
  seoTitle: "",
  seoDescription: "",
  status: "published",
  access: { free: true, email: false, plans: [], feature: null, level: null },
  modules: [],
  sample: false,
  enrolments: 0,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};

test("an admin translates a course's page into French and publishes it", async ({
  page,
}) => {
  await asAdmin(page);
  let translation: CourseTranslation = {
    language: "fr",
    status: "draft",
    hasUnpublishedChanges: false,
    translated: 0,
    total: 2,
    outdated: [],
    draftedByAgent: false,
    path: "/fr/courses/launch-week",
    publishedAt: null,
    updatedAt: now,
    courseId: adminCourse.id,
    fields: [
      {
        key: "title",
        label: "Title",
        original: "Launch Week",
        text: "",
        max: 180,
      },
      {
        key: "summary",
        label: "Summary",
        original: "Ship in a week.",
        text: "",
        max: 450,
      },
    ],
    baseUpdatedAt: now,
  };
  const saves: unknown[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/courses",
    (route) => route.fulfill({ json: courseList }),
  );
  await page.route(`**/api/admin/courses/${adminCourse.id}`, (route) =>
    route.fulfill({ json: adminCourse }),
  );
  await page.route(
    `**/api/admin/courses/${adminCourse.id}/translations`,
    (route) =>
      route.fulfill({
        json: {
          defaultLanguage: "en",
          languages: ["fr"],
          translations: translation.translated ? [translation] : [],
        },
      }),
  );
  await page.route(
    `**/api/admin/courses/${adminCourse.id}/translations/fr`,
    (route) => {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON() as {
          fields: Record<string, string>;
        };
        saves.push(body);
        translation = {
          ...translation,
          translated: Object.keys(body.fields).length,
          fields: translation.fields.map((field) => ({
            ...field,
            text: body.fields[field.key] ?? field.text,
          })),
          updatedAt: "2026-12-02T10:05:00.000Z",
          baseUpdatedAt: "2026-12-02T10:05:00.000Z",
        };
      }
      return route.fulfill({ json: translation });
    },
  );
  await page.route(
    `**/api/admin/courses/${adminCourse.id}/translations/fr/publish`,
    (route) => {
      translation = { ...translation, status: "published", publishedAt: now };
      return route.fulfill({ json: translation });
    },
  );
  await page.route("**/api/admin/course-words/fr", (route) =>
    route.fulfill({
      json: {
        language: "fr",
        words: {},
        defaults: { markComplete: "Mark complete" },
        labels: { markComplete: "The player's button" },
        updatedAt: null,
      },
    }),
  );
  await page.goto(`/admin/courses/${adminCourse.id}?tab=translations`);
  await expect(page.getByRole("tab", { name: "Translations" })).toHaveAttribute(
    "data-state",
    "active",
  );
  await page.getByRole("link", { name: "Translate", exact: true }).click();
  await expect(page).toHaveURL(/language=fr/);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toHaveAttribute("placeholder", "Launch Week");
  await title.fill("Semaine de lancement");
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  // Saved first, then published.
  await expect(publish).toBeDisabled();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect
    .poll(() => saves)
    .toEqual([
      {
        fields: { title: "Semaine de lancement" },
        baseUpdatedAt: now,
      },
    ]);
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(
    page.getByText("Visitors see it at /fr/courses/launch-week."),
  ).toBeVisible();
  await expect(page.getByText("Buttons and labels in French")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- A lesson in French ------------------------------------------------------

const modules: PublicModule[] = [
  {
    id: "mod_1",
    title: "Bien démarrer",
    lessons: [
      {
        id: "lesson_1",
        title: "Bienvenue",
        path: "/fr/courses/launch-week/welcome",
        minutes: 5,
        preview: true,
      },
      {
        id: "lesson_2",
        title: "Votre première page",
        path: "/fr/courses/launch-week/first-page",
        minutes: 9,
        preview: false,
      },
    ],
  },
];
const french: PublicCourse = {
  id: "course_launch",
  slug: "launch-week",
  title: "Semaine de lancement",
  summary: "Lancez en une semaine.",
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
const words = {
  moduleLesson: "Module {module} · Leçon {lesson}",
  markComplete: "Marquer comme terminé",
  completed: "Terminé",
  syllabus: "Programme",
  lessonOne: "{count} leçon",
  lessonMany: "{count} leçons",
  progress: "{done} sur {total}",
  nextLesson: "Leçon suivante",
  previousLesson: "Leçon précédente",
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
const lessonContent = {
  ROOT: node("Page", {}, null, ["body"], true),
  body: node("Section", {}, "ROOT", ["body-h"], true),
  "body-h": node(
    "Text",
    { text: "Écrivez votre page", tag: "h2", preset: "h2" },
    "body",
  ),
} as PageContent;

async function frenchLesson(page: Page) {
  const user = session("user");
  const writes: unknown[] = [];
  let completed: string[] = [];
  const progress = (): CourseProgress => ({
    signedIn: true,
    state: "open",
    plans: [],
    enrolled: true,
    enrolledAt: now,
    completed,
    positions: {},
    resume: null,
    completedAt: null,
  });
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: user }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "courses/launch-week/first-page",
            title: "Votre première page",
            description: "",
            content: lessonContent,
            publishedAt: now,
            language: "fr",
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: false,
          signedIn: true,
          course: {
            kind: "lesson",
            course: french,
            lesson: { id: "lesson_2", moduleId: "mod_1" },
            words,
          },
        },
      }),
  );
  await page.route("**/api/site/page-access*", (route) =>
    route.fulfill({ json: { open: true, signedIn: true, closed: [] } }),
  );
  await page.route("**/api/courses/launch-week/progress", (route) =>
    route.fulfill({ json: progress() }),
  );
  await page.route("**/api/courses/lessons/lesson_2/open", (route) =>
    route.fulfill({ json: progress() }),
  );
  await page.route("**/api/courses/lessons/lesson_2/progress", (route) => {
    const body = route.request().postDataJSON() as { complete?: boolean };
    writes.push(body);
    if (body.complete === true) completed = ["lesson_2"];
    return route.fulfill({ json: progress() });
  });
  return writes;
}

test("a lesson in French: the player's words and the course's titles are French", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  const writes = await frenchLesson(page);
  await page.goto("/fr/courses/launch-week/first-page");
  await expect(page.getByText("Écrivez votre page")).toBeVisible();
  await expect(page.getByText("Module 1 · Leçon 2").first()).toBeVisible();
  await page
    .getByRole("button", { name: "Marquer comme terminé" })
    .filter({ visible: true })
    .first()
    .click();
  await expect
    .poll(() => writes)
    .toEqual(expect.arrayContaining([{ complete: true }]));
  await expect(
    page
      .getByRole("button", { name: "Terminé", exact: true })
      .filter({ visible: true }),
  ).not.toHaveCount(0);
  if (!phone) {
    const rail = page.getByRole("complementary");
    await expect(rail.getByText("1 sur 2 leçons")).toBeVisible();
    await expect(rail.getByText("Bienvenue")).toBeVisible();
  }
  // Nothing of the English chrome is left on the lesson.
  await expect(page.getByText("Mark complete")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("on a phone, the French lesson fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await frenchLesson(page);
  await page.goto("/fr/courses/launch-week/first-page");
  await expect(page.getByText("Écrivez votre page")).toBeVisible();
  await expect(
    page
      .getByRole("button", { name: "Marquer comme terminé" })
      .filter({ visible: true }),
  ).not.toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});
