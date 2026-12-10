import { expect, type Page, test } from "@playwright/test";
import {
  type AdminRecommendation,
  type Archive,
  coursePath,
  formatPrice,
  type GrowOverview,
  type NewsletterRevenueReport,
  newsletterPageSlugs,
  type OverlaySettings,
  overlaySettingsOf,
  overlayStarterContent,
  overlayStarterForm,
  type PublicPost,
  type PublicRecommendation,
  type ReferralPage,
  recommendationHost,
  recommendationHref,
  type SiteNewsletter,
  type SiteOverlay,
  type SitePage,
  siteTemplate,
  starterPageContent,
  templateContent,
  type WelcomeEmail,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Growing the newsletter (PRD 100, part B), against a stubbed API. A
// visitor who lands on a subscriber's link keeps its code for the visit
// and sends it with the signup, and the "Sent by a friend" starter greets
// only them. A subscriber's referral page: a bad link says so; a good one
// copies the link, counts only their own friends and claims a course. An
// admin, while sending is off: Grow says so, a welcome email is edited and
// tested with its place in the URL, referrals turn on, and milestones are
// added and deleted; a viewer sees the counts and can change nothing.
// Analytics → Newsletter credits posts last or first touch, the choice in
// the URL. Part C2: the archive lists recommended newsletters through this
// site's counting link, and the first few show under a signup once it's
// done; an admin adds, reorders and removes them in Grow, and a viewer only
// reads them. Counting, refusals, rewards granted once, the welcome queue,
// revenue and recommendation clicks are tested against a database in
// apps/server.
const now = "2026-12-01T10:00:00.000Z";
const friend = "abc23xyz9k";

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

/** A tile's figure, by the label above it. */
const tile = (page: Page, label: string) =>
  page.locator(`span:text-is("${label}") + span`);

// --- A visitor --------------------------------------------------------

const post: PublicPost = {
  id: "post_renewal",
  slug: "renewal-notes",
  title: "Notes from our first renewal season",
  subtitle: "",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: false,
  readingMinutes: 4,
  body: "Renewal emails went out **thirty days** early this year.",
  paidBody: null,
  sealed: null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};
const archive: Archive = {
  posts: [
    {
      slug: post.slug,
      title: post.title,
      subtitle: post.subtitle,
      cover: null,
      authors: [],
      topics: [],
      publishedAt: post.publishedAt,
      paid: false,
      readingMinutes: post.readingMinutes,
    },
  ],
  topics: [],
  matching: 1,
};

function sitePage(
  slug: string,
  path: string,
  newsletter: SiteNewsletter,
): SitePage {
  const template = siteTemplate.find((entry) => entry.slug === slug);
  if (!template) throw new Error(`No template page ${slug}`);
  return {
    page: {
      slug: template.slug,
      title: template.title,
      description: template.description,
      content: templateContent(template),
      publishedAt: now,
    },
    header: null,
    footer: null,
    path,
    newsletter,
  };
}

async function signedOut(page: Page) {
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
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

test("a friend's link is kept for the visit and sent with the signup", async ({
  page,
}) => {
  await signedOut(page);
  const archivePage = sitePage(newsletterPageSlugs.archive, "/newsletter", {
    kind: "archive",
    archive,
  });
  const postPage = sitePage(
    newsletterPageSlugs.post,
    `/newsletter/${post.slug}`,
    { kind: "post", post, preview: false },
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: path === `/newsletter/${post.slug}` ? postPage : archivePage,
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/newsletter/archive",
    (route) => route.fulfill({ json: archive }),
  );
  const signups: Record<string, unknown>[] = [];
  await page.route("**/api/audience/subscribe", (route) => {
    signups.push(route.request().postDataJSON());
    return route.fulfill({ json: { result: "sent" } });
  });

  // The link lands on the archive; the reader opens a post, then signs up.
  await page.goto(`/newsletter?friend=${friend}`);
  await page.getByRole("link", { name: post.title }).click();
  await expect(page).toHaveURL(new RegExp(`/newsletter/${post.slug}$`));
  const signup = page.locator(".nl-signup-block");
  await signup.getByLabel("Email address").fill("friend@example.com");
  await signup.getByRole("button", { name: "Subscribe" }).click();
  await expect
    .poll(() => signups)
    .toEqual([
      expect.objectContaining({
        email: "friend@example.com",
        source: "newsletter-post",
        referral: friend,
      }),
    ]);
  await expect(signup.getByText("Check your inbox")).toBeVisible();
});

// Made up, on example domains: no real newsletter.
const recommended: AdminRecommendation[] = [
  {
    id: "rec_margin",
    name: "Margin Notes Weekly",
    url: "https://margin.example.com",
    description: "One pricing teardown every Friday.",
    image: "",
    position: 0,
    clicks: 14,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "rec_batch",
    name: "The Small Batch Letter",
    url: "https://www.smallbatch.example.org/subscribe",
    description: "",
    image: "",
    position: 1,
    clicks: 3,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "rec_desk",
    name: "Support Desk Diaries",
    url: "https://desk.example.net",
    description: "What a five-person support team learns each week.",
    image: "",
    position: 2,
    clicks: 0,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "rec_ledger",
    name: "Ledger Lines",
    url: "https://ledger.example.com",
    description: "",
    image: "",
    position: 3,
    clicks: 1,
    createdAt: now,
    updatedAt: now,
  },
];
const publicOf = (row: AdminRecommendation): PublicRecommendation => ({
  id: row.id,
  name: row.name,
  description: row.description,
  image: row.image,
  host: recommendationHost(row.url),
  href: recommendationHref(row.id),
});

test("the archive lists recommended newsletters through the counting link, and the first few show once someone subscribes", async ({
  page,
}) => {
  await signedOut(page);
  const archivePage = sitePage(newsletterPageSlugs.archive, "/newsletter", {
    kind: "archive",
    archive,
  });
  const postPage = sitePage(
    newsletterPageSlugs.post,
    `/newsletter/${post.slug}`,
    { kind: "post", post, preview: false },
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: path === `/newsletter/${post.slug}` ? postPage : archivePage,
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/newsletter/recommendations",
    (route) =>
      route.fulfill({
        json: { recommendations: recommended.map(publicOf) },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/newsletter/archive",
    (route) => route.fulfill({ json: archive }),
  );
  await page.route("**/api/audience/subscribe", (route) =>
    route.fulfill({ json: { result: "sent" } }),
  );

  await page.goto("/newsletter");
  await expect(
    page.getByRole("heading", { name: "Newsletters we read" }),
  ).toBeVisible();
  const list = page.locator(".nl-recs-block");
  await expect(list.getByRole("listitem")).toHaveCount(4);
  const margin = list.getByRole("link", { name: /Margin Notes Weekly/ });
  await expect(margin).toHaveAttribute(
    "href",
    "/api/newsletter/recommendations/rec_margin/go",
  );
  await expect(margin).toHaveAttribute("target", "_blank");
  await expect(list.getByText("smallbatch.example.org")).toBeVisible();
  await expect(
    list.getByText("One pricing teardown every Friday."),
  ).toBeVisible();
  // Real ones aren't marked as samples.
  await expect(list.getByText("Sample", { exact: true })).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);

  // Under the post's signup, once it's done: the first three only.
  await page.getByRole("link", { name: post.title }).click();
  const signup = page.locator(".nl-signup-block");
  await expect(
    signup.getByText("While you wait, newsletters we read"),
  ).toHaveCount(0);
  await signup.getByLabel("Email address").fill("reader@example.com");
  await signup.getByRole("button", { name: "Subscribe" }).click();
  await expect(signup.getByText("Check your inbox")).toBeVisible();
  const after = signup.getByRole("region", {
    name: "While you wait, newsletters we read",
  });
  await expect(after.getByRole("listitem")).toHaveCount(3);
  await expect(after.getByRole("link", { name: /Ledger Lines/ })).toHaveCount(
    0,
  );
  expect(await overflowsSideways(page)).toBe(false);
});

test("the “Sent by a friend” starter greets only a referral link, and its signup carries the code", async ({
  page,
}) => {
  await signedOut(page);
  const formId = "form_friend";
  const content = overlayStarterContent("sent-by-a-friend", {
    title: "Sent by a friend",
    formId,
  });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  // Its own rule kept; shown after a second, every time, for the test.
  const settings: OverlaySettings = {
    ...start,
    pages: { show: "all", include: [], exclude: [] },
    triggers: { ...start.triggers, delay: 1 },
    frequency: { ...start.frequency, cap: "always", stopWhen: "never" },
  };
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  const overlay: SiteOverlay = {
    id: "page_friend",
    name: "sent-by-a-friend",
    title: "Sent by a friend",
    settings,
    content,
    targeted: true,
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "offers",
            title: "Offers",
            description: "",
            content: starterPageContent("Offers"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          overlays: [overlay],
        },
      }),
  );
  await page.route(`**/api/forms/${formId}`, (route) =>
    route.fulfill({
      json: {
        id: formId,
        slug: formId,
        status: "live",
        definition: overlayStarterForm("sent-by-a-friend"),
        turnstileSiteKey: null,
      },
    }),
  );
  const sent: Record<string, unknown>[] = [];
  await page.route(`**/api/forms/${formId}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });

  const box = page.locator(".site-overlay-box");
  // Without the code in the address, it stays away.
  await page.goto("/offers");
  await expect(page.getByRole("heading", { name: "Offers" })).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(box).toHaveCount(0);

  await page.goto(`/offers?friend=${friend}`);
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(box).toContainText("A friend thought you'd like this");
  await box.getByRole("textbox", { name: "Email" }).fill("friend@example.com");
  await box.getByRole("checkbox").check();
  await box.getByRole("button", { name: "Subscribe" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({
    overlay: overlay.id,
    referral: friend,
    answers: { email: "friend@example.com", consent: true },
  });
  await expect(box.getByText("Check your inbox")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- A subscriber's own page --------------------------------------------

const token = "ref_token_0123456789abcdef";
const referralPage: ReferralPage = {
  email: "reader@example.com",
  on: true,
  link: `https://example.com/newsletter?friend=${friend}`,
  confirmed: 3,
  pending: 1,
  milestones: [
    {
      id: "reward_month",
      referrals: 1,
      kind: "coupon",
      title: "A month of Pro",
      unlocked: true,
      message: "Thanks for passing it on.",
      download: null,
      code: "FRIEND-MONTH",
      course: null,
    },
    {
      id: "reward_course",
      referrals: 3,
      kind: "course",
      title: "Launch in a week",
      unlocked: true,
      message: null,
      download: null,
      code: null,
      course: {
        title: "Launch in a week",
        slug: "launch-in-a-week",
        claimed: false,
      },
    },
    {
      id: "reward_teardown",
      referrals: 10,
      kind: "download",
      title: "The pricing teardown",
      unlocked: false,
      message: null,
      download: null,
      code: null,
      course: null,
    },
  ],
};

test("a referral link that isn't valid says so; a good one copies the link, counts and claims a course", async ({
  page,
}) => {
  await signedOut(page);
  // The clipboard, recorded: browsers differ on letting a test use it.
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    });
  });
  const claims: unknown[] = [];
  await page.route(
    (url) => url.pathname === "/api/newsletter/referrals",
    (route) =>
      new URL(route.request().url()).searchParams.get("token") === token
        ? route.fulfill({ json: referralPage })
        : route.fulfill({
            status: 404,
            json: { message: "This link isn't valid." },
          }),
  );
  await page.route("**/api/newsletter/referrals/claim", (route) => {
    claims.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        ...referralPage,
        milestones: referralPage.milestones.map((each) =>
          each.course
            ? { ...each, course: { ...each.course, claimed: true } }
            : each,
        ),
      },
    });
  });

  await page.goto("/email/referrals?token=old_token_0000000000000000");
  await expect(
    page.getByRole("heading", { name: "This link isn't valid" }),
  ).toBeVisible();

  await page.goto(`/email/referrals?token=${token}`);
  await expect(
    page.getByRole("heading", { name: "Refer a friend" }),
  ).toBeVisible();
  await expect(page.getByText(referralPage.email)).toBeVisible();
  await expect(page.getByText("3 friends subscribed")).toBeVisible();
  await expect(page.getByText("1 waiting to confirm")).toBeVisible();
  await expect(page.getByLabel("Your referral link")).toHaveValue(
    referralPage.link ?? "",
  );
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { copied: string[] }).copied,
    ),
  ).toEqual([referralPage.link]);

  // What's unlocked shows; what isn't says when.
  await expect(page.getByText("FRIEND-MONTH")).toBeVisible();
  await expect(page.getByText("Thanks for passing it on.")).toBeVisible();
  await expect(page.getByText("At 10 referrals")).toBeVisible();
  await page.getByRole("button", { name: "Get Launch in a week" }).click();
  await expect(
    page.getByRole("link", { name: "Open Launch in a week" }),
  ).toHaveAttribute("href", coursePath("launch-in-a-week"));
  expect(claims).toEqual([{ token, rewardId: "reward_course" }]);
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Admin → Newsletter → Grow ------------------------------------------

