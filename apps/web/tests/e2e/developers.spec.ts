import { expect, type Page, test } from "@playwright/test";
import {
  type AppBlockSummary,
  type AppEventName,
  type AppJob,
  type AppToolSummary,
  appEventNames,
  appEvents,
  type DevelopersOverview,
  type HookRun,
  type HookRunDetail,
  isWebhookEvent,
  type JobRun,
  type OutboxAutomationRun,
  type OutboxDelivery,
  type OutboxEvent,
  type OutboxEventDetail,
} from "@repo/contracts";

// Admin → Developers (PRD 105). The API is stubbed: the outbox, retries,
// guards, jobs, replays, the delivery log and admin access are tested
// against a database in apps/server (tests/integration/hooks.test.ts,
// hooks-jobs.test.ts and outbox-deliveries.test.ts).
const now = "2026-12-01T10:00:00.000Z";

function overview(
  hooks: Partial<Record<(typeof appEventNames)[number], string[]>> = {},
  tools: AppToolSummary[] = [],
  blocks: AppBlockSummary[] = [],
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
    tools,
    blocks,
  };
}

const failedRun: HookRun = {
  id: "hkr_failed",
  eventId: "aev_1",
  event: "user.signed_up",
  hook: "welcomeEmail",
  status: "failed",
  test: false,
  replay: false,
  running: false,
  attemptCount: 8,
  nextAttemptAt: null,
  finishedAt: now,
  createdAt: now,
};

const nightly: AppJob = {
  name: "nightlyCleanup",
  cron: "0 3 * * *",
  timeZone: "UTC",
  schedule: "At 03:00 (UTC)",
  timeoutMs: 30_000,
  nextRunAt: "2026-12-02T03:00:00.000Z",
  scheduleMismatch: null,
  running: false,
  lastRun: { id: "jbr_failed", status: "failed", manual: false, at: now },
  failures: 1,
};

function failedJobRun(full: boolean): JobRun {
  return {
    id: "jbr_failed",
    job: "nightlyCleanup",
    status: "failed",
    manual: false,
    dueAt: "2026-12-01T03:00:00.000Z",
    startedAt: "2026-12-01T03:00:04.000Z",
    finishedAt: "2026-12-01T03:00:05.000Z",
    durationMs: 812,
    error: full ? "The archive bucket answered 403" : null,
    stack: full
      ? "Error: The archive bucket answered 403\n    at nightlyCleanup"
      : null,
    stillGoing: false,
  };
}

const outbox: OutboxEvent[] = [
  {
    id: "aev_1",
    name: "user.signed_up",
    occurredAt: now,
    test: false,
    runs: { pending: 0, succeeded: 0, failed: 1 },
    deliveries: { pending: 0, delivered: 0, failed: 0 },
    automations: 0,
    replays: 0,
    once: false,
  },
  {
    id: "aev_2",
    name: "payment.first",
    occurredAt: now,
    test: false,
    runs: { pending: 0, succeeded: 0, failed: 0 },
    deliveries: { pending: 0, delivered: 0, failed: 0 },
    automations: 0,
    replays: 0,
    once: true,
  },
];

type Target = { id: string; endpoint: string };

const delivery = (
  id: string,
  target: Target,
  status: OutboxDelivery["status"],
  codes: number[],
  replay = false,
): OutboxDelivery => ({
  id,
  endpointId: target.id,
  endpoint: target.endpoint,
  status,
  replay,
  running: false,
  attemptCount: codes.length,
  nextAttemptAt: null,
  deliveredAt: status === "delivered" ? now : null,
  createdAt: now,
  attempts: codes.map((code, index) => ({
    id: `${id}_att_${index + 1}`,
    attempt: index + 1,
    manual: false,
    statusCode: code,
    responseSnippet: code === 200 ? "ok" : '{"error":"boom"}',
    error: code === 200 ? null : `The endpoint answered ${code}`,
    durationMs: 90 + index,
    createdAt: now,
  })),
});

