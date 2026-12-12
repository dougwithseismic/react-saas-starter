import { expect, type Page, test } from "@playwright/test";
import type {
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEvent,
} from "@repo/contracts";

// The API is stubbed: signing, retries, address checks and secrets are tested
// against a database and a local receiver in apps/server
// (tests/integration/webhooks.test.ts).
const now = "2026-11-29T10:00:00.000Z";
const secret = "whsec_e2eSecretShownOnce0123456789";

const endpoint = (
  overrides: Partial<WebhookEndpoint> & Pick<WebhookEndpoint, "id">,
): WebhookEndpoint => ({
  url: "https://hooks.zapier.com/hooks/catch/123/abc/",
  description: "Zapier: new customers",
  events: ["user.signed_up", "payment.first"],
  formIds: [],
  enabled: true,
  disabledReason: null,
  secretHint: "whsec_…6789",
  lastDelivery: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

const failedDelivery = (endpointId: string): WebhookDelivery => ({
  id: "del_failed",
  endpointId,
  eventId: "evt_failed",
  eventType: "payment.first",
  status: "failed",
  replay: false,
  nextAttemptAt: null,
  deliveredAt: null,
  createdAt: now,
  payload: {
    id: "evt_failed",
    type: "payment.first",
    created: 1795946400,
    data: { organization: { id: "org_1", name: "Acme" } },
  },
  attempts: [1, 2, 3].map((attempt) => ({
    id: `att_${attempt}`,
    attempt,
    manual: false,
    statusCode: 500,
    responseSnippet: '{"error":"boom"}',
    error: "The endpoint answered 500",
    durationMs: 120 + attempt,
    createdAt: now,
  })),
});

/** A sign-up replayed from Admin → Developers (PRD 105, part B2). */
const replayed = (endpointId: string): WebhookDelivery => ({
  ...failedDelivery(endpointId),
  id: "del_replay",
  eventId: "evt_signed_up",
  eventType: "user.signed_up",
  status: "delivered",
  replay: true,
  deliveredAt: now,
  payload: {
    id: "evt_signed_up",
    type: "user.signed_up",
    created: 1795946400,
    data: { user: { id: "user_1", email: "ada@example.com" } },
  },
  attempts: [
    {
      id: "att_replay",
      attempt: 1,
      manual: false,
      statusCode: 200,
      responseSnippet: "ok",
      error: null,
      durationMs: 88,
      createdAt: now,
    },
  ],
});

async function admin(
  page: Page,
  initial: WebhookEndpoint[] = [],
  role: "admin" | "viewer" = "admin",
) {
  let endpoints = initial;
  const deliveries = new Map<string, WebhookDelivery[]>();
  for (const entry of initial)
    deliveries.set(
      entry.id,
      entry.lastDelivery ? [replayed(entry.id), failedDelivery(entry.id)] : [],
    );
  const bodies: unknown[] = [];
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
  await page.route("**/api/admin/webhooks", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        url: string;
        description: string;
        events: WebhookEvent[];
      };
      bodies.push(body);
      const created = endpoint({ id: "wh_new", ...body });
      endpoints = [...endpoints, created];
      deliveries.set(created.id, []);
      return route.fulfill({
        status: 201,
        json: { ...created, secret },
      });
    }
    return route.fulfill({ json: { endpoints } });
  });
  await page.route(/\/api\/admin\/webhooks\/[^/]+\/test$/, (route) => {
    const id = route.request().url().split("/").at(-2) ?? "";
    const delivery: WebhookDelivery = {
      id: "del_test",
      endpointId: id,
      eventId: "evt_test",
      eventType: "webhook.test",
      status: "delivered",
      replay: false,
      nextAttemptAt: null,
      deliveredAt: now,
      createdAt: now,
      payload: {
        id: "evt_test",
        type: "webhook.test",
        created: 1795946400,
        data: { message: "A test from Admin → Integrations" },
      },
      attempts: [
        {
          id: "att_test",
          attempt: 1,
          manual: false,
          statusCode: 200,
          responseSnippet: '{"status":"success"}',
          error: null,
          durationMs: 87,
          createdAt: now,
        },
      ],
    };
    deliveries.set(id, [delivery, ...(deliveries.get(id) ?? [])]);
    endpoints = endpoints.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            lastDelivery: {
              status: "delivered",
              statusCode: 200,
              eventType: "webhook.test",
              at: now,
            },
          }
        : entry,
    );
    return route.fulfill({ json: delivery });
  });
  await page.route(/\/api\/admin\/webhooks\/[^/]+\/deliveries$/, (route) => {
    const id = route.request().url().split("/").at(-2) ?? "";
    return route.fulfill({ json: { deliveries: deliveries.get(id) ?? [] } });
  });
  await page.route(/\/redeliver$/, (route) => {
    const parts = route.request().url().split("/");
    const id = parts.at(-4) ?? "";
    const list = deliveries.get(id) ?? [];
    const [first] = list.filter((entry) => entry.id === parts.at(-2));
    if (!first) return route.fulfill({ status: 404, json: {} });
    const next: WebhookDelivery = {
      ...first,
      status: "delivered",
      deliveredAt: now,
      attempts: [
        ...first.attempts,
        {
          id: "att_manual",
          attempt: first.attempts.length + 1,
          manual: true,
          statusCode: 200,
          responseSnippet: "ok",
          error: null,
          durationMs: 64,
          createdAt: now,
        },
      ],
    };
    deliveries.set(
      id,
      list.map((entry) => (entry.id === next.id ? next : entry)),
    );
    return route.fulfill({ json: next });
  });
  await page.route(/\/api\/admin\/webhooks\/[^/]+$/, async (route) => {
    const id = route.request().url().split("/").at(-1) ?? "";
    if (route.request().method() === "DELETE") {
      endpoints = endpoints.filter((entry) => entry.id !== id);
      return route.fulfill({ status: 204, body: "" });
    }
    const body = route.request().postDataJSON() as Partial<WebhookEndpoint>;
    bodies.push(body);
    endpoints = endpoints.map((entry) =>
      entry.id === id ? { ...entry, ...body } : entry,
    );
    return route.fulfill({
      json: endpoints.find((entry) => entry.id === id),
    });
  });
  return { bodies };
}

