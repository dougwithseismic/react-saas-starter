import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type AdminAuthor,
  type AdminPost,
  type AdminPostList,
  type AdminTopic,
  type Archive,
  type AudienceCount,
  type DnsCheck,
  dnsBlock,
  type EmailTemplateLibrary,
  emailStarters,
  formatPrice,
  type NewsletterPreferences,
  newsletterPageSlugList,
  newsletterPageSlugs,
  type PageList,
  type PostResults,
  type PostTranslation,
  type PresendCheck,
  type PublicPost,
  paywallBreakLine,
  postTextLimit,
  type SendingOverview,
  type SiteNewsletter,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The newsletter (PRD 100, part A), against a stubbed API. A visitor on a
// paid post reads the free part, meets the break line and the paywall
// (the server sent none of the paid words) and signs up from the post. The
// archive's search goes in the address and is fetched with it. The
// preferences link: one that isn't valid says so; a good one saves topics
// and leads to unsubscribing. An admin: the posts list says why sending is
// blocked, a save sends the copy it was made from, and the send dialog,
// still open while blocked, lists the pre-send check, sends a test and
// holds the real send; publishing a copy someone changed since it opened
// stops and shows the changes. Part B: a subject test is set in the editor
// and the send dialog says how it splits; a sent post's results show the
// winner and what the post brought. Part C2: the editor's Translations
// panel opens a language from the URL, marks what changed in the original,
// saves only the fields changed and publishes. What's sealed, the block,
// the queue and translated pages are tested against a database in
// apps/server.
const now = "2026-12-01T10:00:00.000Z";

/** Words only paid subscribers read: never on a sealed post's page. */
const paidWords = "The renewal checklist we now use";

const post: PublicPost = {
  id: "post_renewal",
  slug: "renewal-notes",
  title: "Notes from our first renewal season",
  subtitle: "What changed when annual customers came up for renewal.",
  cover: null,
  authors: [
    { slug: "sam-ito", name: "Sam Ito", role: "Founder", photoUrl: "" },
  ],
  topics: [{ slug: "retention", name: "Retention" }],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: true,
  readingMinutes: 5,
  body: "Renewal emails went out **thirty days** early this year.",
  paidBody: null,
  sealed: { rule: { paid: true }, paywall: "" },
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

/** One of the newsletter's system pages, as the template makes it. */
function systemPage(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

const sitePage = (
  slug: string,
  path: string,
  newsletter: SiteNewsletter,
): SitePage => ({
  page: systemPage(slug),
  header: null,
  footer: null,
  path,
  newsletter,
});

const card = (one: PublicPost) => ({
  slug: one.slug,
  title: one.title,
  subtitle: one.subtitle,
  cover: one.cover,
  authors: one.authors,
  topics: one.topics,
  publishedAt: one.publishedAt,
  paid: one.paid,
  readingMinutes: one.readingMinutes,
});
const priceRise = {
  slug: "price-rise",
  title: "How we raised prices without a fuss",
  subtitle: "",
  cover: null,
  authors: [],
  topics: [{ slug: "pricing", name: "Pricing" }],
  publishedAt: "2026-11-10T09:00:00.000Z",
  paid: false,
  readingMinutes: 3,
};
const topics = [
  { slug: "retention", name: "Retention", count: 1 },
  { slug: "pricing", name: "Pricing", count: 1 },
];
const archive: Archive = {
  posts: [card(post), priceRise],
  topics,
  matching: 2,
};
const pricingArchive: Archive = { posts: [priceRise], topics, matching: 1 };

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
  page.on("pageerror", (error) => {
    // Playwright blocks service workers (playwright.config.ts) with a script
    // it runs in every frame; a template's sandboxed preview refuses that
    // script's read of navigator.serviceWorker. The error is Playwright's.
    if (!error.message.includes("context is sandboxed"))
      errors.push(error.message);
  });
});

/** The cursor after a paragraph's last word: a click past it, as it wraps. */
async function afterLast(paragraph: Locator) {
  const box = await paragraph.boundingBox();
  if (!box) throw new Error("The paragraph isn't drawn");
  await paragraph.click({
    position: { x: box.width - 1, y: box.height - 2 },
  });
}
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

/** A signed-out visitor on the site, the pages API answering `site`. */
async function visitor(page: Page, site: SitePage) {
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
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => route.fulfill({ json: site }),
  );
}

