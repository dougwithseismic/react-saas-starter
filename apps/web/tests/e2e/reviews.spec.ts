import { expect, type Page, test } from "@playwright/test";
import {
  type AdminReview,
  type AdminReviews,
  type MembersHome,
  type MyReview,
  type MyReviews,
  membersHomePageSlug,
  type PageContent,
  type PublicProduct,
  type PublicReview,
  type ReviewList,
  type ReviewSettings,
  type ReviewStanding,
  type ReviewTarget,
  type SitePage,
  siteTemplate,
  starterPageContent,
  storePageSlugs,
  type TemplatePage,
  templateContent,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// Verified reviews (PRD 129, part A), against a stubbed API. A member is
// asked in their home, rates with the keyboard and writes a few words, and
// the review shows on the product's page with why it's verified; "Not now"
// takes an ask away. A page with no reviews draws no empty section. The
// Reviews block is in the editor's Insert, with what it shows chosen in its
// Style panel. An admin filters the list, hides a review with a reason and
// shows it again, and saves the settings. An email's link stops the
// requests. Nothing spills sideways on a phone. Who may review, what counts
// and the read-only account's initials are tested against a database in
// apps/server (tests/integration/reviews.test.ts).
const now = "2026-12-07T09:00:00.000Z";

function templatePage(page: TemplatePage) {
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}
const fromTemplate = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return templatePage(page);
};

