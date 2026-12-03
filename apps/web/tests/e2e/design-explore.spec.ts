import { expect, type Page, test } from "@playwright/test";
import {
  applyVariant,
  type ComponentVariantPatch,
  type DesignManifest,
  type DesignRecord,
  type DesignTask,
  defaultSiteStyles,
  type PageComponentName,
  type PageContent,
  patchVariants,
  type SiteComponent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Explore (PRD 109): asking the admin's own agent for variants from a
// component's view, the prompt and connect command shown while no agent has
// picked the task up, and a reusable component's variants row: Current and
// each variant drawn live with its rationale, Apply, and Publish. The API is
// a small in-memory stub; the tasks, the agent tools, the image checks and
// Apply's effect on live pages are tested against a database in
// apps/server/tests/integration/design-tasks.test.ts.
const now = "2026-12-03T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a frame going
    // away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const record = (id: string, file: string): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group: "Kit",
    file,
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
  };
};
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [record("ui:Button", "packages/ui/src/components/button.tsx")],
};

type Node = PageContent[string];
const node = (
  resolvedName: PageComponentName,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
): Node => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0 || resolvedName === "Stack",
  props,
  displayName: resolvedName,
  custom: name ? { displayName: name } : {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

const statTree = {
  ROOT: node("Page", {}, null, ["main"]),
  main: node(
    "Stack",
    { style: { desktop: { padding: 24, gap: 8 } } },
    "ROOT",
    ["figure", "caption"],
    "Stat",
  ),
  figure: node(
    "Text",
    { text: "12", tag: "p", preset: "h2" },
    "main",
    [],
    "Value",
  ),
  caption: node(
    "Text",
    { text: "Teams on the plan", tag: "p" },
    "main",
    [],
    "Caption",
  ),
} as PageContent;

const agentVariants = [
  {
    id: "calm",
    name: "Calm",
    overrides: [{ layer: "figure", prop: "text", value: "48" }],
    draft: true,
    note: "Quieter type, so the number leads.",
  },
  {
    id: "bold",
    name: "Bold",
    overrides: [{ layer: "figure", prop: "text", value: "96" }],
    draft: true,
    note: "A bigger figure for the hero.",
  },
  {
    id: "plain",
    name: "Plain",
    overrides: [{ layer: "caption", prop: "text", value: "Plain caption" }],
    draft: true,
    note: "Says less, for a busy page.",
  },
];

type Write = { method: string; url: string; body: unknown };

/** The task's JSON part of a multipart create, and how many of each file. */
function readCreate(body: Buffer | null) {
  const text = body?.toString("latin1") ?? "";
  const json = text.match(/name="task"\r\n\r\n([\s\S]*?)\r\n--/)?.[1];
  const count = (name: string) =>
    (text.match(new RegExp(`name="${name}"; filename=`, "g")) ?? []).length;
  return {
    task: json
      ? (JSON.parse(Buffer.from(json, "latin1").toString("utf8")) as Record<
          string,
          unknown
        >)
      : null,
    screenshots: count("screenshot"),
    image: count("image"),
  };
}

/**
 * Signed in as an admin, with Stat card and the design tasks kept in
 * memory. Every write to the admin API is kept to look at.
 */
async function signedIn(page: Page) {
  const writes: Write[] = [];
  const creates: ReturnType<typeof readCreate>[] = [];
  const tasks: DesignTask[] = [];
  let component: SiteComponent = {
    id: "component_stat",
    name: "Stat card",
    tree: statTree,
    props: [],
    variants: agentVariants,
    updatedAt: now,
    updatedBy: "user_e2e",
    publishedAt: now,
    hasUnpublishedChanges: true,
  };
  let saves = 0;
  const saved = (next: Partial<SiteComponent>) => {
    saves += 1;
    component = {
      ...component,
      ...next,
      updatedAt: new Date(Date.parse(now) + saves * 1000).toISOString(),
    };
    return component;
  };
  page.on("request", (request) => {
    const url = new URL(request.url()).pathname;
    if (request.method() === "GET" || !url.startsWith("/api/admin/")) return;
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = "multipart";
    }
    writes.push({ method: request.method(), url, body });
  });

  await stubShell(page);
  // Anything else the admin asks for isn't there (a 401 would sign out);
  // routes added later are tried first.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  // Every frame runs the app and asks too: the routes cover them as well.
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
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "UTC",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({
      json: {
        draft: defaultSiteStyles,
        published: defaultSiteStyles,
        changed: false,
        publishedAt: null,
        updatedAt: null,
      },
    }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  // No agent has written yet: saving variants is off, the status tool on.
  const tool = (name: string, mode: "on" | "off") => ({
    name,
    title: name,
    description: name,
    audience: "admin",
    inputSchema: { type: "object" },
    annotations: { readOnlyHint: false, destructiveHint: false },
    enabled: mode === "on",
    mode,
    writes: true,
    defaultDescription: name,
    descriptionOverride: null,
    calls: 0,
    errors: 0,
    lastCalledAt: null,
    updatedAt: null,
  });
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          tool("save_component_variants", "off"),
          tool("update_design_task", "on"),
        ],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
  );

  // Design tasks.
  await page.route("**/api/admin/design/tasks**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = url.pathname.split("/")[5];
    if (request.method() === "POST" && !id) {
      const create = readCreate(request.postDataBuffer());
      creates.push(create);
      const asked = (create.task ?? {}) as Partial<DesignTask>;
      const task: DesignTask = {
        id: `task_${tasks.length + 1}`,
        target: asked.target ?? null,
        targetName: asked.target === "ui:Button" ? "Button" : "",
        preset: asked.preset ?? "alternatives",
        count: asked.count ?? 1,
        text: asked.text ?? "",
        view: asked.view ?? {
          widths: [],
          state: null,
          states: [],
          theme: "light",
        },
        status: "open",
        note: null,
        image: null,
        screenshots: [],
        variants: [],
        files: [],
        createdBy: { id: "user_e2e", name: "Grace" },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      tasks.unshift(task);
      return route.fulfill({ status: 201, json: task });
    }
    if (request.method() === "PATCH" && id) {
      const task = tasks.find((each) => each.id === id);
      if (!task) return route.fulfill({ status: 404, json: { error: "No" } });
      Object.assign(task, request.postDataJSON());
      return route.fulfill({ json: task });
    }
    const target = url.searchParams.get("target");
    return route.fulfill({
      json: {
        tasks: target ? tasks.filter((each) => each.target === target) : tasks,
      },
    });
  });

  // Stat card: the list (with where it's used), the draft, and its writes.
  await page.route("**/api/admin/components", (route) =>
    route.fulfill({
      json: {
        components: [
          {
            ...component,
            usage: [
              {
                id: "page_pricing",
                title: "Pricing",
                path: "/pricing",
                instances: 1,
                variants: {},
                live: true,
              },
            ],
            elsewhere: {
              liveTests: 0,
              draftTests: 0,
              audiences: 0,
              templates: 0,
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/admin/components/component_stat**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path.endsWith("/versions"))
      return route.fulfill({ json: { versions: [] } });
    if (request.method() === "POST" && path.endsWith("/apply")) {
      const variantId = path.split("/").at(-2) ?? "";
      const base = (request.postDataJSON() as { baseUpdatedAt?: string })
        .baseUpdatedAt;
      if (base !== component.updatedAt)
        return route.fulfill({
          status: 409,
          json: { error: "Stat card was changed since you opened it" },
        });
      const next = applyVariant(component, variantId);
      if (!next) return route.fulfill({ status: 404, json: { error: "No" } });
      return route.fulfill({
        json: saved({ ...next, hasUnpublishedChanges: true }),
      });
    }
    if (request.method() === "POST" && path.endsWith("/publish"))
      return route.fulfill({
        json: saved({ hasUnpublishedChanges: false, publishedAt: now }),
      });
    if (request.method() === "PATCH") {
      const change = request.postDataJSON() as {
        variant: ComponentVariantPatch;
      };
      const variants = patchVariants(component.variants, change.variant);
      if (!variants) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: saved({ variants }) });
    }
    return route.fulfill({ json: component });
  });
  return {
    writes,
    creates,
    tasks,
    get component() {
      return component;
    },
  };
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The Explore panel: the side panel, or on a phone the sheet. */
const explorePanel = (page: Page) => page.getByTestId("explore-panel");

// Each frame boots the app, a few at a time.
test.describe.configure({ timeout: 120_000 });

test("Explore asks the admin's agent for three alternatives; with no agent connected it shows the prompt and the connect command, and the task stays open", async ({
  page,
}, testInfo) => {
  const stub = await signedIn(page);
  await page.goto(
    "/admin/design/c/ui:Button?state=default&width=390&panel=explore",
  );
  await expect(
    page.locator('iframe[title="Button, default at 390 px"]'),
  ).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  const panel = explorePanel(page);
  await expect(panel.getByText("Nothing asked yet.")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "What to try" })).toHaveText(
    "Generate alternatives",
  );
  await expect(page.getByRole("combobox", { name: "How many" })).toHaveText(
    "3",
  );
  await panel
    .getByRole("textbox", { name: /Anything else/ })
    .fill("Calmer, for the comparison table");
  await panel.getByRole("button", { name: "Ask your agent" }).click();
  await expect(page.getByText(/^Asked your agent/)).toBeVisible({
    timeout: 30_000,
  });

  // What was sent: the preset, the words and what was in view, with any
  // screenshots of the frame as files beside it.
  expect(stub.creates).toHaveLength(1);
  const [create] = stub.creates;
  if (create?.task) {
    expect(create.task).toMatchObject({
      target: "ui:Button",
      preset: "alternatives",
      count: 3,
      text: "Calmer, for the comparison table",
      view: { widths: [390], state: "default", theme: expect.any(String) },
    });
    expect(
      (create.task.screenshots as unknown[] | undefined)?.length ?? 0,
    ).toBe(create.screenshots);
    expect(create.image).toBe(0);
  }

  // Nothing has picked it up: the prompt to paste and the command that
  // connects Claude Code, and saving variants is off until it's turned on.
  const waiting = panel.getByRole("heading", {
    name: "Waiting for your agent",
  });
  await expect(waiting).toBeVisible();
  await expect(
    panel.getByText(/Design task task_1 in this site's admin/),
  ).toBeVisible();
  await expect(panel.getByText("Connect Claude Code")).toBeVisible();
  await expect(
    panel.getByText("save_component_variants", { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText(/so an agent can save the variants it makes/),
  ).toBeVisible();
  const card = panel.getByRole("article", {
    name: "Generate alternatives: Button",
  });
  await expect(
    card.getByText("Waiting for an agent", { exact: true }),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("explore-asked.png") });

  // The agent asks something back: the list, waiting on it, shows it.
  const [task] = stub.tasks;
  if (!task) throw new Error("No task was kept");
  Object.assign(task, {
    status: "needs_input",
    note: "Which plan should the table lead with?",
  });
  await expect(
    card.getByText("Which plan should the table lead with?"),
  ).toBeVisible({
    timeout: 15_000,
  });
  await expect(card.getByText("Needs your input")).toBeVisible();

  // Mark done closes it; the prompt goes, and it can be asked again.
  await card.getByRole("button", { name: "Mark done" }).click();
  await expect(card.getByText("Done", { exact: true })).toBeVisible();
  await expect(waiting).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Ask again" })).toBeVisible();
  expect(
    stub.writes
      .filter((write) => write.method === "PATCH")
      .map((write) => write.body),
  ).toEqual([{ status: "done" }]);
});

test("the tokens panel's Ask your agent opens Explore with the token changes to send", async ({
  page,
}) => {
  const stub = await signedIn(page);
  const tokens = Buffer.from(
    JSON.stringify({ a: { "--accent": "#e5484d" } }),
  ).toString("base64url");
  await page.goto(
    `/admin/design/c/ui:Button?state=default&width=390&panel=tokens&tokens=${tokens}`,
  );
  await page.getByRole("button", { name: "Ask your agent" }).click();
  await expect(page).toHaveURL(/panel=explore/);
  const panel = explorePanel(page);
  await expect(panel.getByText("--accent: #e5484d;")).toBeVisible();
  await expect(
    panel.getByRole("checkbox", { name: "Send the token changes" }),
  ).toBeChecked();
  await panel.getByRole("checkbox", { name: /Send screenshots/ }).click();
  await panel.getByRole("button", { name: "Ask your agent" }).click();
  await expect(
    page.getByText("Asked your agent", { exact: true }),
  ).toBeVisible();
  const [create] = stub.creates;
  if (create?.task) {
    expect(create.task.text).toContain("Token changes:");
    expect(create.task.text).toContain("--accent: #e5484d;");
    expect(create.screenshots).toBe(0);
  }
});

test("a reusable component's variants row draws Current and each variant live with its rationale; Apply makes one the main and Publish names the live pages", async ({
  page,
}, testInfo) => {
  const stub = await signedIn(page);
  // Design → Explore draws each reusable component, live.
  await page.goto("/admin/design?view=explore");
  const gallery = page.getByRole("list", { name: "Reusable components" });
  await expect(
    page.frameLocator('iframe[title="Stat card, Current"]').getByText("12", {
      exact: true,
    }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(gallery.getByText("3 variants · on 1 page")).toBeVisible();
  // A new component is asked for in words.
  await expect(
    explorePanel(page).getByRole("button", { name: "Ask your agent" }),
  ).toBeDisabled();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await gallery.getByRole("link", { name: "Stat card" }).click();

  // Current, then 1, 2 and 3, each drawn live with what it's for.
  await expect(page).toHaveURL(/\/admin\/design\/c\/component:component_stat/);
  const row = page.getByRole("list", { name: "Variants" });
  await expect(row.getByRole("listitem")).toHaveCount(4);
  // A frame draws once it's near the screen: on a phone the cards stack.
  const drawn = async (name: string, text: string) => {
    await row.getByRole("listitem", { name }).scrollIntoViewIfNeeded();
    await expect(
      page
        .frameLocator(`iframe[title="Stat card, ${name} at 1280 px"]`)
        .getByText(text, { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
  };
  await drawn("Current", "12");
  await drawn("Calm", "48");
  await drawn("Bold", "96");
  await drawn("Plain", "Plain caption");
  for (const variant of agentVariants)
    await expect(
      row.getByRole("listitem", { name: variant.name }).getByText(variant.note),
    ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("explore-variants.png") });

  // Picking one draws it large, and the address keeps it.
  await row.getByRole("button", { name: "Show Bold large" }).click();
  await expect(page).toHaveURL(/variant=bold/);
  const large = page.getByRole("region", { name: "Bold, large" });
  await large.scrollIntoViewIfNeeded();
  await expect(large.getByText(agentVariants[1]?.note ?? "")).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="Stat card, Bold, large"]')
      .getByText("96", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  // Edit opens it in the component editor over a page that uses it.
  await expect(
    row.getByRole("listitem", { name: "Bold" }).getByRole("link", {
      name: "Edit Bold",
    }),
  ).toHaveAttribute(
    "href",
    "/admin/pages/page_pricing/edit?component=component_stat&variant=bold",
  );

  // Apply: Calm becomes the main, and leaves the row; nothing is live yet.
  await row
    .getByRole("listitem", { name: "Calm" })
    .getByRole("button", { name: "Apply" })
    .click();
  await expect(page.getByText("Calm is the main now")).toBeVisible();
  await expect(row.getByRole("listitem")).toHaveCount(3);
  await drawn("Current", "48");
  expect(stub.writes.filter((write) => write.url.endsWith("/apply"))).toEqual([
    {
      method: "POST",
      url: "/api/admin/components/component_stat/variants/calm/apply",
      body: { baseUpdatedAt: now },
    },
  ]);
  expect(stub.writes.some((write) => write.url.endsWith("/publish"))).toBe(
    false,
  );

  // Publish names the live page it updates.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish Stat card" });
  await expect(
    dialog.getByRole("list", { name: "Live pages it updates" }),
  ).toContainText("Pricing");
  await dialog.getByRole("button", { name: "Update 1 live page" }).click();
  await expect(page.getByText("Stat card is live on 1 page")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Published", exact: true }),
  ).toBeDisabled();
  expect(
    stub.writes
      .filter((write) => write.url.endsWith("/publish"))
      .map((write) => write.body),
  ).toEqual([{}]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
