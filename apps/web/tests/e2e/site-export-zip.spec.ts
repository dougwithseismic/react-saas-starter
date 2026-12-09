import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

// Admin → Site settings → Export (PRD 134, part B). The API is stubbed:
// these runs prove the screen. Building the zip, what goes in it and who
// may download it are tested against Postgres in apps/server
// (site-export-zip.test.ts).
const now = new Date().toISOString();
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();

const session = (role: "admin" | "viewer") => ({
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
    name: "Ada Admin",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

const exportOf = (status: string) => ({
  id: "exp_site",
  status,
  createdAt: now,
  expiresAt: tomorrow,
  readyAt: status === "ready" ? now : null,
  bytes: status === "ready" ? 2_097_152 : null,
  fileName: status === "ready" ? "site-export-2026-12-09.zip" : null,
  error: null,
  downloadUrl:
    status === "ready" ? "/api/data-exports/exp_site/download" : null,
  requestedBy: "Ada Admin",
});

async function stub(page: Page, role: "admin" | "viewer") {
  const asked: string[] = [];
  const state = {
    export: null as ReturnType<typeof exportOf> | null,
    remaining: 3,
    emails: true,
  };
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not stubbed" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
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
      },
    }),
  );
  await page.route("**/api/admin/exports/site", (route) => {
    asked.push(route.request().method());
    if (route.request().method() === "POST") {
      state.export = exportOf("pending");
      state.remaining -= 1;
      return route.fulfill({ status: 202, json: state });
    }
    return route.fulfill({ json: state });
  });
  return { asked, state };
}

test("an admin exports everything from Site settings and downloads it", async ({
  page,
}, testInfo) => {
  const { asked, state } = await stub(page, "admin");
  // A phone keeps site settings' pages behind a menu: open it by address.
  if (testInfo.project.name === "mobile") await page.goto("/admin/site/export");
  else {
    await page.goto("/admin/site");
    await page
      .getByRole("link", { name: "Export", exact: true })
      .filter({ visible: true })
      .first()
      .click();
  }
  await expect(page).toHaveURL(/\/admin\/site\/export$/);

  const card = page.getByRole("region", { name: "Everything" });
  await card.getByRole("button", { name: "Export everything" }).click();
  await expect(
    card.getByText(/^Queued by Ada Admin\. They'll get an email/),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Ask for a new one" }),
  ).toBeDisabled();
  expect(asked).toContain("POST");

  // The card asks again while it's queued, and offers the zip once built.
  state.export = exportOf("ready");
  const download = card.getByRole("link", { name: "Download (2.0 MB)" });
  await expect(download).toBeVisible({ timeout: 10_000 });
  await expect(download).toHaveAttribute(
    "href",
    "/api/data-exports/exp_site/download",
  );
  await expect(card.getByText(/when it's deleted\.$/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Community members" }),
  ).toHaveAttribute("href", "/api/admin/exports/members");
});

test("the read-only demo can't export everything, and is told why", async ({
  page,
}) => {
  const { asked } = await stub(page, "viewer");
  await page.goto("/admin/site/export");
  const card = page.getByRole("region", { name: "Everything" });
  await expect(
    card.getByText("Only admins can export: this read-only account"),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Export everything" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Orders" })).toBeDisabled();
  expect(asked).toEqual([]);
});
