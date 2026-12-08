import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type SupportConversation,
  type SupportCustomerPanel,
  type SupportInbox,
  type SupportListItem,
  type SupportMessage,
  type SupportReply,
  type SupportSavedReply,
  type SupportSavedReplyInput,
  type SupportSettings,
  type SupportSettingsInput,
  type SupportTeam,
  type SupportTeamInput,
  type SupportTeammate,
  type SupportUpdate,
  templateSupport,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Support (PRD 140), against a stubbed API and a stubbed real-time
// stream. An admin opens the inbox, opens a conversation (marking it read),
// sees the customer beside it, replies (a failed send keeps the words),
// adds a note, resolves it and watches it leave Open; the filters ride the
// address, Back and Forward included; a new conversation arrives live; on
// a phone the list, the conversation and the customer are views one after
// another; and the read-only demo can't write. Part B1: the customer's
// "is typing…" in the row and the thread, the team's own typing signal
// (never for a note), and Settings' form. Part B2: the sample conversation's
// label, and a reply that sends a file. Who may read and write,
// masks, notes never reaching a customer and the emails are tested against
// a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const me: SupportTeammate = { id: "user_e2e", name: "Ada Admin", image: null };
const ben: SupportTeammate = { id: "user_ben", name: "Ben Ito", image: null };

const customer = (
  contactId: string,
  name: string | null,
  email: string | null,
  userId: string | null = null,
) => ({ contactId, name, email, userId, blocked: false });

function row(
  id: string,
  overrides: Partial<SupportListItem> & Pick<SupportListItem, "customer">,
): SupportListItem {
  return {
    id,
    status: "open",
    subject: "A question",
    assignee: null,
    surface: "site",
    startedPath: "/",
    preview: "",
    previewKind: "customer",
    unread: false,
    snoozedUntil: null,
    lastMessageAt: ago(30),
    createdAt: ago(40),
    ...overrides,
  };
}

const message = (
  id: string,
  kind: SupportMessage["kind"],
  body: string,
  minutes: number,
  author: SupportTeammate | null = null,
): SupportMessage => ({
  id,
  kind,
  body,
  event: null,
  author,
  attachments: [],
  createdAt: ago(minutes),
});

type Fixture = {
  item: SupportListItem;
  messages: SupportMessage[];
  panel: Omit<SupportCustomerPanel, "customer">;
  customerReadAt: string | null;
};

function fixtures(): Map<string, Fixture> {
  const nia = row("c_nia", {
    customer: customer("ct_nia", "Nia Okafor", "nia@example.com", "user_nia"),
    subject: "Can I move my plan to annual?",
    preview: "Also, is there a discount?",
    unread: true,
    surface: "app",
    startedPath: "/account/billing",
    lastMessageAt: ago(2),
    createdAt: ago(20),
  });
  const visitor = row("c_visitor", {
    customer: customer("ct_visitor", null, null),
    subject: "Do you ship to Canada?",
    preview: "Yes, we do: 5 to 7 working days.",
    previewKind: "team",
    assignee: ben,
    startedPath: "/store",
    lastMessageAt: ago(9),
  });
  const waiting = row("c_lee", {
    customer: customer("ct_lee", null, "lee@example.com"),
    status: "waiting",
    subject: "Invoice address",
    preview: "Asked for their VAT number",
    previewKind: "note",
    assignee: me,
    lastMessageAt: ago(60 * 26),
  });
  const done = row("c_done", {
    customer: customer("ct_nia", "Nia Okafor", "nia@example.com", "user_nia"),
    status: "resolved",
    subject: "Password reset email",
    preview: "Sorted, thanks!",
    lastMessageAt: ago(60 * 24 * 9),
  });
  const empty = { account: null, others: [] };
  return new Map<string, Fixture>([
    [
      "c_nia",
      {
        item: nia,
        messages: [
          message(
            "m1",
            "customer",
            "Hi! Can I move my plan to annual? https://example.com/pricing",
            20,
          ),
          message("m2", "team", "Hi Nia, yes you can.", 15, ben),
          message("m3", "note", "She asked last month too.", 14, ben),
          message("m4", "customer", "Also, is there a discount?", 2),
        ],
        customerReadAt: ago(14),
        panel: {
          account: {
            userId: "user_nia",
            createdAt: "2026-03-02T10:00:00.000Z",
            workspaces: [{ id: "org_1", name: "Okafor Studio", plan: "Pro" }],
            orders: {
              count: 2,
              totals: [{ currency: "GBP", amount: 12900 }],
            },
            courses: [{ title: "Launch in a weekend", progress: 0.4 }],
            profilePath: "/community/members/nia",
          },
          others: [
            {
              id: "c_done",
              subject: "Password reset email",
              status: "resolved",
              lastMessageAt: done.lastMessageAt,
            },
          ],
        },
      },
    ],
    [
      "c_visitor",
      {
        item: visitor,
        messages: [
          message("v1", "customer", "Do you ship to Canada?", 12),
          message("v2", "team", "Yes, we do: 5 to 7 working days.", 9, ben),
        ],
        customerReadAt: null,
        panel: empty,
      },
    ],
    [
      "c_lee",
      {
        item: waiting,
        messages: [message("l1", "customer", "Invoice address?", 60 * 27)],
        customerReadAt: null,
        panel: empty,
      },
    ],
    [
      "c_done",
      {
        item: done,
        messages: [message("d1", "customer", "Sorted, thanks!", 60 * 24 * 9)],
        customerReadAt: null,
        panel: empty,
      },
    ],
  ]);
}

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
    email: "ada@example.com",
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

