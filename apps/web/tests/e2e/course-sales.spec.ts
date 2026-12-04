import { expect, type Page, test } from "@playwright/test";
import {
  type AdminCourse,
  type AdminCourseSale,
  type Cart,
  type CartLine,
  type CourseProgress,
  checkoutPath,
  courseTotals,
  lockedPageNode,
  type PageContent,
  type PublicCourse,
  type PublicCourseSale,
  type PublicModule,
  type PublicProduct,
  type SiteStore,
  siteTemplate,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// A course sold alone in the store (PRD 99, part C1), against a stubbed
// API: the course's offer shows Buy (to a visitor, a sign-up first; signed
// in, the cart and checkout) with a plan as the other way in; its product
// page shows Enrolled and Continue to someone who has the course already,
// and says signing in comes first to someone signed out; and an admin puts
// it on sale from the course's Access tab. Granting, refunds, commissions
// and who may call what are tested against a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";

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
  productId: "p_growth",
  slug: "growth",
  variantId: "v_growth",
  price: 4900,
  compareAtPrice: null,
  currency: "GBP",
  checkout: true,
  checkoutPreview: false,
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
/** The lesson as the server sends it to someone it doesn't open for. */
const sealed = {
  ROOT: node("Page", {}, null, [lockedPageNode], true),
  [lockedPageNode]: node(
    "Locked",
    {
      rule: { plans: ["pro"] },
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

const progress = (
  signedIn: boolean,
  changes: Partial<CourseProgress> = {},
): CourseProgress => ({
  signedIn,
  state: signedIn ? "plan" : "sign-in",
  plans: ["pro"],
  enrolled: false,
  enrolledAt: null,
  completed: [],
  positions: {},
  resume: null,
  completedAt: null,
  ...changes,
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

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** The site around a page: who's signed in, consent and events. */
async function site(page: Page, signedIn: boolean) {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({ json: session("user") })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/paywall-payer", (route) =>
    route.fulfill({
      json: {
        workspace: { id: "org_e2e", name: "Ada's" },
        workspaces: 1,
        reason: null,
        billing: null,
      },
    }),
  );
  await page.route(`**/api/store/courses/${course.id}/sale`, (route) =>
    route.fulfill({ json: { sale } }),
  );
}

/** A locked lesson of the course, to someone it doesn't open for. */
async function lessonPage(page: Page, signedIn: boolean) {
  await site(page, signedIn);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "courses/growth/price",
            title: "Price on value",
            description: "",
            content: sealed,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          paywalled: true,
          signedIn,
          course: {
            kind: "lesson",
            course,
            lesson: { id: "lesson_2", moduleId: "mod_1" },
          },
        },
      }),
  );
  await page.route("**/api/site/page-access*", (route) =>
    route.fulfill({ json: { open: false, signedIn, closed: ["x"] } }),
  );
  await page.route("**/api/courses/growth/progress", (route) =>
    route.fulfill({ json: progress(signedIn) }),
  );
}

test("a visitor meets Buy in a paid course's offer, with Pro as the other way in", async ({
  page,
}) => {
  await lessonPage(page, false);
  await page.goto("/courses/growth/price");
  const buy = page.getByRole("link", { name: "Buy for £49.00" });
  await expect(buy).toBeVisible();
  // It goes on an account: sign up first, and come back here.
  await expect(buy).toHaveAttribute(
    "href",
    "/sign-up?redirect=%2Fcourses%2Fgrowth%2Fprice",
  );
  await expect(page.getByText("It goes on your account")).toBeVisible();
  await expect(
    page.locator(".co-offer-signin").getByRole("link", { name: "sign in" }),
  ).toHaveAttribute("href", "/sign-in?redirect=%2Fcourses%2Fgrowth%2Fprice");
  await expect(page.getByText("Or", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Choose Pro/ })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("signed in, Buy puts the course in the cart and opens checkout", async ({
  page,
}) => {
  await lessonPage(page, true);
  const line: CartLine = {
    variantId: sale.variantId,
    productId: sale.productId,
    slug: sale.slug,
    title: course.title,
    variantTitle: "",
    image: null,
    kind: "course",
    unitPrice: 4900,
    quantity: 1,
    total: 4900,
    wasPrice: null,
    available: null,
    issue: null,
  };
  let cart: Cart = {
    lines: [],
    count: 0,
    subtotal: 0,
    currency: "GBP",
    pricesIncludeTax: true,
    note: "",
    checkout: true,
    checkoutPreview: false,
    shipping: false,
    codes: true,
    discount: null,
  };
  const added: unknown[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: cart });
      added.push(route.request().postDataJSON());
      cart = { ...cart, lines: [line], count: 1, subtotal: 4900 };
      return route.fulfill({ json: { cart, notice: null } });
    },
  );
  // Checkout as a store without payments shows it: the page, nothing more.
  await page.route("**/api/store/checkout", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        publishableKey: null,
        countries: null,
        country: null,
        checkoutPreview: false,
        missing: null,
      },
    }),
  );
  await page.goto("/courses/growth/price");
  const buy = page.getByRole("button", { name: "Buy for £49.00" });
  await expect(buy).toBeVisible();
  await expect(page.getByText("It goes on your account")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  await buy.click();
  await expect(page).toHaveURL(new RegExp(`${checkoutPath}$`));
  expect(added).toEqual([{ variantId: sale.variantId, quantity: 1 }]);
});

// --- The course's product page ----------------------------------------------

