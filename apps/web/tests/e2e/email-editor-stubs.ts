import type { Page } from "@playwright/test";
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

// The stubbed API behind email-editor.spec.ts (PRD 146): a campaign built
// with blocks, a saved template, an automation whose email is still words,
// the email styles and the sending settings.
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

export const sending: SendingOverview = {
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
    // Written in Markdown: it opens converted, and stays written until
    // the canvas changes.
    {
      id: "tpl_words",
      name: "Words only",
      subject: "Just words",
      preheader: "",
      body: "Hi {{first_name}},\n\nA letter in words.",
      design: null,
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
  for (const template of library.saved)
    await page.route(`**/api/admin/email/library/${template.id}`, (route) =>
      route.fulfill({
        json: { ...template, ...route.request().postDataJSON() },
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