function detail(run: HookRun, full: boolean, fixed = false): HookRunDetail {
  const attempts = Array.from({ length: 8 }, (_, index) => ({
    id: `hka_${index + 1}`,
    attempt: index + 1,
    manual: false,
    outcome: "failed" as const,
    durationMs: 40 + index,
    error: full ? "Resend answered 401: check RESEND_API_KEY" : null,
    stack: full ? "Error: Resend answered 401\n    at welcomeEmail" : null,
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
    once: false,
  };
}

async function stub(
  page: Page,
  {
    role = "admin",
    hooks = {},
    jobs = [],
    events = [],
    jobRuns: initialJobRuns,
    integrations = {},
    deliveries = {},
    automations = {},
    refusals = {},
    tools = [],
    blocks = [],
  }: {
    role?: "admin" | "viewer";
    hooks?: Parameters<typeof overview>[0];
    jobs?: AppJob[];
    events?: OutboxEvent[];
    jobRuns?: JobRun[];
    /**
     * The integrations a replay of each event reaches now: those that got
     * it the first time and still hear it.
     */
    integrations?: Partial<Record<AppEventName, Target[]>>;
    /** Each event's deliveries so far, by event id. */
    deliveries?: Record<string, OutboxDelivery[]>;
    automations?: Record<string, OutboxAutomationRun[]>;
    /** Why an event can't be replayed now, by event id. */
    refusals?: Record<string, string>;
    /** Agent tools in the app's code (part C1), and which are on. */
    tools?: (AppToolSummary & { mode?: "off" | "approval" | "on" })[];
    /** Page-editor blocks in the app's code (part C2). */
    blocks?: AppBlockSummary[];
  } = {},
) {
  const full = role === "admin";
  let runs: HookRun[] = hooks["user.signed_up"]?.length ? [failedRun] : [];
  let jobRuns: JobRun[] =
    initialJobRuns ?? (jobs.length ? [failedJobRun(full)] : []);
  let fixed = false;
  const sent: unknown[] = [];
  const ranNow: string[] = [];
  const replayed: string[] = [];
  // What each replay's confirmation named.
  const confirmed: unknown[] = [];
  const sentTo = new Map(Object.entries(deliveries));
  const eventDetail = (event: OutboxEvent): OutboxEventDetail => {
    const registered = hooks[event.name] ?? [];
    const reached = event.test ? [] : (integrations[event.name] ?? []);
    return {
      ...event,
      payload: full
        ? (appEvents[event.name].sample as Record<string, unknown>)
        : null,
      hooks: runs
        .filter((run) => run.eventId === event.id)
        .map((run) => ({ ...run, attempts: [] })),
      webhooks: (sentTo.get(event.id) ?? []).map((each) => ({
        ...each,
        attempts: each.attempts.map((attempt) =>
          full ? attempt : { ...attempt, error: null, responseSnippet: null },
        ),
      })),
      automations: automations[event.id] ?? [],
      replay: {
        hooks: registered,
        webhooks: reached,
        refusal:
          refusals[event.id] ??
          (registered.length || reached.length
            ? null
            : `Nothing would get ${event.name} again: no hook is registered for it, and no integration that got it is still on and subscribed to it`),
      },
    };
  };
  await page.route("**/api/admin/developers/jobs", (route) =>
    route.fulfill({ json: { jobs } }),
  );
  await page.route("**/api/admin/developers/platform", (route) =>
    route.fulfill({
      json: {
        preset: "all",
        presetLabel: "All modules",
        presetDescription: "Every optional module enabled.",
        coreCount: 8,
        optionalTotal: 20,
        optionalEnabled: 20,
        modules: [
          {
            id: "auth",
            label: "Authentication & SSO",
            kind: "core",
            category: "core",
            description: "Better Auth accounts, passkeys and SSO.",
            enabled: true,
            reason: "core",
            dependsOn: [],
            requiredBy: [],
            apiPrefixes: [],
            adminPaths: [],
          },
          {
            id: "bookings",
            label: "1:1 Bookings & Packages",
            kind: "optional",
            category: "commerce",
            description: "Availability schedules and paid bookings.",
            enabled: true,
            reason: "preset",
            dependsOn: ["store"],
            requiredBy: [],
            apiPrefixes: ["/api/bookings", "/api/admin/bookings"],
            adminPaths: ["/admin/bookings"],
          },
        ],
        appTables: [],
        protectedZones: [
          {
            id: "modules",
            path: "packages/contracts/src/app/modules.ts",
            kind: "file",
            purpose: "Declarative module preset and per-module toggles.",
          },
        ],
        release: null,
      },
    }),
  );
  await page.route("**/api/admin/developers/workers", (route) =>
    route.fulfill({
      json: {
        workers: [
          {
            name: "newsletter.tick",
            intervalMs: 20_000,
            overlap: "skip",
            running: false,
            runCount: 42,
            errorCount: 0,
            lastRunAt: "2026-12-12T03:00:00.000Z",
            lastDurationMs: 14,
            lastError: null,
          },
          {
            name: "feeds.tick",
            intervalMs: 120_000,
            overlap: "skip",
            running: false,
            runCount: 12,
            errorCount: 1,
            lastRunAt: "2026-12-12T02:58:00.000Z",
            lastDurationMs: 88,
            lastError: role === "admin" ? "Error: upstream 503" : null,
          },
        ],
      },
    }),
  );
  await page.route(/\/api\/admin\/developers\/jobs\/runs(\?.*)?$/, (route) => {
    const url = new URL(route.request().url());
    const job = url.searchParams.get("job");
    const status = url.searchParams.get("status");
    return route.fulfill({
      json: {
        runs: jobRuns.filter(
          (run) =>
            (!job || run.job === job) && (!status || run.status === status),
        ),
      },
    });
  });
  await page.route(/\/api\/admin\/developers\/jobs\/[^/]+\/run$/, (route) => {
    const job = decodeURIComponent(
      route.request().url().split("/").at(-2) ?? "",
    );
    ranNow.push(job);
    const run: JobRun = {
      id: "jbr_manual",
      job,
      status: "succeeded",
      manual: true,
      dueAt: now,
      startedAt: now,
      finishedAt: now,
      durationMs: 95,
      error: null,
      stack: null,
      stillGoing: false,
    };
    jobRuns = [run, ...jobRuns];
    return route.fulfill({ status: 201, json: { ...run, status: "running" } });
  });
  await page.route(/\/api\/admin\/developers\/events(\?.*)?$/, (route) =>
    route.fulfill({ json: { events } }),
  );
  await page.route(/\/api\/admin\/developers\/events\/[^/?]+$/, (route) => {
    const id = route.request().url().split("/").at(-1) ?? "";
    const event = events.find((entry) => entry.id === id);
    if (!event) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: eventDetail(event) });
  });
  await page.route(
    /\/api\/admin\/developers\/events\/[^/]+\/replay$/,
    (route) => {
      const eventId = route.request().url().split("/").at(-2) ?? "";
      const event = events.find((entry) => entry.id === eventId);
      const body = route.request().postDataJSON() as {
        hooks: string[];
        endpoints: string[];
      };
      confirmed.push(body);
      // Like the server: refused when what the confirmation named isn't
      // what it would send to now.
      const plan = event && eventDetail(event).replay;
      const same = (a: string[], b: string[]) =>
        [...a].sort().join() === [...b].sort().join();
      if (
        !plan ||
        !same(plan.hooks, body.hooks) ||
        !same(
          plan.webhooks.map((each) => each.id),
          body.endpoints,
        )
      )
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message:
                "Who'd get this event has changed since you opened Replay; look at the list again and confirm",
            },
          },
        });
      replayed.push(eventId);
      const run: HookRun = {
        ...failedRun,
        id: "hkr_replay",
        eventId,
        event: event?.name ?? failedRun.event,
        status: "succeeded",
        replay: true,
        attemptCount: 1,
      };
      runs = [run, ...runs];
      const reached =
        event && !event.test ? (integrations[event.name] ?? []) : [];
      sentTo.set(eventId, [
        ...(sentTo.get(eventId) ?? []),
        ...reached.map((target, index) =>
          delivery(`whd_replay_${index}`, target, "delivered", [200], true),
        ),
      ]);
      return route.fulfill({
        status: 201,
        json: { eventId, runs: [run], deliveries: reached.length },
      });
    },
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
  await page.route("**/api/admin/developers/hooks", (route) =>
    route.fulfill({
      json: overview(
        hooks,
        tools.map(({ mode: _mode, ...tool }) => tool),
        blocks,
      ),
    }),
  );
  // Admin → Agents' list, for whether each tool is on.
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: tools.map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: tool.description,
          audience: tool.audience,
          inputSchema: { type: "object", properties: {} },
          annotations: { readOnlyHint: !tool.writes, destructiveHint: false },
          enabled: (tool.mode ?? "on") !== "off",
          mode: tool.mode ?? "on",
          writes: tool.writes,
          defaultDescription: tool.description,
          descriptionOverride: null,
          calls: 0,
          errors: 0,
          lastCalledAt: null,
          updatedAt: null,
        })),
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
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
  return { sent, ranNow, replayed, confirmed };
}

