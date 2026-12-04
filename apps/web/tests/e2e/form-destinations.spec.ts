import { expect, type Page, test } from "@playwright/test";
import {
  type FormConnect,
  type FormDelivery,
  type FormDestination,
  type FormDetail,
  formFields,
  formQuestionCount,
  formTemplates,
  type Submission,
  type WebhookEndpoint,
} from "@repo/contracts";

// The Connect tab and the inbox's "Sent to" list (PRD 74), against a stubbed
// API. Sending, retries, spam restores and signing are tested against a
// database and a local receiver in apps/server
// (tests/integration/form-destinations.test.ts).
const now = "2026-11-29T10:00:00.000Z";
const secret = "whsec_e2eFormSecretShownOnce012345";
const template =
  formTemplates.find((entry) => entry.id === "contact") ?? formTemplates[0];
if (!template) throw new Error("No form template");
const definition = template.definition();

const form: FormDetail = {
  id: "form_e2e",
  name: "Contact",
  slug: "contact",
  status: "live",
  unpublished: false,
  submissions: 1,
  newSubmissions: 0,
  lastSubmissionAt: now,
  updatedAt: now,
  publishedAt: now,
  fields: formQuestionCount(definition),
  draft: definition,
  published: definition,
  screens: {},
  publishedScreens: {},
  layout: null,
  publishedLayout: null,
  pages: [],
};

const submission: Submission = {
  id: "sub_e2e",
  formId: form.id,
  status: "read",
  starred: false,
  email: "ada@example.com",
  answers: { name: "Ada", email: "ada@example.com", message: "Hello" },
  context: {
    page: "/contact",
    title: "Contact",
    referrer: null,
    utm: {},
    clickIds: {},
    firstTouch: null,
    locale: "en-GB",
    device: "desktop",
    country: null,
    variants: [],
    userId: null,
    userEmail: null,
    spamReason: null,
  },
  createdAt: now,
};

async function stubForm(page: Page, role: "admin" | "viewer" = "admin") {
  const state: FormConnect = {
    destinations: [],
    webhooks: [],
    setup: {
      email: true,
      reply: true,
      newsletter: true,
      download: true,
      stock: true,
      alertsChannel: true,
    },
  };
  const bodies: Record<string, unknown[]> = {
    destinations: [],
    webhooks: [],
    retries: [],
  };
  let deliveries: FormDelivery[] = [
    {
      id: "fd_slack",
      kind: "slack",
      label: "Slack · alerts channel",
      status: "failed",
      attempts: 5,
      error: "Slack answered 404",
      at: now,
      retryable: true,
    },
    {
      id: "whd_1",
      kind: "webhook",
      label: "Zapier: leads",
      status: "sent",
      attempts: 1,
      error: null,
      at: now,
      retryable: false,
    },
  ];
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
  const base = `**/api/admin/forms/${form.id}`;
  await page.route(base, (route) => route.fulfill({ json: form }));
  await page.route(`${base}/connect`, (route) =>
    route.fulfill({ json: state }),
  );
  await page.route(`${base}/destinations`, (route) => {
    const body = route.request().postDataJSON() as {
      config: FormDestination["config"];
    };
    bodies.destinations?.push(body);
    const created: FormDestination = {
      id: `dest_${state.destinations.length + 1}`,
      formId: form.id,
      enabled: true,
      config: body.config,
      lastStatus: null,
      lastError: null,
      lastAt: null,
      createdAt: now,
      updatedAt: now,
    };
    state.destinations = [...state.destinations, created];
    return route.fulfill({ status: 201, json: created });
  });
  await page.route(/\/destinations\/[^/]+\/test$/, (route) => {
    const id = route.request().url().split("/").at(-2);
    const destination = state.destinations.find((item) => item.id === id);
    if (!destination) return route.fulfill({ status: 404, json: {} });
    Object.assign(destination, {
      lastStatus: "sent",
      lastAt: new Date().toISOString(),
    });
    return route.fulfill({
      json: { status: "sent", error: null, destination },
    });
  });
  await page.route(`${base}/webhooks`, (route) => {
    const body = route.request().postDataJSON() as {
      url: string;
      description: string;
    };
    bodies.webhooks?.push(body);
    const created: WebhookEndpoint = {
      id: "wh_form",
      url: body.url,
      description: body.description || "Contact form",
      events: ["form.submitted"],
      formIds: [form.id],
      enabled: true,
      disabledReason: null,
      secretHint: "whsec_…2345",
      lastDelivery: null,
      createdAt: now,
      updatedAt: now,
    };
    state.webhooks = [...state.webhooks, created];
    return route.fulfill({ status: 201, json: { ...created, secret } });
  });
  await page.route(`${base}/submissions?*`, (route) =>
    route.fulfill({
      json: {
        submissions: [submission],
        fields: formFields(definition),
        counts: { inbox: 1, all: 1 },
        total: 1,
        page: 1,
        pageSize: 25,
      },
    }),
  );
  await page.route(`${base}/submissions/${submission.id}`, (route) =>
    route.fulfill({ json: submission }),
  );
  await page.route(`${base}/submissions/${submission.id}/deliveries`, (route) =>
    route.fulfill({ json: { deliveries } }),
  );
  await page.route(/\/deliveries\/[^/]+\/retry$/, (route) => {
    bodies.retries?.push(route.request().url());
    deliveries = deliveries.map((item) =>
      item.id === "fd_slack"
        ? {
            ...item,
            status: "sent",
            error: null,
            retryable: false,
            attempts: 1,
          }
        : item,
    );
    return route.fulfill({ json: { deliveries } });
  });
  return bodies;
}

