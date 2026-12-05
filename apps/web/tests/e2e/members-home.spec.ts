import { expect, type Page, test } from "@playwright/test";
import {
  type AuthMethods,
  type CommunityOverview,
  type CommunityPreferences,
  type MembersHome,
  type MembersHomeSettings,
  type MembersHomeSite,
  membersHomePageSlug,
  type SitePage,
  siteTemplate,
  type TemplatePage,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Members' home (PRD 101, part A), against a stubbed API. A member who
// signs in from a site page lands on their home (or back on the page, as
// the owner chooses) and sees each section that has something in it, the
// Continue card first; Cancel membership takes two steps and goes to
// Stripe's portal through billing's route; a new member sees what the site
// offers; a signed-out visitor is asked to sign in and comes back. Nothing
// spills sideways on a phone. Whose data the home holds, the download
// links and the billing rules are tested against a database in apps/server.
const now = "2026-12-02T09:00:00.000Z";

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
// A site page with the template's footer, whose links include Sign in.
const aboutPage: SitePage = {
  page: templatePage({
    slug: "about-us",
    title: "About us",
    description: "",
    sections: [
      {
        block: "Article",
        props: { markdown: "# About us\n\nWe make tools for challengers." },
      },
    ],
  }),
  header: null,
  footer: fromTemplate("site-footer"),
};
const membersPage: SitePage = {
  page: fromTemplate(membersHomePageSlug),
  header: null,
  footer: null,
  path: "/home",
};

const email = "ada@example.com";
const fullHome: MembersHome = {
  path: "/home",
  member: { name: "Ada Lovelace", email },
  continue: {
    course: {
      id: "course_growth",
      title: "Growth for challengers",
      path: "/courses/growth",
      cover: null,
    },
    lesson: {
      id: "lesson_2",
      title: "Price on value",
      path: "/courses/growth/price",
      number: 2,
      minutes: 9,
    },
    seconds: 252,
    lessons: 6,
    done: 1,
  },
  courses: [
    {
      id: "course_growth",
      slug: "growth",
      title: "Growth for challengers",
      summary: "Win the right customer.",
      cover: null,
      path: "/courses/growth",
      lessons: 6,
      done: 1,
      completedAt: null,
      resume: {
        path: "/courses/growth/price",
        title: "Price on value",
        seconds: 252,
      },
    },
  ],
  included: [
    {
      id: "course_retention",
      slug: "retention",
      title: "Retention that lasts",
      summary: "Keep the customers you won.",
      cover: null,
      path: "/courses/retention",
      lessons: 4,
      done: 0,
      completedAt: null,
      resume: null,
    },
  ],
  downloads: [
    {
      title: "The pricing workbook (PDF)",
      url: "http://127.0.0.1/api/store/downloads/token_ada",
      expiresAt: "2026-12-09T09:00:00.000Z",
      from: "order",
      orderNumber: 1042,
    },
  ],
  membership: {
    organization: { id: "org_ada", name: "Ada's workspace" },
    canManage: true,
    plan: "pro",
    status: "active",
    renewsAt: "2027-01-02T09:00:00.000Z",
    endsAt: null,
    trialEndsAt: null,
    paymentFailed: false,
    includes: ["Growth for challengers", "Retention that lasts"],
    manage: true,
    cancel: true,
    upgrades: [],
  },
  orders: [
    {
      id: "order_1042",
      number: 1042,
      status: "paid",
      stage: "fulfilled",
      currency: "usd",
      total: 2900,
      amountRefunded: 0,
      items: 1,
      title: "The pricing workbook (PDF)",
      image: null,
      paidAt: "2026-11-29T09:00:00.000Z",
      createdAt: "2026-11-29T09:00:00.000Z",
    },
  ],
  email: {
    address: email,
    verified: true,
    status: "confirmed",
    topics: null,
    available: [
      { id: "topic_pricing", slug: "pricing", name: "Pricing" },
      { id: "topic_retention", slug: "retention", name: "Retention" },
    ],
  },
  offers: { courses: [], products: [], newsletter: false },
};
const emptyHome: MembersHome = {
  ...fullHome,
  member: { name: "Bo", email: "bo@example.com" },
  continue: null,
  courses: [],
  included: [],
  downloads: [],
  membership: null,
  orders: [],
  email: {
    address: "bo@example.com",
    verified: true,
    status: null,
    topics: null,
    available: [],
  },
  offers: {
    courses: [
      {
        id: "course_free",
        slug: "first-steps",
        title: "First steps",
        summary: "Start here.",
        cover: null,
        access: {
          free: true,
          email: false,
          plans: [],
          feature: null,
          level: null,
        },
        totals: { modules: 1, lessons: 3, minutes: 20, previews: 0 },
      },
    ],
    products: [
      {
        id: "product_kit",
        title: "The launch kit",
        path: "/shop/launch-kit",
        image: null,
        price: 1900,
        currency: "usd",
      },
    ],
    newsletter: true,
  },
};

const session = (name: string, address: string, role = "user") => ({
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
    name,
    email: address,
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

// The community (PRD 102), moved to /talk, with a space Ada can read.
const community: CommunityOverview = {
  path: "/talk",
  signedIn: true,
  readOnly: false,
  groups: [],
  spaces: [
    {
      id: "space_general",
      slug: "general",
      name: "General",
      emoji: "💬",
      description: "",
      type: "discussion",
      groupId: null,
      open: true,
      lock: null,
      canPost: true,
      postNote: null,
      moderator: false,
      unread: 0,
      slowModeSeconds: 0,
      join: null,
    },
  ],
  freshCount: 0,
  queue: null,
  lastVisitAt: null,
  join: null,
};

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/**
 * The site, the pages API and the session, stubbed: `home` is the member's
 * own home once they're signed in. `ready` is whether members' home's page
 * is there and published; `role` is the account's (staff open the app).
 */
async function site(
  page: Page,
  {
    home,
    signedIn,
    landing = "home",
    ready = true,
    role = "user",
    emailOff = false,
  }: {
    home: MembersHome;
    signedIn: boolean;
    emailOff?: boolean;
    landing?: MembersHomeSettings["landing"];
    ready?: boolean;
    role?: string;
  },
) {
  let member = signedIn;
  const account = () => session(home.member.name, home.member.email, role);
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  const methods: AuthMethods = {
    magicLink: false,
    passkey: false,
    twoFactor: false,
    social: [],
    emailVerification: !emailOff,
    passwordReset: true,
  };
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({ json: methods }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    member
      ? route.fulfill({ json: account() })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/auth/sign-in/email", (route) => {
    member = true;
    return route.fulfill({
      json: { redirect: false, token: "token_e2e", user: account().user },
    });
  });
  const settings: MembersHomeSite = { path: "/home", landing, ready };
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: path === "/home" ? membersPage : aboutPage,
      });
    },
  );
  // No community spaces to read unless a test says otherwise.
  await page.route(
    (url) => url.pathname === "/api/community/preferences",
    (route) =>
      route.fulfill({
        json: {
          path: "/talk",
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
        } satisfies CommunityPreferences,
      }),
  );
  await page.route("**/api/members/home", (route) =>
    member
      ? route.fulfill({ json: home })
      : route.fulfill({
          status: 401,
          json: { error: { code: "UNAUTHORIZED", message: "Sign in" } },
        }),
  );
}

