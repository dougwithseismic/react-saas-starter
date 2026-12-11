import { expect, type Page, test } from "@playwright/test";
import type {
  AdminCourse,
  AdminCourseList,
  CourseDesignList,
  CoursePagePreview,
  PageContent,
  SiteCourse,
} from "@repo/contracts";
import { editorSampleCourse } from "../../src/features/courses/sample";
import { signedIn } from "./email-editor-stubs";

// A design per course (PRD 156, part C2), against a stubbed API. Admin →
// Courses → Designs draws the course designs filled in with the newest
// course, says how many use each, and sets the default, duplicates,
// renames and deletes one (naming the courses that move to the default);
// New design starts from the default and opens in the page editor. A
// course's Page design card, on its Details tab, chooses a design and
// opens it in the editor previewing this course. The demo viewer sees them
// and changes nothing. The screens are the store's and the events' (see
// store-designs.spec.ts); what the server does with each is tested against
// a database in apps/server (course-designs.test.ts).
const now = "2026-12-11T10:00:00.000Z";
const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const course: AdminCourse = {
  id: "course_growth",
  slug: "growth",
  title: "Growth loops",
  summary: "Ship your first loop.",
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
  designId: null,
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
      access: course.access,
      modules: 0,
      lessons: 0,
      published: 0,
      enrolments: 0,
      completion: 0,
      sample: false,
      updatedAt: now,
    },
  ],
  pages: { course: true, list: true },
  authors: [],
};

/** Growth loops, as its page shows it. */
const shown: SiteCourse = {
  kind: "course",
  course: {
    ...editorSampleCourse,
    id: course.id,
    slug: course.slug,
    title: course.title,
  },
};

const design = (
  id: string,
  slug: string,
  title: string,
  changes: { published?: boolean; isDefault?: boolean; uses?: number } = {},
) => ({
  id,
  slug,
  title,
  published: changes.published ?? true,
  updatedAt: now,
  isDefault: changes.isDefault ?? false,
  uses: changes.uses ?? 0,
});

const designList = (): CourseDesignList => ({
  designs: [
    {
      ...design("page_course", "courses/course", "Course", {
        isDefault: true,
      }),
      courses: [],
    },
    {
      ...design("page_cover", "courses/course/big-cover", "Big cover", {
        uses: 2,
      }),
      courses: [
        { id: "course_ads", title: "Paid ads", status: "published" },
        { id: "course_seo", title: "SEO basics", status: "draft" },
      ],
    },
    {
      ...design("page_letter", "courses/course/long-letter", "Long letter", {
        published: false,
      }),
      courses: [],
    },
  ],
  following: 4,
  starters: [],
});

/** A design's draft: its name over the course's title. */
function draftOf(id: string, title: string, slug: string) {
  const layer = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0,
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  return {
    page: {
      slug,
      title,
      description: "",
      content: {
        ROOT: layer("Page", {}, null, ["name", "title"]),
        name: layer("Text", { text: `${title} design`, tag: "p" }, "ROOT"),
        title: layer("Text", { text: "{course.title}", tag: "h2" }, "ROOT"),
      } as unknown as PageContent,
      publishedAt: now,
    },
    header: null,
    footer: null,
    id,
  };
}

type Call = { method: string; path: string; body: unknown };