const product: PublicProduct = {
  id: "p1",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft linen, cut loose.",
  kind: "physical",
  status: "active",
  media: [],
  price: 2500,
  compareAtPrice: null,
  options: [],
  variants: [
    {
      id: "v1",
      options: [],
      sku: "TEE",
      price: null,
      compareAtPrice: null,
      image: null,
      available: true,
      inStock: true,
      left: null,
    },
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: now,
};
const tee: ReviewTarget = {
  kind: "product",
  id: "p1",
  title: "Linen tee",
  path: "/products/linen-tee",
};
const basics: ReviewTarget = {
  kind: "course",
  id: "c1",
  title: "Pricing basics",
  path: "/courses/pricing-basics",
};
const bought = { by: "purchase" as const, days: null, reason: "Bought this" };
const finished = {
  by: "completion" as const,
  days: null,
  reason: "Finished the course",
};
const sams: PublicReview = {
  id: "r_sam",
  rating: 5,
  body: "Soft, and it kept its shape after a wash.",
  author: "Sam R.",
  verified: bought,
  createdAt: "2026-11-28T09:00:00.000Z",
};

const home: MembersHome = {
  path: "/home",
  member: { name: "Ada Lovelace", email: "ada@example.com" },
  continue: null,
  courses: [],
  included: [],
  downloads: [],
  membership: null,
  orders: [
    {
      id: "order_1042",
      number: 1042,
      status: "paid",
      stage: "fulfilled",
      currency: "gbp",
      total: 2500,
      amountRefunded: 0,
      items: 1,
      title: "Linen tee",
      image: null,
      paidAt: "2026-11-25T09:00:00.000Z",
      createdAt: "2026-11-25T09:00:00.000Z",
    },
  ],
  email: {
    address: "ada@example.com",
    verified: true,
    status: null,
    topics: null,
    available: [],
  },
  offers: { courses: [], products: [], newsletter: false },
};

const session = (role = "user") => ({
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
    name: role === "user" ? "Ada Lovelace" : "Grace Hopper",
    email: role === "user" ? "ada@example.com" : "admin@example.com",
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
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

// A page's first draw waits on the dev server building its modules, which
// takes longer than an assertion's five seconds when the run starts cold.
const loaded = { timeout: 30_000 };

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

const unauthorised = {
  status: 401,
  json: { error: { code: "UNAUTHORIZED", message: "Sign in to continue" } },
};

/**
 * The site with a product's page and members' home, and the reviews API
 * kept in memory: what's asked, what's written and what the page lists.
 */
async function site(
  page: Page,
  {
    signedIn,
    reviews = [sams],
    asks = [
      { target: tee, verified: bought },
      { target: basics, verified: finished },
    ],
  }: {
    signedIn: boolean;
    reviews?: PublicReview[];
    asks?: MyReviews["asks"];
  },
) {
  const state = {
    listed: [...reviews],
    asks: [...asks],
    mine: [] as MyReview[],
    emails: true,
    posts: [] as unknown[],
    dismissed: [] as string[],
  };
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({ json: session() })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: { path: "/home", landing: "home", ready: true } }),
  );
  const productPage: SitePage = {
    page: fromTemplate(storePageSlugs.product),
    header: null,
    footer: null,
    path: "/products/linen-tee",
    store: {
      kind: "product",
      currency: "GBP",
      pricesIncludeTax: true,
      checkout: false,
      checkoutPreview: false,
      product,
    },
  };
  const membersPage: SitePage = {
    page: fromTemplate(membersHomePageSlug),
    header: null,
    footer: null,
    path: "/home",
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: path === "/home" ? membersPage : productPage,
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/store/products",
    (route) =>
      route.fulfill({
        json: {
          currency: "GBP",
          items: [],
          total: 0,
          next: null,
          sort: "manual",
          facets: { options: [], price: null },
        },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/community/preferences",
    (route) =>
      route.fulfill({
        json: {
          path: "/community",
          readOnly: false,
          email: {
            digest: "weekly",
            mentionEmails: true,
            replyEmails: true,
            eventEmails: true,
            messageEmails: true,
          },
          spaces: [],
          sending: true,
          suppressed: false,
        },
      }),
  );
  // Members' home's Email section asks these too; left unanswered, a
  // navigation away cuts them off, which WebKit reports as a page error.
  await page.route("**/api/comments/email-settings", (route) =>
    route.fulfill({
      json: {
        replyEmails: true,
        commentEmails: true,
        writes: false,
        sending: true,
      },
    }),
  );
  await page.route("**/api/community/notifications/count", (route) =>
    route.fulfill({ json: { count: 0 } }),
  );
  await page.route("**/api/members/home", (route) =>
    signedIn ? route.fulfill({ json: home }) : route.fulfill(unauthorised),
  );

  const summary = () => {
    const stars: ReviewList["summary"]["stars"] = [0, 0, 0, 0, 0];
    for (const each of state.listed)
      stars[each.rating - 1] = (stars[each.rating - 1] ?? 0) + 1;
    const count = state.listed.length;
    const total = state.listed.reduce((sum, each) => sum + each.rating, 0);
    return {
      count,
      average: count ? Math.round((total / count) * 10) / 10 : null,
      stars,
    };
  };
  await page.route(
    (url) => url.pathname === "/api/reviews/on/product/p1",
    (route) => {
      const request = route.request();
      if (request.method() === "GET")
        return route.fulfill({
          json: {
            target: tee,
            summary: summary(),
            reviews: state.listed,
          } satisfies ReviewList,
        });
      if (!signedIn) return route.fulfill(unauthorised);
      const input = request.postDataJSON() as { rating: number; body: string };
      state.posts.push(input);
      const made: MyReview = {
        id: "r_ada",
        rating: input.rating,
        body: input.body,
        author: "Ada L.",
        verified: bought,
        createdAt: now,
        target: tee,
        hidden: null,
        counts: true,
      };
      const { target: _, hidden: __, counts: ___, ...listed } = made;
      state.listed = [listed, ...state.listed];
      state.mine = [made];
      state.asks = state.asks.filter((ask) => ask.target.id !== tee.id);
      return route.fulfill({ status: 201, json: made });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/reviews/mine",
    (route) =>
      signedIn
        ? route.fulfill({
            json: {
              asks: state.asks,
              reviews: state.mine,
              emails: state.emails,
            } satisfies MyReviews,
          })
        : route.fulfill(unauthorised),
  );
  await page.route(
    (url) => url.pathname === "/api/reviews/mine/product/p1",
    (route) => {
      const mine = state.mine[0] ?? null;
      const can = signedIn && !mine;
      return route.fulfill({
        json: {
          target: tee,
          can,
          why: can ? null : mine ? "reviewed" : "signed-out",
          message: can ? null : "Sign in to leave a review.",
          review: mine,
        } satisfies ReviewStanding,
      });
    },
  );
  await page.route(
    (url) => /^\/api\/reviews\/asks\/[^/]+\/[^/]+\/dismiss$/.test(url.pathname),
    (route) => {
      const [, , , , kind, id] = new URL(route.request().url()).pathname.split(
        "/",
      );
      state.dismissed.push(`${kind}:${id}`);
      state.asks = state.asks.filter((ask) => ask.target.id !== id);
      return route.fulfill({ json: { ok: true } });
    },
  );
  await page.route("**/api/reviews/email-settings", (route) => {
    state.emails = (
      route.request().postDataJSON() as { emails: boolean }
    ).emails;
    return route.fulfill({ json: { emails: state.emails } });
  });
  return state;
}

test("a member is asked in their home, rates by keyboard, and the review shows on the product's page", async ({
  page,
}) => {
  const state = await site(page, { signedIn: true });
  await page.goto("/home");
  await expect(page.getByRole("heading", { name: "Reviews" })).toBeVisible(
    loaded,
  );
  const asks = page.getByRole("list", { name: "Waiting for your review" });
  await expect(asks.getByRole("listitem")).toHaveCount(2);
  const ask = asks.getByRole("listitem").filter({ hasText: "Linen tee" });
  await expect(ask).toContainText("How is Linen tee?");
  await expect(ask).toContainText("Bought this");
  expect(await overflowsSideways(page)).toBe(false);

  await ask.getByRole("button", { name: "Write a review" }).click();
  const form = ask.locator("form");
  const post = form.getByRole("button", { name: "Post review" });
  // Nothing picked yet: it says what's missing, and sends nothing.
  await post.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Pick a rating from 1 to 5 stars.",
  );
  expect(state.posts).toEqual([]);

  // The stars are a radio group: the arrow keys move through them.
  const rating = form.getByRole("group", { name: "Your rating" });
  const stars = rating.getByRole("radio");
  await expect(stars).toHaveCount(5);
  await stars.first().focus();
  await page.keyboard.press("Space");
  await expect(
    rating.getByRole("radio", { name: "1 star: Poor" }),
  ).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(
    rating.getByRole("radio", { name: "4 stars: Very good" }),
  ).toBeChecked();
  await expect(form.getByRole("alert")).toHaveCount(0);

  // A rating alone isn't enough.
  await post.click();
  await expect(form.getByRole("alert")).toHaveText("Add a few words about it.");
  const words = form.getByRole("textbox", { name: "A few words" });
  await words.fill("Lovely cloth. The sleeves run a little long.");
  await expect(form).toContainText(
    'Shown with your first name and "Bought this".',
  );
  expect(await overflowsSideways(page)).toBe(false);
  await page.screenshot({
    path: test.info().outputPath("reviews-members-home.png"),
    fullPage: true,
  });
  await post.click();

  // Asked once: the ask goes, and the review is among theirs.
  await expect(asks.getByRole("listitem")).toHaveCount(1);
  expect(state.posts).toEqual([
    { rating: 4, body: "Lovely cloth. The sleeves run a little long." },
  ]);
  const written = page.getByRole("list", { name: "Reviews you wrote" });
  await expect(written.getByRole("listitem")).toHaveCount(1);
  await expect(written).toContainText("Lovely cloth.");
  await expect(written.getByRole("img", { name: "4 out of 5" })).toBeVisible();
  await expect(
    written.getByRole("link", { name: "Linen tee" }),
  ).toHaveAttribute("href", "/products/linen-tee");

  // "Not now" takes the other ask away, and the section stays for theirs.
  await asks
    .getByRole("listitem")
    .filter({ hasText: "Pricing basics" })
    .getByRole("button", { name: "Not now" })
    .click();
  await expect(asks).toHaveCount(0);
  expect(state.dismissed).toEqual(["course:c1"]);
  // Review requests by email, off from here too.
  const emails = page.getByRole("checkbox", {
    name: "Email me when there's something to review",
  });
  await expect(emails).toBeChecked();
  await emails.uncheck();
  await expect(emails).not.toBeChecked();
  expect(state.emails).toBe(false);

  // On the product's page: both reviews, the count, the average and why.
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { name: "Linen tee", level: 1 }),
  ).toBeVisible();
  const section = page.locator("#reviews");
  await expect(section.getByRole("heading", { name: "Reviews" })).toBeVisible();
  await expect(section).toContainText("2 reviews");
  await expect(
    section.getByRole("img", { name: "4.5 out of 5" }),
  ).toBeVisible();
  const cards = section.getByRole("article");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("Lovely cloth.");
  await expect(cards.first()).toContainText("Ada L.");
  await expect(cards.first()).toContainText("Verified: Bought this");
  await expect(cards.nth(1)).toContainText("Sam R.");
  await expect(
    section.getByRole("list", { name: "Reviews by rating" }),
  ).toContainText("5 stars");
  // One each: no second invitation.
  await expect(
    section.getByRole("button", { name: "Write a review" }),
  ).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  await page.screenshot({
    path: test.info().outputPath("reviews-product.png"),
    fullPage: true,
  });
});

