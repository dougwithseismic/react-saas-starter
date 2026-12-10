import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type CoursePagePreview,
  type CourseProgress,
  coursePageSlugs,
  courseTotals,
  type PageContent,
  type PublicCourse,
  type PublicCourseSale,
  type PublicModule,
  type SiteCourse,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Course pages designed like any page (PRD 156, part C1), against a
// stubbed API. The template's Course page is built from the course's
// fields and the course blocks (Price, Enrol box, Lessons, Instructor),
// and leaves out what a course lacks: no price for a course only a plan
// opens, no Instructor when it names none. In the editor the Course page
// previews any course, drafts too, a block the previewed course hides
// shows faded with the reason, and Insert has the blocks in a Course
// group. Who may read what is tested against a database in apps/server.
const now = "2026-12-10T10:00:00.000Z";

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const modules: PublicModule[] = [
  {
    id: "mod_1",
    title: "Find the price",
    lessons: [
      {
        id: "lesson_1",
        title: "Why price on value",
        path: "/courses/pricing/why",
        minutes: 7,
        preview: true,
      },
      {
        id: "lesson_2",
        title: "Interview five buyers",
        path: "/courses/pricing/interview",
        minutes: 12,
        preview: false,
      },
    ],
  },
  {
    id: "mod_2",
    title: "Charge it",
    lessons: [
      {
        id: "lesson_3",
        title: "Write the offer",
        path: "/courses/pricing/offer",
        minutes: 15,
        preview: false,
      },
    ],
  },
];

/** Sold on its own and with Pro, with a teacher and a cover. */
const pricing: PublicCourse = {
  id: "course_pricing",
  slug: "pricing",
  title: "Pricing that sells",
  summary: "Set a price buyers say yes to.",
  about: "A practical course on pricing on value.",
  cover: { src: "/site/desk.webp", alt: "A desk with a pricing sheet" },
  teachers: [
    {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Founder",
      bio: "Sam has priced a dozen products.",
      photoUrl: "",
      courses: [],
    },
  ],
  outcomes: ["Find what buyers value"],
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
const sale: PublicCourseSale = {
  productId: "p_pricing",
  slug: "pricing",
  variantId: "v_pricing",
  price: 4900,
  compareAtPrice: 6900,
  currency: "GBP",
  checkout: true,
  checkoutPreview: false,
};

/** Only a plan opens it, and it names no teacher. */
const planOnly: PublicCourse = {
  ...pricing,
  id: "course_plan",
  slug: "plan-only",
  title: "Members' pricing clinic",
  teachers: [],
  cover: null,
};

/**
 * Free, with a product still on sale from before it was made free: the
 * page and the store both still carry the sale, which nobody can use.
 */
const freeOnSale: PublicCourse = {
  ...pricing,
  id: "course_free",
  slug: "free-primer",
  title: "Free pricing primer",
  access: { ...pricing.access, free: true, plans: [] },
};
const onSale = (id: string | undefined) =>
  id === pricing.id || id === freeOnSale.id;

/** A draft: only admins see it, and the editor previews it. */
const draft: PublicCourse = {
  ...planOnly,
  id: "course_draft",
  slug: "draft-course",
  title: "Draft course in progress",
};

const siteOf = (
  course: PublicCourse,
  more: Partial<SiteCourse> = {},
): SiteCourse => ({
  kind: "course",
  course,
  sale: onSale(course.id) ? sale : null,
  ...more,
});

const coursePage = (() => {
  const found = siteTemplate.find(
    (each) => each.slug === coursePageSlugs.course,
  );
  if (!found) throw new Error("No Course page in the template");
  return found;
})();

const node = (
  type: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
) => ({
  type: { resolvedName: type },
  isCanvas: nodes.length > 0,
  props,
  displayName: type,
  custom: name ? { displayName: name } : {},
  parent,
  hidden: false,
  nodes,
  linkedNodes: {},
});

const progress: CourseProgress = {
  signedIn: false,
  state: "sign-in",
  plans: ["pro"],
  enrolled: false,
  enrolledAt: null,
  completed: [],
  positions: {},
  resume: null,
  completedAt: null,
};

const noReviews = (id: string) => ({
  target: { kind: "course", id, title: "", path: "" },
  summary: { count: 0, average: null, stars: [0, 0, 0, 0, 0] },
  reviews: [],
});

/** What a course's page asks for beyond the page: progress, its sale, reviews. */
async function courseCalls(page: BrowserPage) {
  await page.route(/\/api\/courses\/[^/]+\/progress/, (route) =>
    route.fulfill({
      json: route.request().url().includes(`/${freeOnSale.slug}/`)
        ? { ...progress, plans: [] }
        : progress,
    }),
  );
  await page.route(/\/api\/store\/courses\/[^/]+\/sale/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({ json: { sale: onSale(id) ? sale : null } });
  });
  await page.route(/\/api\/reviews\/on\/course\/[^/?]+/, (route) =>
    route.fulfill({
      json: noReviews(
        new URL(route.request().url()).pathname.split("/").pop() ?? "",
      ),
    }),
  );
}

