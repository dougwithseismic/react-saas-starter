import { type Page as BrowserPage, expect, test } from "@playwright/test";

// The API is stubbed: these runs prove the Agents screen and that the page
// registers tools with the browser's agent. Listing, auth and logging are
// tested against a database in apps/server.
const now = "2026-11-28T10:00:00.000Z";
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

async function signedInAdmin(page: BrowserPage) {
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
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
}

const pricing = {
  name: "get_pricing",
  title: "Get pricing",
  description: "Returns the plans and their prices.",
  audience: "public",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false },
};
const decide = {
  name: "decide_affiliate_application",
  title: "Decide an affiliate application",
  description: "Approves or rejects an affiliate application.",
  audience: "admin",
  inputSchema: {
    type: "object",
    properties: {
      affiliateId: { type: "string" },
      decision: { type: "string", enum: ["approve", "reject"] },
    },
    required: ["affiliateId", "decision"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
};

function adminTool(
  descriptor: typeof pricing,
  enabled: boolean,
  calls: number,
) {
  return {
    ...descriptor,
    enabled,
    mode: enabled ? "on" : "off",
    writes: !descriptor.annotations.readOnlyHint,
    defaultDescription: descriptor.description,
    descriptionOverride: null,
    calls,
    errors: 0,
    lastCalledAt: calls ? now : null,
    updatedAt: null,
  };
}

async function agentApi(page: BrowserPage) {
  await signedInAdmin(page);
  let writerOn = false;
  const patches: unknown[] = [];
  const calls: { name: string; body: unknown }[] = [];
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({
      json: { tools: writerOn ? [decide, pricing] : [pricing] },
    }),
  );
  await page.route("**/api/agent/tools/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    calls.push({ name: name ?? "", body: route.request().postDataJSON() });
    return route.fulfill({
      json: { ok: true, result: { billingEnabled: false, plans: [] } },
    });
  });
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [adminTool(decide, writerOn, 0), adminTool(pricing, true, 7)],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
  );
  await page.route(
    "**/api/admin/agent-tools/decide_affiliate_application",
    (route) => {
      const body = route.request().postDataJSON() as { mode: string };
      patches.push(body);
      writerOn = body.mode !== "off";
      return route.fulfill({ json: adminTool(decide, writerOn, 0) });
    },
  );
  await page.route("**/api/admin/agent-tools/calls*", (route) =>
    route.fulfill({
      json: {
        calls: [
          {
            id: "call_1",
            tool: "get_pricing",
            user: null,
            audience: "public",
            source: "mcp",
            ok: true,
            durationMs: 12,
            errorCode: null,
            harness: "Claude Code",
            sessionKey: "d:e2e",
            createdAt: now,
          },
        ],
      },
    }),
  );
  await page.route("**/api/admin/agent-tools/stats", (route) =>
    route.fulfill({
      json: {
        days: ["2026-11-27", "2026-11-28"],
        activity: [
          { date: "2026-11-27", calls: 0, errors: 0 },
          { date: "2026-11-28", calls: 7, errors: 0 },
        ],
        totals: { calls: 7, errors: 0, users: 0, mcp: 7 },
      },
    }),
  );
  await page.route("**/api/admin/agent-tools/proposals*", (route) =>
    route.fulfill({ json: { proposals: [], pending: 0 } }),
  );
  return { patches, calls };
}

/** The writer's Off / Approval / On control. */
const writerMode = (page: BrowserPage, mode: "Off" | "Approval" | "On") =>
  page
    .getByRole("radiogroup", {
      name: "What decide_affiliate_application does when an agent calls it",
    })
    .getByRole("radio", { name: mode });

// A stand-in for the browser's WebMCP, recording what the page registers.
async function fakeModelContext(page: BrowserPage) {
  await page.addInitScript(() => {
    type Tool = {
      name: string;
      execute: (input: unknown, options: unknown) => Promise<unknown>;
    };
    const tools = new Map<string, Tool>();
    Object.assign(window, { __agentTools: tools });
    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool(tool: Tool, options?: { signal?: AbortSignal }) {
          if (tools.has(tool.name))
            return Promise.reject(
              new DOMException("Already registered", "InvalidStateError"),
            );
          tools.set(tool.name, tool);
          options?.signal?.addEventListener("abort", () =>
            tools.delete(tool.name),
          );
          return Promise.resolve();
        },
      },
    });
  });
}