test("a visitor reads a paid post's free part, meets the paywall and signs up from it", async ({
  page,
}) => {
  await visitor(
    page,
    sitePage(newsletterPageSlugs.post, `/newsletter/${post.slug}`, {
      kind: "post",
      post,
      preview: false,
    }),
  );
  const signups: Record<string, unknown>[] = [];
  await page.route("**/api/audience/subscribe", (route) => {
    signups.push(route.request().postDataJSON());
    return route.fulfill({ json: { result: "sent" } });
  });
  await page.goto(`/newsletter/${post.slug}`);
  await expect(
    page.getByRole("heading", { name: post.title, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("thirty days")).toBeVisible();
  await expect(page.getByText(paywallBreakLine)).toBeVisible();
  await expect(page.getByText("Upgrade to keep reading")).toBeVisible();
  // The server sent none of the paid part, so there's nothing to hide.
  await expect(page.getByText(paidWords)).toHaveCount(0);
  await expect(page.locator(".nl-paid")).toHaveCount(0);

  // The signup under the post (a Newsletter signup block since PRD 156,
  // part B), tagged as the post's.
  const signup = page.locator(".nl-signup-block");
  await expect(
    signup.getByRole("heading", { name: "Get the next issue by email" }),
  ).toBeVisible();
  await signup.getByLabel("Email address").fill("reader@example.com");
  await signup.getByRole("button", { name: "Subscribe" }).click();
  await expect
    .poll(() => signups)
    .toEqual([
      expect.objectContaining({
        email: "reader@example.com",
        source: "newsletter-post",
        consent: expect.stringContaining("Send me the newsletter by email"),
        page: `/newsletter/${post.slug}`,
      }),
    ]);
  await expect(signup.getByText("Check your inbox")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("the archive's search goes in the address and is fetched with it", async ({
  page,
}) => {
  await visitor(
    page,
    sitePage(newsletterPageSlugs.archive, "/newsletter", {
      kind: "archive",
      archive,
    }),
  );
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/newsletter/archive",
    (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(query.toString());
      return route.fulfill({
        json: query.get("q") === "pricing" ? pricingArchive : archive,
      });
    },
  );
  await page.goto("/newsletter");
  await expect(
    page.getByRole("heading", { name: "The newsletter", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: post.title })).toHaveAttribute(
    "href",
    `/newsletter/${post.slug}`,
  );
  await expect(page.getByRole("link", { name: priceRise.title })).toBeVisible();
  await expect(page.getByText("2 posts", { exact: true })).toBeVisible();

  await page
    .getByRole("searchbox", { name: "Search the newsletter" })
    .fill("pricing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/newsletter\?q=pricing$/);
  await expect.poll(() => asked).toContain("q=pricing");
  await expect(page.getByText("1 post matches")).toBeVisible();
  await expect(page.getByRole("link", { name: post.title })).toHaveCount(0);
  await expect(page.getByRole("link", { name: priceRise.title })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("a preferences link that isn't valid says so; a good one saves topics and unsubscribes", async ({
  page,
}) => {
  const token = "pref_token_0123456789abcdef";
  const preferences: NewsletterPreferences = {
    email: "reader@example.com",
    status: "confirmed",
    topics: ["topic_retention"],
    available: [
      { id: "topic_retention", slug: "retention", name: "Retention" },
      { id: "topic_pricing", slug: "pricing", name: "Pricing" },
    ],
  };
  const saves: unknown[] = [];
  const leaves: unknown[] = [];
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/newsletter/preferences",
    (route) => {
      const request = route.request();
      if (request.method() === "PUT") {
        const body = request.postDataJSON() as { topics: string[] | null };
        saves.push(body);
        return route.fulfill({
          json: { ...preferences, topics: body.topics },
        });
      }
      return new URL(request.url()).searchParams.get("token") === token
        ? route.fulfill({ json: preferences })
        : route.fulfill({
            status: 404,
            json: { message: "This link isn't valid." },
          });
    },
  );
  await page.route("**/api/audience/unsubscribe", (route) => {
    leaves.push(route.request().postDataJSON());
    return route.fulfill({
      json: { email: preferences.email, status: "unsubscribed" },
    });
  });

  // From an old email: the server doesn't know the token.
  await page.goto("/email/preferences?token=old_token_0000000000000000");
  await expect(
    page.getByRole("heading", { name: "This link isn't valid" }),
  ).toBeVisible();

  await page.goto(`/email/preferences?token=${token}`);
  await expect(
    page.getByRole("heading", { name: "Choose what you get" }),
  ).toBeVisible();
  await expect(page.getByText(preferences.email)).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /Only some topics/ }),
  ).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Retention" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Pricing" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() => saves)
    .toEqual([{ token, topics: ["topic_retention", "topic_pricing"] }]);
  await expect(page.getByText("Saved: Retention, Pricing.")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);

  // The same token unsubscribes, on arrival.
  await page
    .getByRole("link", { name: "Unsubscribe from every email" })
    .click();
  await expect(page).toHaveURL(/\/email\/unsubscribe\?token=/);
  await expect(
    page.getByRole("heading", { name: "You're unsubscribed" }),
  ).toBeVisible();
  expect(leaves).toEqual([{ token }]);
  await expect(page.getByText(preferences.email)).toBeVisible();
});

// --- Admin → Newsletter ------------------------------------------------

const adminPost: AdminPost = {
  id: "post_renewal",
  kind: "post",
  title: post.title,
  slug: post.slug,
  subtitle: post.subtitle,
  cover: null,
  body: post.body,
  paidBody: paidWords,
  design: null,
  access: { rule: { paid: true }, paywall: null },
  authorIds: ["author_sam"],
  topicIds: ["topic_retention"],
  delivery: "both",
  subject: "",
  subjectB: "",
  subjectTest: null,
  preheader: "",
  seoTitle: "",
  seoDescription: "",
  segment: { audience: "all", topics: [], segmentId: null },
  comments: true,
  episode: null,
  poll: null,
  status: "draft",
  scheduledAt: null,
  publishedAt: null,
  createdAt: now,
  updatedAt: now,
  agentDrafted: false,
  scheduleRequest: null,
  send: null,
};
const postList: AdminPostList = {
  posts: [
    {
      id: adminPost.id,
      slug: adminPost.slug,
      title: adminPost.title,
      status: "draft",
      delivery: "both",
      paid: true,
      scheduledAt: null,
      publishedAt: null,
      updatedAt: now,
      agentDrafted: false,
      scheduleRequested: false,
      send: null,
      clicks: 0,
      opens: 0,
    },
  ],
  total: 1,
  counts: { draft: 1, scheduled: 0, published: 0, archived: 0 },
  audience: { confirmed: 1204, suppressed: 3 },
};
const authors: AdminAuthor[] = [
  {
    id: "author_sam",
    userId: null,
    slug: "sam-ito",
    name: "Sam Ito",
    role: "Founder",
    photoUrl: "",
    bio: "",
    links: [],
    answers: 0,
    updatedAt: now,
  },
];
const adminTopics: AdminTopic[] = [
  {
    id: "topic_retention",
    slug: "retention",
    name: "Retention",
    description: "",
    answers: 0,
    published: 0,
  },
];
const audience: AudienceCount = {
  total: 1201,
  free: 1100,
  paid: 101,
  excluded: 3,
};
// Warnings only: they don't stop a send, so the block is what holds it.
const check: PresendCheck = {
  issues: [
    {
      kind: "subject",
      level: "warning",
      message: "The subject is blank, so the title is used.",
    },
    {
      kind: "spam",
      level: "warning",
      message: "“Act now” reads as spam to some filters.",
    },
  ],
  bytes: 18_000,
  links: 3,
  images: 0,
};
// The domain's DKIM record is missing, so sends past the test list wait.
const dns: DnsCheck = {
  domain: "news.example.com",
  checkedAt: now,
  records: [
    {
      id: "spf",
      label: "SPF",
      type: "TXT",
      name: "send.news.example.com",
      value: "v=spf1 include:amazonses.com ~all",
      found: ["v=spf1 include:amazonses.com ~all"],
      status: "pass",
      required: true,
      note: "",
    },
    {
      id: "dkim",
      label: "DKIM",
      type: "TXT",
      name: "resend._domainkey.news.example.com",
      value: "p=MIGfMA0GCSqGSIb3DQEB",
      found: [],
      status: "fail",
      required: true,
      note: "Not found.",
    },
    {
      id: "dmarc",
      label: "DMARC",
      type: "TXT",
      name: "_dmarc.news.example.com",
      value: "v=DMARC1; p=none;",
      found: ["v=DMARC1; p=none;"],
      status: "pass",
      required: true,
      note: "",
    },
  ],
  passes: false,
};
const blocked = dnsBlock(dns) ?? "";
const sending: SendingOverview = {
  provider: {
    kind: "resend",
    ready: true,
    problem: null,
    webhook: true,
    webhookUrl: "https://example.com/api/newsletter/webhooks/resend",
  },
  settings: {
    fromName: "",
    fromLocal: "hello",
    domain: "news.example.com",
    replyTo: "",
    postalAddress: "1 High Street, London",
    testEmails: [],
    warmup: true,
    dkimTokens: [],
  },
  siteName: "Acme",
  dns,
  account: { domain: "mail.acme.test", dns: null },
  blocked,
  warmup: { on: true, day: null, cap: 50, sentToday: 0 },
  health: {
    sent: 0,
    delivered: 0,
    bounced: 0,
    complaints: 0,
    complaintRate: 0,
    paused: null,
    warning: null,
  },
  suppressions: { hard_bounce: 0, soft_bounce: 0, complaint: 0, manual: 0 },
};

// The post and archive pages are there and published, so Admin doesn't
// offer to add them.
const pages: PageList = {
  pages: newsletterPageSlugList.map((slug) => ({
    id: `page_${slug.replace("/", "_")}`,
    slug,
    title: systemPage(slug).title,
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: null,
    draftedByAgent: false,
    passwordProtected: false,
    passwordFolder: null,
    importedFrom: null,
  })),
  folderPasswords: [],
};

/** An admin, with the newsletter's admin API stubbed. */
async function admin(page: Page) {
  const saves: Record<string, unknown>[] = [];
  const api = "/api/admin/newsletter";
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: pages }),
  );
  // The paywall break's lock picks from these.
  await page.route("**/api/admin/paywalls", (route) =>
    route.fulfill({ json: { paywalls: [] } }),
  );
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: adminTopics } }),
  );
  await page.route(`**${api}/sending`, (route) =>
    route.fulfill({ json: sending }),
  );
  await page.route(
    (url) => url.pathname === `${api}/posts`,
    (route) => route.fulfill({ json: postList }),
  );
  await page.route(`**${api}/posts/${adminPost.id}`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      saves.push(body);
      const { baseUpdatedAt: _base, ...fields } = body;
      return route.fulfill({
        json: {
          ...adminPost,
          ...fields,
          updatedAt: "2026-12-01T10:05:00.000Z",
        },
      });
    }
    return route.fulfill({ json: adminPost });
  });
  await page.route(`**${api}/posts/${adminPost.id}/audience*`, (route) =>
    route.fulfill({ json: audience }),
  );
  await page.route(`**${api}/posts/${adminPost.id}/check`, (route) =>
    route.fulfill({ json: check }),
  );
  return saves;
}

