import { type Page as BrowserPage, expect, test } from "@playwright/test";

// The API is stubbed: these runs prove Admin → Agents → Jobs (PRD 152), its
// schedules, the run log filtered in the URL and the job's inspector, plus
// the claim tools' Off / On control and the automation step's fields.
// Claiming, leases, schedules and permissions are tested against a
// database in apps/server.
const now = "2026-12-07T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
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
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
}

type Job = Record<string, unknown> & { id: string; status: string };

function job(id: string, fields: Partial<Job> = {}): Job {
  return {
    id,
    status: "waiting",
    source: "automation",
    title: "Welcome series",
    scheduleId: null,
    flowId: "flow_1",
    stepId: "agent-1",
    instructions: "Draft a welcome post for this member.",
    person: { id: "u_ada", name: "Ada Lovelace", email: "ada@example.com" },
    dueAt: now,
    claims: 0,
    claimedBy: null,
    claimedAt: null,
    leaseUntil: null,
    finishedAt: null,
    summary: null,
    createdAt: now,
    ...fields,
  };
}

async function jobsApi(page: BrowserPage, role: "admin" | "viewer" = "admin") {
  await signedIn(page, role);
  const writes: { method: string; path: string; body: unknown }[] = [];
  const jobs: Job[] = [
    job("job_waiting"),
    job("job_done", {
      status: "done",
      source: "schedule",
      title: "Support summary",
      flowId: null,
      stepId: null,
      scheduleId: "sched_1",
      person: null,
      instructions: "Summarise yesterday's support chats.",
      claims: 1,
      claimedBy: { id: "user_e2e", name: "Grace", email: "admin@example.com" },
      claimedAt: now,
      finishedAt: now,
      summary: "Summarised 4 chats; the refund answer waits for approval.",
      createdAt: "2026-12-06T08:00:00.000Z",
    }),
  ];
  let schedules: Record<string, unknown>[] = [];
  const counts = () =>
    Object.fromEntries(
      ["waiting", "claimed", "done", "failed", "cancelled", "expired"].map(
        (status) => [
          status,
          jobs.filter((one) => one.status === status).length,
        ],
      ),
    );
  const statuses: (string | null)[] = [];

  await page.route(/\/api\/admin\/agent-jobs\?[^/]*$/, (route) => {
    const status = new URL(route.request().url()).searchParams.get("status");
    statuses.push(status);
    return route.fulfill({
      json: {
        jobs: jobs.filter((one) => !status || one.status === status),
        counts: counts(),
        next: null,
      },
    });
  });
  await page.route("**/api/admin/agent-jobs/schedules", (route) => {
    const request = route.request();
    if (request.method() === "GET")
      return route.fulfill({ json: { schedules, limit: 20 } });
    const body = request.postDataJSON() as Record<string, unknown>;
    writes.push({ method: "POST", path: "schedules", body });
    const made = {
      ...body,
      id: "sched_new",
      nextDueAt: "2026-12-09T09:00:00.000Z",
      lastJob: null,
      createdAt: now,
      updatedAt: now,
    };
    schedules = [made];
    return route.fulfill({ status: 201, json: made });
  });
  await page.route("**/api/admin/agent-jobs/schedules/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/schedules/")[1] ?? "";
    writes.push({
      method: request.method(),
      path,
      body: request.postDataJSON(),
    });
    if (path.endsWith("/run")) {
      const left = job("job_ran", {
        source: "schedule",
        title: "Weekly digest",
        flowId: null,
        stepId: null,
        scheduleId: "sched_new",
        person: null,
        instructions: "Draft the weekly digest.",
      });
      jobs.unshift(left);
      return route.fulfill({ status: 201, json: left });
    }
    if (request.method() === "DELETE") {
      schedules = [];
      return route.fulfill({ status: 204, body: "" });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    const changed = {
      ...schedules[0],
      ...body,
      nextDueAt: body.enabled === false ? null : "2026-12-09T09:00:00.000Z",
    };
    schedules = [changed];
    return route.fulfill({ json: changed });
  });
  await page.route("**/api/admin/agent-jobs/*/cancel", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    writes.push({ method: "POST", path: `${id}/cancel`, body: null });
    const found = jobs.find((one) => one.id === id);
    if (!found) return route.fulfill({ status: 404, json: {} });
    found.status = "cancelled";
    found.finishedAt = now;
    found.summary = "Cancelled by an admin.";
    return route.fulfill({ json: found });
  });
  return { writes, statuses };
}

