import { expect, type Page, test } from "@playwright/test";
import {
  type AdminStatus,
  type Incident,
  type IncidentStatus,
  overallStatus,
  type Status,
  siteTemplate,
  statusComponentIds,
  statusComponentInfo,
  templateContent,
} from "@repo/contracts";

// The status page (PRD 72) and Admin → Status. The API is stubbed: the
// checks, incidents and their audit entries are tested against a database
// in apps/server (tests/integration/status.test.ts).
const now = "2026-12-03T10:00:00.000Z";

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

const days = Array.from({ length: 90 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 8, 5 + index)).toISOString().slice(0, 10),
  uptime: index < 20 ? null : index === 70 ? 0.96 : 1,
}));

function status(
  incidents: Incident[] = [],
  degraded: string[] = [],
  off: string[] = ["email"],
): AdminStatus {
  const components = statusComponentIds
    .filter((id) => !off.includes(id))
    .map((id) => ({
      id,
      name: statusComponentInfo[id].name,
      description: statusComponentInfo[id].description,
      state: degraded.includes(id) ? ("degraded" as const) : ("up" as const),
      since: now,
      uptime: 0.9993,
      days,
    }));
  const open = incidents.filter((each) => each.status !== "resolved");
  return {
    overall: overallStatus(components, open),
    components,
    incidents: {
      open,
      recent: incidents.filter((each) => each.status === "resolved"),
    },
    checkedAt: now,
    checks: statusComponentIds.map((id) => ({
      id,
      state: off.includes(id)
        ? "off"
        : degraded.includes(id)
          ? "degraded"
          : "up",
      failures: degraded.includes(id) ? 3 : 0,
      detail: degraded.includes(id) ? "HTTP 502" : null,
      lastCheckedAt: now,
    })),
  };
}

const incident = (overrides: Partial<Incident> = {}): Incident => ({
  id: "inc-1",
  title: "Sign-in emails are slow",
  impact: "minor",
  status: "identified",
  components: ["email"],
  createdAt: now,
  updatedAt: now,
  resolvedAt: null,
  updates: [
    {
      id: "u2",
      status: "identified",
      message: "A provider is queueing mail.",
      createdAt: "2026-12-03T09:30:00.000Z",
    },
    {
      id: "u1",
      status: "investigating",
      message: "Some sign-in emails arrive late.",
      createdAt: "2026-12-03T09:00:00.000Z",
    },
  ],
  ...overrides,
});

async function site(page: Page, shown: Status) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: stored("status"),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/status",
    (route) => route.fulfill({ json: shown }),
  );
  await page.route(
    (url) => url.pathname === "/api/status/summary",
    (route) => route.fulfill({ json: shown.overall }),
  );
  await page.goto("/status");
  return errors;
}

test("/status says all is well, with 90 days of uptime per component", async ({
  page,
}) => {
  const errors = await site(page, status());
  await expect(
    page.getByRole("heading", { name: "All systems operational" }),
  ).toBeVisible();
  const components = page.getByRole("list", { name: "Components" });
  // Email has no settings: it's left off.
  await expect(components.locator(".status-component")).toHaveCount(4);
  await expect(components).not.toContainText("Email");
  for (const id of ["api", "database", "web", "billing"] as const) {
    const bars = page.getByRole("list", {
      name: `${statusComponentInfo[id].name}: uptime by day, oldest first`,
    });
    await expect(bars.locator("li")).toHaveCount(90);
  }
  await expect(components.getByText("Operational")).toHaveCount(4);
  await expect(components.getByText("99.93%").first()).toBeVisible();
  await expect(
    page.getByText("No incidents in the last 90 days."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Follow incidents by RSS" }),
  ).toHaveAttribute("href", "/status/rss.xml");
  // The footer links here, with no dot while all is well.
  const footer = page.locator("footer");
  await expect(
    footer.getByRole("link", { name: "Status", exact: true }),
  ).toHaveAttribute("href", "/status");
  await expect(footer.locator(".site-footer-status")).toHaveCount(0);
  // Nothing spills sideways, on a phone or a desktop.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("/status shows a degraded component, the open incident and the footer's dot", async ({
  page,
}) => {
  const errors = await site(page, status([incident()], ["web"]));
  await expect(
    page.getByRole("heading", { name: "One system is degraded" }),
  ).toBeVisible();
  const card = page.locator("#incident-inc-1");
  await expect(card).toContainText("Sign-in emails are slow");
  await expect(card).toContainText("Identified");
  const updates = card.getByRole("list", { name: "Updates, newest first" });
  await expect(updates.locator("li").first()).toContainText(
    "A provider is queueing mail.",
  );
  await expect(updates.locator("li").last()).toContainText(
    "Some sign-in emails arrive late.",
  );
  await expect(
    page
      .getByRole("list", { name: "Components" })
      .locator(".status-component", { hasText: "Website" }),
  ).toContainText("Degraded");
  // Why the check failed is for admins only.
  await expect(page.getByText("HTTP 502")).toHaveCount(0);
  const dot = page.locator("footer .site-footer-status");
  await expect(dot).toHaveAttribute("data-state", "degraded");
  await expect(dot).toHaveAttribute("aria-label", "One system is degraded");
  expect(errors).toEqual([]);
});

