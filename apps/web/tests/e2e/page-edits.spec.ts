import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type PageEdit,
  type PageEditField,
  starterPageContent,
} from "@repo/contracts";

// Agents' page edits in the editor (PRD 58). The API is stubbed: these runs
// prove the review card. The tool, the concurrency checks and partial
// accepts are tested against a database in apps/server.
const now = "2026-11-29T10:00:00.000Z";
const later = "2026-11-29T10:05:00.000Z";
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
});

const intro = "Say who this page is for and what they can do here.";
const content = starterPageContent("Plans for every team");
const draft = {
  id: "page_pricing",
  slug: "pricing",
  title: "Pricing",
  description: "",
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content,
};

function field(
  key: string,
  label: string,
  before: string,
  text: string,
  change: Partial<PageEditField> = {},
): PageEditField {
  return {
    key,
    sectionId: "hero",
    sectionLabel: "Hero",
    label,
    before,
    text,
    current: before,
    status: "pending",
    ...change,
  };
}

function edit(change: Partial<PageEdit> = {}): PageEdit {
  return {
    id: "edit_1",
    pageId: draft.id,
    page: { title: "Pricing", slug: "pricing", path: "/pricing" },
    note: "Names the Team plan and says who it's for, in plainer words.",
    status: "pending",
    baseUpdatedAt: now,
    stale: false,
    fields: [
      field(
        "heading:text",
        "Hero heading",
        "Plans for every team",
        "Plans for growing teams",
      ),
      field(
        "intro:text",
        "Hero text",
        intro,
        "Start free, then add seats as your team grows.",
      ),
    ],
    user: { id: "agent", name: "Claude Code", email: "agent@example.com" },
    decidedBy: null,
    decidedAt: null,
    createdAt: now,
    updatedAt: now,
    ...change,
  };
}

/** The editor's other reads, answered so the page loads alone. */
async function stubEditor(page: BrowserPage) {
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "propose_page_edit",
            title: "Propose a page edit",
            description: "Suggests new copy for a page.",
            audience: "admin",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, destructiveHint: false },
            enabled: true,
            mode: "on",
            writes: true,
            defaultDescription: "Suggests new copy for a page.",
            descriptionOverride: null,
            calls: 0,
            errors: 0,
            lastCalledAt: null,
            updatedAt: null,
          },
        ],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
  );
}

