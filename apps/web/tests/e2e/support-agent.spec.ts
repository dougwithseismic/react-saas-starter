import { expect, type Page, test } from "@playwright/test";
import type {
  SupportAgentSettings,
  SupportConversation,
  SupportDraftState,
  SupportInbox,
  SupportListItem,
  SupportMessage,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Your agent answers support (PRD 142), against a stubbed API: an agent's
// draft waits above the composer and goes out, edited, when the admin
// presses Send, under the agent's name; a resolved conversation becomes a
// draft answer; Support → Settings → Agent picks the mode and the name and
// gives the prompt. The tools, the handover and the scrubbing are tested
// against a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const me = { id: "user_e2e", name: "Sam Admin", image: null };

function item(
  id: string,
  overrides: Partial<SupportListItem> = {},
): SupportListItem {
  return {
    id,
    status: "open",
    subject: "Can I pay yearly?",
    customer: {
      contactId: `ct_${id}`,
      name: "Nia Okafor",
      email: "nia@example.com",
      userId: null,
      blocked: false,
    },
    assignee: null,
    surface: "app",
    startedPath: "/account/billing",
    preview: "Can I pay yearly?",
    previewKind: "customer",
    unread: false,
    lastMessageAt: ago(5),
    createdAt: ago(10),
    snoozedUntil: null,
    ...overrides,
  };
}
const asked = (id: string): SupportMessage => ({
  id,
  kind: "customer",
  body: "Can I pay yearly?",
  event: null,
  author: null,
  attachments: [],
  createdAt: ago(5),
});

const session = (role: "admin" | "viewer") => ({
  session: {
    id: "session_e2e",
    userId: me.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: ago(60),
    updatedAt: ago(60),
  },
  user: {
    id: me.id,
    name: me.name,
    email: "sam@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: ago(60),
    updatedAt: ago(60),
  },
});

const overview = {
  users: 12,
  admins: 2,
  newUsers30d: 3,
  organisations: 4,
  activeSubscriptions: 2,
  pastDueSubscriptions: 0,
  affiliates: 1,
  pendingApplications: 0,
  pages: 1,
  publishedPages: 0,
};

async function stub(page: Page, role: "admin" | "viewer" = "admin") {
  const records = new Map<string, SupportConversation>(
    [
      item("c_open"),
      item("c_done", { status: "resolved", subject: "Refunds" }),
    ].map((each) => [
      each.id,
      {
        conversation: each,
        messages: [asked(`m_${each.id}`)],
        customerReadAt: null,
        panel: { customer: each.customer, account: null, others: [] },
        rating: null,
      },
    ]),
  );
  const state = {
    draft: {
      id: "draft_1",
      conversationId: "c_open",
      body: "Yes: open Billing and pick Yearly.",
      resolve: false,
      createdAt: ago(1),
    } as SupportDraftState["draft"],
    sent: [] as unknown[],
    answers: [] as string[],
    agent: { mode: "approval", name: "Ada" } as SupportAgentSettings,
    saved: [] as SupportAgentSettings[],
  };
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not stubbed" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: { ...overview, supportOpen: 1 } }),
  );
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route) =>
      route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: `retry: 60000\n\nevent: ready\ndata: ${JSON.stringify({ topic: `user:${me.id}`, data: { topics: ["staff:support"] } })}\n\n`,
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/support/conversations",
    (route) => {
      const all = [...records.values()].map((each) => each.conversation);
      const json: SupportInbox = {
        conversations: all,
        counts: { open: 1, waiting: 0, snoozed: 0, mine: 0, unassigned: 1 },
        team: [me],
        hasMore: false,
      };
      return route.fulfill({ json });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/support/conversations/"),
    (route) => {
      const [id, action] = new URL(route.request().url()).pathname
        .slice("/api/admin/support/conversations/".length)
        .split("/");
      const record = records.get(id ?? "");
      if (!record)
        return route.fulfill({
          status: 404,
          json: { error: { message: "No" } },
        });
      if (action === "read") return route.fulfill({ status: 204 });
      if (action === "draft") {
        const json: SupportDraftState = {
          draft: state.draft?.conversationId === id ? state.draft : null,
          agentName: state.agent.name,
          handedOver: false,
        };
        return route.fulfill({ json });
      }
      if (action === "answer") {
        state.answers.push(id as string);
        return route.fulfill({
          json: {
            id: "answer_1",
            slug: "refunds",
            question: "How do refunds work?",
            editor: "/admin/answers/answer_1/edit",
          },
        });
      }
      return route.fulfill({ json: record });
    },
  );
  await page.route("**/api/admin/support/drafts/*/send", (route) => {
    const input = route.request().postDataJSON() as { body?: string };
    state.sent.push(input);
    const record = records.get("c_open") as SupportConversation;
    record.messages.push({
      id: "m_agent",
      kind: "team",
      body: input.body ?? state.draft?.body ?? "",
      event: null,
      author: { id: "agent", name: state.agent.name, image: null },
      attachments: [],
      createdAt: new Date().toISOString(),
      byAgent: true,
    });
    record.conversation.status = "waiting";
    state.draft = null;
    return route.fulfill({ json: record });
  });
  await page.route("**/api/admin/support/agent", (route) => {
    if (route.request().method() === "PUT") {
      state.agent = route.request().postDataJSON() as SupportAgentSettings;
      state.saved.push(state.agent);
    }
    return route.fulfill({ json: state.agent });
  });
  await page.route("**/api/admin/support/settings", (route) =>
    route.fulfill({ json: { siteChat: true, appChat: true } }),
  );
  return state;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!error.message.endsWith("due to access control checks."))
      errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