test("an admin sees why sending is blocked, and a save sends the copy it was made from", async ({
  page,
}) => {
  expect(blocked).not.toBe("");
  const saves = await admin(page);
  await page.goto("/admin/newsletter");
  await expect(
    page.getByText("Emails can only go to your test list"),
  ).toBeVisible();
  await expect(page.getByText(blocked)).toBeVisible();
  await expect(
    page.getByText(/no newsletter post or archive page/),
  ).toHaveCount(0);
  expect(await overflowsSideways(page)).toBe(false);
  const row = page.getByRole("link", { name: adminPost.title });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/newsletter/${adminPost.id}$`),
  );

  // Only the subject changes; the save carries the copy it was edited from.
  await page.getByRole("textbox", { name: "Subject" }).fill("Renewal notes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    baseUpdatedAt: adminPost.updatedAt,
    subject: "Renewal notes",
    title: adminPost.title,
    body: adminPost.body,
    paidBody: adminPost.paidBody,
    access: adminPost.access,
    segment: adminPost.segment,
  });
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(await overflowsSideways(page)).toBe(false);
});

/* Templates and email blocks (PRD 145, part B) ------------------------- */

const library: EmailTemplateLibrary = {
  starters: emailStarters({
    siteName: "Acme",
    posts: [{ slug: post.slug, title: post.title }],
    products: [],
  }),
  saved: [],
};
const digest = library.starters.find((starter) => starter.key === "digest");

/** The template list, each drawn; what's saved to it. */
async function withLibrary(page: Page) {
  const saved: unknown[] = [];
  await page.route("**/api/admin/email/library", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: library });
    const body = route.request().postDataJSON() as Record<string, string>;
    saved.push(body);
    return route.fulfill({
      status: 201,
      json: { ...body, id: "tpl_new", updatedBy: "Ada", updatedAt: now },
    });
  });
  await page.route("**/api/admin/email/library/*/preview", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: { subject: id, html: `<p>Drawn: ${id}</p>`, bytes: 20 },
    });
  });
  return saved;
}

test("a new post starts from a template, and a post is saved as one", async ({
  page,
}) => {
  expect(digest).toBeDefined();
  await admin(page);
  const saved = await withLibrary(page);
  const created: unknown[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/newsletter/posts",
    (route) => {
      if (route.request().method() !== "POST")
        return route.fulfill({ json: postList });
      created.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: adminPost });
    },
  );
  await page.goto("/admin/newsletter");
  await page.getByRole("button", { name: "New post" }).click();
  const dialog = page.getByRole("dialog", { name: "New post" });
  await dialog.getByLabel("Title").fill("December digest");
  // Blank unless one is chosen; each is drawn in the brand.
  await expect(dialog.getByRole("radio", { name: "Blank" })).toBeChecked();
  const choice = dialog.getByRole("radio", { name: "Digest" });
  await expect(
    choice.frameLocator("iframe").getByText("Drawn: digest"),
  ).toBeVisible();
  await choice.click();
  await expect(choice).toBeChecked();
  await dialog.getByRole("button", { name: "Create post" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/newsletter/${adminPost.id}$`),
  );
  expect(created).toEqual([
    {
      title: "December digest",
      start: {
        subject: digest?.subject,
        preheader: digest?.preheader,
        body: digest?.body,
        design: null,
      },
    },
  ]);

  // The post, saved as a template under a name of its own.
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Save as a template…" }).click();
  const save = page.getByRole("dialog", { name: "Save as a template" });
  const name = save.getByLabel("Template name");
  await expect(name).toHaveValue(adminPost.title);
  await name.fill("Renewal notes");
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toBeHidden();
  await expect(page.getByText(/^Saved as "Renewal notes"/)).toBeVisible();
  expect(saved).toEqual([
    {
      name: "Renewal notes",
      subject: adminPost.title,
      preheader: adminPost.preheader,
      body: adminPost.body,
      design: null,
    },
  ]);
});