const session = (role: "admin" | "viewer") => ({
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

const noStats: WelcomeEmail["stats"] = {
  sent: 0,
  waiting: 0,
  opens: 0,
  clickers: 0,
  unsubscribes: 0,
};
const welcome = (
  sequence: WelcomeEmail["sequence"],
  step: number,
  extra: Partial<WelcomeEmail> = {},
): WelcomeEmail => ({
  id: `${sequence}-${step}`,
  sequence,
  step,
  enabled: false,
  delayDays: 0,
  subject: "",
  preheader: "",
  body: "",
  updatedAt: null,
  stats: noStats,
  ...extra,
});
const sendingBlock = "No email provider is set up, so nothing sends.";
const grow: GrowOverview = {
  sendingBlock,
  welcome: [
    welcome("welcome", 1, {
      enabled: true,
      subject: "Welcome to Fieldnotes",
      body: "Glad you're here.",
      updatedAt: now,
      stats: { sent: 42, waiting: 3, opens: 30, clickers: 12, unsubscribes: 1 },
    }),
    welcome("welcome", 2),
    welcome("welcome", 3),
    welcome("paid", 1),
    welcome("paid", 2),
    welcome("paid", 3),
  ],
  referrals: {
    on: false,
    rewards: [
      {
        id: "reward_teardown",
        referrals: 3,
        kind: "download",
        title: "The pricing teardown",
        message: "",
        downloadId: "download_teardown",
        courseId: null,
        code: "",
        enabled: true,
        granted: 4,
      },
    ],
    totals: { referrers: 9, confirmed: 17, pending: 5, refused: 2, granted: 4 },
  },
  downloads: [{ id: "download_teardown", title: "Pricing teardown (PDF)" }],
  courses: [{ id: "course_launch", title: "Launch in a week" }],
};

/** Signed in, Grow answered from `state`; returns the writes it got. */
async function growAdmin(page: Page, role: "admin" | "viewer" = "admin") {
  const state: GrowOverview = structuredClone(grow);
  const writes: { method: string; path: string; body: unknown }[] = [];
  const api = "/api/admin/newsletter";
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route(`**${api}/grow`, (route) => route.fulfill({ json: state }));
  await page.route(`**${api}/welcome/**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    writes.push({
      method: request.method(),
      path,
      body: request.postDataJSON(),
    });
    if (path.endsWith("/test"))
      return route.fulfill({ json: { sentTo: ["ada@example.com"] } });
    const id = path.split("/").pop();
    const index = state.welcome.findIndex((each) => each.id === id);
    const next = {
      ...state.welcome[index],
      ...(request.postDataJSON() as object),
      updatedAt: "2026-12-01T10:05:00.000Z",
    } as WelcomeEmail;
    state.welcome[index] = next;
    return route.fulfill({ json: next });
  });
  await page.route(`**${api}/referrals`, (route) => {
    const body = route.request().postDataJSON() as { on: boolean };
    writes.push({ method: "PUT", path: `${api}/referrals`, body });
    state.referrals.on = body.on;
    return route.fulfill({ json: body });
  });
  await page.route(`**${api}/rewards**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    writes.push({
      method: request.method(),
      path,
      body: request.postDataJSON(),
    });
    if (request.method() === "DELETE") {
      state.referrals.rewards = state.referrals.rewards.filter(
        (each) => !path.endsWith(`/${each.id}`),
      );
      return route.fulfill({ json: { ok: true } });
    }
    const added = {
      id: "reward_month",
      granted: 0,
      ...(request.postDataJSON() as object),
    } as GrowOverview["referrals"]["rewards"][number];
    state.referrals.rewards.push(added);
    return route.fulfill({ json: added });
  });
  const recommendations = structuredClone(recommended);
  const listed = () => ({ recommendations, max: 12 });
  await page.route(`**${api}/recommendations**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET") return route.fulfill({ json: listed() });
    const body = request.postDataJSON() as Record<string, unknown> | null;
    writes.push({ method: request.method(), path, body });
    if (path.endsWith("/order")) {
      const ids = (body as { ids: string[] }).ids;
      recommendations.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      return route.fulfill({ json: listed() });
    }
    if (request.method() === "DELETE") {
      recommendations.splice(
        recommendations.findIndex((each) => path.endsWith(`/${each.id}`)),
        1,
      );
      return route.fulfill({ json: { ok: true } });
    }
    const added = {
      id: "rec_new",
      position: recommendations.length,
      clicks: 0,
      createdAt: now,
      updatedAt: now,
      ...(body as object),
    } as AdminRecommendation;
    recommendations.push(added);
    return route.fulfill({ json: added });
  });
  return writes;
}

test("while sending is off, an admin edits and tests a welcome email, turns on referrals and sets milestones", async ({
  page,
}) => {
  const writes = await growAdmin(page);
  await page.goto("/admin/newsletter/grow");
  await expect(page.getByText("Welcome emails aren't sending")).toBeVisible();
  await expect(page.getByText(sendingBlock)).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Newsletter" })
      .getByRole("link", { name: "Grow" }),
  ).toHaveAttribute("aria-current", "page");

  // Counts only: what each email did, and who got it nowhere.
  const newcomers = page.getByRole("region", { name: "New subscribers" });
  await expect(newcomers.getByText("Welcome to Fieldnotes")).toBeVisible();
  await expect(
    newcomers.getByText(
      "42 sent · 3 waiting · 12 clicked · 30 opened · 1 unsubscribed",
    ),
  ).toBeVisible();
  await newcomers.getByRole("button", { name: "Edit" }).click();
  await expect(page).toHaveURL(/email=welcome-1/);
  const editor = page.getByRole("form", { name: "Edit welcome email 1" });
  await expect(editor).toBeVisible();

  // A test sends the saved email, so it waits while there are changes.
  const sendTest = editor.getByRole("button", { name: "Send a test" });
  await sendTest.click();
  await expect(page.getByText("Sent to ada@example.com")).toBeVisible();
  await editor.getByLabel("Subject").fill("Welcome aboard");
  await expect(sendTest).toBeDisabled();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => writes.filter((each) => each.method === "PUT").length)
    .toBe(1);
  expect(writes.find((each) => each.method === "PUT")).toEqual({
    method: "PUT",
    path: "/api/admin/newsletter/welcome/welcome-1",
    body: {
      enabled: true,
      delayDays: 0,
      subject: "Welcome aboard",
      preheader: "",
      body: "Glad you're here.",
    },
  });
  await expect(sendTest).toBeEnabled();
  // The open email is in the URL, so a reload keeps it open.
  await page.reload();
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel("Subject")).toHaveValue("Welcome aboard");
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(page).not.toHaveURL(/email=/);

  await expect(tile(page, "Confirmed")).toHaveText("17");
  await expect(tile(page, "Refused")).toHaveText("2");
  await page.getByRole("switch", { name: /Turn on referrals/ }).click();
  await expect(
    page.getByRole("switch", { name: /Turn on referrals/ }),
  ).toBeChecked();
  expect(writes.at(-1)).toMatchObject({ body: { on: true } });

  // A coupon milestone needs its code.
  await page.getByRole("button", { name: "Add a milestone" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a milestone" });
  await dialog.getByLabel("Referrals").fill("5");
  await dialog.getByLabel("Reward").click();
  await page.getByRole("option", { name: "A Stripe coupon code" }).click();
  await dialog.getByLabel("Name").fill("A month of Pro");
  await dialog.getByRole("button", { name: "Add milestone" }).click();
  await expect(
    dialog.getByText("Enter the promotion code you made in Stripe"),
  ).toBeVisible();
  await dialog.getByLabel("Promotion code").fill("FRIEND-MONTH");
  await dialog.getByRole("button", { name: "Add milestone" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes.at(-1)).toEqual({
    method: "POST",
    path: "/api/admin/newsletter/rewards",
    body: {
      referrals: 5,
      kind: "coupon",
      title: "A month of Pro",
      message: "",
      downloadId: null,
      courseId: null,
      code: "FRIEND-MONTH",
      enabled: true,
    },
  });
  await expect(
    page.getByRole("cell", { name: "A month of Pro", exact: true }),
  ).toBeVisible();

  // Deleting one says who unlocked it.
  await page
    .getByRole("button", { name: "Delete The pricing teardown" })
    .click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "4 people unlocked “The pricing teardown”",
  );
  await confirm.getByRole("button", { name: "Delete milestone" }).click();
  await expect(confirm).toHaveCount(0);
  expect(writes.at(-1)).toMatchObject({
    method: "DELETE",
    path: "/api/admin/newsletter/rewards/reward_teardown",
  });
  await expect(
    page.getByRole("cell", { name: "The pricing teardown", exact: true }),
  ).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("an admin recommends a newsletter, moves it up and removes one, with each one's clicks", async ({
  page,
}) => {
  const writes = await growAdmin(page);
  await page.goto("/admin/newsletter/grow");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("Margin Notes Weekly")).toContainText("margin.example.com");
  await expect(row("Margin Notes Weekly").getByRole("cell").nth(1)).toHaveText(
    "14",
  );

  // An http address is refused before anything is sent.
  await page.getByRole("button", { name: "Recommend a newsletter" }).click();
  const dialog = page.getByRole("dialog", { name: "Recommend a newsletter" });
  await dialog.getByLabel("Name").fill("Quiet Quarter");
  await dialog.getByLabel("Address").fill("http://quiet.example.com");
  await dialog.getByRole("button", { name: "Add it" }).click();
  await expect(
    dialog.getByText("Use the newsletter's https:// address"),
  ).toBeVisible();
  expect(writes).toEqual([]);
  await dialog.getByLabel("Address").fill("https://quiet.example.com");
  await dialog
    .getByLabel("Why you recommend it")
    .fill("A calm read on Sundays.");
  await dialog.getByRole("button", { name: "Add it" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes.at(-1)).toEqual({
    method: "POST",
    path: "/api/admin/newsletter/recommendations",
    body: {
      name: "Quiet Quarter",
      url: "https://quiet.example.com",
      description: "A calm read on Sundays.",
      image: "",
    },
  });
  await expect(row("Quiet Quarter")).toContainText("quiet.example.com");

  // Order is what readers see: up one sends the whole new order.
  await page.getByRole("button", { name: "Move Ledger Lines up" }).click();
  await expect
    .poll(() => writes.at(-1))
    .toEqual({
      method: "POST",
      path: "/api/admin/newsletter/recommendations/order",
      body: {
        ids: ["rec_margin", "rec_batch", "rec_ledger", "rec_desk", "rec_new"],
      },
    });
  await expect(
    page.getByRole("button", { name: "Move Margin Notes Weekly up" }),
  ).toBeDisabled();

  // Removing one says what goes with it.
  await page
    .getByRole("button", { name: "Remove The Small Batch Letter" })
    .click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "Readers stop seeing The Small Batch Letter, and its 3 clicks go with it.",
  );
  await confirm.getByRole("button", { name: "Remove" }).click();
  await expect(confirm).toHaveCount(0);
  expect(writes.at(-1)).toMatchObject({
    method: "DELETE",
    path: "/api/admin/newsletter/recommendations/rec_batch",
  });
  await expect(row("The Small Batch Letter")).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a viewer sees Grow's counts and can change nothing", async ({ page }) => {
  const writes = await growAdmin(page, "viewer");
  await page.goto("/admin/newsletter/grow");
  await expect(tile(page, "Referrers")).toHaveText("9");
  await expect(
    page.getByRole("switch", { name: /Turn on referrals/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Add a milestone" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Delete The pricing teardown" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: /Margin Notes Weekly/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Recommend a newsletter" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Remove Margin Notes Weekly" }),
  ).toHaveCount(0);
  const newcomers = page.getByRole("region", { name: "New subscribers" });
  await newcomers
    .getByRole("listitem")
    .filter({ hasText: "Email 1" })
    .getByRole("button", { name: "View" })
    .click();
  const editor = page.getByRole("form", { name: "Edit welcome email 1" });
  await expect(editor.getByLabel("Subject")).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Send a test" })).toHaveCount(
    0,
  );
  expect(writes).toEqual([]);
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Admin → Analytics → Newsletter -------------------------------------

const gbp = (amount: number) => [{ currency: "GBP", amount }];
const revenue: NewsletterRevenueReport = {
  days: 30,
  rows: [
    {
      postId: "post_renewal",
      campaign: post.slug,
      title: post.title,
      publishedAt: post.publishedAt,
      visits: 120,
      visitors: 80,
      lastTouch: { signups: 5, paid: 2, orders: 1, revenue: gbp(29_000) },
      firstTouch: { signups: 3, paid: 1, orders: 0, revenue: gbp(19_000) },
    },
  ],
  totals: {
    visits: 120,
    lastTouch: { signups: 5, paid: 2, orders: 1, revenue: gbp(29_000) },
    firstTouch: { signups: 3, paid: 1, orders: 0, revenue: gbp(19_000) },
  },
};

test("Analytics credits each post last or first touch, the choice in the URL", async ({
  page,
}) => {
  await growAdmin(page);
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/newsletter/revenue",
    (route) => {
      asked.push(new URL(route.request().url()).search);
      return route.fulfill({ json: revenue });
    },
  );
  await page.goto("/admin/analytics?view=newsletter");
  await expect(tile(page, "Visits")).toHaveText("120");
  await expect(tile(page, "Sign-ups")).toHaveText("5");
  await expect(tile(page, "Revenue")).toHaveText(formatPrice(29_000, "GBP"));
  expect(asked).toContain("?days=30");

  await page.getByRole("radio", { name: "First touch" }).click();
  await expect(page).toHaveURL(/touch=first/);
  await expect(tile(page, "Sign-ups")).toHaveText("3");
  await expect(tile(page, "Revenue")).toHaveText(formatPrice(19_000, "GBP"));
  await page.reload();
  await expect(page.getByRole("radio", { name: "First touch" })).toBeChecked();
  expect(await overflowsSideways(page)).toBe(false);

  // A post's row opens its results.
  await page.getByRole("row", { name: new RegExp(post.title) }).click();
  await expect(page).toHaveURL(
    /\/admin\/newsletter\/post_renewal\?panel=results/,
  );
});
