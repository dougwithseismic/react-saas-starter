import { expect, type Page, test } from "@playwright/test";
import {
  type AppJob,
  appEventNames,
  appEvents,
  type DevelopersOverview,
  type HookRun,
  type HookRunDetail,
  isWebhookEvent,
  type JobRun,
  type OutboxEvent,
} from "@repo/contracts";

// Admin → Developers (PRD 105). The API is stubbed: the outbox, retries,
// guards, jobs, replays and admin access are tested against a database in
// apps/server (tests/integration/hooks.test.ts and hooks-jobs.test.ts).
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
    replays: 0,
    once: false,
  },
  {
    id: "aev_2",
    name: "payment.first",
    occurredAt: now,
    test: false,
    runs: { pending: 0, succeeded: 0, failed: 0 },
    replays: 0,
    once: true,
  },
];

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
  }: {
    role?: "admin" | "viewer";
    hooks?: Parameters<typeof overview>[0];
    jobs?: AppJob[];
    events?: OutboxEvent[];
    jobRuns?: JobRun[];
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
  await page.route("**/api/admin/developers/jobs", (route) =>
    route.fulfill({ json: { jobs } }),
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
  await page.route(
    /\/api\/admin\/developers\/events\/[^/]+\/replay$/,
    (route) => {
      const eventId = route.request().url().split("/").at(-2) ?? "";
      replayed.push(eventId);
      const run: HookRun = {
        ...failedRun,
        id: "hkr_replay",
        status: "succeeded",
        replay: true,
        attemptCount: 1,
      };
      runs = [run, ...runs];
      return route.fulfill({ status: 201, json: { eventId, runs: [run] } });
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
  return { sent, ranNow, replayed };
}

/** Nothing inside the element reaches past the viewport's right edge. */
const overflowing = (page: Page, list: string) =>
  page
    .getByRole("list", { name: list, exact: true })
    .evaluate((element) =>
      [element, ...element.querySelectorAll("*")]
        .filter(
          (each) => each.getBoundingClientRect().right > window.innerWidth + 1,
        )
        .map((each) => each.outerHTML.slice(0, 80)),
    );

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
    .getByRole("list", { name: "Runs", exact: true })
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
    page.getByRole("list", { name: "Runs", exact: true }).getByText("Test"),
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
  await page.goto("/admin/developers");
  await expect(page.getByText("No jobs yet")).toBeVisible();
  await expect(page.getByText('cron: "0 3 * * *"')).toBeVisible();
  await expect(page.getByText("pnpm jobs:run nightlyCleanup")).toBeVisible();
  await expect(page.getByRole("list", { name: "Job runs" })).toHaveCount(0);
  await expect(page.getByText("No events yet")).toBeVisible();
});

test("an admin reads a job's schedule and failure, and runs it now", async ({
  page,
}) => {
  const { ranNow } = await stub(page, { jobs: [nightly] });
  await page.goto("/admin/developers");
  const job = page
    .getByRole("list", { name: "Jobs", exact: true })
    .getByRole("listitem", { name: "nightlyCleanup" });
  await expect(job).toContainText("0 3 * * *");
  await expect(job).toContainText("At 03:00 (UTC)");
  await expect(job).toContainText("times out after 30 s");
  await expect(job).toContainText("1 failed in 7 days");
  await expect(job).toContainText("Last run");
  const log = page.getByRole("list", { name: "Job runs" });
  await expect(log).toContainText("The archive bucket answered 403");
  await expect(log).toContainText("812 ms");
  await log.getByText("Stack trace").click();
  await expect(log).toContainText("at nightlyCleanup");
  expect(await overflowing(page, "Jobs")).toEqual([]);
  expect(await overflowing(page, "Job runs")).toEqual([]);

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
  await page.goto("/admin/developers");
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
  const log = page.getByRole("list", { name: "Job runs" });
  await expect(log.getByText("Still going", { exact: true })).toBeVisible();
  await expect(log.getByText("Timed out", { exact: true })).toBeVisible();
  await expect(log).toContainText("nothing starts a second copy");
  expect(await overflowing(page, "Jobs")).toEqual([]);
  expect(await overflowing(page, "Job runs")).toEqual([]);
});

test("an admin replays an event from the outbox", async ({ page }) => {
  const { replayed } = await stub(page, {
    hooks: { "user.signed_up": ["welcomeEmail"] },
    events: outbox,
  });
  await page.goto("/admin/developers");
  const list = page.getByRole("list", { name: "Outbox" });
  const signedUp = list.getByRole("listitem", {
    name: "user.signed_up aev_1",
  });
  await expect(signedUp).toContainText("1 failed");
  // No hook runs on a first payment, so there's nothing to replay it to.
  const paid = list.getByRole("listitem", { name: "payment.first aev_2" });
  await expect(paid).toContainText("No hook ran on it");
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
  await expect(
    page.getByRole("list", { name: "Runs", exact: true }).getByText("Replay"),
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
  await page.goto("/admin/developers");
  const paid = page
    .getByRole("list", { name: "Outbox" })
    .getByRole("listitem", { name: "payment.first aev_2" });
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
  await page.goto("/admin/developers");
  await expect(
    page.getByRole("list", { name: "Jobs", exact: true }),
  ).toContainText("At 03:00 (UTC)");
  const log = page.getByRole("list", { name: "Job runs" });
  await expect(log).toContainText("Errors are shown to admins only.");
  await expect(log).not.toContainText("archive bucket");
  await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Outbox" })).toContainText(
    "1 failed",
  );
  await expect(page.getByRole("button", { name: "Replay" })).toHaveCount(0);
  await page.goto("/admin/developers?run=hkr_failed");
  await expect(page.getByRole("dialog")).toContainText("Attempt 8");
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Replay event" }),
  ).toHaveCount(0);
});
