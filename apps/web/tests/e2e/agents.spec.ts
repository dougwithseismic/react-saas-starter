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
      const body = route.request().postDataJSON() as { enabled: boolean };
      patches.push(body);
      writerOn = body.enabled;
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
  return { patches, calls };
}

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

  const toggle = page.getByRole("switch", {
    name: "Enable decide_affiliate_application",
  });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(patches).toEqual([{ enabled: true }]);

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
  await page
    .getByRole("switch", { name: "Enable decide_affiliate_application" })
    .click();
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