async function inbox(page: Page, role: "admin" | "viewer" = "admin") {
  const records = fixtures();
  const state = {
    records,
    lists: [] as URLSearchParams[],
    replies: [] as SupportReply[],
    updates: [] as SupportUpdate[],
    reads: [] as string[],
    blocks: [] as string[],
    failNextReply: false,
    events: [] as {
      id: number;
      conversationId: string;
      /** A customer typing, rather than a change: said once. */
      typing?: boolean;
      said?: boolean;
    }[],
    typed: [] as string[],
    settings: {
      siteChat: true,
      appChat: true,
      greeting: "",
      replyTime: "hours",
      hours: null,
      pages: { mode: "all", paths: [] },
      teamFaces: false,
      suggestions: false,
    } as SupportSettings,
    savedSettings: [] as SupportSettingsInput[],
    // PRD 143: saved replies, who gets new conversations, ratings.
    savedReplies: [] as SupportSavedReply[],
    replyWrites: [] as SupportSavedReplyInput[],
    team: {
      assignment: "none",
      members: [
        { ...me, available: true, lastAssignedAt: null },
        { ...ben, available: false, lastAssignedAt: null },
      ],
    } as SupportTeam,
    teamWrites: [] as SupportTeamInput[],
    ratings: new Map<string, SupportConversation["rating"]>(),
  };
  const detail = (record: Fixture): SupportConversation => ({
    conversation: record.item,
    messages: record.messages,
    customerReadAt: record.customerReadAt,
    rating: state.ratings.get(record.item.id) ?? null,
    panel: { customer: record.item.customer, ...record.panel },
  });
  const open = () =>
    [...records.values()].filter((each) => each.item.status === "open");
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not stubbed" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: { ...overview, supportOpen: open().length },
    }),
  );
  // The stream: ready, then whatever changed since the last event heard.
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      const last = Number(
        request.headers()["last-event-id"] ??
          url.searchParams.get("lastEventId") ??
          0,
      );
      const topics = (url.searchParams.get("topics") ?? "").split(",");
      const lines = [
        "retry: 400",
        "",
        "event: ready",
        `data: ${JSON.stringify({ topic: `user:${me.id}`, data: { topics } })}`,
        "",
      ];
      for (const event of state.events) {
        if (event.id <= last || !topics.includes("staff:support")) continue;
        if (event.typing) {
          if (event.said) continue;
          event.said = true;
        }
        lines.push(
          // Typing is a signal, never stored: it comes without an id.
          ...(event.typing ? [] : [`id: ${event.id}`]),
          `event: ${event.typing ? "support.typing" : "support.changed"}`,
          `data: ${JSON.stringify({
            topic: "staff:support",
            data: event.typing
              ? {
                  conversationId: event.conversationId,
                  who: "customer",
                  name: records.get(event.conversationId)?.item.customer.name,
                }
              : { conversationId: event.conversationId },
          })}`,
          "",
        );
      }
      return route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
        body: `${lines.join("\n")}\n`,
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/admin/support/conversations",
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      state.lists.push(params);
      const status = params.get("status") ?? "open";
      const assignee = params.get("assignee");
      const q = params.get("q")?.toLowerCase();
      const all = [...records.values()].map((each) => each.item);
      const conversations = all
        .filter((item) => status === "all" || item.status === status)
        .filter((item) =>
          assignee === "me"
            ? item.assignee?.id === me.id
            : assignee === "none"
              ? !item.assignee
              : assignee
                ? item.assignee?.id === assignee
                : true,
        )
        .filter(
          (item) =>
            !q ||
            `${item.subject} ${item.customer.name ?? ""} ${item.customer.email ?? ""}`
              .toLowerCase()
              .includes(q),
        )
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      const openItems = open().map((each) => each.item);
      const json: SupportInbox = {
        conversations,
        counts: {
          open: openItems.length,
          waiting: all.filter((item) => item.status === "waiting").length,
          snoozed: all.filter((item) => item.status === "snoozed").length,
          mine: openItems.filter((item) => item.assignee?.id === me.id).length,
          unassigned: openItems.filter((item) => !item.assignee).length,
        },
        team: [me, ben],
        hasMore: false,
      };
      return route.fulfill({ json });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/support/conversations/"),
    async (route) => {
      const request = route.request();
      const [id, action] = new URL(request.url()).pathname
        .slice("/api/admin/support/conversations/".length)
        .split("/");
      const record = records.get(id ?? "");
      if (!record)
        return route.fulfill({
          status: 404,
          json: { error: { message: "No such conversation" } },
        });
      if (action === "typing") {
        state.typed.push(record.item.id);
        return route.fulfill({ status: 204 });
      }
      if (action === "read") {
        state.reads.push(record.item.id);
        record.item.unread = false;
        return route.fulfill({ status: 204 });
      }
      if (action === "messages") {
        const input = request.postDataJSON() as SupportReply;
        if (state.failNextReply) {
          state.failNextReply = false;
          return route.fulfill({
            status: 503,
            json: { error: { message: "The server is busy." } },
          });
        }
        state.replies.push(input);
        record.messages.push({
          ...message(
            `m${record.messages.length + 10}`,
            input.kind,
            input.body,
            0,
            me,
          ),
          attachments: (input.attachments ?? []).map((id) => ({
            id,
            kind: "pdf" as const,
            name: "invoice.pdf",
            size: 2048,
            width: null,
            height: null,
            url: `/api/admin/support/attachments/${id}`,
            thumb: null,
          })),
        });
        if (input.kind === "team") {
          record.item.preview = input.body;
          record.item.previewKind = "team";
        }
        record.item.lastMessageAt = new Date().toISOString();
        if (input.resolve) record.item.status = "resolved";
        return route.fulfill({ json: detail(record) });
      }
      if (request.method() === "PATCH") {
        const input = request.postDataJSON() as SupportUpdate;
        state.updates.push(input);
        if (input.status) {
          record.item.status = input.status;
          record.item.snoozedUntil = input.snoozeUntil ?? null;
          const event =
            input.status === "resolved"
              ? "resolved"
              : input.status === "snoozed"
                ? "snoozed"
                : "reopened";
          record.messages.push({
            ...message(`e${record.messages.length}`, "event", "", 0),
            event,
            body: `Ada ${event} this`,
          });
        }
        if (input.assigneeId !== undefined)
          record.item.assignee =
            [me, ben].find((each) => each.id === input.assigneeId) ?? null;
        return route.fulfill({ json: detail(record) });
      }
      return route.fulfill({ json: detail(record) });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/support/contacts/"),
    (route) => {
      state.blocks.push(
        `${route.request().method()} ${new URL(route.request().url()).pathname}`,
      );
      for (const record of records.values())
        if (route.request().url().includes(record.item.customer.contactId))
          record.item.customer = {
            ...record.item.customer,
            blocked: route.request().method() === "PUT",
          };
      return route.fulfill({ status: 204 });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/support/replies"),
    (route) => {
      const request = route.request();
      if (request.method() === "GET")
        return route.fulfill({ json: { replies: state.savedReplies } });
      const input = request.postDataJSON() as SupportSavedReplyInput;
      state.replyWrites.push(input);
      const reply: SupportSavedReply = {
        id: `r_${state.savedReplies.length + 1}`,
        ...input,
        updatedBy: me,
        updatedAt: new Date().toISOString(),
      };
      state.savedReplies.push(reply);
      return route.fulfill({ status: 201, json: reply });
    },
  );
  await page.route("**/api/admin/support/team", (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON() as SupportTeamInput;
      state.teamWrites.push(input);
      state.team = {
        assignment: input.assignment ?? state.team.assignment,
        members: state.team.members.map((member) => ({
          ...member,
          available:
            input.members?.find((each) => each.id === member.id)?.available ??
            member.available,
        })),
      };
    }
    return route.fulfill({ json: state.team });
  });
  await page.route("**/api/admin/support/settings", (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON() as SupportSettingsInput;
      state.savedSettings.push(input);
      state.settings = { ...state.settings, ...input };
    }
    return route.fulfill({ json: state.settings });
  });
  return state;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    // WebKit reports a stream reconnect cut short by a navigation as an
    // access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