test("Connect adds an email step, tests it, and adds a form webhook", async ({
  page,
}) => {
  const bodies = await stubForm(page);
  await page.goto(`/admin/forms/${form.id}?tab=connect`);
  await expect(page.getByRole("heading", { name: "Connect" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Connect" }).first(),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("link", { name: "Build" }).first(),
  ).not.toHaveAttribute("aria-current", "page");

  await page.getByRole("button", { name: /Email the team/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("And these addresses").fill("sales@example.com");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(bodies.destinations?.[0]).toEqual({
    config: {
      kind: "email",
      admins: true,
      to: ["sales@example.com"],
      subject: "New answer to {{form}}",
    },
  });
  const row = page.getByRole("listitem", {
    name: "Email to admins and 1 more",
  });
  await expect(row).toContainText("Nothing sent yet");
  await row.getByRole("button", { name: "Send a test" }).click();
  await expect(
    page.getByText("Test sent. Check the team's inbox."),
  ).toBeVisible();
  await expect(row).toContainText("Sent just now");

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: /Send to a webhook/ }).click();
  await dialog
    .getByLabel("Endpoint address")
    .fill("https://hooks.zapier.com/hooks/catch/1/a/");
  await dialog.getByRole("button", { name: "Add webhook" }).click();
  await expect(dialog.getByText(secret)).toBeVisible();
  // The secret stays up until it's been copied.
  await page.keyboard.press("Escape");
  await expect(dialog.getByText(secret)).toBeVisible();
  await dialog.getByRole("button", { name: "I've copied it" }).click();
  await expect(dialog).toBeHidden();
  expect(bodies.webhooks?.[0]).toEqual({
    url: "https://hooks.zapier.com/hooks/catch/1/a/",
    description: "",
  });
  await expect(
    page.getByRole("listitem", { name: "Contact form" }),
  ).toContainText("This form only");
});

test("the inbox drawer shows where an answer went and retries a failure", async ({
  page,
}) => {
  const bodies = await stubForm(page);
  await page.goto(
    `/admin/forms/${form.id}?tab=submissions&open=${submission.id}`,
  );
  await expect(page.getByRole("heading", { name: "Sent to" })).toBeVisible();
  await expect(page.getByText("Slack answered 404")).toBeVisible();
  await expect(page.getByText("Zapier: leads")).toBeVisible();
  await page
    .getByRole("button", { name: "Retry Slack · alerts channel" })
    .click();
  await expect(page.getByText("Slack answered 404")).toBeHidden();
  expect(bodies.retries).toHaveLength(1);
});

test("a viewer sees Connect but can't change it", async ({ page }) => {
  await stubForm(page, "viewer");
  await page.goto(`/admin/forms/${form.id}?tab=connect`);
  await expect(page.getByText("Nothing is connected yet.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Email the team/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);
});
