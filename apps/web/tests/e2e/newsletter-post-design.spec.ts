import { expect, type Page, test } from "@playwright/test";
import {
  type AdminAuthor,
  type AdminPost,
  type AdminTopic,
  defaultEmailDesign,
  designedWithBreak,
  type EmailDesignState,
  type EmailTree,
  emailTreeBuilder,
  emailTreeRoot,
  newsletterPageSlugs,
  type PublicPost,
  type SendingOverview,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Newsletter posts designed on the canvas (PRD 146, part C), against a
// stubbed API. A visitor reads a designed post on its page, in the site's
// styles: the design's heading under the title, its button, its card and
// the brand's links, and not the Markdown copy of its words. An admin
// opens a written post on the canvas from the post editor, adds a heading,
// saves and comes back to the post, now designed on the canvas. Written in
// Markdown again, it asks first, and the save clears the design. A post
// with a paywall break isn't offered the canvas, and its canvas address
// says why. What's saved, sent and shown is tested against a database in
// apps/server (newsletter-post-design.test.ts).
const now = "2026-12-09T10:00:00.000Z";
const canvas = (page: Page) => page.locator("[data-email-root]");

function design(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot, { ground: "accent" });
  add("EmailHeading", band, { text: "Spring notes", level: "h1" });
  add("EmailText", band, {
    text: "Read the **notes** on [the plans](/pricing).",
  });
  add("EmailButton", band, { label: "See the plans", href: "/pricing" });
  const body = add("EmailSection", emailTreeRoot);
  add("EmailCard", body, { kind: "post", ref: "how-we-price" });
  add("EmailSocial", body);
  footer({ text: "" });
  return tree;
}

/* A visitor ------------------------------------------------------------ */

const publicPost: PublicPost = {
  id: "post_spring",
  slug: "spring-notes",
  title: "Our spring notes",
  subtitle: "What changed this spring.",
  cover: null,
  authors: [],
  topics: [],
  publishedAt: "2026-11-20T09:00:00.000Z",
  paid: false,
  readingMinutes: 2,
  body: "# Spring notes\n\nThe Markdown copy of the design.",
  paidBody: null,
  sealed: null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
  design: design(),
  cards: {
    "post:how-we-price": {
      title: "How we price",
      detail: "Why the plans cost what they do.",
      image: null,
      path: "/newsletter/how-we-price",
      action: "Read the post",
    },
  },
  socials: [{ label: "LinkedIn", url: "https://www.linkedin.com/company/x" }],
};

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

const sitePage: SitePage = {
  page: systemPage(newsletterPageSlugs.post),
  header: null,
  footer: null,
  path: `/newsletter/${publicPost.slug}`,
  newsletter: { kind: "post", post: publicPost, preview: false },
};

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    // Playwright's service-worker block can't run in a sandboxed frame.
    if (!error.message.includes("context is sandboxed"))
      errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

test("a visitor reads a post designed on the canvas, in the site's styles", async ({
  page,
}) => {
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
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
    (route) => route.fulfill({ json: sitePage }),
  );
  await page.goto(`/newsletter/${publicPost.slug}`);

  await expect(
    page.getByRole("heading", { name: publicPost.title, level: 1 }),
  ).toBeVisible();
  // The design's own heading sits under the title.
  await expect(
    page.getByRole("heading", { name: "Spring notes", level: 2 }),
  ).toBeVisible();
  const design = page.locator(".nl-design");
  await expect(
    design.getByRole("link", { name: "the plans", exact: true }),
  ).toHaveAttribute("href", "/pricing");
  const button = design.locator(".site-btn", { hasText: "See the plans" });
  await expect(button).toHaveAttribute("href", "/pricing");
  await expect(button).toHaveAttribute("data-variant", "dark");
  await expect(
    design.getByRole("link", { name: "How we price" }),
  ).toHaveAttribute("href", "/newsletter/how-we-price");
  await expect(
    design
      .getByRole("list", { name: "Follow along" })
      .getByRole("link", { name: "LinkedIn" }),
  ).toBeVisible();
  // The Markdown copy is for search and the feed, not the page.
  await expect(page.getByText("The Markdown copy of the design.")).toHaveCount(
    0,
  );
  expect(await overflowsSideways(page)).toBe(false);
});

/* An admin ------------------------------------------------------------- */