const list = (page: Page) =>
  page.getByRole("list", { name: "Conversations", exact: true });
const rowOf = (page: Page, text: string | RegExp) =>
  list(page).getByRole("link").filter({ hasText: text });
const messages = (page: Page) =>
  page.getByRole("list", { name: "Messages, oldest first" });

test("an admin opens a conversation, replies, adds a note and resolves it", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The wide, three-column inbox",
  );
  const state = await inbox(page);
  await page.goto("/admin/support");

  // The open list, newest first: who, subject, preview, surface, unread.
  await expect(rowOf(page, "Nia Okafor")).toContainText(
    "Can I move my plan to annual?",
  );
  await expect(rowOf(page, "Nia Okafor")).toContainText("Unread");
  await expect(rowOf(page, "Nia Okafor")).toContainText("App");
  const visitor = rowOf(page, "Visitor");
  await expect(visitor).toContainText("Team: Yes, we do");
  await expect(visitor).toContainText("Site");
  await expect(list(page).getByRole("link")).toHaveCount(2);
  await expect(page.getByText("Pick a conversation")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Open/ })).toHaveAttribute(
    "data-state",
    "on",
  );

  // Opening it marks it read and shows the customer beside it.
  await rowOf(page, "Nia Okafor").click();
  await expect(page).toHaveURL(/\/admin\/support\/c_nia$/);
  await expect(
    page.getByRole("heading", { name: "Can I move my plan to annual?" }),
  ).toBeVisible();
  await expect.poll(() => state.reads).toEqual(["c_nia"]);
  await expect(rowOf(page, "Nia Okafor")).not.toContainText("Unread");
  const thread = messages(page);
  await expect(thread.getByRole("listitem")).toContainText([
    "Hi! Can I move my plan to annual?",
    "Hi Nia, yes you can.",
    "Note — only the team sees this",
    "Also, is there a discount?",
  ]);
  await expect(
    thread.getByRole("link", { name: "https://example.com/pricing" }),
  ).toHaveAttribute("target", "_blank");
  await expect(thread.locator('[data-kind="team"]')).toContainText("Seen");
  const customerPanel = page.getByRole("complementary", { name: "Customer" });
  await expect(customerPanel).toContainText("Signed in");
  await expect(customerPanel).toContainText("Okafor Studio");
  await expect(customerPanel).toContainText("Pro");
  await expect(customerPanel).toContainText("2 orders · £129.00");
  await expect(customerPanel).toContainText("Launch in a weekend");
  await expect(customerPanel).toContainText("40%");
  await expect(customerPanel).toContainText("/account/billing");
  await expect(
    customerPanel.getByRole("link", { name: "Open in Users" }),
  ).toHaveAttribute("href", "/admin/users?selected=user_nia");
  await expect(
    customerPanel.getByRole("link", { name: /Password reset email/ }),
  ).toBeVisible();

  // A reply that fails keeps the words; the next one goes with ⌘/Ctrl+Enter.
  const reply = page.getByRole("textbox", { name: "Reply to Nia Okafor" });
  state.failNextReply = true;
  await reply.fill("Yes: 2 months free on annual.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Not sent" }),
  ).toHaveText("Not sent: The server is busy.");
  await expect(reply).toHaveValue("Yes: 2 months free on annual.");
  await reply.press("ControlOrMeta+Enter");
  await expect(thread).toContainText("Yes: 2 months free on annual.");
  await expect(reply).toHaveValue("");
  expect(state.replies).toEqual([
    { body: "Yes: 2 months free on annual.", kind: "team" },
  ]);

  // A note, in the team's yellow.
  await page.getByRole("radio", { name: "Note" }).click();
  const note = page.getByRole("textbox", { name: "Note for the team" });
  await note.fill("Offered the annual discount.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(thread.locator('[data-kind="note"]').last()).toContainText(
    "Offered the annual discount.",
  );
  await expect(note).toHaveValue("");
  expect(state.replies.at(-1)).toEqual({
    body: "Offered the annual discount.",
    kind: "note",
  });

  // Assign, then resolve: it leaves Open.
  await page.getByRole("button", { name: "Assign someone" }).click();
  await page.getByRole("menuitem", { name: "Assign to me" }).click();
  await expect(
    page.getByRole("button", { name: "Assigned to Ada Admin" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Resolved" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Status: Resolved" }),
  ).toBeVisible();
  await expect(thread).toContainText("Ada resolved this");
  await expect(rowOf(page, "Nia Okafor")).toHaveCount(0);
  // A resolved conversation can be reopened, never snoozed.
  await page.getByRole("button", { name: "Status: Resolved" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Open" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Snooze" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(state.updates).toEqual([
    { assigneeId: me.id },
    { status: "resolved" },
  ]);

  // A new conversation lands at the top of Open, live.
  state.records.set("c_new", {
    item: row("c_new", {
      customer: customer("ct_new", "Sam Reed", "sam@example.com"),
      subject: "Is there a student discount?",
      preview: "Is there a student discount?",
      unread: true,
      lastMessageAt: new Date().toISOString(),
    }),
    messages: [message("n1", "customer", "Is there a student discount?", 0)],
    customerReadAt: null,
    panel: { account: null, others: [] },
  });
  state.events.push({ id: 1, conversationId: "c_new" });
  await expect(list(page).getByRole("link").first()).toContainText("Sam Reed");
  expect(await overflowsSideways(page)).toBe(false);
});