async function admin(page: Page) {
  let incidents: Incident[] = [];
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  let clock = Date.parse(now);
  const at = () => {
    clock += 60_000;
    return new Date(clock).toISOString();
  };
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
  await page.route(
    (url) => url.pathname === "/api/admin/status",
    (route) => route.fulfill({ json: status(incidents, ["web"]) }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/status/incidents"),
    (route) => {
      const url = new URL(route.request().url()).pathname;
      const body = route.request().postDataJSON() as Record<string, unknown>;
      posts.push({ url, body });
      const time = at();
      const match = url.match(/incidents\/([^/]+)\/(updates|resolve)$/);
      if (!match) {
        const created: Incident = {
          id: `inc-${incidents.length + 1}`,
          title: String(body.title),
          impact: body.impact as Incident["impact"],
          status: body.status as IncidentStatus,
          components: body.components as Incident["components"],
          createdAt: time,
          updatedAt: time,
          resolvedAt: null,
          updates: [
            {
              id: `u-${time}`,
              status: body.status as IncidentStatus,
              message: String(body.message),
              createdAt: time,
            },
          ],
        };
        incidents = [created, ...incidents];
        return route.fulfill({ json: created });
      }
      const [, id, kind] = match;
      const next = kind === "resolve" ? "resolved" : body.status;
      incidents = incidents.map((each) =>
        each.id === id
          ? {
              ...each,
              status: next as IncidentStatus,
              updatedAt: time,
              resolvedAt: next === "resolved" ? time : null,
              updates: [
                {
                  id: `u-${time}`,
                  status: next as IncidentStatus,
                  message: String(body.message),
                  createdAt: time,
                },
                ...each.updates,
              ],
            }
          : each,
      );
      return route.fulfill({ json: incidents.find((each) => each.id === id) });
    },
  );
  return { posts };
}

test("an admin opens an incident, posts an update and resolves it", async ({
  page,
}) => {
  const { posts } = await admin(page);
  await page.goto("/admin/status");
  await expect(
    page.getByRole("heading", { name: "Status", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/^Nothing open/)).toBeVisible();

  // The checks, with why one failed and email not set up.
  const checks = page.getByRole("list", { name: "Checks" });
  await expect(checks.getByRole("listitem", { name: "Website" })).toContainText(
    "Degraded",
  );
  await expect(checks.getByRole("listitem", { name: "Website" })).toContainText(
    "HTTP 502",
  );
  await expect(checks.getByRole("listitem", { name: "Email" })).toContainText(
    "Not set up",
  );

  // A new incident: a title is needed.
  await page.getByRole("button", { name: "New incident" }).click();
  const form = page.getByRole("form", { name: "New incident" });
  await form.getByRole("button", { name: "Post incident" }).click();
  await expect(form.getByText("Give it a title")).toBeVisible();
  expect(posts).toEqual([]);
  await form.getByLabel("Title").fill("Checkout is slow");
  await form.getByRole("radio", { name: "Major outage" }).click();
  await form.getByRole("checkbox", { name: "Payments" }).click();
  await form
    .getByLabel("What's happening")
    .fill("Some checkouts take longer than usual.");
  await form.getByRole("button", { name: "Post incident" }).click();
  await expect(page.getByText("Posted. It's on /status now.")).toBeVisible();
  expect(posts[0]).toEqual({
    url: "/api/admin/status/incidents",
    body: {
      title: "Checkout is slow",
      impact: "major",
      components: ["billing"],
      status: "investigating",
      message: "Some checkouts take longer than usual.",
    },
  });
  await expect(form).toHaveCount(0);
  const open = page.getByRole("list", { name: "Open incidents" });
  const row = open.getByRole("listitem", { name: "Checkout is slow" });
  await expect(row).toContainText("Investigating");
  await expect(row).toContainText("Major");
  await expect(row).toContainText("Payments");

  // An update moves it on.
  await row.getByRole("button", { name: "Post an update" }).click();
  const update = row.getByRole("form", { name: "Post an update" });
  await update.getByRole("radio", { name: "Monitoring" }).click();
  await update.getByLabel("Update").fill("A fix is out; we're watching it.");
  await update.getByRole("button", { name: "Post update" }).click();
  await expect(page.getByText("Update posted.")).toBeVisible();
  expect(posts[1]).toEqual({
    url: "/api/admin/status/incidents/inc-1/updates",
    body: { status: "monitoring", message: "A fix is out; we're watching it." },
  });
  await expect(row).toContainText("Monitoring");
  await expect(row).toContainText("2 updates");

  // Resolve needs a closing note, then it moves to resolved.
  await row.getByRole("button", { name: "Resolve" }).click();
  const resolve = row.getByRole("form", { name: "Resolve" });
  await resolve.getByRole("button", { name: "Resolve incident" }).click();
  await expect(resolve.getByText("Write what's happening")).toBeVisible();
  await resolve.getByLabel("Closing note").fill("Checkouts are quick again.");
  await resolve.getByRole("button", { name: "Resolve incident" }).click();
  await expect(page.getByText("Resolved.", { exact: true })).toBeVisible();
  expect(posts[2]).toEqual({
    url: "/api/admin/status/incidents/inc-1/resolve",
    body: { message: "Checkouts are quick again." },
  });
  await expect(page.getByText(/^Nothing open/)).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Resolved in the last 90 days" })
      .getByRole("listitem", { name: "Checkout is slow" }),
  ).toContainText("Resolved");
});