test("with no reviews a visitor sees no empty section, and a buyer is invited to write the first", async ({
  page,
}) => {
  await site(page, { signedIn: false, reviews: [] });
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { name: "Linen tee", level: 1 }),
  ).toBeVisible(loaded);
  await expect(page.locator("#reviews")).toHaveCount(0);
  await expect(page.getByText("No reviews yet")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Reviews" })).toHaveCount(0);
});

test("a buyer writes a product's first review from its page", async ({
  page,
}) => {
  const state = await site(page, { signedIn: true, reviews: [] });
  await page.goto("/products/linen-tee");
  const section = page.locator("#reviews");
  await expect(section).toContainText(
    "No reviews yet. Yours would be the first.",
    loaded,
  );
  await section.getByRole("button", { name: "Write a review" }).click();
  const form = section.locator("form");
  await form.getByRole("radio", { name: "5 stars: Excellent" }).check();
  await form.getByRole("textbox", { name: "A few words" }).fill("Just right.");
  // Cancel puts the button back; nothing was sent.
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toHaveCount(0);
  await section.getByRole("button", { name: "Write a review" }).click();
  await section.getByRole("radio", { name: "5 stars: Excellent" }).check();
  await section
    .getByRole("textbox", { name: "A few words" })
    .fill("Just right.");
  await section.getByRole("button", { name: "Post review" }).click();
  await expect(section.getByRole("article")).toHaveCount(1);
  await expect(section.getByRole("article")).toContainText("Just right.");
  await expect(section).toContainText("1 review");
  expect(state.posts).toEqual([{ rating: 5, body: "Just right." }]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a review request's page opens the thing's form, and its link stops the emails", async ({
  page,
}) => {
  const state = await site(page, { signedIn: true });
  await page.goto("/account/reviews?of=product%3Ap1");
  await expect(
    page.getByRole("heading", { name: "Your reviews", level: 1 }),
  ).toBeVisible(loaded);
  const form = page.locator("form").first();
  await expect(form).toContainText("Review Linen tee");
  await form.getByRole("radio", { name: "3 stars: Good" }).check();
  await form.getByRole("textbox", { name: "A few words" }).fill("It's fine.");
  await form.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByText("Thanks. Your review is up.")).toBeVisible();
  expect(state.posts).toEqual([{ rating: 3, body: "It's fine." }]);
  // The other thing they're asked about is here too.
  await expect(page.getByText("You finished Pricing basics.")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  const sent: unknown[] = [];
  await page.route("**/api/reviews/requests", (route) => {
    const input = route.request().postDataJSON() as { on?: boolean };
    sent.push(input);
    return route.fulfill({ json: { on: input.on === true } });
  });
  await page.goto("/email/review-requests?token=user_e2e.0123456789abcdef");
  await expect(
    page.getByRole("heading", { name: "Review requests are off" }),
  ).toBeVisible();
  expect(sent).toEqual([{ token: "user_e2e.0123456789abcdef", on: false }]);
  await page.getByRole("button", { name: "Turn them back on" }).click();
  await expect(
    page.getByRole("heading", { name: "Review requests are back on" }),
  ).toBeVisible();
  // A link cut short says so, and asks for nothing.
  await page.goto("/email/review-requests?token=short");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
  expect(sent).toHaveLength(2);
});