/** Nothing inside the element reaches past the viewport's right edge. */
const overflowing = (
  page: Page,
  name: string,
  role: "list" | "table" = "list",
) =>
  page
    .getByRole(role, { name, exact: true })
    .evaluate((element, currentRole) => {
      const root =
        currentRole === "table"
          ? (element.closest('[data-slot="table-container"]') ?? element)
          : element;
      const targets =
        currentRole === "table"
          ? [root]
          : [root, ...root.querySelectorAll("*")];
      return targets
        .filter(
          (each) => each.getBoundingClientRect().right > window.innerWidth + 1,
        )
        .map((each) => each.outerHTML.slice(0, 80));
    }, role);

/** Clicks one of the top-level tabs on Admin → Developers. */
const openTab = (page: Page, name: RegExp | string) =>
  page.getByRole("tab", { name }).click();

/** Finds a delivery log table row by its event link label (`name id`). */
const deliveryRow = (page: Page, label: string) =>
  page
    .getByRole("table", { name: "Delivery log" })
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: label }) });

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
  // Guards: open the Guards tab to see the one registered, with its refusals.
  await openTab(page, /^Guards/);
  const guard = page.getByRole("listitem", { name: "Before sign-up" });
  await expect(guard).toContainText("On");
  await expect(guard).toContainText("2 refused");
  await expect(guard).toContainText("Given { email, name, ip, country }");
  // One with nothing registered and nothing refused says no more.
  await expect(
    page.getByRole("listitem", { name: "Before an organisation is created" }),
  ).not.toContainText(/\d/);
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
    .getByRole("table", { name: "Runs", exact: true })
    .getByRole("link", { name: "welcomeEmail on user.signed_up" })
    .click();
  await expect(page).toHaveURL(/run=hkr_failed/);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Attempt 8");
  await expect(dialog).toContainText(
    "Resend answered 401: check RESEND_API_KEY",
  );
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
    page.getByRole("table", { name: "Runs", exact: true }).getByText("Test"),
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

