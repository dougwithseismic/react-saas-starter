import { expect, type Page, test } from "@playwright/test";
import {
  type AlertDelivery,
  type AlertEvent,
  type AlertSettings,
  alertEventIds,
  alertEvents,
} from "@repo/contracts";

// The API is stubbed: delivery, retries and masking are tested against a
// database in apps/server (tests/integration/alerts.test.ts).
const now = "2026-11-29T10:00:00.000Z";

const delivery = (
  overrides: Partial<AlertDelivery> & Pick<AlertDelivery, "id" | "title">,
): AlertDelivery => ({
  event: "affiliate.applied",
  url: "https://app.example.com/admin/affiliates?tab=applications",
  status: "sent",
  attempts: 1,
  lastError: null,
  createdAt: now,
  sentAt: now,
  nextAttemptAt: now,
  ...overrides,
});

function settings(
  webhook: AlertSettings["webhook"],
  muted: AlertEvent[] = [],
  deliveries: AlertDelivery[] = [],
): AlertSettings {
  return {
    webhook,
    events: alertEventIds.map((id) => ({
      id,
      ...alertEvents[id],
      on: !muted.includes(id),
    })),
    deliveries,
    failed: deliveries.filter((entry) => entry.status === "failed").length,
  };
}

async function admin(page: Page, initial: AlertSettings) {
  let state = initial;
  const puts: unknown[] = [];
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
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/alerts", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as {
        webhookUrl?: string;
        muted?: AlertEvent[];
      };
      puts.push(body);
      const muted =
        body.muted ??
        state.events.filter((event) => !event.on).map((event) => event.id);
      const webhook =
        body.webhookUrl === undefined
          ? state.webhook
          : body.webhookUrl
            ? { masked: "hooks.slack.com/…AbCd", kind: "slack" as const }
            : null;
      state = settings(webhook, muted, state.deliveries);
    }
    return route.fulfill({ json: state });
  });
  await page.route("**/api/admin/alerts/test", (route) =>
    route.fulfill({ json: { ok: true, error: null } }),
  );
  await page.route("**/api/admin/alerts/deliveries/*/retry", (route) => {
    state = settings(
      state.webhook,
      [],
      state.deliveries.map((entry) =>
        entry.status === "failed"
          ? { ...entry, status: "sent", attempts: 1, lastError: null }
          : entry,
      ),
    );
    return route.fulfill({ json: state });
  });
  return { puts };
}

test("an admin adds a Slack webhook, tests it and picks what's sent", async ({
  page,
}) => {
  const stub = await admin(page, settings(null));
  await page.goto("/admin/alerts");
  await expect(
    page.getByRole("heading", { name: "Alerts", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Nothing sent yet")).toBeVisible();

  const form = page.getByRole("form", { name: "Webhook" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("Paste the webhook");
  await form
    .getByLabel("Webhook address")
    .fill("http://hooks.slack.com/services/T/B/AbCd");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form
    .getByLabel("Webhook address")
    .fill("https://hooks.slack.com/services/T/B/AbCd");
  await form.getByRole("button", { name: "Save" }).click();

  await expect(page.getByText("hooks.slack.com/…AbCd")).toBeVisible();
  await expect(page.getByText("https://hooks.slack.com/services")).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText("Test sent")).toBeVisible();

  const ready = page.getByRole("switch", {
    name: new RegExp(alertEvents["experiment.ready"].label),
  });
  await expect(ready).toBeChecked();
  await ready.click();
  await expect(ready).not.toBeChecked();
  expect(stub.puts.at(-1)).toEqual({ muted: ["experiment.ready"] });

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("button", { name: "Stop alerts" }).click();
  await expect(page.getByRole("form", { name: "Webhook" })).toBeVisible();
  expect(stub.puts.at(-1)).toEqual({ webhookUrl: "" });
});

test("failed alerts say why and can be tried again", async ({ page }) => {
  await admin(
    page,
    settings(
      { masked: "example.com/…hook", kind: "webhook" },
      [],
      [
        delivery({
          id: "d1",
          title: "A customer's payment failed",
          event: "payment.failed",
          status: "failed",
          attempts: 5,
          sentAt: null,
          lastError: "The webhook answered 404: no_service",
        }),
        delivery({ id: "d2", title: "New affiliate application" }),
      ],
    ),
  );
  await page.goto("/admin/alerts");
  await expect(page.getByText("Some alerts didn't send")).toBeVisible();
  const failed = page.getByRole("listitem", {
    name: "A customer's payment failed",
  });
  await expect(failed).toContainText("Didn't send");
  await expect(failed).toContainText("The webhook answered 404: no_service");
  await expect(
    page.getByRole("listitem", { name: "New affiliate application" }),
  ).toContainText("Sent");

  await failed.getByRole("button", { name: "Try again" }).click();
  await expect(failed).toContainText("Sent");
  await expect(page.getByText("Some alerts didn't send")).toHaveCount(0);
});