/* The editor ---------------------------------------------------------------- */

test("the Reviews block is in Insert, and its Style panel picks what it shows", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert and Layers panels need a wide screen",
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  const saved = {
    draft: {
      id: "page_pricing",
      slug: "pricing-page",
      title: "Pricing",
      description: "",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null as string | null,
      updatedAt: now,
      updatedBy: "user_e2e",
      content: starterPageContent("Pricing") as PageContent,
    },
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [saved.draft], folderPasswords: [] } }),
  );
  await page.route(`**/api/admin/pages/${saved.draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      saved.draft = { ...saved.draft, ...route.request().postDataJSON() };
    return route.fulfill({ json: saved.draft });
  });
  await page.route("**/api/admin/reviews/targets", (route) =>
    route.fulfill({
      json: {
        targets: [
          {
            kind: "community",
            id: "community",
            title: "The community",
            path: "/community",
          },
          tee,
          basics,
        ],
      },
    }),
  );
  await page.goto(`/admin/pages/${saved.draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved", loaded);
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();

  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByText("Marketing", { exact: true })).toBeVisible();
  // Marketing's Reviews: the Product group's (PRD 156) comes before it.
  await page
    .getByRole("button", { name: /^Reviews$/ })
    .last()
    .click();
  // The canvas draws sample reviews, and says they're samples.
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByRole("note")).toContainText("Sample reviews.");
  await expect(canvas.getByRole("article").first()).toContainText("Sam R.");
  await expect(canvas.getByRole("article")).toHaveCount(6);

  const panel = page.getByRole("complementary", { name: "Style" });
  const of = panel.getByRole("combobox", { name: "Reviews of" });
  await expect(of).toContainText("This page's product or course");
  await of.click();
  await expect(
    page.getByRole("option", { name: "The community" }),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: "Pricing basics" }),
  ).toBeVisible();
  await page.getByRole("option", { name: "Linen tee" }).click();
  await expect(of).toContainText("Linen tee");
  const many = panel.getByRole("textbox", { name: "How many" });
  await many.fill("3");
  await many.press("Enter");
  await expect(canvas.getByRole("article")).toHaveCount(3);

  await expect(page.getByRole("status")).toHaveText("Saved");
  const blocks = Object.values(saved.draft.content).filter(
    (node) => node.type.resolvedName === "Reviews",
  );
  expect(blocks).toHaveLength(1);
  expect(blocks[0]?.props).toMatchObject({
    of: "product:p1",
    heading: "Reviews",
    limit: 3,
    layout: "list",
    showSummary: true,
    allowWriting: true,
  });
});