const registered = (page: BrowserPage) =>
  page.evaluate(() =>
    [
      ...(
        window as unknown as { __agentTools: Map<string, unknown> }
      ).__agentTools.keys(),
    ].sort(),
  );

test("an admin sees the tools, enables a writer and tries one", async ({
  page,
}) => {
  const { patches, calls } = await agentApi(page);
  await page.goto("/admin/agents");
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  await expect(tools.getByText("get_pricing")).toBeVisible();
  await expect(tools.getByText("Writes")).toBeVisible();
  await expect(page.getByText(/^http:\/\/[^/]+\/api\/mcp$/)).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Recent calls" }).getByText("get_pricing"),
  ).toBeVisible();
  // Without WebMCP the page says so and registers nothing.
  await expect(
    page
      .getByRole("region", { name: "Connection" })
      .getByText(/^Not available/),
  ).toBeVisible();

  await expect(writerMode(page, "Off")).toBeChecked();
  await writerMode(page, "On").click();
  await expect(writerMode(page, "On")).toBeChecked();
  expect(patches).toEqual([{ mode: "on" }]);
  // Nothing proposed yet: the section explains Approval instead.
  await expect(
    page
      .getByRole("region", { name: "Proposals" })
      .getByText(/Nothing to approve/),
  ).toBeVisible();

  await tools.getByText("get_pricing").click();
  await page.getByRole("button", { name: "Run as you" }).click();
  const result = page.getByRole("region", { name: "Result" });
  await expect(result.getByText("OK")).toBeVisible();
  await expect(result.getByText(/billingEnabled/)).toBeVisible();
  expect(calls).toEqual([{ name: "get_pricing", body: { input: {} } }]);
});

test("the page registers its tools with WebMCP and executing one calls the API", async ({
  page,
}) => {
  const { calls } = await agentApi(page);
  await fakeModelContext(page);
  await page.goto("/admin/agents");
  await expect
    .poll(() => registered(page))
    .toEqual(["get_current_page", "get_pricing", "navigate"]);
  await expect(
    page
      .getByRole("list", { name: "Tools registered in this browser" })
      .getByText("get_pricing"),
  ).toBeVisible();

  const output = await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __agentTools: Map<
          string,
          { execute: (input: unknown, options: unknown) => Promise<unknown> }
        >;
      }
    ).__agentTools;
    return tools.get("get_pricing")?.execute({}, {});
  });
  expect(output).toMatchObject({
    isError: false,
    structuredContent: { billingEnabled: false, plans: [] },
  });
  expect(calls).toEqual([{ name: "get_pricing", body: { input: {} } }]);

  // An admin enabling a tool registers it on the next listing.
  await writerMode(page, "On").click();
  await expect
    .poll(() => registered(page))
    .toContain("decide_affiliate_application");

  // The navigate tool refuses anything off this site.
  const refused = await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __agentTools: Map<
          string,
          { execute: (input: unknown, options: unknown) => Promise<unknown> }
        >;
      }
    ).__agentTools;
    return Promise.all(
      ["//evil.test", "/\\evil.test", "https://evil.test"].map((path) =>
        tools.get("navigate")?.execute({ path }, {}),
      ),
    );
  });
  expect(refused).toMatchObject([
    { isError: true },
    { isError: true },
    { isError: true },
  ]);
  await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __agentTools: Map<
          string,
          { execute: (input: unknown, options: unknown) => Promise<unknown> }
        >;
      }
    ).__agentTools;
    await tools.get("navigate")?.execute({ path: "/admin/users" }, {});
  });
  await expect(page).toHaveURL(/\/admin\/users$/);
});

