import { expect, type Page, test } from "@playwright/test";
import {
  type AdminPost,
  type CampaignList,
  type CampaignReach,
  defaultEmailDesign,
  type EmailDesignState,
  type EmailList,
  type EmailSavedTemplate,
  type EmailTemplateLibrary,
  emailStarters,
  emailTreeBuilder,
  emailTreeRoot,
  type PeopleSegment,
  type PresendCheck,
  type SendingOverview,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Emails → Campaigns (PRD 145, part C; a view of the list since PRD
// 146), against a stubbed API. An admin sees a sent campaign's results in
// the list, starts a new one to a
// segment from a template, sees who it reaches and who in the segment it
// leaves out and why, changes the segment and sends it. The demo login
// reads only. Who's counted, the send and its results are tested against a
// database in apps/server (newsletter-campaigns.test.ts).
const now = "2026-12-09T10:00:00.000Z";

const segment = (id: string, name: string): PeopleSegment => ({
  id,
  name,
  description: "",
  rules: { match: "all", conditions: [{ type: "has_tag", tag: id.slice(4) }] },
  updatedBy: "Grace",
  createdAt: now,
  updatedAt: now,
  usedBy: { automations: [], posts: [], campaigns: [] },
});
const segments = [
  segment("seg_trial", "Trial users"),
  segment("seg_bought", "Bought once"),
];

const campaign: AdminPost = {
  id: "camp_spring",
  kind: "campaign",
  title: "Spring offer",
  slug: "spring-offer-campspri",
  subtitle: "",
  cover: null,
  body: "Everything is twenty percent off until Sunday.",
  paidBody: "",
  design: null,
  access: null,
  authorIds: [],
  topicIds: [],
  delivery: "email",
  subject: "Twenty percent off",
  subjectB: "",
  subjectTest: null,
  preheader: "Until Sunday",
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

const reaches: Record<string, CampaignReach> = {
  seg_trial: {
    segment: { id: "seg_trial", name: "Trial users" },
    total: 12,
    sample: [
      { email: "ada@example.com", name: "Ada Lovelace" },
      { email: "grace@example.com", name: null },
    ],
    leftOut: [
      { reason: "not_subscribed", count: 3 },
      { reason: "unsubscribed", count: 1 },
    ],
  },
  seg_bought: {
    segment: { id: "seg_bought", name: "Bought once" },
    total: 4,
    sample: [{ email: "lin@example.com", name: "Lin" }],
    leftOut: [],
  },
};

const list: CampaignList = {
  campaigns: [
    {
      id: "camp_launch",
      title: "Launch week",
      status: "published",
      segment: { id: "seg_trial", name: "Trial users" },
      scheduledAt: null,
      publishedAt: now,
      updatedAt: now,
      send: {
        id: "send_launch",
        status: "sent",
        recipients: 1240,
        sent: 1240,
        queued: 0,
        failed: 0,
        createdAt: now,
        startedAt: now,
        finishedAt: now,
        pausedReason: null,
      },
      opens: 512,
      clicks: 87,
      unsubscribes: 6,
    },
  ],
};

const library: EmailTemplateLibrary = {
  starters: emailStarters({ siteName: "Acme", posts: [], products: [] }),
  saved: [],
};
const offer = library.starters.find((starter) => starter.key === "offer");

const check: PresendCheck = { issues: [], bytes: 4000, links: 1, images: 0 };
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

/** Admin → Emails' list: the sent campaign, with its results. */
const emailList: EmailList = {
  emails: [
    {
      id: "campaign:camp_launch",
      stream: "campaigns",
      ref: { kind: "campaign", campaignId: "camp_launch" },
      name: "Launch week",
      subject: "Ten percent off, this week",
      context: "",
      to: "Trial users",
      state: "sent",
      note: null,
      scheduledAt: null,
      lastSentAt: "2026-12-06T10:00:00.000Z",
      logged: true,
      updatedAt: now,
      edited: false,
      results: { recipients: 1240, opens: 413, clicks: 6 },
    },
  ],
  morePosts: 0,
};

/** Signed in, with the campaigns' API stubbed; what's created and saved. */
async function signedIn(page: Page, role: "admin" | "viewer") {
  const created: unknown[] = [];
  const saves: Record<string, unknown>[] = [];
  const published: string[] = [];
  let current = campaign;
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
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
  await page.route("**/api/admin/automations/segments", (route) =>
    route.fulfill({
      json: { segments, options: { plans: [], products: [], tags: [] } },
    }),
  );
  await page.route("**/api/admin/newsletter/sending", (route) =>
    route.fulfill({ json: sending }),
  );
  // The editor draws the campaign in the email styles (PRD 146).
  const brand: EmailDesignState = {
    design: defaultEmailDesign,
    fromSite: defaultEmailDesign,
    saved: false,
    updatedAt: null,
    updatedBy: null,
  };
  await page.route("**/api/admin/email/design", (route) =>
    route.fulfill({ json: brand }),
  );
  await page.route("**/api/admin/email/library", (route) =>
    route.fulfill({ json: library }),
  );
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({ json: emailList }),
  );
  await page.route("**/api/admin/email/list/*/preview", (route) =>
    route.fulfill({
      json: { subject: "Launch week", html: "<p>Drawn</p>", bytes: 13 },
    }),
  );
  await page.route("**/api/admin/email/library/*/preview", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: { subject: id, html: `<p>Drawn: ${id}</p>`, bytes: 20 },
    });
  });
  await page.route("**/api/admin/newsletter/email-preview", (route) =>
    route.fulfill({
      json: { subject: "Twenty percent off", html: "<p>Drawn</p>", bytes: 9 },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/newsletter/campaigns",
    (route) => {
      if (route.request().method() !== "POST")
        return route.fulfill({ json: list });
      created.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: campaign });
    },
  );
  await page.route(
    `**/api/admin/newsletter/campaigns/${campaign.id}/reach*`,
    (route) => {
      const given = new URL(route.request().url()).searchParams.get(
        "segmentId",
      );
      return route.fulfill({
        json: reaches[given ?? current.segment.segmentId ?? ""],
      });
    },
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
      updatedAt: "2026-12-09T10:05:00.000Z",
    };
    return route.fulfill({ json: current });
  });
  await page.route(`**${postApi}/audience*`, (route) =>
    route.fulfill({
      json: {
        total: reaches[current.segment.segmentId ?? ""]?.total ?? 0,
        free: 0,
        paid: 0,
        excluded: 0,
      },
    }),
  );
  await page.route(`**${postApi}/check`, (route) =>
    route.fulfill({ json: check }),
  );
  await page.route(`**${postApi}/publish`, (route) => {
    published.push(current.segment.segmentId ?? "");
    current = {
      ...current,
      status: "published",
      publishedAt: now,
      send: list.campaigns[0]?.send
        ? { ...list.campaigns[0].send, recipients: 4, sent: 0, queued: 4 }
        : null,
    };
    return route.fulfill({ json: current });
  });
  return { created, saves, published };
}

