import { expect, type Page, test } from "@playwright/test";
import type {
  SupportAgentSettings,
  SupportImportInput,
  SupportImportResult,
  SupportSettings,
  SupportTeam,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// Admin → Support → Settings → Import (PRD 143, part B2), against a
// stubbed API. An admin picks a CSV of past conversations: it's checked at
// once (a dry run), the check says what would be added and which rows
// can't be used, Import sends the same file for real and says what was
// added. The sample file is served from the site; the read-only demo sees
// the section, disabled. What a file adds, and the rules it's read by, are
// tested against a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const me = { id: "user_e2e", name: "Ada Admin", image: null };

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
  supportOpen: 0,
};

const settings: SupportSettings = {
  siteChat: true,
  appChat: true,
  greeting: "",
  replyTime: "hours",
  hours: null,
  pages: { mode: "all", paths: [] },
  teamFaces: false,
  suggestions: false,
};
const team: SupportTeam = {
  assignment: "none",
  members: [{ ...me, available: true, lastAssignedAt: null }],
};
const agent: SupportAgentSettings = { mode: "off", name: "Assistant" };

const file = [
  "conversation,time,from,customer_email,customer_name,teammate_email,words,status",
  "1001,2026-03-02T09:14:00Z,customer,nia@example.com,Nia Okafor,,Hi there,",
  "1001,2026-03-02T09:31:00Z,team,nia@example.com,,ada@example.com,Hello!,resolved",
  "1002,yesterday,customer,sam@example.com,Sam Lee,,The export button does nothing,",
].join("\n");

const checked: SupportImportResult = {
  dryRun: true,
  rows: 3,
  conversations: 1,
  messages: 2,
  contacts: { created: 0, matched: 1 },
  alreadyImported: 0,
  resolvedOneOpen: 0,
  leftOut: 1,
  badRows: 1,
  bad: [{ line: 4, reason: "time" }],
};

async function stub(page: Page, role: "admin" | "viewer" = "admin") {
  const state = { sent: [] as SupportImportInput[] };
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not stubbed" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  // The admin's stream: ready, and nothing changes.
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route) => {
      const topics = (
        new URL(route.request().url()).searchParams.get("topics") ?? ""
      ).split(",");
      return route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
        body: [
          "retry: 400",
          "",
          "event: ready",
          `data: ${JSON.stringify({ topic: `user:${me.id}`, data: { topics } })}`,
          "",
          "",
        ].join("\n"),
      });
    },
  );
  await page.route("**/api/admin/support/settings", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route("**/api/admin/support/team", (route) =>
    route.fulfill({ json: team }),
  );
  await page.route("**/api/admin/support/replies", (route) =>
    route.fulfill({ json: { replies: [] } }),
  );
  await page.route("**/api/admin/support/agent", (route) =>
    route.fulfill({ json: agent }),
  );
  await page.route("**/api/admin/support/import", (route) => {
    const input = route.request().postDataJSON() as SupportImportInput;
    state.sent.push(input);
    return route.fulfill({
      json: input.dryRun ? checked : { ...checked, dryRun: false },
    });
  });
  return state;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
const section = (page: Page) =>
  page.locator("section").filter({
    has: page.getByRole("heading", { name: "Import", exact: true }),
  });

test("an admin checks a CSV of past conversations, then imports it", async ({
  page,
}) => {
  const state = await stub(page);
  await page.goto("/admin/support/settings");
  await expect(
    page.getByRole("heading", { name: "Support settings" }),
  ).toBeVisible();
  const importer = section(page);
  await importer.scrollIntoViewIfNeeded();
  await expect(
    importer.getByRole("link", { name: "Download the sample file" }),
  ).toHaveAttribute("href", "/samples/support-import.csv");
  await expect(
    importer.getByRole("link", { name: "read the file's shape" }),
  ).toHaveAttribute("href", "/docs/support-chat#import-past-conversations");

  // Picking the file checks it at once: nothing's added yet.
  await importer.getByLabel("CSV file").setInputFiles({
    name: "past.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(file),
  });
  const check = importer.getByTestId("support-import-check");
  await expect(check).toContainText("1 conversation to add, with 2 messages");
  await expect(check).toContainText("1 customer found by email");
  await expect(check).toContainText(
    "1 conversation left out for the rows below",
  );
  await expect(
    importer.getByText(
      "3 rows read from past.csv. Nothing has been added yet.",
    ),
  ).toBeVisible();
  await expect(
    importer
      .getByRole("table", { name: "Rows that can't be used" })
      .getByRole("row")
      .filter({ hasText: "The time can't be read" }),
  ).toContainText("4");
  expect(state.sent).toEqual([{ csv: file, dryRun: true }]);
  expect(await overflowsSideways(page)).toBe(false);

  await importer.getByRole("button", { name: "Import 1 conversation" }).click();
  const done = importer.getByTestId("support-import-done");
  await expect(done).toContainText("Added 1 conversation, with 2 messages");
  await expect(
    page.locator("[data-sonner-toast]", {
      hasText: "Imported 1 conversation",
    }),
  ).toBeVisible();
  await expect(check).toBeHidden();
  expect(state.sent).toEqual([
    { csv: file, dryRun: true },
    { csv: file, dryRun: false },
  ]);
  await expect(
    importer.getByRole("link", { name: "See every conversation" }),
  ).toHaveAttribute("href", "/admin/support?status=all");
  expect(await overflowsSideways(page)).toBe(false);
});

test("the sample file is served, in the import's shape", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const response = await page.request.get("/samples/support-import.csv");
  expect(response.ok()).toBe(true);
  expect((await response.text()).split("\n")[0]).toBe(
    "conversation,time,from,customer_email,customer_name,teammate_email,words,status",
  );
});

test("the read-only demo sees Import, disabled", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await stub(page, "viewer");
  await page.goto("/admin/support/settings");
  const importer = section(page);
  await expect(importer.getByLabel("CSV file")).toBeDisabled();
  await expect(
    importer.getByText(
      "The demo can look around, but importing adds conversations, so it's off here.",
    ),
  ).toBeVisible();
  expect(state.sent).toEqual([]);
});