async function stubCourses(
  page: Page,
  role: "admin" | "viewer",
  more: Partial<AdminCourse> = {},
) {
  await signedIn(page, role);
  const calls: Call[] = [];
  let designs = designList();
  let current = { ...course, ...more };
  const record = (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: request.postDataJSON(),
    });
  };
  await page.route("**/api/admin/courses", (route) =>
    route.fulfill({ json: list }),
  );
  await page.route(`**/api/admin/courses/${course.id}`, (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/admin/course-pages/preview*", (route) => {
    const preview: CoursePagePreview = {
      items: [
        {
          id: course.id,
          slug: course.slug,
          title: course.title,
          status: "published",
          cover: null,
        },
      ],
      shown,
    };
    return route.fulfill({ json: preview });
  });
  await page.route("**/api/admin/design/pages/*/draft", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const found = designs.designs.find((each) => each.id === id);
    return route.fulfill(
      found
        ? { json: draftOf(found.id, found.title, found.slug) }
        : { status: 404, json: { error: { message: "Not found" } } },
    );
  });
  await page.route("**/api/admin/course-designs", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: designs });
    record(route);
    return route.fulfill({
      json: {
        id: "page_new",
        slug: "courses/course/workbook",
        title: "Workbook",
      },
    });
  });
  await page.route("**/api/admin/course-designs/**", (route) => {
    record(route);
    const method = route.request().method();
    const id = new URL(route.request().url()).pathname.split("/")[4] ?? "";
    if (method === "DELETE") {
      const gone = designs.designs.find((each) => each.id === id);
      const moved = gone?.courses ?? [];
      designs = {
        ...designs,
        designs: designs.designs.filter((each) => each.id !== id),
        following: designs.following + moved.length,
      };
      return route.fulfill({ json: { moved } });
    }
    if (method === "PUT")
      designs = {
        ...designs,
        designs: designs.designs.map((each) => ({
          ...each,
          isDefault: each.id === id,
        })),
      };
    if (method === "PATCH") {
      const { title } = route.request().postDataJSON() as { title: string };
      designs = {
        ...designs,
        designs: designs.designs.map((each) =>
          each.id === id ? { ...each, title } : each,
        ),
      };
    }
    if (method === "POST")
      return route.fulfill({
        json: {
          id: "page_copy",
          slug: "courses/course/big-cover-copy",
          title: "Big cover (copy)",
        },
      });
    return route.fulfill({ json: designs });
  });
  await page.route(`**/api/admin/courses/${course.id}/design`, (route) => {
    record(route);
    const { designId } = route.request().postDataJSON() as {
      designId: string | null;
    };
    current = { ...current, designId };
    return route.fulfill({ json: { designId } });
  });
  return calls;
}

test("Admin → Courses → Designs: course designs drawn with the newest course, set as default, renamed, duplicated and deleted", async ({
  page,
}) => {
  const calls = await stubCourses(page, "admin");
  await page.goto("/admin/courses");
  await page.getByRole("radio", { name: "Designs" }).click();
  await expect(page).toHaveURL(/\/admin\/courses\?tab=designs$/);
  const designs = page.locator("[data-course-designs]");
  const card = (name: string) =>
    designs.getByRole("listitem", { name, exact: true });
  const actions = async (name: string) => {
    await page.getByRole("button", { name: `${name} actions` }).click();
    return page.getByRole("menu");
  };

  // Each design, drawn with the newest course; the default first.
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(designs.getByRole("listitem").first()).toHaveAccessibleName(
    "Course",
  );
  await expect(card("Course")).toContainText("Default");
  await expect(card("Course")).toContainText("4 courses on Default");
  await expect(card("Big cover")).toContainText("2 courses");
  await expect(card("Long letter")).toContainText("Draft");
  const drawn = card("Big cover").locator("[data-draft-preview]");
  await drawn.scrollIntoViewIfNeeded();
  await expect(drawn.getByText("Big cover design")).toBeAttached();
  await expect(drawn.getByText(course.title)).toBeAttached();

  // The Course page stays, the default or not.
  let menu = await actions("Course");
  await expect(
    menu.getByRole("menuitem", { name: "Delete (the Course page stays)" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // Set as default, duplicated, renamed.
  menu = await actions("Big cover");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Big cover")).toContainText("Default");
  expect(calls.at(-1)).toMatchObject({
    method: "PUT",
    path: "/api/admin/course-designs/page_cover/default",
  });
  menu = await actions("Big cover");
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByText("Duplicated as Big cover (copy)")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/course-designs/page_cover/duplicate",
  });
  menu = await actions("Course");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Course")).toContainText("Default");
  menu = await actions("Long letter");
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename design" });
  await rename.getByLabel("Name").fill("Sales letter");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(card("Sales letter")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "PATCH",
    path: "/api/admin/course-designs/page_letter",
    body: { title: "Sales letter" },
  });

  // Deleted: the dialog names the courses that move to the default.
  menu = await actions("Big cover");
  await menu.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Big cover?" });
  await expect(confirm).toContainText(
    "2 courses use it and will show the default, Course, instead",
  );
  const moving = confirm.getByRole("list", {
    name: "Courses moving to the default",
  });
  await expect(moving).toContainText("Paid ads");
  await expect(moving).toContainText("SEO basics");
  await expect(moving).toContainText("Draft");
  await confirm.getByRole("button", { name: "Delete design" }).click();
  await expect(
    page.getByText("Deleted Big cover: 2 courses moved to the default"),
  ).toBeVisible();
  await expect(card("Big cover")).toHaveCount(0);

  // New design: from the default, opened in the editor.
  await page.getByRole("button", { name: "New design" }).click();
  const create = page.getByRole("dialog", { name: "New course design" });
  await expect(create).toContainText("It starts as a copy of Course");
  await create.getByLabel("Name").fill("Workbook");
  await create.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_new\/edit/);
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/course-designs",
    body: { title: "Workbook" },
  });
});

