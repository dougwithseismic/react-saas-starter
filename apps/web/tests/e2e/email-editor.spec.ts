import { expect, type Page, test } from "@playwright/test";
import {
  type AdminPost,
  defaultEmailDesign,
  type EmailDesignState,
  type EmailTemplateLibrary,
  type EmailTree,
  emailStarters,
  emailTreeBuilder,
  emailTreeRoot,
  type FlowDetail,
  type SendingOverview,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Emails in the page editor (PRD 146), against a stubbed API. An admin
// opens a campaign on the canvas, adds a button from Insert, sees Checks
// hold the send until the button has a link, jumps to it from Checks,
// gives it one and sends; the subject line is typed in the top bar. A
// template and an automation's email open the same way, and the email
// styles open on a sample in Styles. The demo login only looks. What's
// saved and sent is tested against a database in apps/server
// (email-builder.test.ts).
const now = "2026-12-09T10:00:00.000Z";

function campaignTree(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot, {
    ground: "card",
    padding: "medium",
  });
  add("EmailHeading", section, {
    text: "Spring is here",
    level: "h1",
    align: "left",
  });
  add("EmailText", section, {
    text: "Everything is **twenty percent** off until Sunday.",
    style: "body",
    align: "left",
  });
  footer({ text: "", align: "center" });
  return tree;
}

export const campaign: AdminPost = {
  id: "camp_spring",
  kind: "campaign",
  title: "Spring offer",
  slug: "spring-offer-campspri",
  subtitle: "",
  cover: null,
  body: "",
  paidBody: "",
  design: campaignTree(),
  access: null,
  authorIds: [],
  topicIds: [],
  delivery: "email",
  subject: "Twenty percent off",
  subjectB: "",
  subjectTest: null,
  preheader: "",
  seoTitle: "",
  seoDescription: "",
  segment: { audience: "all", topics: [], segmentId: "seg_trial" },
  comments: false,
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

const library: EmailTemplateLibrary = {
  starters: emailStarters({ siteName: "Acme", posts: [], products: [] }),
  saved: [
    {
      id: "tpl_welcome",
      name: "Welcome",
      subject: "Welcome to Acme",
      preheader: "Here's where to start",
      body: "Hi {{first_name}},\n\nThanks for joining.",
      design: campaignTree(),
      updatedBy: "Grace",
      updatedAt: now,
    },
  ],
};

const flow: FlowDetail = {
  flow: {
    id: "flow_welcome",
    name: "Welcome",
    description: "",
    status: "draft",
    trigger: { type: "signed_up" },
    conditions: [],
    steps: [
      {
        id: "step-hello",
        type: "email",
        subject: "Welcome, {{first_name}}",
        preheader: "",
        body: "Hi {{first_name}},\n\nThanks for signing up.",
        design: null,
      },
    ],
    repeat: false,
    starter: null,
    createdBy: null,
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
    enabledAt: null,
    problem: null,
    cantFire: null,
  },
  counts: { active: 0, done: 0, left: 0 },
  stats: [],
  email: { ready: true, reason: null },
} as unknown as FlowDetail;

/** Signed in, with the emails' API stubbed; what's saved, tested and sent. */
export async function signedIn(page: Page, role: "admin" | "viewer") {
  const saves: Record<string, unknown>[] = [];
  const flowSaves: Record<string, unknown>[] = [];
  const tests: string[] = [];
  const published: string[] = [];
  let current = campaign;
  let currentFlow = flow.flow;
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
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/newsletter/sending", (route) =>
    route.fulfill({ json: sending }),
  );
  await page.route("**/api/admin/email/design", (route) =>
    route.fulfill({ json: brand }),
  );
  await page.route("**/api/admin/email/cards", (route) =>
    route.fulfill({ json: { cards: {} } }),
  );
  await page.route("**/api/admin/email/library", (route) =>
    route.fulfill({ json: library }),
  );
  await page.route("**/api/admin/email/library/tpl_welcome", (route) =>
    route.fulfill({
      json: { ...library.saved[0], ...route.request().postDataJSON() },
    }),
  );
  await page.route("**/api/admin/automations/segments", (route) =>
    route.fulfill({
      json: { segments: [], options: { plans: [], products: [], tags: [] } },
    }),
  );
  await page.route("**/api/admin/newsletter/campaigns/*/reach*", (route) =>
    route.fulfill({
      json: {
        segment: { id: "seg_trial", name: "Trial users" },
        total: 12,
        sample: [],
        leftOut: [],
      },
    }),
  );
  await page.route("**/api/admin/newsletter/email-preview", (route) =>
    route.fulfill({ json: { html: "<p>Drawn</p>" } }),
  );
  await page.route("**/api/admin/automations/email-preview", (route) =>
    route.fulfill({ json: { html: "<p>Drawn</p>" } }),
  );
  const postApi = `/api/admin/newsletter/posts/${campaign.id}`;
  await page.route(`**${postApi}`, (route) => {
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
  await page.route(`**${postApi}/test`, (route) => {
    tests.push(campaign.id);
    return route.fulfill({ json: { sentTo: ["admin@example.com"] } });
  });
  await page.route(`**${postApi}/audience*`, (route) =>
    route.fulfill({ json: { total: 12, free: 12, paid: 0, excluded: 0 } }),
  );
  await page.route(`**${postApi}/check`, (route) =>
    route.fulfill({
      json: { issues: [], bytes: 4000, links: 1, images: 0 },
    }),
  );
  await page.route(`**${postApi}/publish`, (route) => {
    published.push(campaign.id);
    current = {
      ...current,
      status: "published",
      publishedAt: now,
      send: {
        id: "send_spring",
        status: "sending",
        recipients: 12,
        sent: 0,
        queued: 12,
        failed: 0,
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        pausedReason: null,
      },
    };
    return route.fulfill({ json: current });
  });
  await page.route(`**${postApi}/results*`, (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/admin/automations/flows/flow_welcome", (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: { ...flow, flow: currentFlow } });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    flowSaves.push(body);
    currentFlow = { ...currentFlow, ...(body as object), updatedAt: now };
    return route.fulfill({ json: currentFlow });
  });
  await page.route(
    "**/api/admin/automations/flows/flow_welcome/test",
    (route) => {
      tests.push("flow_welcome");
      return route.fulfill({ json: { sentTo: "admin@example.com" } });
    },
  );
  return { saves, flowSaves, tests, published };
}

const canvas = (page: Page) => page.locator("[data-email-root]");

test("an admin builds a campaign on the canvas, fixes what Checks finds and sends it", async ({
  page,
  isMobile,
}) => {
  const { saves, published } = await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);

  // The email on the canvas, drawn as it's sent: its words and its footer.
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(canvas(page)).toContainText("twenty percent");
  await expect(canvas(page)).toContainText(
    "You're getting this because you subscribed to Acme.",
  );
  await expect(canvas(page)).toContainText("Unsubscribe");

  // The subject line, typed in place (a phone's is under its button).
  if (isMobile)
    await page.getByRole("button", { name: "Subject line" }).click();
  const subject = page.getByRole("textbox", { name: "Subject", exact: true });
  await expect(subject).toHaveValue("Twenty percent off");
  await subject.fill("Spring: twenty percent off");
  await expect
    .poll(() =>
      saves.some((save) => save.subject === "Spring: twenty percent off"),
    )
    .toBe(true);
  if (isMobile) await page.keyboard.press("Escape");

  // A button from Insert, with no link yet.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Button", exact: true }).click();
  await expect(canvas(page).getByText("Read more")).toBeVisible();
  await expect(canvas(page).getByText("No link")).toBeVisible();

  // Send refuses, names the check and jumps to it: on a phone, straight to
  // the button's panel.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText('Fix this first: The button "Read more" has no link.'),
  ).toBeVisible();
  if (!isMobile) {
    const checks = page.getByRole("list", { name: "To fix" });
    await expect(checks).toContainText('The button "Read more" has no link.');
    await checks.getByRole("button", { name: /has no link/ }).click();
  }

  // Its link, set in the Style panel.
  const style = page.getByRole("complementary", { name: "Style" });
  await expect(style.getByRole("heading", { name: "Button" })).toBeVisible();
  const address = style.getByRole("textbox", { name: "Address" });
  await address.fill("https://example.com/spring");
  await address.press("Enter");
  if (isMobile) await page.getByRole("button", { name: "Done" }).click();
  await expect(canvas(page).getByText("No link")).toHaveCount(0);
  await expect
    .poll(() =>
      saves.some((save) =>
        JSON.stringify(save.design ?? "").includes(
          "https://example.com/spring",
        ),
      ),
    )
    .toBe(true);

  // Now it goes.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send the campaign" });
  await dialog.getByRole("button", { name: "Send to 12 people" }).click();
  await expect(
    page.getByText("Sent. It's sending to 12 people."),
  ).toBeVisible();
  expect(published).toEqual([campaign.id]);
});