/** A visitor, signed out: each course's page drawn as the template's. */
async function visit(page: BrowserPage) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await courseCalls(page);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const course = [pricing, planOnly, freeOnSale].find(
        (each) => path === `/courses/${each.slug}`,
      );
      if (!course)
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      return route.fulfill({
        json: {
          header: null,
          footer: null,
          experiments: [],
          path,
          page: {
            slug: coursePage.slug,
            title: coursePage.title,
            description: "",
            content: templateContent(coursePage),
            publishedAt: now,
          },
          course: siteOf(course),
        },
      });
    },
  );
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );

test("the template's Course page fills in from the course: its price, facts, teacher, lessons and Enrol box", async ({
  page,
}) => {
  await visit(page);
  await page.goto(`/courses/${pricing.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: pricing.title }),
  ).toBeVisible();
  await expect(page.getByText(pricing.summary).first()).toBeVisible();
  await expect(
    page.getByText("2 modules · 3 lessons · 34 min").first(),
  ).toBeVisible();
  await expect(page.getByText("With Sam Rivera")).toBeVisible();
  await expect(
    page.getByRole("img", { name: pricing.cover?.alt }),
  ).toBeVisible();
  // The Price block, on sale, and the Enrol box beside it.
  const price = page.locator(".co-piece-price");
  await expect(price).toContainText("£49.00");
  await expect(price).toContainText("£69.00");
  await expect(page.locator("#enrol")).toHaveCount(1);
  await expect(
    page.locator("#enrol").getByRole("link", { name: "Buy for £49.00" }),
  ).toBeVisible();
  // Lessons, with the free one, and the instructor.
  await expect(
    page.getByRole("heading", { name: "Syllabus", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Why price on value").first()).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your teacher", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Sam has priced a dozen products."),
  ).toBeVisible();
  // The closing band's button goes to the Enrol box.
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute(
    "href",
    "#enrol",
  );
  // No token is left as typed, nothing is faded on the site.
  await expect(page.getByText("{course.")).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("a course only a plan opens, naming no teacher, has no Price, Instructor or teacher line", async ({
  page,
}) => {
  await visit(page);
  await page.goto(`/courses/${planOnly.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: planOnly.title }),
  ).toBeVisible();
  await expect(page.locator("#enrol")).toBeVisible();
  await expect(page.locator(".co-piece-price")).toHaveCount(0);
  await expect(page.getByText(/^With /)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Your teacher", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("{course.")).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("a free course whose product is still on sale shows no Buy and no sale price", async ({
  page,
}) => {
  await visit(page);
  await page.goto(`/courses/${freeOnSale.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: freeOnSale.title }),
  ).toBeVisible();
  await expect(page.locator("#enrol")).toBeVisible();
  // Its price is Free; the sale's price, was price and Buy are nowhere,
  // once hydrated too.
  await expect(page.locator(".co-piece-price")).toHaveText("Free");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: /^Buy/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Buy/ })).toHaveCount(0);
  await expect(page.getByText("£49.00")).toHaveCount(0);
  await expect(page.getByText("£69.00")).toHaveCount(0);
  await expect(page.getByText("{course.")).toHaveCount(0);
});

/* The editor ------------------------------------------------------------- */

const design = {
  id: "page_course",
  slug: coursePageSlugs.course,
  title: "Course",
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content: {
    ROOT: node("Page", {}, null, ["title", "price", "lessons"]),
    title: node(
      "Text",
      { text: "{course.title}", tag: "h1" },
      "ROOT",
      [],
      "Name",
    ),
    price: node("CoursePrice", {}, "ROOT", [], "Price"),
    lessons: node(
      "CourseLessons",
      { heading: "Syllabus" },
      "ROOT",
      [],
      "Lessons",
    ),
  } as unknown as PageContent,
  access: null,
  accessFolder: null,
};

async function admin(page: BrowserPage) {
  // Whatever the editor asks that this test doesn't answer finds nothing.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await stubShell(page);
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
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    if (route.request().method() === "PATCH")
      Object.assign(design, route.request().postDataJSON());
    return route.fulfill({ json: design });
  });
  await courseCalls(page);
  const asked: (string | null)[] = [];
  await page.route("**/api/admin/course-pages/preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("course");
    asked.push(slug);
    const shown = slug === draft.slug ? draft : pricing;
    const preview: CoursePagePreview = {
      items: [pricing, draft].map(({ id, slug, title, cover }) => ({
        id,
        slug,
        title,
        status: slug === draft.slug ? "draft" : "published",
        cover: cover?.src ?? null,
      })),
      shown: siteOf(shown, shown === draft ? { preview: true } : {}),
    };
    return route.fulfill({ json: preview });
  });
  return { asked };
}

test("an admin designs the Course page with any course's fields, drafts too, and finds the course blocks in Insert", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const { asked } = await admin(page);
  await page.goto(`/admin/pages/${design.id}/edit`);
  // The first spec to open the editor may wait for the dev server to
  // build it.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // The newest published course fills the design in, sold on its own.
  await expect(
    page.getByRole("button", { name: `Previewing: ${pricing.title}` }),
  ).toBeVisible();
  await expect(canvas.getByText(pricing.title, { exact: true })).toBeVisible();
  await expect(canvas.locator(".co-piece-price")).toContainText("£49.00");
  const hidden = canvas.locator("[data-field-hidden]");
  await expect(hidden).toHaveCount(0);

  // Previewing the draft, which only a plan opens: the Price is faded,
  // with why, and the address keeps the choice.
  await page
    .getByRole("button", { name: `Previewing: ${pricing.title}` })
    .click();
  await page.getByRole("combobox", { name: "Search courses" }).fill("draft");
  await page.getByRole("option", { name: /^Draft course in progress/ }).click();
  await expect(page).toHaveURL(/[?&]course=draft-course/);
  await expect(canvas.getByText(draft.title, { exact: true })).toBeVisible();
  await expect(hidden).toHaveCount(1);
  await expect(hidden).toHaveAttribute(
    "title",
    "Hidden on the site: this course isn't sold on its own.",
  );
  expect(asked).toContain(draft.slug);

  // Insert field lists the course's fields with the draft's values.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Name/ }).click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const words = panel.getByRole("textbox", { name: "Text", exact: true });
  await words.click();
  await words.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await panel.getByRole("button", { name: "Insert a field into text" }).click();
  const lessonsField = page.getByRole("option", { name: /^Lessons/ }).first();
  await expect(lessonsField).toContainText("3 lessons");
  await lessonsField.click();
  await expect
    .poll(() => design.content.title?.props.text)
    .toBe("{course.title} {course.lessons}");

  // Insert has the course's blocks in their own group.
  await page.getByRole("tab", { name: "Insert" }).click();
  for (const name of ["Lessons", "Enrol box", "Price", "Instructor"])
    await expect(
      page.getByRole("button", { name: new RegExp(`^${name}`) }).first(),
    ).toBeVisible();
});