/* Admin → Reviews ----------------------------------------------------------- */

const adminReview = (over: Partial<AdminReview> = {}): AdminReview => ({
  id: "r_sam",
  target: tee,
  rating: 5,
  body: "Soft, and it kept its shape after a wash.",
  author: { id: "user_sam", name: "Sam Rivera", email: "sam@example.com" },
  verified: bought,
  state: "visible",
  hidden: null,
  createdAt: "2026-11-28T09:00:00.000Z",
  ...over,
});

async function admin(page: Page, role = "admin") {
  const state = {
    reviews: [
      adminReview(),
      adminReview({
        id: "r_jo",
        target: basics,
        rating: 2,
        body: "Call Dana on 07700 900123, she runs it.",
        author: { id: "user_jo", name: "Jo Mensah", email: "jo@example.com" },
        verified: finished,
      }),
    ],
    queries: [] as string[],
    hides: [] as unknown[],
    shows: [] as string[],
    settings: {
      askAfterDays: 7,
      memberDays: 30,
      askByEmail: true,
    } as ReviewSettings,
    saves: [] as unknown[],
  };
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not found" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/reviews",
    (route) => {
      const query = new URL(route.request().url()).searchParams;
      state.queries.push(query.toString());
      const scoped = state.reviews.filter(
        (each) =>
          (!query.get("kind") || each.target.kind === query.get("kind")) &&
          (!query.get("target") || each.target.id === query.get("target")),
      );
      const listed = scoped.filter(
        (each) => !query.get("state") || each.state === query.get("state"),
      );
      const count = (of: AdminReview["state"]) =>
        scoped.filter((each) => each.state === of).length;
      return route.fulfill({
        json: {
          reviews: listed,
          total: listed.length,
          page: 1,
          pageSize: 50,
          counts: {
            visible: count("visible"),
            hidden: count("hidden"),
            unverified: count("unverified"),
          },
          targets: [
            { ...basics, reviews: 1 },
            { ...tee, reviews: 1 },
          ],
        } satisfies AdminReviews,
      });
    },
  );
  await page.route(
    (url) => /^\/api\/admin\/reviews\/[^/]+\/hide$/.test(url.pathname),
    (route) => {
      const request = route.request();
      const id = new URL(request.url()).pathname.split("/")[4] ?? "";
      const hiding = request.method() === "POST";
      if (hiding) state.hides.push({ id, ...request.postDataJSON() });
      else state.shows.push(id);
      state.reviews = state.reviews.map((each) =>
        each.id !== id
          ? each
          : hiding
            ? {
                ...each,
                state: "hidden" as const,
                hidden: {
                  at: now,
                  reason: (request.postDataJSON() as { reason: string }).reason,
                  by: "Grace Hopper",
                },
              }
            : { ...each, state: "visible" as const, hidden: null },
      );
      return route.fulfill({
        json: state.reviews.find((each) => each.id === id),
      });
    },
  );
  await page.route("**/api/admin/reviews/settings", (route) => {
    if (route.request().method() === "PUT") {
      state.saves.push(route.request().postDataJSON());
      state.settings = {
        ...state.settings,
        ...(route.request().postDataJSON() as Partial<ReviewSettings>),
      };
    }
    return route.fulfill({ json: state.settings });
  });
  return state;
}

