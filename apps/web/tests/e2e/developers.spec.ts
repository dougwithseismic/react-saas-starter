import { expect, type Page, test } from "@playwright/test";
import {
  appEventNames,
  appEvents,
  type DevelopersOverview,
  type HookRun,
  type HookRunDetail,
  isWebhookEvent,
} from "@repo/contracts";

// Admin → Developers (PRD 105). The API is stubbed: the outbox, retries,
// guards and admin access are tested against a database in apps/server
// (tests/integration/hooks.test.ts).
const now = "2026-12-01T10:00:00.000Z";

function overview(
  hooks: Partial<Record<(typeof appEventNames)[number], string[]>> = {},
): DevelopersOverview {
  return {
    events: appEventNames.map((name) => ({
      name,
      label: appEvents[name].label,
      sentWhen: appEvents[name].sentWhen,
      webhook: isWebhookEvent(name),
      hooks: (hooks[name] ?? []).map((hook) => ({
        event: name,
        name: hook,
        timeoutMs: 30_000,
        lastRun:
          hook === "welcomeEmail"
            ? { id: "hkr_failed", status: "failed", at: now }
            : null,
        failures: hook === "welcomeEmail" ? 1 : 0,
      })),
    })),
    guards: [
      {
        name: "beforeSignUp",
        label: "Before sign-up",
        input: "email, name, ip, country",
        registered: true,
        timeoutMs: 5_000,
        refusals: 2,
        failures: 0,
        recent: [
          {
            id: "grd_1",
            guard: "beforeSignUp",
            outcome: "refused",
            message: "Sign-up is open to our team's addresses only.",
            error: null,
            input: null,
            durationMs: 3,
            createdAt: now,
          },
        ],
      },
      {
        name: "beforeOrganizationCreate",
        label: "Before an organisation is created",
        input: "name, userId",
        registered: false,
        timeoutMs: 5_000,
        refusals: 0,
        failures: 0,
        recent: [],
      },
    ],
  };
}

const failedRun: HookRun = {
  id: "hkr_failed",
  eventId: "aev_1",
  event: "user.signed_up",
  hook: "welcomeEmail",
  status: "failed",
  test: false,
  running: false,
  attemptCount: 8,
  nextAttemptAt: null,
  finishedAt: now,
  createdAt: now,
};

function detail(run: HookRun, full: boolean, fixed = false): HookRunDetail {
  const attempts = Array.from({ length: 8 }, (_, index) => ({
    id: `hka_${index + 1}`,
    attempt: index + 1,
    manual: false,
    outcome: "failed" as const,
    durationMs: 40 + index,
    error: full ? "Loops answered 401: check LOOPS_API_KEY" : null,
    stack: full ? "Error: Loops answered 401\n    at welcomeEmail" : null,
    createdAt: now,
  }));
  if (fixed)
    attempts.push({
      id: "hka_9",
      attempt: 9,
      manual: true,
      outcome: "succeeded" as never,
      durationMs: 52,
      error: null,
      stack: null,
      createdAt: now,
    });
  return {
    ...run,
    ...(fixed ? { status: "succeeded" as const } : {}),
    payload: full ? appEvents["user.signed_up"].sample : null,
    occurredAt: now,
    attempts,
    canRetry: !fixed,
  };
}

