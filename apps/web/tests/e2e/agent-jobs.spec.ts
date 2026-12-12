import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  agentJobCronLine,
  agentJobRoutine,
  agentJobTemplates,
  readOnlyMessage,
} from "@repo/contracts";

// The API is stubbed: these runs prove Admin → Agents → Jobs (PRD 152), its
// schedules, the run log filtered in the URL and the job's inspector, plus
// the claim tools' Off / On control and the automation step's fields. Part
// B: a ready-made job added as a schedule, and the routine to copy.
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

const claimTool = {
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
  // A ready-made job: the server makes the schedule from its own words,
  // and refuses a name a schedule has.
  const madeFrom = (template: (typeof agentJobTemplates)[number]) => ({
    id: `sched_${template.id}`,
    name: template.name,
    instructions: template.instructions,
    cadence: template.cadence,
    weekday: template.weekday,
    hour: template.hour,
    enabled: true,
    nextDueAt: "2026-12-14T07:00:00.000Z",
    lastJob: null,
    createdAt: now,
    updatedAt: now,
  });
  await page.route(
    "**/api/admin/agent-jobs/schedules/from-template",
    (route) => {
      const body = route.request().postDataJSON() as { template: string };
      writes.push({ method: "POST", path: "schedules/from-template", body });
      const template = agentJobTemplates.find(
        (each) => each.id === body.template,
      );
      if (!template) return route.fulfill({ status: 400, json: {} });
      if (schedules.some((each) => each.name === template.name))
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "CONFLICT",
              message: `There's a schedule called “${template.name}” already: change that one instead`,
            },
          },
        });
      const made = madeFrom(template);
      schedules = [...schedules, made];
      return route.fulfill({ status: 201, json: made });
    },
  );
  // The MCP endpoint and the claim tool's mode, for the routine.
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [claimTool],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: "https://mcp.starter.example.com",
      },
    }),
  );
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
  /** Another admin adds a ready-made job, unseen until the list refetches. */
  const addedElsewhere = (id: string) => {
    const template = agentJobTemplates.find((each) => each.id === id);
    if (template) schedules = [...schedules, madeFrom(template)];
  };
  return { writes, statuses, addedElsewhere };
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
  await form.getByLabel("Day").click();
  await page.getByRole("option", { name: "Wednesday", exact: true }).click();
  await form.getByLabel("At").click();
  await page.getByRole("option", { name: "09:00 UTC", exact: true }).click();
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
  await log.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Done (1)" }).click();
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
  // Ready-made jobs read, with Add disabled and saying why.
  const ready = page.getByRole("region", { name: "Ready-made jobs" });
  for (const template of agentJobTemplates) {
    const add = ready.getByRole("button", { name: `Add ${template.name}` });
    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute("title", readOnlyMessage);
  }
  await ready
    .getByRole("listitem", { name: "Draft replies to support" })
    .getByText("What your agent is told")
    .click();
  await expect(
    ready.getByText(/Call list_support_conversations with status open/),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("an admin adds a ready-made job as a schedule and copies the routine", async ({
  page,
  context,
  browserName,
}) => {
  // Clipboard permissions are Chromium's; elsewhere the copy isn't read back.
  const clipboard = browserName === "chromium";
  if (clipboard)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { writes, addedElsewhere } = await jobsApi(page);
  await page.goto("/admin/agents/jobs");
  const schedulesRegion = page.getByRole("region", { name: "Schedules" });
  await expect(schedulesRegion.getByText(/No schedules yet/)).toBeVisible();
  const ready = page.getByRole("region", { name: "Ready-made jobs" });
  // Open while the site has no schedules.
  await expect(ready.getByText("· 4 to add")).toBeVisible();
  const numbers = ready.getByRole("listitem", {
    name: "Summarise last week's numbers",
  });
  await expect(numbers.getByText("Mondays at 07:00 UTC")).toBeVisible();
  await expect(
    numbers.getByText("It only reads, so there's nothing to turn on."),
  ).toBeVisible();
  await expect(
    ready
      .getByRole("listitem", { name: "Draft the weekly newsletter" })
      .getByText("Turn draft_post on, or to Approval, in Admin → Agents."),
  ).toBeVisible();

  // One click: the schedule is made from the template, and the card says so.
  await numbers
    .getByRole("button", { name: "Add Summarise last week's numbers" })
    .click();
  await expect(numbers.getByText("Added")).toBeVisible();
  await expect(ready.getByText("· 3 to add")).toBeVisible();
  expect(writes).toEqual([
    {
      method: "POST",
      path: "schedules/from-template",
      body: { template: "weekly-numbers" },
    },
  ]);
  const added = schedulesRegion
    .getByRole("list")
    .first()
    .getByRole("listitem", { name: "Summarise last week's numbers" });
  await expect(added.getByText(/Mondays at 07:00 UTC · next/)).toBeVisible();
  await expect(numbers.getByRole("button", { name: /^Add / })).toHaveCount(0);

  // Another admin added one meanwhile: the click is refused, says why, and
  // the card catches up.
  addedElsewhere("broken-links");
  const links = ready.getByRole("listitem", { name: "Check for broken links" });
  await links
    .getByRole("button", { name: "Add Check for broken links" })
    .click();
  await expect(
    ready.getByText(/There's a schedule called “Check for broken links”/),
  ).toBeVisible();
  await expect(links.getByText("Added")).toBeVisible();
  await expect(ready.getByText("· 2 to add")).toBeVisible();

  // The routine: folded once an agent has claimed a job, opened on a press.
  const routine = page.getByRole("region", { name: "Check in every hour" });
  const copyRoutine = routine.getByRole("button", { name: "Copy the routine" });
  await expect(copyRoutine).toBeHidden();
  await routine.getByText("Check in every hour", { exact: true }).click();
  await expect(copyRoutine).toBeVisible();
  await expect(
    routine.getByText(
      'claude mcp add --scope user --transport http starter https://mcp.starter.example.com --header "Authorization: Bearer <your token>"',
    ),
  ).toBeVisible();
  await expect(routine.getByText(agentJobCronLine("starter"))).toBeVisible();
  await expect(
    routine.getByText(/the starter MCP server's tools/),
  ).toBeVisible();
  await expect(
    routine.getByRole("link", {
      name: "claim_agent_job: On. Change it in Agents",
    }),
  ).toBeVisible();
  await copyRoutine.click();
  await expect(copyRoutine).toContainText("Copied");
  if (clipboard)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      agentJobRoutine("starter"),
    );
  await expect(copyRoutine).not.toContainText("Copied");
});

test("the claim tools are off or on, never Approval", async ({ page }) => {
  await signedIn(page, "admin");
  const claim = claimTool;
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