// PRD 105, part C1: a tool written in apps/server/src/app/index.ts is
// listed by the same API, so the page registers it like the starter's.
test("a tool in the app's own code is registered with WebMCP like the starter's", async ({
  page,
}) => {
  await agentApi(page);
  const recent = {
    name: "app_recent_sign_ups",
    title: "List recent sign-ups",
    description: "The people who signed up in the last few days.",
    audience: "admin",
    inputSchema: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 31 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  };
  const calls: unknown[] = [];
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({ json: { tools: [pricing, recent] } }),
  );
  await page.route("**/api/agent/tools/app_recent_sign_ups", (route) => {
    const body = route.request().postDataJSON() as { input: { days?: number } };
    calls.push(body);
    if ((body.input.days ?? 7) > 31)
      return route.fulfill({
        status: 400,
        json: {
          ok: false,
          error: {
            code: "INVALID_INPUT",
            message: "days: Too big: expected number to be <=31",
          },
        },
      });
    return route.fulfill({
      json: { ok: true, result: { days: body.input.days, total: 1 } },
    });
  });
  await fakeModelContext(page);
  await page.goto("/admin/agents");
  await expect
    .poll(() => registered(page))
    .toEqual([
      "app_recent_sign_ups",
      "get_current_page",
      "get_pricing",
      "navigate",
    ]);
  await expect(
    page
      .getByRole("list", { name: "Tools registered in this browser" })
      .getByText("app_recent_sign_ups"),
  ).toBeVisible();

  const outputs = await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __agentTools: Map<
          string,
          { execute: (input: unknown, options: unknown) => Promise<unknown> }
        >;
      }
    ).__agentTools;
    const tool = tools.get("app_recent_sign_ups");
    return [
      await tool?.execute({ days: 3 }, {}),
      await tool?.execute({ days: 90 }, {}),
    ];
  });
  expect(outputs).toMatchObject([
    { isError: false, structuredContent: { days: 3, total: 1 } },
    {
      isError: true,
      structuredContent: { error: { code: "INVALID_INPUT" } },
    },
  ]);
  expect(calls).toEqual([{ input: { days: 3 } }, { input: { days: 90 } }]);
});

test("an admin approves or declines what an agent proposed", async ({
  page,
}) => {
  await agentApi(page);
  const proposal = (id: string, status: string, extra = {}) => ({
    id,
    tool: "decide_affiliate_application",
    toolTitle: "Decide an affiliate application",
    input: { affiliateId: "aff_42", decision: "approve" },
    user: { id: "user_bot", name: "Bot", email: "bot@example.com" },
    source: "mcp",
    status,
    result: null,
    error: null,
    reason: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: now,
    expiresAt: "2026-12-05T10:00:00.000Z",
    ...extra,
  });
  const state: Record<string, Record<string, unknown>> = {
    p1: proposal("p1", "pending"),
    p2: proposal("p2", "pending", {
      input: { affiliateId: "aff_7", decision: "reject" },
    }),
  };
  const decisions: { path: string; body: unknown }[] = [];
  await page.route("**/api/admin/agent-tools/proposals*", (route) => {
    const proposals = Object.values(state);
    return route.fulfill({
      json: {
        proposals,
        pending: proposals.filter((entry) => entry.status === "pending").length,
      },
    });
  });
  await page.route("**/api/admin/agent-tools/proposals/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const [, id = "", decision] =
      /proposals\/([^/]+)\/(approve|decline)$/.exec(path) ?? [];
    const body = route.request().postDataJSON();
    decisions.push({ path: `${id}/${decision}`, body });
    const decided = {
      ...state[id],
      status: decision === "approve" ? "approved" : "declined",
      result: decision === "approve" ? { status: "approved" } : null,
      reason: (body as { reason?: string }).reason ?? null,
      decidedBy: { id: "user_e2e", name: "Grace", email: "admin@example.com" },
      decidedAt: now,
    };
    state[id] = decided;
    return route.fulfill({ json: decided });
  });
  await page.goto("/admin/agents");
  const section = page.getByRole("region", { name: "Proposals" });
  await expect(section.getByText("2 waiting")).toBeVisible();
  // The input reads as fields, not JSON.
  await expect(section.getByText("aff_42")).toBeVisible();
  await expect(
    section.getByText("bot@example.com · MCP").first(),
  ).toBeVisible();

  await section
    .getByRole("button", { name: "Approve and run" })
    .first()
    .click();
  await expect(section.getByText("1 waiting")).toBeVisible();
  const decided = section.getByRole("list", { name: "Decided" });
  await expect(decided.getByText("Approved", { exact: true })).toBeVisible();
  await expect(decided.getByText(/approved by Grace/)).toBeVisible();

  await section.getByRole("button", { name: "Decline" }).click();
  await section
    .getByRole("textbox", { name: "Why (optional, the agent sees it)" })
    .fill("Too early");
  await section.getByRole("button", { name: "Decline" }).click();
  await expect(decided.getByText("Declined", { exact: true })).toBeVisible();
  await expect(decided.getByText("Too early")).toBeVisible();
  await expect(section.getByText("Nothing waiting for you.")).toBeVisible();
  expect(decisions).toEqual([
    { path: "p1/approve", body: {} },
    { path: "p2/decline", body: { reason: "Too early" } },
  ]);
});