test("an agent's draft waits above the composer until an admin sends it", async ({
  page,
}) => {
  const state = await stub(page);
  await page.goto("/admin/support/c_open");
  const draft = page.getByRole("region", { name: "Ada drafted a reply" });
  await expect(draft).toContainText("Yes: open Billing and pick Yearly.");
  await expect(draft).toContainText(
    "Nia Okafor sees nothing until you send it.",
  );
  await draft.getByRole("button", { name: "Edit" }).click();
  const box = draft.getByRole("textbox", {
    name: "Edit the reply to Nia Okafor",
  });
  await box.fill("Yes: open Billing and pick Yearly. It starts at renewal.");
  await draft.getByRole("button", { name: "Send" }).click();
  await expect(draft).toBeHidden();
  expect(state.sent).toEqual([
    { body: "Yes: open Billing and pick Yearly. It starts at renewal." },
  ]);
  const messages = page.getByRole("list", { name: "Messages, oldest first" });
  await expect(messages).toContainText("It starts at renewal.");
  await expect(messages).toContainText("Ada (agent)");
  // The composer is still there for a reply of the admin's own.
  await expect(
    page.getByRole("textbox", { name: "Reply to Nia Okafor" }),
  ).toBeVisible();
});

test("the read-only demo sees the draft and can't send it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await stub(page, "viewer");
  await page.goto("/admin/support/c_open");
  const draft = page.getByRole("region", { name: "Ada drafted a reply" });
  await expect(draft.getByRole("button", { name: "Send" })).toBeDisabled();
  await expect(draft.getByRole("button", { name: "Discard" })).toBeDisabled();
  expect(state.sent).toEqual([]);
});

test("a resolved conversation becomes a draft answer", async ({ page }) => {
  const state = await stub(page);
  await page.goto("/admin/support/c_done");
  await expect(
    page.getByRole("heading", { name: "Refunds", level: 2 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Make it an answer" }).click();
  const toast = page.locator("[data-sonner-toast]", {
    hasText: "Draft answer made, names taken out",
  });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("How do refunds work?");
  await expect(toast.getByRole("button", { name: "Open" })).toBeVisible();
  expect(state.answers).toEqual(["c_done"]);
});

test("Support's settings: the agent's mode, its name and the prompt", async ({
  page,
}) => {
  const state = await stub(page);
  await page.goto("/admin/support/settings");
  await expect(
    page.getByRole("heading", { name: "Agent", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Approval", exact: true }),
  ).toHaveAttribute("data-state", "on");
  await page.getByRole("radio", { name: "On", exact: true }).click();
  await expect(
    page.getByText("The agent's replies go straight to the customer."),
  ).toBeVisible();
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("Ada, the assistant");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(
    page.locator("[data-sonner-toast]", {
      hasText: "Customers now see replies from Ada, the assistant",
    }),
  ).toBeVisible();
  expect(state.saved).toEqual([
    { mode: "on", name: "Ada" },
    { mode: "on", name: "Ada, the assistant" },
  ]);
  await expect(page.getByText("Ask your agent")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    ),
  ).toBe(false);
});