async function signInFromFooter(page: Page) {
  await page.goto("/about-us");
  await expect(page.getByText("We make tools for challengers.")).toBeVisible();
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Sign in", exact: true })
    .click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a member who signs in from the site lands on their home, Continue first", async ({
  page,
}, testInfo) => {
  await site(page, { home: fullHome, signedIn: false });
  await page.route(
    (url) => url.pathname === "/api/community",
    (route) => route.fulfill({ json: community }),
  );
  // The community's digest (PRD 102, part A2), chosen here too.
  let preferences: CommunityPreferences = {
    path: "/talk",
    readOnly: false,
    email: {
      digest: "weekly",
      mentionEmails: true,
      replyEmails: true,
      eventEmails: true,
      messageEmails: true,
    },
    spaces: community.spaces.map(({ id, slug, name, emoji }) => ({
      id,
      slug,
      name,
      emoji,
      app: "mentions",
      email: "mentions",
    })),
    sending: true,
    suppressed: false,
  };
  const digestSaves: unknown[] = [];
  await page.route(
    (url) => url.pathname === "/api/community/preferences",
    (route) => {
      const request = route.request();
      if (request.method() === "PUT") {
        const input = request.postDataJSON() as {
          email: Partial<CommunityPreferences["email"]>;
        };
        digestSaves.push(input);
        preferences = {
          ...preferences,
          email: { ...preferences.email, ...input.email },
        };
      }
      return route.fulfill({ json: preferences });
    },
  );
  await signInFromFooter(page);
  await expect(page).toHaveURL(/\/home$/);
  await expect(
    page.getByRole("heading", { name: "Welcome, Ada", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the app" })).toBeVisible();
  // The community, at the address it was moved to.
  await expect(
    page
      .getByRole("navigation", { name: "Your account" })
      .getByRole("link", { name: "Community" }),
  ).toHaveAttribute("href", "/talk");

  // Continue: the lesson, and where the video stopped.
  const resume = page.getByRole("link", { name: /Pick up where you left off/ });
  await expect(resume).toHaveAttribute("href", "/courses/growth/price");
  await expect(resume).toContainText("Lesson 2: Price on value");
  await expect(resume).toContainText("Resume at 4:12");
  await expect(
    resume.getByRole("progressbar", { name: "1 of 6 lessons done" }),
  ).toBeVisible();

  // Each section with something in it.
  await expect(
    page.getByRole("heading", { name: "Your courses", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Included in your plan" }),
  ).toBeVisible();
  await expect(page.getByText("Retention that lasts").first()).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Downloads", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Download", exact: true }),
  ).toHaveAttribute("href", fullHome.downloads[0]?.url ?? "");
  await expect(page.getByText(/Link works until/)).toBeVisible();
  await expect(page.getByText("Pro plan")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Manage billing" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel membership" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Orders", level: 2 }),
  ).toBeVisible();
  await expect(page.getByText("#1042").first()).toBeVisible();
  await expect(page.getByText(`Sent to ${email}`)).toBeVisible();
  // Its choices are small controls beside one-line labels, not stretched
  // by the site's bare full-width form controls.
  const everyIssue = page.getByRole("radio", { name: "Every issue" });
  await expect(everyIssue).toBeChecked();
  expect((await everyIssue.boundingBox())?.width ?? 0).toBeLessThan(30);
  const label = await page
    .locator("label", { has: everyIssue })
    .evaluate((element) => element.getBoundingClientRect().height);
  expect(label).toBeLessThan(60);
  // Not the empty state's offers.
  await expect(page.getByRole("heading", { name: "Start here" })).toHaveCount(
    0,
  );
  // The community digest, with a way to the rest of its settings.
  await expect(page.getByText("The community digest")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Every week" })).toBeChecked();
  await page.getByRole("radio", { name: "Every day" }).click();
  await expect
    .poll(() => digestSaves)
    .toEqual([{ email: { digest: "daily" } }]);
  await expect(page.getByRole("radio", { name: "Every day" })).toBeChecked();
  await expect(
    page.getByRole("link", { name: "Mentions, replies and each space" }),
  ).toHaveAttribute("href", "/talk/settings");

  // On a phone it reads like an app: the Continue card, full width, first.
  const card = await resume.boundingBox();
  const courses = await page
    .getByRole("heading", { name: "Your courses", level: 2 })
    .boundingBox();
  expect(card && courses && card.y < courses.y).toBe(true);
  if (testInfo.project.name === "mobile") {
    const width = page.viewportSize()?.width ?? 0;
    expect(card?.width ?? 0).toBeGreaterThan(width * 0.85);
  }
  expect(await overflowsSideways(page)).toBe(false);
});

test("the owner can send members back to the page they signed in from", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: false, landing: "back" });
  await signInFromFooter(page);
  await expect(page).toHaveURL(/\/about-us$/);
});