test("an admin adds a webhook, copies its secret once and sends a test", async ({
  page,
}) => {
  const stub = await admin(page);
  await page.goto("/admin/integrations");
  await expect(
    page.getByRole("heading", { name: "Integrations", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("No webhooks yet")).toBeVisible();
  await expect(page.getByText("Catch Hook", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Add your first webhook" }).click();
  const form = page.getByRole("form", { name: "New webhook" });
  await form.getByRole("button", { name: "Add webhook" }).click();
  await expect(form.getByText("Use the https:// address")).toBeVisible();

  await form
    .getByLabel("Endpoint address")
    .fill("https://hooks.zapier.com/hooks/catch/123/abc/");
  await form.getByLabel("Name").fill("Zapier: new customers");
  await form.getByRole("checkbox", { name: /A test finished/ }).click();
  await form.getByRole("button", { name: "Add webhook" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Copy the signing secret now")).toBeVisible();
  await expect(dialog.getByText(secret)).toBeVisible();
  await dialog.getByRole("button", { name: "I've copied it" }).click();
  await expect(page.getByText(secret)).toHaveCount(0);
  expect(stub.bodies.at(-1)).toMatchObject({
    url: "https://hooks.zapier.com/hooks/catch/123/abc/",
    description: "Zapier: new customers",
  });
  expect((stub.bodies.at(-1) as { events: string[] }).events).not.toContain(
    "experiment.finished",
  );

  const row = page
    .getByRole("table", { name: "Webhooks" })
    .getByRole("row", { name: /Zapier: new customers/ });
  await expect(row).toContainText("No deliveries yet");
  await row.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText("Test delivered (200)")).toBeVisible();
  await expect(row).toContainText("Delivered · 200 · Test");
  await expect(page).toHaveURL(/endpoint=wh_new/);
  const log = page.getByRole("table", { name: "Deliveries" });
  await expect(log.getByRole("row", { name: /Test/ })).toContainText(
    "Delivered",
  );
});

test("the deliveries log shows each attempt and redelivers", async ({
  page,
}) => {
  await admin(page, [
    endpoint({
      id: "wh_1",
      lastDelivery: {
        status: "failed",
        statusCode: 500,
        eventType: "payment.first",
        at: now,
      },
    }),
  ]);
  await page.goto("/admin/integrations");
  const row = page
    .getByRole("table", { name: "Webhooks" })
    .getByRole("row", { name: /Zapier: new customers/ });
  await expect(row).toContainText(
    "Failed · 500 · A customer paid for the first time",
  );
  await row.getByRole("link", { name: "Deliveries" }).click();
  await expect(page).toHaveURL(/endpoint=wh_1/);

  const log = page.getByRole("table", { name: "Deliveries" });
  const delivery = log.getByRole("row", {
    name: /A customer paid for the first time/,
  });
  const details = log.locator(
    'details[data-delivery-details="A customer paid for the first time"]',
  );
  await expect(delivery).toContainText("Failed");
  await expect(delivery).toContainText("3 attempts");
  await details.getByText("Attempts and payload").click();
  await expect(details.getByRole("list", { name: "Attempts" })).toContainText(
    "Attempt 3",
  );
  await expect(details).toContainText("The endpoint answered 500");
  await expect(details).toContainText('"type": "payment.first"');

  await delivery.getByRole("button", { name: "Redeliver" }).click();
  await expect(delivery).toContainText("Delivered");
  await expect(details).toContainText("Attempt 4 (redelivered)");

  // An event replayed from Developers is a delivery of its own, marked so.
  const replay = log.getByRole("row", {
    name: /Someone signed up/,
  });
  await expect(replay).toContainText("Delivered");
  await expect(replay.getByText("Replay", { exact: true })).toBeVisible();
  await expect(delivery.getByText("Replay", { exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "Close" }).click();
  await expect(page.getByRole("table", { name: "Deliveries" })).toHaveCount(0);
});

test("an admin turns a webhook off, rolls its secret and deletes it", async ({
  page,
}) => {
  const stub = await admin(page, [endpoint({ id: "wh_1" })]);
  await page.goto("/admin/integrations");
  const row = page
    .getByRole("table", { name: "Webhooks" })
    .getByRole("row", { name: /Zapier: new customers/ });
  await row.getByRole("switch", { name: /Send to/ }).click();
  await expect(row).toContainText("Off");
  expect(stub.bodies.at(-1)).toEqual({ enabled: false });

  await page.route(/\/api\/admin\/webhooks\/[^/]+\/secret$/, (route) =>
    route.fulfill({
      json: { ...endpoint({ id: "wh_1" }), secret: "whsec_rolled" },
    }),
  );
  await row.getByRole("button", { name: /More for/ }).click();
  await page.getByRole("menuitem", { name: "Roll secret" }).click();
  await page.getByRole("button", { name: "Roll secret" }).click();
  await expect(page.getByText("whsec_rolled")).toBeVisible();
  await page.getByRole("button", { name: "I've copied it" }).click();

  await row.getByRole("button", { name: /More for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete webhook" }).click();
  await expect(page.getByText("No webhooks yet")).toBeVisible();
});

test("a viewer sees masked addresses and the log, but changes nothing", async ({
  page,
}) => {
  await admin(
    page,
    [
      endpoint({
        id: "wh_1",
        url: "https://hooks.zapier.com/…abc/",
        lastDelivery: {
          status: "failed",
          statusCode: 500,
          eventType: "payment.first",
          at: now,
        },
      }),
    ],
    "viewer",
  );
  await page.goto("/admin/integrations");
  const row = page
    .getByRole("table", { name: "Webhooks" })
    .getByRole("row", { name: /Zapier: new customers/ });
  await expect(row).toContainText("https://hooks.zapier.com/…abc/");
  await expect(row.getByRole("switch")).toHaveCount(0);
  await expect(row.getByRole("button", { name: /More for/ })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Send a test" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add webhook" })).toHaveCount(
    0,
  );
  await row.getByRole("link", { name: "Deliveries" }).click();
  const delivery = page
    .getByRole("table", { name: "Deliveries" })
    .getByRole("row", {
      name: /A customer paid for the first time/,
    });
  await expect(delivery).toContainText("3 attempts");
  await expect(delivery.getByRole("button", { name: "Redeliver" })).toHaveCount(
    0,
  );
});
