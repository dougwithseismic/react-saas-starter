import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type Page,
  type PageContent,
  type PagePreviewLink,
  type PageSchedule,
  type PageSchedules,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Preview links and scheduled publishing (PRD 81, part B): making, copying
// and revoking a link from the editor, the draft a link opens (marked, never
// indexed, recording nothing) and the page a dead link gets, and scheduling
// and cancelling a publish from the editor and Admin → Pages. The API is
// stubbed; tokens, expiry, role checks and the runner are tested against a
// database in apps/server.
const day = 24 * 60 * 60_000;
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const token = "tok_9vQe7mXc2LkR4pZt8NwYb3HsJd6FgUaVo1iKlEr5Cqx";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

function contentWith(heading: string): PageContent {
  const content = structuredClone(starterPageContent("Plans for every team"));
  (content.ROOT as { props: object }).props = {
    background: "#ffffff",
    color: "#111111",
    nav: "light",
  };
  (content.heading?.props as { text: string }).text = heading;
  return content;
}

const draft: Page = {
  id: "page_launch",
  slug: "launch",
  title: "Launch",
  status: "published",
  hasUnpublishedChanges: true,
  publishedAt: ago(60),
  updatedAt: ago(5),
  updatedBy: "user_e2e",
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
  description: "",
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
  content: contentWith("Launching Tuesday"),
};

function session(role: string | null) {
  const now = ago(0);
  return role
    ? {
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
      }
    : null;
}

/** The page, its links and its schedule, as the stubbed API keeps them. */
async function stubPage(
  page: BrowserPage,
  {
    links: firstLinks = [],
    schedules: firstSchedules = { publish: null, unpublish: null },
  }: { links?: PagePreviewLink[]; schedules?: PageSchedules } = {},
) {
  let links = [...firstLinks];
  let schedules: PageSchedules = { ...firstSchedules };
  const sent: { path: string; body: unknown }[] = [];
  const summary = () => ({
    ...draft,
    content: undefined,
    ...(schedules.publish || schedules.unpublish
      ? {
          schedule: {
            publishAt: schedules.publish?.at ?? null,
            unpublishAt: schedules.unpublish?.at ?? null,
            failed: !!(
              schedules.publish?.failedAt || schedules.unpublish?.failedAt
            ),
          },
        }
      : {}),
  });
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [summary()], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_launch", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: draft });
    sent.push({ path: "update", body: route.request().postDataJSON() });
    return route.fulfill({ json: { ...draft, updatedAt: later(0) } });
  });
  await page.route("**/api/admin/pages/page_launch/versions", (route) =>
    route.fulfill({ json: { versions: [], keep: 100 } }),
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  await page.route("**/api/admin/pages/page_launch/preview-links", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { links, limit: 20 } });
    const body = route.request().postDataJSON() as { expiresInDays: number };
    sent.push({ path: "create-link", body });
    const link: PagePreviewLink = {
      id: `link_${links.length + 1}`,
      createdAt: later(0),
      expiresAt: later(body.expiresInDays * day),
      createdBy: { id: "user_e2e", name: "Grace" },
    };
    links = [link, ...links];
    return route.fulfill({
      status: 201,
      json: { link, token, path: `/preview/${token}` },
    });
  });
  await page.route(
    "**/api/admin/pages/page_launch/preview-links/*",
    (route) => {
      const id = route.request().url().split("/").at(-1);
      sent.push({ path: "revoke-link", body: { id } });
      links = links.filter((link) => link.id !== id);
      return route.fulfill({ status: 204, body: "" });
    },
  );
  await page.route("**/api/admin/pages/page_launch/schedule", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: schedules });
    const body = route.request().postDataJSON() as {
      action: "publish" | "unpublish";
      at: string;
    };
    sent.push({ path: "schedule", body });
    const saved: PageSchedule = {
      action: body.action,
      at: body.at,
      scheduledBy: { id: "user_e2e", name: "Grace" },
      failedAt: null,
      failure: null,
      components: [],
    };
    schedules = { ...schedules, [body.action]: saved };
    return route.fulfill({ json: saved });
  });
  await page.route("**/api/admin/pages/page_launch/schedule/*", (route) => {
    const action = route.request().url().split("/").at(-1) as
      | "publish"
      | "unpublish";
    sent.push({ path: "cancel-schedule", body: { action } });
    schedules = { ...schedules, [action]: null };
    return route.fulfill({ status: 204, body: "" });
  });
  return { sent };
}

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
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
});