const writtenPost: AdminPost = {
  id: "post_spring",
  kind: "post",
  title: "Our spring notes",
  slug: "spring-notes",
  subtitle: "What changed this spring.",
  cover: null,
  body: "Renewal emails went out **thirty days** early this year.",
  paidBody: "",
  design: null,
  access: null,
  authorIds: [],
  topicIds: [],
  delivery: "both",
  subject: "Spring notes",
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

const brand: EmailDesignState = {
  design: {
    ...defaultEmailDesign,
    footer: { postalAddress: "1 High Street, London", socials: [] },
  },
  fromSite: defaultEmailDesign,
  saved: false,
  updatedAt: null,
  updatedBy: null,
};
const authors: AdminAuthor[] = [];
const adminTopics: AdminTopic[] = [];
const sending: SendingOverview = {
  provider: {
    kind: "resend",
    ready: true,
    problem: null,
    webhook: true,
    webhookUrl: "https://example.com/api/newsletter/webhooks/resend",
  },
  settings: {
    fromName: "Acme",
    fromLocal: "hello",
    domain: "news.example.com",
    replyTo: "",
    postalAddress: "1 High Street, London",
    testEmails: [],
    warmup: false,
    dkimTokens: [],
  },
  siteName: "Acme",
  dns: null,
  account: { domain: null, dns: null },
  blocked: null,
  warmup: { on: false, day: null, cap: null, sentToday: 0 },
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

/** An admin with the post's API stubbed; what each save sent. */
async function admin(page: Page, start: AdminPost) {
  const saves: Record<string, unknown>[] = [];
  let current = start;
  const api = "/api/admin/newsletter";
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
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
          name: "Ada",
          email: "ada@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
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
  await page.route("**/api/admin/email/design", (route) =>
    route.fulfill({ json: brand }),
  );
  await page.route("**/api/admin/email/cards", (route) =>
    route.fulfill({ json: { cards: {} } }),
  );
  await page.route(`**${api}/email-preview`, (route) =>
    route.fulfill({ json: { html: "<p>Drawn</p>" } }),
  );
  await page.route(`**${api}/posts/${start.id}`, (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: current });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    saves.push(body);
    const { baseUpdatedAt: _base, ...fields } = body;
    current = {
      ...current,
      ...(fields as Partial<AdminPost>),
      updatedAt: new Date().toISOString(),
    };
    return route.fulfill({ json: current });
  });
  await page.route(`**${api}/posts/${start.id}/audience*`, (route) =>
    route.fulfill({ json: { total: 12, free: 12, paid: 0, excluded: 0 } }),
  );
  return saves;
}

test("an admin designs a written post on the canvas and comes back to it designed", async ({
  page,
}) => {
  const saves = await admin(page, writtenPost);
  await page.goto(`/admin/newsletter/${writtenPost.id}`);
  await page.getByRole("link", { name: "Design it on the canvas" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/newsletter/${writtenPost.id}/design$`),
  );

  // Its words, made into blocks, drawn as the email sends them.
  await expect(canvas(page)).toContainText("thirty days");
  await expect(canvas(page)).toContainText(
    "You're getting this because you subscribed to Acme.",
  );
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await expect(canvas(page).getByText("A clear headline")).toBeVisible();
  await expect
    .poll(() =>
      saves.some((save) =>
        JSON.stringify(save.design ?? "").includes("A clear headline"),
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved the post")).toBeVisible();

  // Back in the post editor, the words are the canvas's.
  await page.getByRole("button", { name: "Back to the post" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/newsletter/${writtenPost.id}$`),
  );
  await expect(
    page.getByRole("heading", { name: "Designed on the canvas" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open the canvas" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add a paywall break" }),
  ).toHaveCount(0);
  // Nothing left unsaved: the editor opened on the canvas's last copy.
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
});

test("writing a designed post in Markdown again asks first, and the save clears the design", async ({
  page,
}) => {
  const saves = await admin(page, {
    ...writtenPost,
    design: design(),
    body: "# Spring notes\n\nRead the **notes** on [the plans](/pricing).",
  });
  await page.goto(`/admin/newsletter/${writtenPost.id}`);
  await expect(
    page.getByRole("heading", { name: "Designed on the canvas" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Write it in Markdown again" })
    .click();
  let dialog = page.getByRole("alertdialog", {
    name: "Write it in Markdown again?",
  });
  await dialog.getByRole("button", { name: "Keep the design" }).click();
  await expect(
    page.getByRole("heading", { name: "Designed on the canvas" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Write it in Markdown again" })
    .click();
  dialog = page.getByRole("alertdialog", {
    name: "Write it in Markdown again?",
  });
  await dialog
    .getByRole("button", { name: "Write it in Markdown", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Designed on the canvas" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Design it on the canvas" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add a paywall break" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ design: null });
});

test("a post with a paywall break isn't offered the canvas, and its canvas says why", async ({
  page,
}) => {
  await admin(page, {
    ...writtenPost,
    paidBody: "What only members read.",
    access: { rule: { paid: true }, paywall: null },
  });
  await page.goto(`/admin/newsletter/${writtenPost.id}`);
  await expect(
    page.getByRole("button", { name: "Remove the break" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Design it on the canvas" }),
  ).toHaveCount(0);

  await page.goto(`/admin/newsletter/${writtenPost.id}/design`);
  await expect(page.getByText(designedWithBreak)).toBeVisible();
  await page.getByRole("link", { name: "Back to the post" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/newsletter/${writtenPost.id}$`),
  );
});