test("an admin sees a campaign's results and starts one to a segment from a template", async ({
  page,
}) => {
  expect(offer).toBeDefined();
  const { created } = await signedIn(page, "admin");
  // The old address is Admin → Emails' Campaigns view.
  await page.goto("/admin/email/campaigns");
  await expect(page).toHaveURL(/\/admin\/email\?view=campaigns$/);

  // A sent one's results.
  await expect(
    page
      .getByRole("navigation", { name: "Streams" })
      .getByRole("link", { name: /^Campaigns/ }),
  ).toHaveAttribute("aria-current", "page");
  const row = page
    .locator("tr:has([data-email])")
    .filter({ hasText: "Launch week" });
  await expect(row).toContainText("Trial users");
  await expect(row).toContainText("1,240 people · 413 opened · 6 clicked");

  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog", { name: "New campaign" });
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(dialog.getByText("Name the campaign")).toBeVisible();
  expect(created).toHaveLength(0);
  await dialog.getByLabel("Name").fill("Spring offer");
  await dialog.getByLabel("Segment").click();
  await page.getByRole("option", { name: "Trial users" }).click();
  await dialog.getByRole("radio", { name: "Offer" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/email/campaigns/${campaign.id}$`),
  );
  expect(created).toEqual([
    {
      title: "Spring offer",
      segmentId: "seg_trial",
      start: {
        subject: offer?.subject,
        preheader: offer?.preheader,
        body: offer?.body,
        design: null,
      },
    },
  ]);
});

test("a campaign started from a template built with blocks starts with them", async ({
  page,
}) => {
  const { created } = await signedIn(page, "admin");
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
  footer({ text: "", align: "center" });
  const designed: EmailSavedTemplate = {
    id: "tpl_spring",
    name: "Spring",
    subject: "Spring is here",
    preheader: "",
    body: "# Spring is here",
    design: tree,
    updatedBy: "Grace",
    updatedAt: now,
  };
  await page.route("**/api/admin/email/library", (route) =>
    route.fulfill({ json: { ...library, saved: [designed] } }),
  );
  await page.goto("/admin/email?view=campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog", { name: "New campaign" });
  await dialog.getByLabel("Name").fill("Spring");
  await dialog.getByRole("radio", { name: "Spring" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/email/campaigns/${campaign.id}$`),
  );
  expect(created).toMatchObject([
    {
      title: "Spring",
      start: { subject: "Spring is here", design: tree },
    },
  ]);
});