test("the editor makes a preview link, shows it once to copy, and revokes it", async ({
  page,
  context,
}) => {
  const desktop = test.info().project.name === "desktop";
  if (desktop)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { sent } = await stubPage(page);
  await page.goto("/admin/pages/page_launch/edit");
  await expect(
    page.getByRole("heading", { level: 1, name: "Launching Tuesday" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Schedule or share" }).click();
  await page.getByRole("menuitem", { name: "Share preview link…" }).click();
  const dialog = page.getByRole("dialog", { name: "Share a preview" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("No live links yet");

  // Thirty days, then made: the full link is shown, and copied.
  await dialog.getByRole("radio", { name: "30 days" }).click();
  await dialog.getByRole("button", { name: "Create link" }).click();
  const field = dialog.getByRole("textbox", { name: "Preview link" });
  await expect(field).toHaveValue(new RegExp(`/preview/${token}$`));
  await expect(dialog).toContainText("shown only now");
  expect(sent.find((item) => item.path === "create-link")?.body).toEqual({
    expiresInDays: 30,
  });
  if (desktop) {
    await expect(dialog).toContainText("Copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      new RegExp(`/preview/${token}$`),
    );
  }
  await expect(dialog.getByRole("link", { name: "Open" })).toHaveAttribute(
    "href",
    `/preview/${token}`,
  );
  const live = dialog.getByRole("list", { name: "Live preview links" });
  await expect(live.getByRole("listitem")).toHaveCount(1);
  await expect(live).toContainText("Expires in 30 days");
  await expect(live).toContainText("New");
  await expect(live).toContainText("Grace");

  // Revoked: gone from the list, and the link with it.
  await live.getByRole("button", { name: /Revoke/ }).click();
  await expect(dialog).toContainText("No live links yet");
  await expect(field).toBeHidden();
  expect(sent.find((item) => item.path === "revoke-link")?.body).toEqual({
    id: "link_1",
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a preview link opens the draft, marked and never indexed, and records nothing", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  // Every load would report its speed here, and beacons are kept as sent
  // (WebKit hides a beacon from request interception).
  await page.addInitScript(() => {
    window.__vitalsSample = 1;
    const send = navigator.sendBeacon.bind(navigator);
    const beacons: string[] = [];
    Object.assign(window, { beacons });
    navigator.sendBeacon = (url, data) => {
      beacons.push(new URL(String(url), window.location.href).pathname);
      return send(url, data);
    };
  });
  const recorded: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname === "/api/events" ||
      url.pathname.startsWith("/api/experiments/") ||
      url.pathname === "/api/vitals"
    )
      recorded.push(url.pathname);
  });
  await page.route(`**/api/preview/${token}`, (route) =>
    route.fulfill({
      json: {
        page: {
          slug: "launch",
          title: "Launch",
          description: "",
          content: contentWith("Launching Tuesday"),
          publishedAt: ago(5),
          shareImage: "",
          noindex: true,
        },
        header: null,
        footer: null,
        expiresAt: later(6 * day),
      },
    }),
  );
  await page.goto(`/preview/${token}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Launching Tuesday" }),
  ).toBeVisible();
  const mark = page.getByRole("complementary", { name: "Preview" });
  await expect(mark).toContainText("Preview — not live");
  if (test.info().project.name === "desktop")
    await expect(mark).toContainText("Expires in 6 days");
  await expect(page).toHaveTitle("Preview: Launch");
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).not.toHaveCount(0);

  // The note folds to a dot and opens again.
  await mark.getByRole("button", { name: "Hide the preview note" }).click();
  await expect(mark).toBeHidden();
  await page.getByRole("button", { name: "Show the preview note" }).click();
  await expect(mark).toBeVisible();
  // The visitor switches tabs and leaves: when a site page's beacon goes.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
  });
  await page.waitForTimeout(500);
  expect(recorded).toEqual([]);
  expect(
    await page.evaluate(
      () => (window as unknown as { beacons: string[] }).beacons,
    ),
  ).toEqual([]);
});

test("an expired, revoked or wrong preview link says why", async ({ page }) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const answers: Record<string, [number, string, string]> = {
    expired: [410, "PREVIEW_EXPIRED", "This preview link has expired."],
    revoked: [410, "PREVIEW_REVOKED", "This preview link was revoked."],
    unknown: [404, "PREVIEW_NOT_FOUND", "No preview at that link."],
  };
  for (const [name, [status, code, message]] of Object.entries(answers))
    await page.route(`**/api/preview/${name}`, (route) =>
      route.fulfill({ status, json: { error: { code, message } } }),
    );

  await page.goto("/preview/expired");
  await expect(
    page.getByRole("heading", { name: "This preview has expired" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Go to the site" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Preview");
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).not.toHaveCount(0);

  await page.goto("/preview/revoked");
  await expect(
    page.getByRole("heading", { name: "This preview link was turned off" }),
  ).toBeVisible();

  await page.goto("/preview/unknown");
  await expect(
    page.getByRole("heading", { name: "This preview link doesn't work" }),
  ).toBeVisible();
});

test("the editor schedules a publish of the draft as it is then, and cancels it", async ({
  page,
}) => {
  const { sent } = await stubPage(page);
  await page.goto("/admin/pages/page_launch/edit");
  await expect(
    page.getByRole("heading", { level: 1, name: "Launching Tuesday" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Schedule or share" }).click();
  await page.getByRole("menuitem", { name: "Schedule publish…" }).click();
  const dialog = page.getByRole("dialog", { name: "Schedule publish" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("with its draft as it is then");
  await expect(dialog).toContainText(
    "Publishing by hand before then cancels it.",
  );
  await expect(dialog).toContainText("Times are in");

  // A time that's gone is refused before anything is sent.
  const time = dialog.getByLabel("Date and time");
  await time.fill("2020-01-01T09:00");
  await dialog.getByRole("button", { name: "Schedule publish" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "at least a minute from now",
  );
  expect(sent.some((item) => item.path === "schedule")).toBe(false);

  // Tomorrow at nine, in this browser's time, sent as UTC.
  await dialog.getByRole("button", { name: "Tomorrow, 09:00" }).click();
  await dialog.getByRole("button", { name: "Schedule publish" }).click();
  await expect(dialog).toBeHidden();
  const nine = new Date();
  nine.setDate(nine.getDate() + 1);
  nine.setHours(9, 0, 0, 0);
  // The page has no components, so none are published with it.
  expect(sent.find((item) => item.path === "schedule")?.body).toEqual({
    action: "publish",
    at: nine.toISOString(),
    components: [],
  });
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[
    nine.getMonth()
  ];
  const year =
    nine.getFullYear() !== new Date().getFullYear()
      ? ` ${nine.getFullYear()}`
      : "";
  const when = `${nine.getDate()} ${month}${year}, 09:00`;
  const chip = page.getByRole("button", {
    name: `Publishes ${when}. Change it`,
  });
  await expect(chip).toBeVisible();
  if (test.info().project.name === "desktop")
    await expect(chip).toContainText(`Publishes ${when}`);

  // From the chip: cancelled.
  await chip.click();
  const change = page.getByRole("dialog", {
    name: "Change the scheduled publish",
  });
  await change.getByRole("button", { name: "Cancel publish" }).click();
  await expect(change).toBeHidden();
  await expect(chip).toBeHidden();
  expect(sent.find((item) => item.path === "cancel-schedule")?.body).toEqual({
    action: "publish",
  });
});

test("Admin → Pages shows the schedule and links, schedules an unpublish and retries a failed publish", async ({
  page,
}) => {
  const { sent } = await stubPage(page, {
    links: [
      {
        id: "link_old",
        createdAt: ago(60 * 24),
        expiresAt: later(6 * day),
        createdBy: { id: "user_e2e", name: "Grace" },
      },
    ],
    schedules: {
      publish: {
        action: "publish",
        at: ago(10),
        scheduledBy: { id: "user_ada", name: "Ada" },
        failedAt: ago(9),
        failure:
          "Whoever scheduled it is no longer an admin. Schedule it again.",
        components: [],
      },
      unpublish: null,
    },
  });
  await page.goto("/admin/pages?selected=page_launch");
  await expect(
    page.getByRole("table").getByText("Schedule failed"),
  ).toBeVisible();

  const scheduled = page.getByRole("list", { name: "Scheduled" });
  await expect(scheduled).toContainText("Scheduled publish didn't run");
  await expect(scheduled).toContainText("no longer an admin");
  const links = page.getByRole("list", { name: "Live preview links" });
  await expect(links).toContainText("Expires in 6 days");

  // Tried again for tomorrow at nine.
  await scheduled.getByRole("button", { name: "Try again" }).click();
  const retry = page.getByRole("dialog", { name: "Try the publish again" });
  await expect(retry.getByRole("status")).toContainText("no longer an admin");
  await retry.getByRole("button", { name: "Tomorrow, 09:00" }).click();
  await retry.getByRole("button", { name: "Try again" }).click();
  await expect(retry).toBeHidden();
  await expect(scheduled).toContainText("Publishes");
  await expect(scheduled).not.toContainText("didn't run");

  // An unpublish a week on, from Monday's chip.
  await page.getByRole("button", { name: "Schedule unpublish" }).click();
  const unpublish = page.getByRole("dialog", { name: "Schedule unpublish" });
  await expect(unpublish).toContainText("not found page");
  await unpublish.getByRole("button", { name: "Monday, 09:00" }).click();
  await unpublish.getByRole("button", { name: "Schedule unpublish" }).click();
  await expect(unpublish).toBeHidden();
  expect(
    sent.filter((item) => item.path === "schedule").map((item) => item.body),
  ).toEqual([
    expect.objectContaining({ action: "publish" }),
    expect.objectContaining({ action: "unpublish" }),
  ]);
  await expect(scheduled.getByRole("listitem")).toHaveCount(2);
  await expect(scheduled).toContainText("Unpublishes");
});

test("a viewer sees a page's preview links and schedule but can't change them", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("viewer") }),
  );
  await stubPage(page, {
    links: [
      {
        id: "link_old",
        createdAt: ago(60),
        expiresAt: later(day / 2),
        createdBy: { id: "user_e2e", name: "Grace" },
      },
    ],
    schedules: {
      publish: {
        action: "publish",
        at: later(day),
        scheduledBy: { id: "user_ada", name: "Ada" },
        failedAt: null,
        failure: null,
        components: [],
      },
      unpublish: null,
    },
  });
  await page.goto("/admin/pages?selected=page_launch");
  const scheduled = page.getByRole("list", { name: "Scheduled" });
  await expect(scheduled).toContainText("Publishes");
  await expect(scheduled.getByRole("button")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Schedule unpublish" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "See links" }).click();
  const dialog = page.getByRole("dialog", { name: "Share a preview" });
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog).toContainText("Expires in 12 hours");
  await expect(dialog.getByRole("button", { name: "Create link" })).toHaveCount(
    0,
  );
  await expect(dialog.getByRole("button", { name: /Revoke/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // In the editor: the schedule beside Publish to read, with no menu.
  await page.goto("/admin/pages/page_launch/edit");
  await expect(
    page.getByRole("heading", { level: 1, name: "Launching Tuesday" }),
  ).toBeVisible();
  await expect(page.getByLabel(/^Publishes \d/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Change it$/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Schedule or share" }),
  ).toHaveCount(0);
});