test("until members' home's page is there and published, a sign-in from the site opens the app", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: false, ready: false });
  await signInFromFooter(page);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an admin or the demo account signing in from the site opens the app", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: false, role: "admin" });
  await signInFromFooter(page);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a social, magic-link or SSO sign-in from the site lands once it's known who signed in", async ({
  page,
}) => {
  // Where such a sign-in comes back to: a member lands on their home.
  await site(page, { home: fullHome, signedIn: true });
  await page.goto("/sign-in/done?from=%2Fabout-us");
  await expect(page).toHaveURL(/\/home$/);
  await expect(
    page.getByRole("heading", { name: "Welcome, Ada", level: 1 }),
  ).toBeVisible();
});

test("staff coming back from a social, magic-link or SSO sign-in open the app", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: true, role: "viewer" });
  await page.goto("/sign-in/done?from=%2Fabout-us");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("cancelling takes two steps and opens Stripe's cancel page through billing", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: true });
  const asked: unknown[] = [];
  await page.route("**/api/organizations/org_ada/billing/portal", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: { url: "https://billing.stripe.com/p/session/test_e2e" },
    });
  });
  await page.route("https://billing.stripe.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Stripe portal</h1>" }),
  );
  await page.goto("/home");
  const cancel = page.getByRole("button", { name: "Cancel membership" });
  await cancel.click();
  const confirm = page.getByRole("region", { name: "Cancel membership" });
  await expect(confirm).toContainText("You'll confirm on Stripe's page next.");
  // Changing their mind leaves it as it was.
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(confirm).toHaveCount(0);
  expect(asked).toEqual([]);
  await cancel.click();
  expect(await overflowsSideways(page)).toBe(false);
  await page
    .getByRole("region", { name: "Cancel membership" })
    .getByRole("button", { name: "Continue to cancel" })
    .click();
  await expect(page).toHaveURL(/billing\.stripe\.com/);
  expect(asked).toEqual([{ returnPath: "/home", flow: "cancel" }]);
});

