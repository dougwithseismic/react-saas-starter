import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type ClosedMode,
  modePageSlug,
  type SitePage,
  type SitePreviewLink,
  type SiteStatus,
  siteTemplate,
  siteTimeLabel,
  templateContent,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Coming soon and maintenance mode (PRD 92): an admin switches the status
// (asked first when the site is live), the admin bar while it isn't live,
// whole-site preview links, the read-only demo, and what visitors see: the
// coming soon page with its countdown and waitlist, and the maintenance
// page with when it's back, at every address. The API is stubbed; status
// codes, who sees the real site, the cookie and the launch are tested
// against a database in apps/server.
const now = new Date().toISOString();
const zone = "Europe/Berlin";
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();
const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const status = (changes: Partial<SiteStatus> = {}): SiteStatus => ({
  mode: "live",
  launchAt: null,
  backBy: null,
  timeZone: zone,
  changedAt: null,
  changedBy: null,
  pages: { comingSoon: "page_soon", maintenance: "page_back" },
  open: [
    { id: "page_terms", slug: "legal/terms", title: "Terms", legal: true },
    { id: "page_jobs", slug: "jobs", title: "Jobs", legal: false },
  ],
  rendering: true,
  ...changes,
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
  await stubShell(page);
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
        pages: 9,
        publishedPages: 8,
      },
    }),
  );
}

/** The status and preview links as the stubbed API keeps them. */
async function stubStatus(page: BrowserPage, first: SiteStatus) {
  let current = first;
  let links: SitePreviewLink[] = [];
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.route("**/api/admin/site/status", (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: current });
    const body = request.postDataJSON() as Partial<SiteStatus>;
    sent.push({ method: "PUT", path: "status", body });
    current = {
      ...current,
      mode: body.mode ?? "live",
      launchAt: body.launchAt ?? null,
      backBy: body.backBy ?? null,
      changedAt: new Date().toISOString(),
      changedBy: "Grace",
    };
    return route.fulfill({ json: current });
  });
  await page.route("**/api/admin/site/preview-links", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { links } });
    const link = {
      id: "link_1",
      createdAt: new Date().toISOString(),
      expiresAt: inDays(7),
      createdBy: "Grace",
    };
    links = [link, ...links];
    sent.push({ method: "POST", path: "preview-links", body: null });
    return route.fulfill({
      status: 201,
      json: { ...link, path: "/api/site/preview/tok_whole_site_preview_123" },
    });
  });
  await page.route("**/api/admin/site/preview-links/*", (route) => {
    const id = route.request().url().split("/").pop() ?? "";
    links = links.filter((link) => link.id !== id);
    sent.push({ method: "DELETE", path: `preview-links/${id}`, body: null });
    return route.fulfill({ status: 204, body: "" });
  });
  return sent;
}

const bar = (page: BrowserPage) => page.locator("[data-site-status]");