async function stub(
  page: Page,
  {
    role = "admin",
    hooks = {},
  }: {
    role?: "admin" | "viewer";
    hooks?: Parameters<typeof overview>[0];
  } = {},
) {
  const full = role === "admin";
  let runs: HookRun[] = hooks["user.signed_up"]?.length ? [failedRun] : [];
  let fixed = false;
  const sent: unknown[] = [];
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
  await page.route("**/api/admin/developers/hooks", (route) =>
    route.fulfill({ json: overview(hooks) }),
  );
  await page.route(/\/api\/admin\/developers\/runs(\?.*)?$/, (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    return route.fulfill({
      json: {
        runs: runs.filter((run) => !status || run.status === status),
      },
    });
  });
  await page.route(/\/api\/admin\/developers\/runs\/[^/]+$/, (route) => {
    const id = route.request().url().split("/").at(-1) ?? "";
    const run = runs.find((entry) => entry.id === id);
    if (!run) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: detail(run, full, fixed) });
  });
  await page.route(/\/retry$/, (route) => {
    fixed = true;
    runs = runs.map((run) =>
      run.id === "hkr_failed" ? { ...run, status: "succeeded" } : run,
    );
    return route.fulfill({ json: detail(failedRun, full, true) });
  });
  await page.route("**/api/admin/developers/test", (route) => {
    sent.push(route.request().postDataJSON());
    const run: HookRun = {
      ...failedRun,
      id: "hkr_test",
      eventId: "aev_test",
      status: "succeeded",
      test: true,
      attemptCount: 1,
    };
    runs = [run, ...runs];
    return route.fulfill({
      status: 201,
      json: { eventId: "aev_test", runs: [run] },
    });
  });
  return { sent };
}

test("with no hooks, it shows how to write one and the events", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/admin/developers");
  await expect(
    page.getByRole("heading", { name: "Developers", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("No hooks yet")).toBeVisible();
  await expect(page.getByText('"user.signed_up": [')).toBeVisible();
  await expect(page.getByText("pnpm hooks:fire user.signed_up")).toBeVisible();
  await page
    .getByText(`The ${appEventNames.length} events you can hook`)
    .click();
  await expect(
    page.getByRole("list", { name: "Events" }).getByText("payment.first"),
  ).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();
  // Guards: the one registered, with its refusals.
  const guard = page.getByRole("listitem", { name: "Before sign-up" });
  await expect(guard).toContainText("On");
  await expect(guard).toContainText("2 refused");
  await expect(guard).toContainText("Given { email, name, ip, country }");
});

test("an admin opens a failed run, reads why and retries it", async ({
  page,
}) => {
  const { sent } = await stub(page, {
    hooks: { "user.signed_up": ["welcomeEmail"] },
  });
  await page.goto("/admin/developers");
  const event = page.getByRole("listitem", { name: "Someone signed up" });
  const hook = event.getByRole("listitem", { name: "welcomeEmail" });
  await expect(hook).toContainText("times out after 30 s");
  await expect(hook).toContainText("1 failed in 7 days");
  await page
    .getByRole("list", { name: "Runs" })
    .getByRole("link", { name: "welcomeEmail on user.signed_up" })
    .click();
  await expect(page).toHaveURL(/run=hkr_failed/);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Attempt 8");
  await expect(dialog).toContainText("Loops answered 401: check LOOPS_API_KEY");
  await expect(dialog).toContainText('"email": "ada@example.com"');
  await dialog.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByText("Running it again")).toBeVisible();
  await expect(dialog).toContainText("Attempt 9 (Retry now)");
  await expect(dialog.getByRole("button", { name: "Retry now" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/run=/);

  // Send a test event: it runs once, marked as a test.
  await event.getByRole("button", { name: "Send a test event" }).click();
  await expect.poll(() => sent).toEqual([{ event: "user.signed_up" }]);
  await expect(page).toHaveURL(/run=hkr_test/);
  // The address changes first; Escape once the run has opened.
  await expect(page.getByRole("dialog")).toContainText("Test");
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/run=/);
  await expect(
    page.getByRole("list", { name: "Runs" }).getByText("Test"),
  ).toBeVisible();
});

test("a viewer reads runs, but no payloads, and changes nothing", async ({
  page,
}) => {
  await stub(page, {
    role: "viewer",
    hooks: { "user.signed_up": ["welcomeEmail"] },
  });
  await page.goto("/admin/developers?run=hkr_failed");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Attempt 8");
  await expect(dialog).toContainText(
    "Payloads and errors are shown to admins only.",
  );
  await expect(dialog.getByRole("button", { name: "Retry now" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Send a test event" }),
  ).toHaveCount(0);
});