test("the sample conversation is labelled, and a reply sends a file", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The wide, three-column inbox",
  );
  const state = await inbox(page);
  const sampleId = templateSupport.conversation.id;
  state.records.set(sampleId, {
    item: row(sampleId, {
      customer: customer("ct_sample", "Sam Rivera", "sam@example.com"),
      subject: "Hi! Do you answer here, or should I email you?",
      preview: "Great. Can I send you a screenshot here too?",
      lastMessageAt: ago(4),
    }),
    messages: [message("s1", "customer", "Can I send you a screenshot?", 4)],
    customerReadAt: null,
    panel: { account: null, others: [] },
  });
  const uploads: string[] = [];
  const fileId = "b".repeat(32);
  await page.route(
    (url) => url.pathname === "/api/admin/support/attachments",
    (route) => {
      uploads.push(
        new URL(route.request().url()).searchParams.get("name") ?? "",
      );
      return route.fulfill({
        json: {
          id: fileId,
          kind: "pdf",
          name: "invoice.pdf",
          size: 2048,
          width: null,
          height: null,
        },
      });
    },
  );
  await page.goto("/admin/support");

  // Only the sample says it's sample data, in the list and in its header.
  await expect(rowOf(page, "Sam Rivera")).toContainText("Sample data");
  await expect(rowOf(page, "Nia Okafor")).not.toContainText("Sample data");
  await rowOf(page, "Sam Rivera").click();
  await expect(page.getByRole("main")).toContainText("Sample data");

  // A PDF goes with the reply, and shows as a card under it.
  const form = page.getByRole("form", { name: "Reply" });
  await form
    .getByRole("textbox", { name: "Reply to Sam Rivera" })
    .fill("Here's the invoice.");
  await form.locator('input[type="file"]').setInputFiles({
    name: "invoice.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await expect(form.getByRole("list", { name: "Files to send" })).toContainText(
    "invoice.pdf",
  );
  expect(uploads).toEqual(["invoice.pdf"]);
  await form.getByRole("button", { name: "Send", exact: true }).click();
  await expect
    .poll(() => state.replies.at(-1))
    .toMatchObject({
      body: "Here's the invoice.",
      kind: "team",
      attachments: [fileId],
    });
  const sent = messages(page).getByRole("list", { name: "Files" }).last();
  await expect(sent.getByRole("link")).toContainText("invoice.pdf");
  await expect(sent.getByRole("link")).toContainText("PDF, 2 KB");
  await expect(sent.getByRole("link")).toHaveAttribute(
    "href",
    `/api/admin/support/attachments/${fileId}`,
  );
  await expect(form.getByRole("list", { name: "Files to send" })).toBeHidden();
});