test("an admin puts a live site in maintenance after a confirmation, and the admin bar says so", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStatus(page, status());
  await page.goto("/admin/site/status");
  await expect(
    page
      .locator('[role="status"][data-mode]')
      .filter({ hasText: "Your site is live" }),
  ).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "Pages that stay open" }),
  ).toContainText("Terms");
  await expect(
    page.getByRole("list", { name: "Pages that stay open" }),
  ).toContainText("Kept open");

  // Coming soon first, then thought better of: nothing is sent.
  await page.getByRole("radio", { name: /Coming soon/ }).click();
  await expect(page.locator('input[type="datetime-local"]')).toBeVisible();
  await page.getByRole("button", { name: "Switch to coming soon" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Put your site in coming soon mode?");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  expect(sent).toEqual([]);

  // Maintenance, back by 14:00 tomorrow on the site's clock.
  await page.getByRole("radio", { name: /Maintenance/ }).click();
  const tomorrow = zonedPickerValue(inDays(1), zone).slice(0, 10);
  const picked = `${tomorrow}T14:00`;
  const backBy = zonedPickerMoment(picked, zone) as string;
  await page.locator('input[type="datetime-local"]').fill(picked);
  await expect(page.getByRole("link", { name: zone })).toBeVisible();
  await page.getByRole("button", { name: "Switch to maintenance" }).click();
  await expect(confirm).toContainText("Put your site in maintenance mode?");
  await expect(confirm).toContainText(
    "you and other admins still see the real site",
  );
  await confirm.getByRole("button", { name: "Switch to maintenance" }).click();
  await expect(
    page
      .getByText(
        "Your site is in maintenance mode. Visitors see the maintenance page.",
      )
      .first(),
  ).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: "status",
      body: { mode: "maintenance", launchAt: null, backBy },
    },
  ]);
  await expect(
    page.locator('[role="status"][data-mode="maintenance"]'),
  ).toContainText(
    `Visitors are told it's back by ${siteTimeLabel(backBy, zone)}.`,
  );
  // The admin bar, with no link to the page it's on.
  await expect(bar(page)).toContainText(
    "Your site is in maintenance mode. Visitors see the maintenance page.",
  );
  await expect(
    bar(page).getByRole("link", { name: "See what visitors see" }),
  ).toHaveAttribute("href", "/?view=visitor");
  await expect(
    bar(page).getByRole("link", { name: "Change status" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "See it as a visitor" }),
  ).toHaveAttribute("href", "/?view=visitor");
});

test("the admin bar shows on every admin page with the launch time, links to the switch, and going live asks nothing", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const launchAt = inDays(3);
  const sent = await stubStatus(
    page,
    status({
      mode: "coming-soon",
      launchAt,
      changedAt: now,
      changedBy: "Grace",
    }),
  );
  await page.goto("/admin");
  await expect(bar(page)).toContainText(
    `Your site is in coming soon mode. Visitors see the coming soon page. It goes live at ${siteTimeLabel(launchAt, zone)}.`,
  );
  await bar(page).getByRole("link", { name: "Change status" }).click();
  await expect(page).toHaveURL(/\/admin\/site\/status$/);
  await expect(page.locator('input[type="datetime-local"]')).toHaveValue(
    zonedPickerValue(launchAt, zone),
  );
  await page.getByRole("radio", { name: /Live/ }).click();
  await page.getByRole("button", { name: "Go live" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(
    page.getByText("Your site is live. Everyone sees it."),
  ).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: "status",
      body: { mode: "live", launchAt: null, backBy: null },
    },
  ]);
  await expect(bar(page)).toHaveCount(0);
});

test("a whole-site preview link is shown once, then revoked", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStatus(page, status({ mode: "maintenance" }));
  await page.goto("/admin/site/status");
  await expect(page.getByText("No live links.")).toBeVisible();
  await page.getByRole("button", { name: "Create preview link" }).click();
  await expect(
    page.getByRole("textbox", { name: "Whole-site preview link" }),
  ).toHaveValue(/\/api\/site\/preview\/tok_whole_site_preview_123$/);
  await expect(page.getByText("It's shown only now")).toBeVisible();
  const list = page.getByRole("list", {
    name: "Live whole-site preview links",
  });
  await expect(list).toContainText("Expires in 7 days");
  await expect(list).toContainText("New");
  await list.getByRole("button", { name: /Revoke the link/ }).click();
  await expect(
    page.getByText("Link revoked. It no longer opens the site."),
  ).toBeVisible();
  await expect(page.getByText("No live links.")).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Whole-site preview link" }),
  ).toHaveCount(0);
  expect(sent.map((each) => `${each.method} ${each.path}`)).toEqual([
    "POST preview-links",
    "DELETE preview-links/link_1",
  ]);
});

test("the read-only demo sees the status but can't change it", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await stubStatus(page, status({ mode: "coming-soon" }));
  await page.goto("/admin/site/status");
  await expect(page.getByRole("radio", { name: /Maintenance/ })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Switch to|Save|Go live/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Create preview link" }),
  ).toHaveCount(0);
  await expect(bar(page)).toBeVisible();

  // Anyone can sign in as the demo, so on the site it's a visitor: the
  // server sends it the coming soon page, and there's no admin pill.
  await visitor(page, () => systemPage("coming-soon", {}, false), {
    signedOut: false,
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Something new is on its way",
    }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator("[data-site-pill]")).toHaveCount(0);
});