test("Checks names the subject line, the views redraw the email, and the inbox preview shows it", async ({
  page,
  isMobile,
}) => {
  test.skip(
    isMobile,
    "The views and the inbox preview are the same on a phone",
  );
  await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();

  // No preview text: a warning, which jumps to the field.
  await page.getByRole("tab", { name: /Checks/ }).click();
  const warnings = page.getByRole("list", { name: "Worth a look" });
  await warnings.getByRole("button", { name: /no preview text/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Preview text" }),
  ).toBeFocused();

  // Dark, Phone and Images off redraw it.
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "dark");
  await page.getByRole("button", { name: "Phone", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "phone");
  await page.getByRole("button", { name: "Images off", exact: true }).click();
  await expect(canvas(page)).toHaveAttribute("data-email-view", "images");

  // As an inbox lists it.
  await page.getByRole("button", { name: "Inbox preview" }).click();
  await expect(page.locator("[data-inbox=gmail]")).toContainText(
    "Twenty percent off",
  );
  await page.getByRole("radio", { name: "Apple Mail" }).click();
  await expect(page.locator("[data-inbox=apple]")).toContainText("Acme");
});

test("a template, an automation's email and the email styles open in the editor", async ({
  page,
}) => {
  const { flowSaves } = await signedIn(page, "admin");

  await page.goto("/admin/email/library/tpl_welcome");
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();

  // An automation's email, from Markdown: a first name shows as a sample.
  await page.goto("/admin/automations/people/flow_welcome/emails/step-hello");
  await expect(canvas(page)).toContainText("Thanks for signing up.");
  await expect(canvas(page).locator("[data-email-slot]").first()).toHaveText(
    "Sam",
  );
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await expect(canvas(page).getByText("A clear headline")).toBeVisible();
  await expect.poll(() => flowSaves.length).toBeGreaterThan(0);
  expect(JSON.stringify(flowSaves.at(-1))).toContain("A clear headline");

  // The email styles, on a sample, open in Styles.
  await page.goto("/admin/email/design");
  await expect(canvas(page)).toContainText("This is how your emails look");
  await expect(page.getByRole("tab", { name: "Styles" })).toHaveAttribute(
    "data-state",
    "active",
  );
});

test("the demo login opens a campaign but changes nothing", async ({
  page,
}) => {
  const { saves } = await signedIn(page, "viewer");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(canvas(page).getByText("Spring is here")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);
  expect(saves).toHaveLength(0);
});