test("with no jobs, it shows how to write one", async ({ page }) => {
  await stub(page);
  await page.goto("/admin/developers?tab=jobs");
  await expect(page.getByText("No jobs yet")).toBeVisible();
  await expect(page.getByText('cron: "0 3 * * *"')).toBeVisible();
  await expect(page.getByText("pnpm jobs:run nightlyCleanup")).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();
  await openTab(page, "Delivery log");
  await expect(page.getByText("No events yet")).toBeVisible();
});

test("with no agent tools of its own, it shows how to write one", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/admin/developers?tab=extensions");
  await expect(page.getByText("No tools of your own yet")).toBeVisible();
  await expect(page.getByText('name: "app_whoami"')).toBeVisible();
  await expect(page.getByRole("list", { name: "Agent tools" })).toHaveCount(0);
});

// PRD 105, part C1. Serving them over MCP is tested against a database in
// apps/server (tests/integration/app-tools.test.ts).
test("it lists the agent tools in the app's code: who may call each, whether it writes and whether it's on", async ({
  page,
}) => {
  const tool = (
    name: string,
    audience: AppToolSummary["audience"],
    writes: boolean,
    mode: "off" | "on",
  ) => ({
    name,
    title: name.replace("app_", "").replaceAll("_", " "),
    description: `What ${name} does, for an agent to read before calling it.`,
    audience,
    writes,
    timeoutMs: 30_000,
    mode,
  });
  await stub(page, {
    role: "viewer",
    tools: [
      tool("app_recent_sign_ups", "admin", false, "on"),
      tool(
        "app_refund_an_order_with_a_long_name_for_phones",
        "admin",
        true,
        "off",
      ),
      tool("app_whoami", "user", false, "on"),
    ],
  });
  await page.goto("/admin/developers?tab=extensions");
  const list = page.getByRole("list", { name: "Agent tools" });
  const recent = list.getByRole("listitem", { name: "app_recent_sign_ups" });
  await expect(recent).toContainText("recent sign ups");
  await expect(recent).toContainText("for an agent to read before calling it");
  await expect(recent).toContainText("Admins");
  await expect(recent).toContainText("Reads");
  await expect(recent).toContainText("times out after 30 s");
  await expect(recent.getByRole("link", { name: /^On\./ })).toBeVisible();
  const refund = list.getByRole("listitem", {
    name: "app_refund_an_order_with_a_long_name_for_phones",
  });
  await expect(refund).toContainText("Writes");
  await expect(
    list.getByRole("listitem", { name: "app_whoami" }),
  ).toContainText("Signed in");
  expect(await overflowing(page, "Agent tools")).toEqual([]);

  // Turned on or off in Admin → Agents, opened at the tool.
  await refund.getByRole("link", { name: "Off. Change it in Agents" }).click();
  await expect(page).toHaveURL(
    /\/admin\/agents\?selected=app_refund_an_order_with_a_long_name_for_phones/,
  );
});

test("with no page-editor blocks of its own, it shows how to write one", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/admin/developers?tab=extensions");
  await expect(page.getByText("No blocks of your own yet")).toBeVisible();
  await expect(page.getByText('name: "app_banner"')).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Page-editor blocks" }),
  ).toHaveCount(0);
});

// PRD 105, part C2. Saving, rendering and listing them are tested against a
// database in apps/server (tests/integration/app-blocks.test.ts); the editor
// in app-blocks.spec.ts.
test("it lists the page-editor blocks in the app's code, their props and the pages holding them", async ({
  page,
}) => {
  await stub(page, {
    role: "viewer",
    blocks: [
      {
        name: "app_quote",
        title: "Quote",
        description: "A customer's words in large type.",
        props: [
          { key: "quote", label: "Quote", kind: "multiline" },
          { key: "photo", label: "Photo", kind: "image" },
          { key: "rating", label: "Stars", kind: "number" },
        ],
        inCode: true,
        pages: Array.from({ length: 20 }, (_, index) => ({
          id: `page_${index}`,
          title: index === 0 ? "Customers" : `Case study ${index}`,
          path: `/case-studies/${index}`,
        })),
        pageCount: 23,
      },
      {
        name: "app_pricing_table_with_a_long_name_for_phones",
        title: "Pricing table",
        description: "Plans side by side.",
        props: [],
        inCode: true,
        pages: [],
        pageCount: 0,
      },
      {
        name: "app_old_banner",
        title: "app_old_banner",
        description: "",
        props: [],
        inCode: false,
        pages: [{ id: "page_old", title: "Launch", path: "/launch" }],
        pageCount: 1,
      },
    ],
  });
  await page.goto("/admin/developers?tab=extensions");
  const list = page.getByRole("list", { name: "Page-editor blocks" });
  const quote = list.getByRole("listitem", { name: "app_quote" });
  await expect(quote).toContainText("Quote");
  await expect(quote).toContainText("A customer's words in large type.");
  await expect(quote).toContainText("Photo · Image");
  await expect(quote).toContainText("Stars · Number");
  await expect(quote).toContainText("On 23 pages:");
  await expect(quote).toContainText("and 3 more");
  await expect(
    list
      .getByRole("listitem", {
        name: "app_pricing_table_with_a_long_name_for_phones",
      })
      .getByText("On no page yet"),
  ).toBeVisible();
  const gone = list.getByRole("listitem", { name: "app_old_banner" });
  await expect(gone).toContainText("Not in code any more");
  await expect(gone).toContainText("Visitors see nothing in its place");
  expect(await overflowing(page, "Page-editor blocks")).toEqual([]);

  // Each page opens in the page editor.
  await expect(quote.getByRole("link", { name: "Customers" })).toHaveAttribute(
    "href",
    "/admin/pages/page_0/edit",
  );
});