test("the filters ride the address, Back and Forward included", async ({
  page,
}) => {
  const state = await inbox(page);
  await page.goto("/admin/support");
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();

  await page.getByRole("radio", { name: /Waiting/ }).click();
  await expect(page).toHaveURL(/status=waiting/);
  await expect(rowOf(page, "lee@example.com")).toContainText(
    "Note: Asked for their VAT number",
  );
  await page.getByRole("radio", { name: /Unassigned/ }).click();
  await expect(page).toHaveURL(
    /status=waiting.*assignee=none|assignee=none.*status=waiting/,
  );
  await expect(
    page.getByText("Everything here has someone on it."),
  ).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/assignee=/);
  await expect(rowOf(page, "lee@example.com")).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/status=/);
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/status=waiting/);
  await expect(page.getByRole("radio", { name: /Waiting/ })).toHaveAttribute(
    "data-state",
    "on",
  );

  // Straight from an address: Resolved, searched.
  await page.goto("/admin/support?status=resolved&q=password");
  await expect(page.getByRole("radio", { name: "Resolved" })).toHaveAttribute(
    "data-state",
    "on",
  );
  await expect(
    page.getByRole("searchbox", { name: "Search conversations" }),
  ).toHaveValue("password");
  await expect(rowOf(page, "Password reset email")).toBeVisible();
  const last = state.lists.at(-1);
  expect(last?.get("status")).toBe("resolved");
  expect(last?.get("q")).toBe("password");

  // A search with nothing found says what to do.
  await page.goto("/admin/support?q=nothing-like-this");
  await expect(
    page.getByText(/No conversations match “nothing-like-this”/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show everyone's" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();
});