test("an admin filters reviews, hides one with a reason and shows it again", async ({
  page,
}) => {
  const state = await admin(page);
  await page.goto("/admin/reviews");
  const list = page.getByRole("list", { name: "Reviews" });
  await expect(list.getByRole("listitem")).toHaveCount(2, loaded);
  const jos = list.getByRole("listitem").filter({ hasText: "Jo Mensah" });
  await expect(jos).toContainText("jo@example.com");
  await expect(jos).toContainText("Finished the course");
  await expect(jos).toContainText("Visible");
  expect(await overflowsSideways(page)).toBe(false);

  // By thing, in the address.
  await page
    .getByRole("combobox", { name: "What it's of" })
    .selectOption({ label: "Pricing basics (1)" });
  await expect(page).toHaveURL(/of=course%3Ac1/);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(state.queries.at(-1)).toContain("kind=course");
  expect(state.queries.at(-1)).toContain("target=c1");

  // Hide asks for a reason before it does anything.
  await jos.getByRole("button", { name: "Hide", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Hide this review?" });
  await expect(dialog).toContainText("Jo Mensah is told, with your reason");
  const confirm = dialog.getByRole("button", { name: "Hide review" });
  await expect(confirm).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "Reason" })
    .fill("Gives someone's phone number");
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  expect(state.hides).toEqual([
    { id: "r_jo", reason: "Gives someone's phone number" },
  ]);
  await expect(jos).toContainText("Hidden by Grace Hopper");
  await expect(jos).toContainText("Gives someone's phone number");
  // Its words are as they were: hiding never edits.
  await expect(jos).toContainText("Call Dana on 07700 900123");
  await page.screenshot({ path: test.info().outputPath("admin-reviews.png") });

  // By state, in the address.
  await page
    .getByRole("combobox", { name: "State" })
    .selectOption({ label: "Hidden (1)" });
  await expect(page).toHaveURL(/state=hidden/);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "State" })).toHaveValue(
    "hidden",
  );
  expect(await overflowsSideways(page)).toBe(false);

  await jos.getByRole("button", { name: "Show again" }).click();
  expect(state.shows).toEqual(["r_jo"]);
  // No longer hidden, so it leaves this filter.
  await expect(page.getByText("No reviews match.")).toBeVisible();
});

test("an admin sets when buyers are asked and how long members wait", async ({
  page,
}) => {
  const state = await admin(page);
  await page.goto("/admin/reviews?view=settings");
  await expect(
    page.getByRole("heading", { name: "Review settings" }),
  ).toBeVisible(loaded);
  const ask = page.getByRole("spinbutton", {
    name: "Ask a buyer this many days after their order is paid",
  });
  await expect(ask).toHaveValue("7");
  await ask.fill("14");
  await page
    .getByRole("spinbutton", {
      name: "A member can review the community after this many days in it",
    })
    .fill("60");
  await page.getByRole("switch", { name: "Also ask by email" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(state.saves).toEqual([
    { askAfterDays: 14, memberDays: 60, askByEmail: false },
  ]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("the read-only account reads the list and can't hide", async ({
  page,
}) => {
  await admin(page, "viewer");
  await page.goto("/admin/reviews");
  const list = page.getByRole("list", { name: "Reviews" });
  await expect(list.getByRole("listitem")).toHaveCount(2, loaded);
  await expect(page.getByRole("button", { name: "Hide" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show again" })).toHaveCount(0);
});