test("an admin reads a job's schedule and failure, and runs it now", async ({
  page,
}) => {
  const { ranNow } = await stub(page, { jobs: [nightly] });
  await page.goto("/admin/developers?tab=jobs");
  const job = page
    .getByRole("list", { name: "Jobs", exact: true })
    .getByRole("listitem", { name: "nightlyCleanup" });
  await expect(job).toContainText("0 3 * * *");
  await expect(job).toContainText("At 03:00 (UTC)");
  await expect(job).toContainText("times out after 30 s");
  await expect(job).toContainText("1 failed in 7 days");
  await expect(job).toContainText("Last run");
  const log = page.getByRole("table", { name: "Job runs" });
  await expect(log).toContainText("The archive bucket answered 403");
  await expect(log).toContainText("812 ms");
  await log.getByText("Stack trace").click();
  await expect(log).toContainText("at nightlyCleanup");
  expect(await overflowing(page, "Jobs")).toEqual([]);
  expect(await overflowing(page, "Job runs", "table")).toEqual([]);

  await job.getByRole("button", { name: "Run now" }).click();
  await expect.poll(() => ranNow).toEqual(["nightlyCleanup"]);
  await expect(
    page.getByText("Running nightlyCleanup now: it shows below, marked manual"),
  ).toBeVisible();
  await expect(page).toHaveURL(/job=nightlyCleanup/);
  await expect(log.getByText("Manual")).toBeVisible();

  // The failures link filters the log to the job's failures.
  await job.getByRole("link", { name: "1 failed in 7 days" }).click();
  await expect(page).toHaveURL(/jobStatus=failed/);
  await expect(log.getByText("Manual")).toHaveCount(0);
  await expect(log).toContainText("The archive bucket answered 403");
});

test("job runs paginate 10 per page, search live, and sort", async ({
  page,
}) => {
  const manyRuns: JobRun[] = Array.from({ length: 15 }, (_, index) => ({
    id: `jbr_${index + 1}`,
    job: index === 12 ? "weeklyDigest" : "nightlyCleanup",
    status: index === 0 ? "failed" : "succeeded",
    manual: index === 1,
    dueAt: `2026-12-01T03:${String(15 - index).padStart(2, "0")}:00.000Z`,
    startedAt: `2026-12-01T03:${String(15 - index).padStart(2, "0")}:04.000Z`,
    finishedAt: `2026-12-01T03:${String(15 - index).padStart(2, "0")}:05.000Z`,
    durationMs: 100 + index * 25,
    error: index === 0 ? "Disk full" : null,
    stack: null,
    stillGoing: false,
  }));
  await stub(page, { jobs: [nightly], jobRuns: manyRuns });
  await page.goto("/admin/developers?tab=jobs");

  await expect(page.getByText("Showing 1–10 of 15")).toBeVisible();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await expect(page.getByText("weeklyDigest")).toHaveCount(0);

  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Showing 11–15 of 15")).toBeVisible();
  await expect(page.getByText("weeklyDigest")).toBeVisible();

  await page.getByPlaceholder("Search job runs…").fill("weeklyDigest");
  await expect(page.getByText("Showing 1–1 of 1")).toBeVisible();
  await expect(page.getByText("weeklyDigest")).toBeVisible();
});