test("an admin adds a schedule, runs it now, reads a job and cancels one", async ({
  page,
}) => {
  const { writes, statuses } = await jobsApi(page);
  await page.goto("/admin/agents/jobs");
  await expect(
    page.getByRole("navigation", { name: "Agents" }).getByRole("link", {
      name: "Jobs",
    }),
  ).toBeVisible();
  const schedulesRegion = page.getByRole("region", { name: "Schedules" });
  await expect(schedulesRegion.getByText(/No schedules yet/)).toBeVisible();
  const log = page.getByRole("region", { name: "Jobs" });
  // In the About column, or under the job's title on a phone.
  await expect(
    log.getByText("Ada Lovelace (ada@example.com)").filter({ visible: true }),
  ).toBeVisible();
  await expect(log.getByText("Support summary", { exact: true })).toBeVisible();

  // A weekly schedule: Wednesdays at 09:00 UTC. Empty, it says what's missing.
  await schedulesRegion.getByRole("button", { name: "New schedule" }).click();
  const form = page.getByRole("form", { name: "New schedule" });
  await form.getByRole("button", { name: "Add schedule" }).click();
  expect(writes).toEqual([]);
  await form.getByLabel("Name").fill("Weekly digest");
  await form
    .getByLabel("Instructions for your agent")
    .fill("Draft the weekly digest.");
  await form.getByLabel("Day").selectOption({ label: "Wednesday" });
  await form.getByLabel("At").selectOption({ label: "09:00 UTC" });
  await form.getByRole("button", { name: "Add schedule" }).click();
  await expect(form).toBeHidden();
  expect(writes[0]).toEqual({
    method: "POST",
    path: "schedules",
    body: {
      name: "Weekly digest",
      instructions: "Draft the weekly digest.",
      cadence: "weekly",
      weekday: 3,
      hour: 9,
      enabled: true,
    },
  });
  const digest = schedulesRegion.getByRole("listitem", {
    name: "Weekly digest",
  });
  await expect(
    digest.getByText(/Wednesdays at 09:00 UTC · next/),
  ).toBeVisible();

  // Turned off, then run now anyway: a job joins the log.
  await digest.getByRole("switch", { name: "Weekly digest on" }).click();
  await expect(digest.getByText(/· off/)).toBeVisible();
  expect(writes[1]).toEqual({
    method: "PATCH",
    path: "sched_new",
    body: { enabled: false },
  });
  await digest.getByRole("button", { name: "Run now" }).click();
  await expect(log.getByText("Weekly digest", { exact: true })).toBeVisible();
  expect(writes[2]).toMatchObject({ method: "POST", path: "sched_new/run" });

  // The log filters by status in the URL.
  await log.getByLabel("Status").selectOption({ label: "Done (1)" });
  await expect(page).toHaveURL(/status=done/);
  await expect(log.getByText("Weekly digest", { exact: true })).toBeHidden();
  expect(statuses).toContain("done");

  // The finished job: what the agent said, and nothing to cancel.
  await log.getByText("Support summary", { exact: true }).click();
  await expect(page).toHaveURL(/job=job_done/);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(
    drawer.getByText(
      "Summarised 4 chats; the refund answer waits for approval.",
    ),
  ).toBeVisible();
  await expect(drawer.getByText("Schedule: Support summary")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Cancel job" })).toHaveCount(
    0,
  );

  // A waiting one, opened from its link, is cancelled.
  await page.goto("/admin/agents/jobs?job=job_waiting");
  await expect(drawer.getByText("Nothing yet.")).toBeVisible();
  await expect(
    drawer.getByRole("link", { name: "Automation: Welcome series" }),
  ).toBeVisible();
  await drawer.getByRole("button", { name: "Cancel job" }).click();
  await expect(drawer.getByText("Cancelled by an admin.")).toBeVisible();
  expect(writes.at(-1)).toEqual({
    method: "POST",
    path: "job_waiting/cancel",
    body: null,
  });

  // Closed, the job leaves the URL. Deleting the schedule asks first.
  await drawer.getByRole("button", { name: "Close details" }).click();
  await expect(drawer).toBeHidden();
  await expect(page).not.toHaveURL(/job=/);
  await digest.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete Weekly digest?" })
    .getByRole("button", { name: "Delete schedule" })
    .click();
  await expect(schedulesRegion.getByText(/No schedules yet/)).toBeVisible();
  expect(writes.at(-1)).toMatchObject({ method: "DELETE", path: "sched_new" });
});

test("a viewer reads the log but changes nothing", async ({ page }) => {
  const { writes } = await jobsApi(page, "viewer");
  await page.goto("/admin/agents/jobs?job=job_waiting");
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(
    drawer.getByRole("button", { name: "Cancel job" }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("region", { name: "Schedules" })
      .getByRole("button", { name: "New schedule" }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});

test("the claim tools are off or on, never Approval", async ({ page }) => {
  await signedIn(page, "admin");
  const claim = {
    name: "claim_agent_job",
    title: "Claim a job for your agent",
    description: "Claims the oldest waiting job.",
    audience: "admin",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: false },
    enabled: true,
    mode: "on",
    noApproval: true,
    writes: true,
    defaultDescription: "Claims the oldest waiting job.",
    descriptionOverride: null,
    calls: 0,
    errors: 0,
    lastCalledAt: null,
    updatedAt: null,
  };
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({ json: { tools: [] } }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: { tools: [claim], days: 30, mcpPath: "/api/mcp", mcpUrl: null },
    }),
  );
  await page.route("**/api/admin/agent-tools/calls*", (route) =>
    route.fulfill({ json: { calls: [] } }),
  );
  await page.route("**/api/admin/agent-tools/stats", (route) =>
    route.fulfill({
      json: {
        days: [],
        activity: [],
        totals: { calls: 0, errors: 0, users: 0, mcp: 0 },
      },
    }),
  );
  await page.route("**/api/admin/agent-tools/proposals*", (route) =>
    route.fulfill({ json: { proposals: [], pending: 0 } }),
  );
  await page.goto("/admin/agents");
  const modes = page.getByRole("radiogroup", {
    name: "What claim_agent_job does when an agent calls it",
  });
  await expect(modes.getByRole("radio", { name: "On" })).toBeChecked();
  await expect(modes.getByRole("radio", { name: "Off" })).toBeVisible();
  await expect(modes.getByRole("radio", { name: "Approval" })).toHaveCount(0);
});