test("the editor says who it reaches and who's left out, and sends it to the segment picked", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The campaign's settings are in the wide editor's panel");
  const { saves, published } = await signedIn(page, "admin");
  await page.goto(`/admin/email/campaigns/${campaign.id}`);

  // An email in the editor, not a post: nothing for the site.
  await expect(page.locator("[data-email-root]")).toContainText(
    "twenty percent off until Sunday",
  );
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Spring offer",
  );
  await expect(page.getByLabel("Subtitle")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Translations" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Back to campaigns" }),
  ).toBeVisible();

  // Who it reaches, a few by name, and who it leaves out and why.
  const reach = page.getByRole("region", { name: "Who it goes to" });
  await expect(reach).toContainText("Goes to 12 people");
  await expect(reach).toContainText("“Trial users”");
  await expect(reach).toContainText("Ada Lovelace · ada@example.com");
  await expect(reach).toContainText("and 10 more");
  await expect(reach).toContainText("4 in the segment left out");
  await expect(reach).toContainText(
    "3 haven't agreed to marketing email: they have an account but don't subscribe to the newsletter",
  );
  await expect(reach).toContainText("1 unsubscribed");

  // Cleared, it asks for a segment rather than showing the saved one's.
  await page.getByLabel("Segment").click();
  await page.getByRole("option", { name: "Pick a segment" }).click();
  await expect(
    page.getByText("Pick a segment to see who it goes to."),
  ).toBeVisible();
  await expect(reach).toHaveCount(0);

  // Another segment: its reach, and saved as it's picked.
  await page.getByLabel("Segment").click();
  await page.getByRole("option", { name: "Bought once" }).click();
  await expect(reach).toContainText("Goes to 4 people");
  await expect(reach).not.toContainText("left out");
  await expect
    .poll(() =>
      saves.some(
        (save) =>
          (save.segment as { segmentId?: string } | undefined)?.segmentId ===
          "seg_bought",
      ),
    )
    .toBe(true);

  // Sent now, to the segment picked.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send the campaign" });
  await expect(
    dialog.getByRole("region", { name: "Who it goes to" }),
  ).toContainText("Goes to 4 people");
  await dialog.getByRole("button", { name: "Send to 4 people" }).click();
  await expect(page.getByText("Sent. It's sending to 4 people.")).toBeVisible();
  expect(published).toEqual(["seg_bought"]);
});

test("the demo login reads campaigns but can't start or send one", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "viewer");
  await page.goto("/admin/email/campaigns");
  await expect(
    page.locator("tr:has([data-email])").filter({ hasText: "Launch week" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "New campaign" })).toHaveCount(
    0,
  );
  await page.goto(`/admin/email/campaigns/${campaign.id}`);
  await expect(page.locator("[data-email-root]")).toContainText(
    "twenty percent off until Sunday",
  );
  // A phone's settings panel comes up as a sheet.
  if (isMobile) await page.getByRole("button", { name: "Style" }).click();
  await expect(
    page.getByRole("region", { name: "Who it goes to" }),
  ).toContainText("Goes to 12 people");
  await expect(page.getByLabel("Segment")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toHaveCount(0);
});