test("a new member sees what the site offers, and nothing spills on a phone", async ({
  page,
}) => {
  await site(page, { home: emptyHome, signedIn: true });
  await page.goto("/home");
  await expect(
    page.getByRole("heading", { name: "Welcome, Bo", level: 1 }),
  ).toBeVisible();
  // Said once, by Start here, which comes straight after the welcome.
  await expect(page.getByText(/Nothing here yet/)).toHaveCount(1);
  const start = page.getByRole("heading", { name: "Start here", level: 2 });
  await expect(start).toBeVisible();
  const startTop = (await start.boundingBox())?.y ?? 0;
  const profileTop =
    (
      await page
        .getByRole("heading", { name: "Profile", level: 2 })
        .boundingBox()
    )?.y ?? 0;
  expect(startTop).toBeLessThan(profileTop);
  await expect(page.getByRole("link", { name: /First steps/ })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Read the newsletter/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /The launch kit/ }),
  ).toBeVisible();
  // No empty sections.
  for (const name of ["Your courses", "Downloads", "Membership", "Orders"])
    await expect(page.getByRole("heading", { name, level: 2 })).toHaveCount(0);
  // The newsletter: one button to subscribe.
  await expect(page.getByRole("button", { name: "Subscribe" })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("with email off, an unverified member isn't sent to look for an email", async ({
  page,
}) => {
  await site(page, {
    home: { ...emptyHome, email: { ...emptyHome.email, verified: false } },
    signedIn: true,
    emailOff: true,
  });
  await page.goto("/home");
  await expect(
    page.getByText(/This site isn't sending email yet/),
  ).toBeVisible();
  await expect(page.getByText(/The link is in the email we sent/)).toHaveCount(
    0,
  );
});

test("a signed-out visitor is asked to sign in and comes back to members' home", async ({
  page,
}) => {
  await site(page, { home: fullHome, signedIn: false });
  await page.goto("/home");
  await expect(
    page.getByRole("heading", { name: "Your members' home", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }).first(),
  ).toHaveAttribute("href", "/sign-in?redirect=%2Fhome");
  await expect(page.getByRole("heading", { name: "Downloads" })).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});