test("a button and a post's card go in a post's body from the slash menu", async ({
  page,
}) => {
  const saves = await admin(page);
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  const body = page.getByRole("textbox", { name: "Post" });

  // A button, its words and link typed in place.
  await afterLast(body.locator("p", { hasText: "thirty days" }));
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await page
    .getByRole("listbox", { name: "Add a block" })
    .getByRole("option", { name: "Button" })
    .click();
  const button = body.getByRole("group", { name: "Button" });
  await button.getByLabel("Button words").fill("Renew now");
  await button.getByLabel("Button link").fill("/pricing");

  // A card for a published post, picked by name.
  await afterLast(body.locator("p", { hasText: "thirty days" }));
  await page.keyboard.press("Enter");
  await page.keyboard.type("/card");
  await page
    .getByRole("listbox", { name: "Add a block" })
    .getByRole("option", { name: "Post or product card" })
    .click();
  const picker = page.getByRole("dialog", { name: "Add a card" });
  await picker.getByRole("button", { name: adminPost.title }).click();
  await expect(picker).toBeHidden();
  await expect(body.getByRole("group", { name: "Card" })).toBeVisible();
  await expect(body.getByText(adminPost.title)).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  const written = String(saves[0]?.body);
  expect(written).toContain("::button[Renew now](/pricing)");
  expect(written).toContain(
    `::card[${adminPost.title}]{post="${adminPost.slug}"}`,
  );
  expect(written.indexOf("::card")).toBeLessThan(written.indexOf("::button"));
});