test("on a phone, the list, the conversation and the customer are views one after another", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "A phone's layout");
  const state = await inbox(page);
  await page.goto("/admin/support?status=open");
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();
  await expect(page.getByText("Pick a conversation")).toBeHidden();
  expect(await overflowsSideways(page)).toBe(false);

  await rowOf(page, "Nia Okafor").click();
  await expect(page).toHaveURL(/\/admin\/support\/c_nia\?status=open$/);
  await expect(list(page)).toBeHidden();
  await expect(messages(page)).toContainText("Also, is there a discount?");
  expect(await overflowsSideways(page)).toBe(false);

  const reply = page.getByRole("textbox", { name: "Reply to Nia Okafor" });
  await reply.fill("Yes, 2 months free.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(messages(page)).toContainText("Yes, 2 months free.");
  await expect(reply).toHaveValue("");
  expect(state.replies).toEqual([
    { body: "Yes, 2 months free.", kind: "team" },
  ]);

  // The customer, as a view of its own, and back.
  await page.getByRole("button", { name: "Customer details" }).click();
  await expect(page).toHaveURL(/panel=customer/);
  const customerPanel = page.getByRole("complementary", { name: "Customer" });
  await expect(customerPanel).toContainText("Okafor Studio");
  expect(await overflowsSideways(page)).toBe(false);
  await customerPanel
    .getByRole("button", { name: "Back to the conversation" })
    .click();
  await expect(customerPanel).toBeHidden();
  await expect(page).not.toHaveURL(/panel=/);

  await page.getByRole("link", { name: "Back to conversations" }).click();
  await expect(page).toHaveURL(/\/admin\/support\?status=open$/);
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();
});

test("the read-only demo reads but can't write", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await inbox(page, "viewer");
  await page.goto("/admin/support/c_nia");
  await expect(messages(page)).toContainText("Also, is there a discount?");
  await expect(
    page.getByText(
      "The read-only demo can't reply, add notes, assign, resolve or block.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Reply to Nia Okafor" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Resolve", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Status: Open" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "More" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Block Nia Okafor…" }),
  ).toHaveAttribute("data-disabled", "");
  await page.keyboard.press("Escape");
  expect(state.reads).toEqual([]);
  expect(state.replies).toEqual([]);
});