test("a course's Page design card chooses its design and opens it previewing this course", async ({
  page,
}) => {
  const calls = await stubCourses(page, "admin");
  await page.goto(`/admin/courses/${course.id}?tab=details`);
  const card = page.locator("[data-course-design-card]");
  const select = card.getByLabel("Design");
  await expect(select).toHaveValue("");
  // The Course page isn't offered by name: Default offers it.
  await expect(select.locator("option")).toHaveText([
    "Default (Course)",
    "Big cover",
    "Long letter (draft)",
  ]);
  // The default, drawn with this course; on a phone it's below the fold.
  await card.scrollIntoViewIfNeeded();
  await expect(
    card.locator("[data-draft-preview]").getByText("Course design"),
  ).toBeAttached();
  await expect(
    card.locator("[data-draft-preview]").getByText(course.title),
  ).toBeAttached();
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_course/edit?course=growth",
  );
  await expect(card.getByRole("link", { name: /Preview/ })).toHaveAttribute(
    "href",
    "/courses/growth",
  );
  await expect(card.getByRole("link", { name: "All designs" })).toHaveAttribute(
    "href",
    "/admin/courses?tab=designs",
  );

  // Chosen: saved at once, on its own, not with the details.
  await select.selectOption({ label: "Big cover" });
  await expect(
    page.getByText("This course uses Big cover now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)).toEqual({
    method: "PUT",
    path: `/api/admin/courses/${course.id}/design`,
    body: { designId: "page_cover" },
  });
  await expect(select).toHaveValue("page_cover");
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_cover/edit?course=growth",
  );
  // The details have nothing unsaved.
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  // A draft design: the course shows the default until it's published.
  await select.selectOption({ label: "Long letter (draft)" });
  await expect(card).toContainText(
    "Long letter is a draft: this course shows Course until it's published.",
  );
  // Back to Default.
  await select.selectOption({ label: "Default (Course)" });
  await expect(
    page.getByText("This course uses the default now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)?.body).toEqual({ designId: null });
});

test("a course whose page is in a split test says so on its Page design card", async ({
  page,
}) => {
  await stubCourses(page, "admin", { inPageTest: true });
  await page.goto(`/admin/courses/${course.id}?tab=details`);
  await expect(page.locator("[data-course-design-card]")).toContainText(
    "A split test of this course's page is running or paused, so another design, or another default, takes the course out of it.",
  );
});

test("a course on a draft design in a split test shows both hints on its Page design card", async ({
  page,
}) => {
  await stubCourses(page, "admin", {
    inPageTest: true,
    designId: "page_letter",
  });
  await page.goto(`/admin/courses/${course.id}?tab=details`);
  const card = page.locator("[data-course-design-card]");
  await expect(card).toContainText(
    "Long letter is a draft: this course shows Course until it's published.",
  );
  await expect(card).toContainText(
    "A split test of this course's page is running or paused, so another design, or another default, takes the course out of it.",
  );
});

test("the demo viewer sees the course designs and a course's design, and changes neither", async ({
  page,
}) => {
  await stubCourses(page, "viewer");
  await page.goto("/admin/courses?tab=designs");
  const designs = page.locator("[data-course-designs]");
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "New design" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Big cover actions" }),
  ).toHaveCount(0);

  await page.goto(`/admin/courses/${course.id}?tab=details`);
  const card = page.locator("[data-course-design-card]");
  await expect(card.getByLabel("Design")).toBeDisabled();
  await expect(card.getByRole("link", { name: "Edit design" })).toBeVisible();
});