test("⌘K on a word in a post's body links it; elsewhere it opens the admin's search", async ({
  page,
}, testInfo) => {
  await admin(page);
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  const search = page.getByRole("dialog", { name: "Search" });
  await page.getByText("thirty days").dblclick();
  await page.keyboard.press("ControlOrMeta+k");
  const link = page.getByTestId("rich-text-link-input");
  await expect(link).toBeFocused();
  await expect(search).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(link).toBeHidden();

  // Out of the text the same keys open the bar (a phone, with no keyboard
  // to speak of, has the header's button).
  await page.getByRole("textbox", { name: "Subject" }).click();
  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "Search", exact: true }).click();
  else await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(link).toHaveCount(0);
});

test("Sending shows account mail's domain beside the newsletter's", async ({
  page,
}) => {
  await admin(page);
  await page.goto("/admin/newsletter/sending");
  await expect(
    page.getByRole("heading", { name: "Account mail's domain" }),
  ).toBeVisible();
  await expect(
    page.getByText(/every other account email go from mail\.acme\.test/),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("while sending is blocked the send dialog lists the check, sends a test and holds the send", async ({
  page,
}) => {
  await admin(page);
  const tests: string[] = [];
  await page.route(
    `**/api/admin/newsletter/posts/${adminPost.id}/test`,
    (route) => {
      tests.push(route.request().method());
      return route.fulfill({ json: { sentTo: ["ada@example.com"] } });
    },
  );
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  // Blocked, the dialog still opens: it says why and sends a test.
  await page.getByRole("button", { name: "Publish and send" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish and send" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText("It can't send to subscribers yet"),
  ).toBeVisible();
  await expect(dialog.getByText(blocked)).toBeVisible();
  await expect(dialog.getByText("1,201 people", { exact: true })).toBeVisible();
  for (const issue of check.issues)
    await expect(dialog.getByText(issue.message)).toBeVisible();
  const go = dialog.getByRole("button", { name: /^Publish and send/ });
  await expect(go).toBeDisabled();
  await expect(go).toHaveText("Publish and send to 1,201 people");

  await dialog.getByRole("button", { name: "Send a test" }).click();
  await expect(dialog.getByText("Sent to ada@example.com.")).toBeVisible();
  expect(tests).toEqual(["POST"]);
  await expect(go).toBeDisabled();
  expect(await overflowsSideways(page)).toBe(false);
});

test("publishing a copy someone changed since it opened stops and shows the changes", async ({
  page,
}) => {
  await admin(page);
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  await expect(page.getByRole("textbox", { name: "Subtitle" })).toHaveValue(
    adminPost.subtitle,
  );
  // An agent saves a new subtitle while the editor is open, with no edits.
  const changed = {
    ...adminPost,
    subtitle: "Rewritten by an agent",
    updatedAt: "2026-12-01T10:09:00.000Z",
  };
  await page.route(`**/api/admin/newsletter/posts/${adminPost.id}`, (route) =>
    route.fulfill({ json: changed }),
  );
  await page.getByRole("button", { name: "Publish and send" }).click();
  await expect(
    page.getByText("This post was changed since you opened it"),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Subtitle" })).toHaveValue(
    "Rewritten by an agent",
  );
  // Looked over, it goes on.
  await page.getByRole("button", { name: "Publish and send" }).click();
  await expect(
    page.getByRole("dialog", { name: "Publish and send" }),
  ).toBeVisible();
});

// --- Part B: subject tests and what a post brought ----------------------

const later = "2026-12-01T10:10:00.000Z";
const french: PostTranslation = {
  postId: adminPost.id,
  language: "fr",
  status: "draft",
  hasUnpublishedChanges: true,
  translated: 2,
  total: 3,
  outdated: ["body"],
  draftedByAgent: true,
  path: `/fr/newsletter/${adminPost.slug}`,
  publishedAt: null,
  updatedAt: now,
  baseUpdatedAt: now,
  fields: [
    {
      key: "title",
      label: "Title",
      original: adminPost.title,
      text: "Notes de notre première saison de renouvellement",
      max: postTextLimit("title"),
    },
    {
      key: "body",
      label: "Body (Markdown)",
      original: adminPost.body,
      text: "Les e-mails de renouvellement sont partis tôt.",
      max: postTextLimit("body"),
    },
    {
      key: "paidBody",
      label: "Below the paywall break (Markdown)",
      original: paidWords,
      text: "",
      max: postTextLimit("paidBody"),
    },
  ],
};

test("an admin opens a post's French translation from the URL, sees what changed, saves and publishes it", async ({
  page,
}) => {
  await admin(page);
  const api = `/api/admin/newsletter/posts/${adminPost.id}/translations`;
  let state = structuredClone(french);
  const writes: { method: string; path: string; body: unknown }[] = [];
  await page.route(`**${api}`, (route) => {
    const {
      postId: _post,
      fields: _fields,
      baseUpdatedAt: _base,
      ...row
    } = state;
    return route.fulfill({
      json: {
        defaultLanguage: "en",
        languages: ["fr", "de"],
        translations: [row],
      },
    });
  });
  await page.route(`**${api}/fr**`, (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: state });
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() as { fields?: Record<string, string> };
    writes.push({ method: request.method(), path, body });
    const saved = body.fields ?? {};
    state = path.endsWith("/publish")
      ? {
          ...state,
          status: "published",
          hasUnpublishedChanges: false,
          publishedAt: later,
          baseUpdatedAt: later,
        }
      : {
          ...state,
          fields: state.fields.map((field) => ({
            ...field,
            text: saved[field.key] ?? field.text,
          })),
          outdated: state.outdated.filter((key) => !(key in saved)),
          draftedByAgent: false,
          updatedAt: "2026-12-01T10:05:00.000Z",
          baseUpdatedAt: "2026-12-01T10:05:00.000Z",
        };
    return route.fulfill({ json: state });
  });

  await page.goto(`/admin/newsletter/${adminPost.id}?panel=translations`);
  const panel = page.getByRole("tabpanel", { name: "Translations" });
  const frenchRow = panel.getByRole("listitem").filter({ hasText: "French" });
  await expect(frenchRow.getByText("Draft")).toBeVisible();
  await expect(frenchRow.getByText("Original changed")).toBeVisible();
  await expect(
    panel.getByRole("listitem").filter({ hasText: "German" }),
  ).toContainText("Not translated");
  await expect(panel.getByText("Emails go out in English.")).toBeVisible();
  await frenchRow.getByRole("button", { name: "Edit" }).click();
  await expect(page).toHaveURL(/language=fr/);

  // The body's original changed since it was translated, so it's marked.
  const editor = page.getByRole("region", { name: "French translation" });
  await expect(
    editor.getByText("The post changed since one field was translated"),
  ).toBeVisible();
  await expect(editor.getByText("2 of 3")).toBeVisible();
  const publish = editor.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toBeEnabled();
  await editor
    .getByLabel("Body (Markdown)")
    .fill(
      "Les e-mails de renouvellement sont partis **trente jours** plus tôt cette année.",
    );
  // A change is saved before it can be published.
  await expect(publish).toBeDisabled();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({
    method: "PUT",
    path: `${api}/fr`,
    body: {
      fields: {
        body: "Les e-mails de renouvellement sont partis **trente jours** plus tôt cette année.",
      },
      baseUpdatedAt: now,
    },
  });
  await expect(editor.getByText("Original changed")).toHaveCount(0);
  await publish.click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({
    method: "POST",
    path: `${api}/fr/publish`,
    body: { baseUpdatedAt: "2026-12-01T10:05:00.000Z" },
  });
  // The post itself is still a draft, so the translation waits for it.
  await expect(
    editor.getByText(
      `It shows at /fr/newsletter/${adminPost.slug} once the post is published.`,
    ),
  ).toBeVisible();
  await expect(frenchRow.getByText("Published")).toBeVisible();

  // The open language is in the URL, so a reload keeps it open.
  await page.reload();
  await expect(editor.getByRole("button", { name: "Unpublish" })).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

test("an admin tests two subject lines, typing the share a key at a time, and the send dialog says how it splits", async ({
  page,
}) => {
  await admin(page);
  // The post as saved, so the editor reads back what it saved.
  let current: AdminPost = adminPost;
  const saves: Record<string, unknown>[] = [];
  await page.route(`**/api/admin/newsletter/posts/${adminPost.id}`, (route) => {
    if (route.request().method() === "PUT") {
      const { baseUpdatedAt: _base, ...fields } = route
        .request()
        .postDataJSON() as Record<string, unknown>;
      saves.push(fields);
      current = {
        ...current,
        ...fields,
        updatedAt: "2026-12-01T10:05:00.000Z",
      };
    }
    return route.fulfill({ json: current });
  });
  await page.goto(`/admin/newsletter/${adminPost.id}`);
  await page.getByRole("checkbox", { name: /Test two subject lines/ }).check();
  await page
    .getByRole("textbox", { name: "Second subject" })
    .fill("What renewals taught us");
  // 30 typed a key at a time, where the least is 10, stays 30.
  const share = page.getByRole("spinbutton", { name: "Test on" });
  await share.fill("");
  await share.pressSequentially("30");
  await share.blur();
  await expect(share).toHaveValue("30");
  await expect(
    page.getByText(/Each subject goes to 15% of the list\. After 4 hours/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    subjectB: "What renewals taught us",
    subjectTest: { sample: 30, waitHours: 4 },
  });

  await page.getByRole("button", { name: "Publish and send" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish and send" });
  await expect(
    dialog.getByText(
      `Subject test: “${adminPost.title}” and “What renewals taught us” each go to 15% of them.`,
      { exact: false },
    ),
  ).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});

const sentPost: AdminPost = {
  ...adminPost,
  status: "published",
  publishedAt: now,
  subjectB: "What renewals taught us",
  subjectTest: { sample: 20, waitHours: 4 },
  send: {
    id: "send_renewal",
    status: "sent",
    recipients: 1201,
    sent: 1201,
    queued: 0,
    failed: 0,
    createdAt: now,
    startedAt: now,
    finishedAt: now,
    pausedReason: null,
  },
};
const gbp = (amount: number) => [{ currency: "GBP", amount }];
const results: PostResults = {
  send: sentPost.send,
  delivered: 1190,
  bounced: 11,
  complaints: 0,
  complaintRate: 0,
  unsubscribes: 4,
  opens: { total: 700, machine: 200 },
  clicks: {
    total: 300,
    unique: 210,
    links: [{ url: "https://example.com/pricing", total: 120, unique: 90 }],
  },
  newSubscribers: 6,
  subjectTest: {
    sample: 20,
    waitHours: 4,
    arms: [
      {
        variant: "a",
        subject: adminPost.title,
        sent: 120,
        clickers: 18,
        opens: 60,
      },
      {
        variant: "b",
        subject: "What renewals taught us",
        sent: 120,
        clickers: 27,
        opens: 58,
      },
    ],
    held: 961,
    decideAt: "2026-12-01T14:00:00.000Z",
    winner: "b",
    decidedAt: "2026-12-01T14:00:00.000Z",
    skipped: null,
  },
  revenue: {
    visits: 340,
    visitors: 260,
    lastTouch: { signups: 5, paid: 2, orders: 1, revenue: gbp(29_000) },
    firstTouch: { signups: 3, paid: 1, orders: 0, revenue: gbp(19_000) },
  },
  poll: null,
};

test("a sent post's results show the subject test's winner and what the post brought", async ({
  page,
}) => {
  await admin(page);
  await page.route(`**/api/admin/newsletter/posts/${adminPost.id}`, (route) =>
    route.fulfill({ json: sentPost }),
  );
  await page.route(
    `**/api/admin/newsletter/posts/${adminPost.id}/results`,
    (route) => route.fulfill({ json: results }),
  );
  await page.goto(`/admin/newsletter/${adminPost.id}?panel=results`);
  const subjects = page.getByRole("region", { name: "Subject test" });
  await expect(
    subjects.getByRole("row", { name: /What renewals taught us/ }),
  ).toContainText("Winner");
  await expect(
    subjects.getByRole("row", { name: new RegExp(adminPost.title) }),
  ).not.toContainText("Winner");
  await expect(subjects).toContainText("the other 961 got the winner");
  await expect(subjects).toContainText("Opens don't decide it.");
  const brought = page.getByRole("region", { name: "What it brought" });
  await expect(brought).toContainText(
    "340 visits to the site from its links, by 260 visitors.",
  );
  await expect(brought.getByRole("row", { name: /Last touch/ })).toContainText(
    formatPrice(29_000, "GBP"),
  );
  await expect(brought.getByRole("row", { name: /First touch/ })).toContainText(
    formatPrice(19_000, "GBP"),
  );
  expect(await overflowsSideways(page)).toBe(false);
});