test("Support's settings say where the chat bubble shows", async ({ page }) => {
  const state = await inbox(page);
  await page.goto("/admin/support");
  await page
    .getByRole("region", { name: "Conversations" })
    .getByRole("link", { name: "Settings", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/support\/settings$/);
  await expect(
    page.getByRole("heading", { name: "Support settings" }),
  ).toBeVisible();
  const site = page.getByRole("switch", { name: "Chat on the site" });
  const app = page.getByRole("switch", { name: "Chat in the app" });
  await expect(site).toBeChecked();
  await expect(site).toHaveAccessibleDescription(
    "The bubble on your public pages",
  );
  await expect(app).toHaveAccessibleDescription(
    "The bubble in the signed-in app, and its Support page",
  );
  await site.click();
  await expect(site).not.toBeChecked();
  await expect(
    page.locator("[data-sonner-toast]", {
      hasText: "Your public pages no longer show the chat bubble",
    }),
  ).toBeVisible();
  await expect(app).toBeEnabled();
  await app.click();
  await expect(app).not.toBeChecked();
  expect(state.savedSettings).toEqual([
    { siteChat: false },
    { appChat: false },
  ]);
  expect(await overflowsSideways(page)).toBe(false);
  await page.getByRole("link", { name: "Back to Support" }).click();
  await expect(page).toHaveURL(/\/admin\/support$/);
  await expect(rowOf(page, "Nia Okafor")).toBeVisible();
});

test("Support's settings save the greeting, office hours and which pages", async ({
  page,
}) => {
  const state = await inbox(page);
  await page.goto("/admin/support/settings");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(page.getByText("All saved.")).toBeVisible();
  await expect(save).toBeDisabled();

  await page
    .getByRole("textbox", { name: /Greeting/ })
    .fill("Hello! Ask away.");
  await page.getByRole("switch", { name: "Set office hours" }).click();
  await expect(page.getByLabel("Monday opens")).toHaveValue("09:00");
  await expect(page.getByLabel("Friday closes")).toHaveValue("17:00");
  await expect(
    page.getByRole("checkbox", { name: "Saturday" }),
  ).not.toBeChecked();
  await page.getByLabel("Friday closes").fill("16:00");

  // A path that doesn't start with / stops the save and says which line.
  await page.getByRole("radio", { name: /All but these/ }).click();
  const paths = page.getByRole("textbox", { name: "Pages without it" });
  await paths.fill("/checkout\nblog/*");
  await expect(page.getByText("Line 2: Start a path with /")).toBeVisible();
  await expect(save).toBeDisabled();
  await paths.fill("/checkout\n/blog/*");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  await save.click();
  await expect(
    page.locator("[data-sonner-toast]", {
      hasText: "Support settings saved",
    }),
  ).toBeVisible();
  await expect(page.getByText("All saved.")).toBeVisible();
  const timezone = await page.evaluate(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  expect(state.savedSettings).toEqual([
    {
      greeting: "Hello! Ask away.",
      hours: {
        timezone,
        days: ["mon", "tue", "wed", "thu", "fri"].map((day) => ({
          day,
          open: "09:00",
          close: day === "fri" ? "16:00" : "17:00",
        })),
      },
      pages: { mode: "except", paths: ["/checkout", "/blog/*"] },
    },
  ]);
});

test("the team sees a customer typing, and its replies say it's typing", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The wide inbox, with the list beside the conversation",
  );
  const state = await inbox(page);
  await page.goto("/admin/support/c_nia");
  const thread = messages(page);
  await expect(thread).toContainText("Also, is there a discount?");

  // The customer types: the thread and the row say so, until 6s pass.
  state.events.push({ id: 1, conversationId: "c_nia", typing: true });
  const typing = thread.locator('[data-kind="typing"]');
  await expect(typing).toContainText("Nia Okafor is typing…");
  await expect(rowOf(page, "Nia Okafor")).toContainText("Typing…");
  await expect(typing).toHaveCount(0, { timeout: 10_000 });
  await expect(rowOf(page, "Nia Okafor")).not.toContainText("Typing…");

  // A note never tells the customer the team is typing; a reply does,
  // once for a burst of keys.
  await page.getByRole("radio", { name: "Note" }).click();
  await page
    .getByRole("textbox", { name: "Note for the team" })
    .pressSequentially("Checking their plan.");
  await page.getByRole("radio", { name: "Reply", exact: true }).click();
  expect(state.typed).toEqual([]);
  await page
    .getByRole("textbox", { name: "Reply to Nia Okafor" })
    .pressSequentially("One moment");
  await expect.poll(() => state.typed).toEqual(["c_nia"]);
});