test("Site status warns when search engines won't see the switch, as the server doesn't render pages", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubStatus(page, status({ rendering: false }));
  await page.goto("/admin/site/status");
  const warning = page.locator('[data-site-status-rendering="off"]');
  await expect(warning).toContainText("Search engines won't see the switch.");
  await expect(warning).toContainText("WEB_TEMPLATE_URL");
  // Rendering, it says nothing.
  await page.unroute("**/api/admin/site/status");
  await stubStatus(page, status());
  await page.reload();
  await expect(page.getByRole("radio", { name: /Maintenance/ })).toBeVisible();
  await expect(warning).toHaveCount(0);
});

/** The system page as the pages API answers it while the site isn't live. */
function systemPage(
  mode: ClosedMode,
  times: { launchAt?: string; backBy?: string },
  noindex: boolean,
): SitePage {
  const slug = modePageSlug(mode);
  const template = siteTemplate.find((each) => each.slug === slug);
  if (!template) throw new Error(slug);
  return {
    page: {
      slug,
      title: template.title,
      description: template.description,
      content: templateContent(template),
      publishedAt: now,
      noindex,
    },
    header: null,
    footer: null,
    experiments: [],
    personalised: false,
    siteStatus: {
      mode,
      launchAt: times.launchAt ?? null,
      backBy: times.backBy ?? null,
      timeZone: zone,
    },
  };
}

async function visitor(
  page: BrowserPage,
  answer: (path: string) => SitePage,
  { signedOut = true } = {},
) {
  const asked = { overlays: 0, subscribe: [] as Record<string, unknown>[] };
  if (signedOut)
    await page.route("**/api/auth/get-session*", (route) =>
      route.fulfill({ contentType: "application/json", body: "null" }),
    );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/site/status*", (route) =>
    route.fulfill({ json: { mode: "maintenance", closed: true } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: answer(
          new URL(route.request().url()).searchParams.get("path") ?? "/",
        ),
      }),
  );
  await page.route("**/api/site/overlays/**", (route) => {
    asked.overlays += 1;
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/audience/subscribe", (route) => {
    asked.subscribe.push(route.request().postDataJSON());
    return route.fulfill({ json: { result: "sent" } });
  });
  return asked;
}

test("visitors see the coming soon page with a countdown, and join the waitlist with its consent line", async ({
  page,
}) => {
  const launchAt = inDays(3);
  const asked = await visitor(page, (path) =>
    systemPage("coming-soon", { launchAt }, path !== "/"),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Something new is on its way",
    }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    `Opens at ${siteTimeLabel(launchAt, zone)}`,
  );
  await expect(page.getByRole("timer")).toContainText("Days");
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).toHaveCount(0);
  // No site header or footer.
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByPlaceholder("you@example.com").fill("ada@example.com");
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByText("You're on the list")).toBeVisible();
  expect(asked.subscribe).toHaveLength(1);
  expect(asked.subscribe[0]).toMatchObject({
    email: "ada@example.com",
    source: "waitlist",
    consent:
      "One email when we launch, and nothing else. Unsubscribe in one click.",
  });

  // Another address shows it too, never indexed.
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Something new is on its way",
    }),
  ).toBeVisible();
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).toHaveCount(1);
});

test("visitors see the maintenance page with when it's back, at pages, docs and tools, with no overlays", async ({
  page,
}) => {
  const backBy = inDays(1);
  const asked = await visitor(page, () =>
    systemPage("maintenance", { backBy }, true),
  );
  await page.goto("/pricing?overlay=newsletter");
  await expect(
    page.getByRole("heading", { level: 1, name: "We'll be back soon" }),
  ).toBeVisible();
  await expect(
    page.getByText(`Back by ${siteTimeLabel(backBy, zone)}`),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Get in touch" }),
  ).toHaveAttribute("href", /^mailto:/);
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(asked.overlays).toBe(0);
  for (const path of ["/docs", "/tools"]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: "We'll be back soon" }),
    ).toBeVisible();
  }
});
