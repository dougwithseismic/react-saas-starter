import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { stubShell } from "./shell";

// The API is stubbed; saving, validation and redirects are tested against a
// database in apps/server.
const now = "2026-11-20T10:00:00.000Z";

async function signedInAdmin(page: BrowserPage) {
  await stubShell(page);
  // The admin shell's counts.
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
}

test("an admin names the site, previews its link, verifies Search Console and drops a redirect", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  const defaults = {
    name: "React SaaS Starter",
    summary: "A starter with auth, billing and a page editor.",
  };
  let settings = {
    name: "",
    summary: "",
    shareImage: "",
    robots: "",
    googleVerification: "",
    updatedAt: null as string | null,
    defaults,
  };
  const saves: unknown[] = [];
  await page.route("**/api/admin/site/settings", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      settings = {
        ...settings,
        ...body,
        googleVerification: "tok-1",
        updatedAt: now,
      };
    }
    await route.fulfill({ json: settings });
  });
  let redirects = [
    {
      from: "/about-us",
      to: "/about",
      title: "About",
      createdAt: now,
    },
  ];
  await page.route("**/api/admin/site/redirects*", async (route) => {
    if (route.request().method() === "DELETE") {
      expect(new URL(route.request().url()).searchParams.get("from")).toBe(
        "/about-us",
      );
      redirects = [];
      return route.fulfill({ status: 204 });
    }
    await route.fulfill({ json: redirects });
  });

  await page.goto("/admin/site");
  await expect(
    page.getByRole("heading", { name: "Site settings" }),
  ).toBeVisible();
  const preview = page.locator("figure figcaption");
  await expect(preview).toContainText(defaults.name);
  await expect(page.getByText("Using the defaults.")).toBeVisible();

  // The preview follows the name as it's typed.
  await page.getByLabel("Site name").fill("Acme");
  await expect(preview).toContainText("Acme");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();

  // An insecure image is refused before saving.
  const image = page.getByLabel(/Share image/);
  await image.fill("http://cdn.example.com/a.png");
  await expect(page.getByText(/Use an https:\/\/ address/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await image.fill("");

  await page
    .getByLabel(/Google Search Console/)
    .fill('<meta name="google-site-verification" content="tok-1" />');
  if (testInfo.project.name === "desktop")
    await page.screenshot({
      path: testInfo.outputPath("site-settings.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Site settings saved/)).toBeVisible();
  expect(saves).toEqual([
    {
      name: "Acme",
      summary: "",
      shareImage: "",
      robots: "",
      googleVerification: "tok-1",
    },
  ]);
  await expect(page.getByText(/^Saved /)).toBeVisible();

  // Redirects: listed, and one removed.
  await expect(page.getByText("/about-us")).toBeVisible();
  await page
    .getByRole("button", { name: "Stop redirecting /about-us" })
    .click();
  await expect(page.getByText(/No redirects yet/)).toBeVisible();
  expect(errors).toEqual([]);
});