test("the read-only demo sees Support's settings, disabled", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await inbox(page, "viewer");
  await page.goto("/admin/support/settings");
  await expect(
    page.getByText("The read-only demo can't change these."),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Chat on the site" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("switch", { name: "Chat in the app" }),
  ).toBeDisabled();
  await expect(page.getByRole("textbox", { name: /Greeting/ })).toBeDisabled();
  await expect(
    page.getByRole("switch", { name: "Set office hours" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(state.savedSettings).toEqual([]);
});

test("an admin snoozes a conversation and finds it under Snoozed", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await inbox(page);
  await page.goto("/admin/support/c_nia");
  await page.getByRole("button", { name: "Status: Open" }).click();
  // Snoozed isn't a status to pick: it takes a time.
  await expect(
    page.getByRole("menuitemradio", { name: "Snoozed" }),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Snooze" }).click();
  await page.getByRole("menuitem", { name: /For an hour/ }).click();
  await expect(
    page.getByRole("button", { name: /^Status: Snoozed until / }),
  ).toBeVisible();
  const [update] = state.updates;
  expect(update?.status).toBe("snoozed");
  const until = Date.parse(update?.snoozeUntil ?? "");
  expect(until - Date.now()).toBeGreaterThan(55 * 60_000);
  expect(until - Date.now()).toBeLessThan(61 * 60_000);
  await expect(rowOf(page, "Nia Okafor")).toHaveCount(0);
  await page.getByRole("radio", { name: /Snoozed/ }).click();
  await expect(rowOf(page, "Nia Okafor")).toContainText("Until");

  // Resolved, then undone: it's snoozed again until the same time.
  await page.getByRole("button", { name: /^Status: Snoozed until / }).click();
  await page.getByRole("menuitemradio", { name: "Resolved" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: /^Status: Snoozed until / }),
  ).toBeVisible();
  expect(state.updates.slice(1)).toEqual([
    { status: "resolved" },
    { status: "snoozed", snoozeUntil: update?.snoozeUntil },
  ]);

  // Pick a time: one in the past can't be chosen.
  await page.goto("/admin/support/c_visitor");
  await page.getByRole("button", { name: "Status: Open" }).click();
  await page.getByRole("menuitem", { name: "Snooze" }).click();
  await page.getByRole("menuitem", { name: "Pick a time…" }).click();
  const dialog = page.getByRole("dialog", { name: "Snooze until" });
  await dialog.getByLabel("Date and time").fill("2020-01-01T09:00");
  await expect(
    dialog.getByText("Pick a time that's still to come"),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Snooze" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(state.updates).toHaveLength(3);
});

test("an admin shares conversations round the team and saves replies for the composer", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await inbox(page);
  await page.goto("/admin/support/settings");

  // Who gets new conversations, and who's available.
  await page.getByRole("radio", { name: /Round robin/ }).click();
  await expect(
    page.locator("[data-sonner-toast]", {
      hasText: "New conversations go round the available admins",
    }),
  ).toBeVisible();
  await page.getByRole("switch", { name: "Ben Ito is available" }).click();
  await expect(
    page.getByRole("switch", { name: "Ben Ito is available" }),
  ).toBeChecked();
  expect(state.teamWrites).toEqual([
    { assignment: "round_robin" },
    { members: [{ id: ben.id, available: true }] },
  ]);

  // A saved reply, then put in from the composer with `/`.
  await page.getByRole("button", { name: "Save a reply" }).click();
  const dialog = page.getByRole("dialog", { name: "Save a reply" });
  await dialog.getByLabel("Title").fill("Refunds");
  await dialog.getByLabel("Words").fill("{first_name}, refunds take 5 days.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("/Refunds")).toBeVisible();
  expect(state.replyWrites).toEqual([
    { title: "Refunds", body: "{first_name}, refunds take 5 days." },
  ]);
  expect(await overflowsSideways(page)).toBe(false);

  await page.goto("/admin/support/c_nia");
  const reply = page.getByRole("textbox", { name: "Reply to Nia Okafor" });
  await reply.fill("Thanks! ");
  await reply.pressSequentially("/ref");
  await expect(page.getByRole("option", { name: /Refunds/ })).toContainText(
    "Nia, refunds take 5 days.",
  );
  await reply.press("Enter");
  await expect(reply).toHaveValue("Thanks! Nia, refunds take 5 days.");
  expect(state.replies).toEqual([]);
});

test("a rated conversation shows how the customer rated it, and who had it", async ({
  page,
}) => {
  const state = await inbox(page);
  state.ratings.set("c_visitor", {
    score: "good",
    comment: "Quick and kind",
    createdAt: ago(5),
    assignee: ben,
  });
  await page.goto("/admin/support/c_visitor");
  const rating = page.getByRole("region", { name: "The customer's rating" });
  await expect(rating).toContainText("Rated Good");
  await expect(rating).toContainText("Ben Ito had it");
  await expect(rating).toContainText("“Quick and kind”");
  expect(await overflowsSideways(page)).toBe(false);
});