test("a job on another server's schedule, and a run past its limit still going", async ({
  page,
}) => {
  const late: JobRun = {
    ...failedJobRun(true),
    id: "jbr_late",
    status: "timed_out",
    finishedAt: null,
    durationMs: 30_000,
    error: "The job didn't finish within 30 s",
    stack: null,
    stillGoing: true,
  };
  await stub(page, {
    jobs: [
      {
        ...nightly,
        nextRunAt: null,
        scheduleMismatch: { cron: "0 4 * * *", timeZone: "UTC" },
        running: true,
      },
    ],
    jobRuns: [late],
  });
  await page.goto("/admin/developers?tab=jobs");
  const job = page
    .getByRole("list", { name: "Jobs", exact: true })
    .getByRole("listitem", { name: "nightlyCleanup" });
  // The schedule in the database isn't this server's, so no next run is
  // promised from the code.
  await expect(job.getByRole("status")).toContainText(
    "The database has another server's schedule for this job, 0 4 * * * (UTC)",
  );
  await expect(job).not.toContainText("Next");
  await expect(job.getByRole("button", { name: "Run now" })).toBeDisabled();
  const log = page.getByRole("table", { name: "Job runs" });
  await expect(log.getByText("Still going", { exact: true })).toBeVisible();
  await expect(log.getByText("Timed out", { exact: true })).toBeVisible();
  await expect(log).toContainText("nothing starts a second copy");
  expect(await overflowing(page, "Jobs")).toEqual([]);
  expect(await overflowing(page, "Job runs", "table")).toEqual([]);
});