test("an agent's edit shows as a diff and accepting one field changes only that one", async ({
  page,
}) => {
  await stubEditor(page);
  let current = edit();
  let saved = draft;
  const decisions: { path: string; body: unknown }[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: saved }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({
      json: {
        edits: current.status === "pending" ? [current] : [],
        pending: current.status === "pending" ? 1 : 0,
      },
    }),
  );
  await page.route(`**/api/admin/pages/${draft.id}/edits/edit_1/*`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as { keys?: string[] };
    decisions.push({ path, body });
    const keys = body.keys ?? current.fields.map((item) => item.key);
    const accepting = path.endsWith("/accept");
    const fields = current.fields.map((item) =>
      keys.includes(item.key)
        ? { ...item, status: accepting ? "accepted" : "declined" }
        : item,
    ) as PageEditField[];
    const open = fields.some((item) => item.status === "pending");
    current = {
      ...current,
      fields,
      status: open
        ? "pending"
        : fields.some((item) => item.status === "accepted")
          ? "partial"
          : "declined",
    };
    if (accepting) {
      // The server writes the accepted text into the draft and answers it.
      const tree = structuredClone(saved.content);
      for (const item of fields.filter((f) => keys.includes(f.key))) {
        const node = item.key.split(":")[0] as string;
        (tree[node]?.props as Record<string, unknown>).text = item.text;
      }
      saved = { ...saved, content: tree, updatedAt: later };
    }
    return route.fulfill({
      json: { edit: current, page: accepting ? saved : null },
    });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const card = page.getByRole("region", { name: "Suggested edits" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Names the Team plan");
  await expect(card).toContainText("Claude Code");
  // Old text above new, with what goes and what comes marked.
  await expect(card.locator("del").first()).toHaveText("every team");
  await expect(card.locator("ins").first()).toHaveText("growing teams");
  // The draft is as it was until someone accepts.
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Plans for every team");
  // The blocks it changes are outlined on the canvas.
  await expect(page.locator('[data-overlay="suggested"]')).toHaveCount(2);
  await page.screenshot({
    path: test.info().outputPath("page-edits-review.png"),
  });

  // Accepting one field writes only that one.
  await card.getByRole("button", { name: "Accept Hero heading" }).click();
  await expect(heading).toHaveText("Plans for growing teams");
  await expect(page.locator('p[data-block="text"]')).toHaveText(intro);
  expect(decisions.at(-1)).toEqual({
    path: `/api/admin/pages/${draft.id}/edits/edit_1/accept`,
    body: { keys: ["heading:text"] },
  });
  await expect(card.getByRole("list", { name: "Decided" })).toContainText(
    "Hero heading",
  );
  await expect(page.locator('[data-overlay="suggested"]')).toHaveCount(1);

  // Declining the other ends the review; the page keeps its text.
  await card.getByRole("button", { name: "Decline Hero text" }).click();
  expect(decisions.at(-1)?.path).toMatch(/\/decline$/);
  await expect(
    page.getByRole("status").filter({ hasText: "went into the draft" }),
  ).toContainText("1 change went into the draft");
  await expect(card).toBeHidden();
  await expect(page.locator('p[data-block="text"]')).toHaveText(intro);
  await expect(page.locator('[data-overlay="suggested"]')).toHaveCount(0);
});

test("when the page changed since the agent read it, the card says so and asks first", async ({
  page,
}) => {
  await stubEditor(page);
  const stale = edit({
    stale: true,
    fields: [
      field(
        "heading:text",
        "Hero heading",
        "Plans for every team",
        "Plans for growing teams",
      ),
      // Someone rewrote this one since: it can only be declined.
      field("intro:text", "Hero text", "An older intro.", "A newer intro.", {
        current: intro,
      }),
    ],
  });
  let body: unknown = null;
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [stale], pending: 1 } }),
  );
  await page.route(
    `**/api/admin/pages/${draft.id}/edits/edit_1/accept`,
    (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "CONFLICT",
            message: "Hero heading changed since the agent read the page.",
          },
        },
      });
    },
  );

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const card = page.getByRole("region", { name: "Suggested edits" });
  await expect(card).toContainText(
    "The page changed since the agent read it. Only fields that still read as they did can be accepted.",
  );
  await expect(card).toContainText(`It now reads: “${intro}”`);
  await expect(
    card.getByRole("button", { name: "Accept Hero text" }),
  ).toBeDisabled();
  await page.screenshot({
    path: test.info().outputPath("page-edits-stale.png"),
  });

  // Accept anyway takes only the field that still reads as it did, and a
  // refusal leaves the canvas as it is.
  await card.getByRole("button", { name: "Accept anyway" }).click();
  await expect
    .poll(() => body)
    .toEqual({ keys: ["heading:text"], force: true });
  await expect(card).toContainText("Hero heading changed since the agent read");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Plans for every team",
  );
});

test("Edit copy with an agent hands over a prompt for the page", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  await stubEditor(page);
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.goto(`/admin/pages/${draft.id}/edit`);
  const panel = page.locator('[data-slot="panel-section"]', {
    has: page.getByRole("heading", { name: "Edit copy with an agent" }),
  });
  await expect(panel).toBeVisible();
  await panel.getByPlaceholder(/What to change/).fill("plainer headings");
  await expect(panel).toContainText(
    "Use get_page_text, then propose_page_edit, to edit the copy on /pricing. Plainer headings.",
  );
  await expect(
    panel.getByText("propose_page_edit", { exact: true }),
  ).toBeVisible();
  // Nothing waits, so no card covers the canvas.
  await expect(
    page.getByRole("region", { name: "Suggested edits" }),
  ).toBeHidden();
});