function stored(slug: string) {
  const entry = siteTemplate.find((each) => each.slug === slug);
  if (!entry) throw new Error(`No template page ${slug}`);
  return {
    slug: entry.slug,
    title: entry.title,
    description: entry.description,
    content: templateContent(entry),
    publishedAt: now,
  };
}
const product: PublicProduct = {
  id: sale.productId,
  slug: sale.slug,
  title: course.title,
  description: "Win the right customer.",
  status: "active",
  kind: "course",
  media: [{ src: "/site/desk.webp", alt: "The course" }],
  price: 4900,
  compareAtPrice: null,
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: now,
  options: [],
  variants: [
    {
      id: sale.variantId,
      options: [],
      sku: "",
      price: null,
      compareAtPrice: null,
      image: null,
      available: true,
      inStock: true,
      left: null,
    },
  ],
  course: {
    id: course.id,
    title: course.title,
    slug: course.slug,
    published: true,
  },
};

async function productPage(page: Page, signedIn: boolean) {
  await site(page, signedIn);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: stored(storePageSlugs.product),
          header: null,
          footer: null,
          experiments: [],
          path: "/products/growth",
          store: {
            kind: "product",
            currency: "GBP",
            pricesIncludeTax: true,
            checkout: true,
            product,
          } satisfies SiteStore,
        },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) =>
      route.fulfill({
        json: {
          lines: [],
          count: 0,
          subtotal: 0,
          currency: "GBP",
          pricesIncludeTax: true,
          note: "",
          checkout: true,
          checkoutPreview: false,
          shipping: false,
          codes: true,
          discount: null,
        } satisfies Cart,
      }),
  );
  // Signed in, they have it (by any route: a plan here), and are part way.
  await page.route("**/api/courses/growth/progress", (route) =>
    route.fulfill({
      json: signedIn
        ? progress(true, {
            state: "open",
            enrolled: true,
            enrolledAt: now,
            completed: ["lesson_1"],
            resume: {
              lessonId: "lesson_2",
              path: "/courses/growth/price",
              title: "Price on value",
              seconds: 0,
            },
          })
        : progress(false),
    }),
  );
}

test("a course's product page: Enrolled and Continue for someone who has it", async ({
  page,
}) => {
  await productPage(page, true);
  await page.goto("/products/growth");
  await expect(
    page.getByRole("heading", { level: 1, name: course.title }),
  ).toBeVisible();
  await expect(page.getByText("You're enrolled.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue" })).toHaveAttribute(
    "href",
    "/courses/growth/price",
  );
  await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(
    0,
  );
  expect(await overflowsSideways(page)).toBe(false);
});

test("a course's product page, signed out: the store's buttons, and sign in first", async ({
  page,
}) => {
  await productPage(page, false);
  await page.goto("/products/growth");
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  await expect(
    page.getByText("The course goes on your account", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "sign in", exact: true }),
  ).toHaveAttribute("href", "/sign-in?redirect=%2Fproducts%2Fgrowth");
  await expect(page.getByText("You're enrolled.")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

// --- An admin puts it on sale -----------------------------------------------

const adminCourse: AdminCourse = {
  id: course.id,
  slug: course.slug,
  title: course.title,
  summary: course.summary,
  about: "",
  cover: { src: "/site/desk.webp", alt: "The course" },
  teachers: [],
  outcomes: [],
  faq: [],
  followUp: null,
  certificates: false,
  seoTitle: "",
  seoDescription: "",
  status: "published",
  access: course.access,
  modules: [],
  sample: false,
  enrolments: 0,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};

test("an admin puts a course on sale from its Access tab", async ({ page }) => {
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route(`**/api/admin/courses/${course.id}`, (route) =>
    route.fulfill({ json: adminCourse }),
  );
  let current: AdminCourseSale = {
    sale: null,
    currency: "GBP",
    coursePublished: true,
  };
  const puts: unknown[] = [];
  await page.route(`**/api/admin/store/courses/${course.id}/sale`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as {
        onSale: boolean;
        price: number;
      };
      puts.push(body);
      current = {
        ...current,
        sale: {
          productId: "p_growth",
          slug: "growth",
          status: body.onSale ? "active" : "draft",
          price: body.price,
          compareAtPrice: null,
          onSale: body.onSale,
        },
      };
    }
    return route.fulfill({ json: current });
  });
  await page.goto(`/admin/courses/${course.id}?tab=access`);
  const card = page.locator("form").filter({ hasText: "Sold in the store" });
  await expect(card).toBeVisible();
  const action = card.getByRole("button", { name: "Put it on sale" });
  await expect(action).toBeDisabled();
  await card.getByRole("switch", { name: /Sell it in the store/ }).click();
  await expect(card.getByText("Give it a price to sell it")).toBeVisible();
  // £0 isn't a price: the card points to Free with an account instead.
  await card.getByRole("textbox", { name: "Price" }).fill("0");
  await expect(card.getByText(/can't be sold for nothing/)).toBeVisible();
  await expect(action).toBeDisabled();
  await card.getByRole("textbox", { name: "Price" }).fill("49");
  await action.click();
  await expect.poll(() => puts).toEqual([{ onSale: true, price: 4900 }]);
  await expect(card.getByText("On sale at £49.00")).toBeVisible();
  await expect(
    card.getByRole("link", { name: "Open its product in Admin → Store" }),
  ).toHaveAttribute("href", "/admin/store/products/p_growth");
  await expect(
    card.getByRole("link", { name: "View it in the shop" }),
  ).toHaveAttribute("href", "/products/growth");
  // The access form keeps its own Save.
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(1);
  expect(await overflowsSideways(page)).toBe(false);
});