test("an admin replays an event from the outbox", async ({ page }) => {
  const { replayed } = await stub(page, {
    hooks: { "user.signed_up": ["welcomeEmail"] },
    events: outbox,
  });
  await page.goto("/admin/developers?tab=delivery");
  const signedUp = deliveryRow(page, "user.signed_up aev_1");
  await expect(signedUp).toContainText("1 failed");
  // No hook runs on a first payment, so there's nothing to replay it to.
  const paid = deliveryRow(page, "payment.first aev_2");
  await expect(paid).toContainText("No hook, webhook or automation ran on it");
  await expect(paid.getByRole("button", { name: "Replay" })).toHaveCount(0);

  // A confirmation first, naming the hooks and what happens again.
  await signedUp.getByRole("button", { name: "Replay" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("welcomeEmail");
  await expect(confirm).toContainText("emails are sent again");
  await expect(confirm).not.toContainText("only once");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  expect(replayed).toEqual([]);
  await signedUp.getByRole("button", { name: "Replay" }).click();
  await confirm.getByRole("button", { name: "Replay to 1 hook" }).click();
  await expect.poll(() => replayed).toEqual(["aev_1"]);
  await expect(
    page.getByText("Replayed to 1 hook: it shows as a replay"),
  ).toBeVisible();
  await expect(page).toHaveURL(/run=hkr_replay/);
  await expect(
    page.getByRole("dialog").getByText("Replay", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/run=/);
  await openTab(page, /^Hooks/);
  await expect(
    page.getByRole("table", { name: "Runs", exact: true }).getByText("Replay"),
  ).toBeVisible();

  // From a run's dialog too.
  await page.goto("/admin/developers?run=hkr_failed");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Replay event" })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Replay to 1 hook" })
    .click();
  await expect.poll(() => replayed).toEqual(["aev_1", "aev_1"]);
});

test("replaying an event raised once says plainly its hooks run again", async ({
  page,
}) => {
  const { replayed } = await stub(page, {
    hooks: { "payment.first": ["thankYouEmail", "crmDeal"] },
    events: outbox,
  });
  await page.goto("/admin/developers?tab=delivery");
  const paid = deliveryRow(page, "payment.first aev_2");
  await paid.getByRole("button", { name: "Replay" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("thankYouEmail and crmDeal");
  await expect(confirm).toContainText("emails are sent again");
  await expect(confirm).toContainText(
    "Your app raises payment.first only once",
  );
  await expect(confirm).toContainText("A replay runs them again anyway.");
  await expect(
    confirm.getByRole("button", { name: "Replay to 2 hooks" }),
  ).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(replayed).toEqual([]);
});

test("a viewer reads jobs and the outbox, but no errors, and runs nothing", async ({
  page,
}) => {
  await stub(page, {
    role: "viewer",
    hooks: { "user.signed_up": ["welcomeEmail"] },
    jobs: [nightly],
    events: outbox,
  });
  await page.goto("/admin/developers?tab=jobs");
  await expect(
    page.getByRole("list", { name: "Jobs", exact: true }),
  ).toContainText("At 03:00 (UTC)");
  const log = page.getByRole("table", { name: "Job runs" });
  await expect(log).toContainText("Errors are shown to admins only.");
  await expect(log).not.toContainText("archive bucket");
  await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
  await openTab(page, "Delivery log");
  await expect(page.getByRole("table", { name: "Delivery log" })).toContainText(
    "Hooks: 1 failed",
  );
  await expect(page.getByRole("button", { name: "Replay" })).toHaveCount(0);
  await page.goto("/admin/developers?run=hkr_failed");
  await expect(page.getByRole("dialog")).toContainText("Attempt 8");
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Replay event" }),
  ).toHaveCount(0);
});

const zapier: Target = { id: "wh_1", endpoint: "Zapier: new customers" };
const make: Target = { id: "wh_2", endpoint: "hook.eu1.make.com" };
const loggedSignUp: OutboxEvent = {
  ...(outbox[0] as OutboxEvent),
  deliveries: { pending: 0, delivered: 1, failed: 1 },
};
const published: OutboxEvent = {
  id: "aev_3",
  name: "page.published",
  occurredAt: now,
  test: false,
  runs: { pending: 0, succeeded: 0, failed: 0 },
  deliveries: { pending: 0, delivered: 0, failed: 0 },
  automations: 1,
  replays: 0,
  once: false,
};
const notified: OutboxAutomationRun = {
  id: "aur_1",
  recipe: "publish-notification",
  status: "sent",
  summary: "Pricing was published",
  createdAt: now,
};
const logged = {
  hooks: { "user.signed_up": ["welcomeEmail"] },
  events: [loggedSignUp, published],
  integrations: { "user.signed_up": [zapier, make] },
  deliveries: {
    aev_1: [
      delivery("whd_zapier", zapier, "delivered", [200]),
      delivery("whd_make", make, "failed", [500, 500, 500]),
    ],
  },
  automations: { aev_3: [notified] },
};

test("the delivery log shows what read an event, and replays it to hooks and integrations", async ({
  page,
}) => {
  const { replayed, confirmed } = await stub(page, logged);
  await page.goto("/admin/developers?tab=delivery");
  const signedUp = deliveryRow(page, "user.signed_up aev_1");
  await expect(signedUp).toContainText(
    "Hooks: 1 failed · Webhooks: 1 delivered, 1 failed",
  );
  await expect(deliveryRow(page, "page.published aev_3")).toContainText(
    "1 automation",
  );
  expect(await overflowing(page, "Delivery log", "table")).toEqual([]);

  // One event: its hook's run, each delivery with its attempts, and the
  // payload.
  await signedUp.getByRole("link").click();
  await expect(page).toHaveURL(/log=aev_1/);
  const dialog = page.getByRole("dialog");
  const hooks = dialog.getByRole("region", { name: "Hooks", exact: true });
  await expect(
    hooks.getByRole("link", { name: "welcomeEmail run" }),
  ).toContainText("Failed");
  const webhooks = dialog.getByRole("region", { name: "Webhooks" });
  await expect(
    webhooks.getByRole("listitem", { name: `Delivery to ${zapier.endpoint}` }),
  ).toContainText("Delivered");
  const failed = webhooks.getByRole("listitem", {
    name: `Delivery to ${make.endpoint}`,
  });
  await expect(failed).toContainText("Failed");
  await expect(failed).toContainText("3 attempts");
  await failed.getByText("Attempts", { exact: true }).click();
  await expect(failed).toContainText("Attempt 3");
  await expect(failed).toContainText("The endpoint answered 500");
  await expect(
    failed.getByRole("link", { name: "Its deliveries" }),
  ).toHaveAttribute("href", "/admin/integrations?endpoint=wh_2");
  await expect(dialog.getByRole("region", { name: "Payload" })).toContainText(
    '"email": "ada@example.com"',
  );
  await expect(
    dialog.getByRole("region", { name: "Automations" }),
  ).toContainText("No automation ran on it.");

  // Replay names the hook and both integrations, and that receivers see
  // the same event again.
  await dialog.getByRole("button", { name: "Replay event" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("welcomeEmail");
  await expect(confirm).toContainText("emails are sent again");
  const reached = confirm.getByRole("list", {
    name: "Integrations that get it again",
  });
  await expect(reached).toContainText(zapier.endpoint);
  await expect(reached).toContainText(make.endpoint);
  await expect(confirm).toContainText("the same event with the same id");
  expect(await overflowing(page, "Integrations that get it again")).toEqual([]);
  await confirm
    .getByRole("button", { name: "Replay to 1 hook and 2 integrations" })
    .click();
  await expect.poll(() => replayed).toEqual(["aev_1"]);
  // The replay names what the confirmation showed.
  expect(confirmed).toEqual([
    { hooks: ["welcomeEmail"], endpoints: ["wh_1", "wh_2"] },
  ]);
  await expect(
    page.getByText(
      "Replayed to 1 hook and 2 integrations: they show as a replay",
    ),
  ).toBeVisible();
  // It stays on the event, where the new deliveries show as replays.
  await expect(page).toHaveURL(/log=aev_1/);
  await expect(webhooks.getByText("Replay", { exact: true })).toHaveCount(2);
  await expect(hooks.getByText("Replay", { exact: true })).toHaveCount(1);

  // A hook's run opens from the event; and the event from the run.
  await hooks.getByRole("link", { name: "welcomeEmail run" }).first().click();
  await expect(page).toHaveURL(/run=hkr_replay/);
  await expect(page).not.toHaveURL(/log=/);
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Everything that read it" })
    .click();
  await expect(page).toHaveURL(/log=aev_1/);
  await expect(page).not.toHaveURL(/run=/);

  // The automation that reacted to a publish.
  await page.goto("/admin/developers?log=aev_3");
  const automation = page
    .getByRole("dialog")
    .getByRole("region", { name: "Automations" });
  await expect(automation).toContainText("Publish notification");
  await expect(automation).toContainText("Sent");
  await expect(automation).toContainText("Pricing was published");
  await expect(
    automation.getByRole("link", { name: "Publish notification" }),
  ).toHaveAttribute("href", "/admin/automations?recipe=publish-notification");
  // Nothing hears a publish, so there's nothing to replay it to.
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Replay event" }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText(
    "Nothing would get page.published again",
  );
});

test("an event only integrations got offers Replay in the list and on the event, and a changed list is refused", async ({
  page,
}) => {
  // No hook: only the integrations that got it can get it again.
  const integrations: Partial<Record<AppEventName, Target[]>> = {
    "user.signed_up": [zapier, make],
  };
  const { replayed, confirmed } = await stub(page, {
    ...logged,
    hooks: {},
    integrations,
  });
  await page.goto("/admin/developers?tab=delivery");
  const signedUp = deliveryRow(page, "user.signed_up aev_1");
  await signedUp.getByRole("button", { name: "Replay" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(
    confirm.getByRole("list", { name: "Integrations that get it again" }),
  ).toContainText(make.endpoint);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/admin/developers?log=aev_1");
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Replay event" }),
  ).toBeVisible();

  // An integration is turned off while the confirmation is open: the
  // replay is refused, and opening it again shows the new list.
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Replay event" })
    .click();
  await expect(
    confirm.getByRole("button", { name: "Replay to 2 integrations" }),
  ).toBeVisible();
  integrations["user.signed_up"] = [zapier];
  await confirm
    .getByRole("button", { name: "Replay to 2 integrations" })
    .click();
  await expect(
    page.getByText("Who'd get this event has changed since you opened Replay"),
  ).toBeVisible();
  expect(replayed).toEqual([]);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Replay event" })
    .click();
  await expect(
    confirm.getByRole("list", { name: "Integrations that get it again" }),
  ).not.toContainText(make.endpoint);
  await confirm
    .getByRole("button", { name: "Replay to 1 integration" })
    .click();
  await expect.poll(() => replayed).toEqual(["aev_1"]);
  expect(confirmed).toEqual([
    { hooks: [], endpoints: ["wh_1", "wh_2"] },
    { hooks: [], endpoints: ["wh_1"] },
  ]);
});

test("Replay says why it can't, and a viewer reads the log without payloads", async ({
  page,
}) => {
  const { replayed } = await stub(page, {
    ...logged,
    refusals: {
      aev_1:
        "This event's last replay is still running or retrying; replay it again once that's done",
    },
  });
  await page.goto("/admin/developers?tab=delivery");
  await deliveryRow(page, "user.signed_up aev_1")
    .getByRole("button", { name: "Replay" })
    .click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "This event's last replay is still running or retrying",
  );
  await expect(confirm.getByRole("button", { name: /^Replay to/ })).toHaveCount(
    0,
  );
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(replayed).toEqual([]);

  await stub(page, { ...logged, role: "viewer" });
  await page.goto("/admin/developers?log=aev_1");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("region", { name: "Webhooks" })).toContainText(
    make.endpoint,
  );
  await expect(dialog).toContainText(
    "Payloads, errors and answers are shown to admins only.",
  );
  await expect(dialog).not.toContainText("The endpoint answered 500");
  await expect(
    dialog.getByRole("button", { name: "Replay event" }),
  ).toHaveCount(0);
});

test("Workers tab shows periodic server background workers and masks errors for viewers", async ({
  page,
}) => {
  await stub(page, { ...logged, role: "admin" });
  await page.goto("/admin/developers?tab=workers");
  await expect(page.getByText("newsletter.tick")).toBeVisible();
  await expect(page.getByText("feeds.tick")).toBeVisible();
  await expect(page.getByText("1 failing")).toBeVisible();
  await expect(page.getByText("Error: upstream 503")).toBeVisible();

  await stub(page, { ...logged, role: "viewer" });
  await page.goto("/admin/developers?tab=workers");
  await expect(page.getByText("newsletter.tick")).toBeVisible();
  await expect(page.getByText("Error: upstream 503")).toHaveCount(0);
});

test("Platform tab shows active preset, modules table, custom app tables and protected zones", async ({
  page,
}) => {
  await stub(page, { ...logged, role: "admin" });
  await page.goto("/admin/developers?tab=platform");
  await expect(page.getByText("All modules")).toBeVisible();
  await expect(page.getByText("20 / 20")).toBeVisible();
  await expect(page.getByText("Authentication & SSO")).toBeVisible();
  await expect(page.getByText("1:1 Bookings & Packages")).toBeVisible();
  await expect(page.getByText("No custom app tables yet")).toBeVisible();
  await expect(
    page.getByText("packages/contracts/src/app/modules.ts", { exact: true }),
  ).toBeVisible();
});
