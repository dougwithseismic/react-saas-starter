import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

// Export your data (PRD 71). The API is stubbed: these runs prove the
// screens. Building the zip, what goes in it and who may download it are
// tested against Postgres in apps/server (data-export.test.ts).
const now = new Date().toISOString();
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
const acme = { id: "org_acme", name: "Acme", slug: "acme" };

type State = {
  export: Record<string, unknown> | null;
  remaining: number;
  emails: boolean;
};
const exportOf = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "exp_1",
  status,
  createdAt: now,
  expiresAt: tomorrow,
  readyAt: status === "ready" ? now : null,
  bytes: status === "ready" ? 5_120 : null,
  fileName: status === "ready" ? "my-data-2026-12-04.zip" : null,
  error: null,
  downloadUrl: status === "ready" ? "/api/data-exports/exp_1/download" : null,
  ...extra,
});

async function signIn(
  page: Page,
  {
    role = "user",
    memberRole = "owner",
  }: { role?: string; memberRole?: string } = {},
) {
  await stubShell(page);
  const user = {
    id: "user_e2e",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    image: null,
    role,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  };
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: user.id,
          activeOrganizationId: acme.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user,
      },
    }),
  );
  const organisation = {
    ...acme,
    logo: null,
    metadata: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await page.route("**/api/auth/organization/list*", (route) =>
    route.fulfill({ json: [organisation] }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({
      json: {
        ...organisation,
        members: [
          {
            id: "member_1",
            organizationId: acme.id,
            userId: user.id,
            role: memberRole,
            createdAt: now,
            user,
          },
        ],
        invitations: [],
      },
    }),
  );
  await page.route("**/api/organizations/*/billing", (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
}

/** Answers an export path, remembering what was asked. */
async function stubExports(page: Page, path: string, state: State) {
  const asked: string[] = [];
  await page.route(`**${path}`, (route) => {
    if (route.request().method() === "POST") {
      asked.push(path);
      state.export = exportOf("building");
      state.remaining -= 1;
      return route.fulfill({ status: 202, json: state });
    }
    return route.fulfill({ json: state });
  });
  return asked;
}

test("a person asks for their data, watches it build and downloads it", async ({
  page,
}) => {
  await signIn(page);
  const state: State = { export: null, remaining: 3, emails: true };
  const asked = await stubExports(page, "/api/account/data-export", state);

  await page.goto("/account?tab=privacy");
  const card = page.getByRole("region", { name: "Download my data" });
  await expect(
    card.getByText("Up to 3 a day. Each is kept for 24 hours, then deleted."),
  ).toBeVisible();
  await card.getByRole("button", { name: "Ask for my data" }).click();

  await expect.poll(() => asked.length).toBe(1);
  await expect(
    card.getByText("Building your zip. We'll email you when it's ready"),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Ask for a new one" }),
  ).toBeDisabled();

  // The card asks again while it builds, and shows the zip once it's ready.
  state.export = exportOf("ready");
  const download = card.getByRole("link", { name: "Download (5 KB)" });
  await expect(download).toBeVisible({ timeout: 10_000 });
  await expect(download).toHaveAttribute(
    "href",
    "/api/data-exports/exp_1/download",
  );
  await expect(download).toHaveAttribute("download", "my-data-2026-12-04.zip");
  await expect(
    card.getByText(/^Ready just now\. Download it by/),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Ask for a new one" }),
  ).toBeEnabled();
});

test("a failed export says so, and the day's limit waits until tomorrow", async ({
  page,
}) => {
  await signIn(page);
  const state: State = {
    export: exportOf("failed", {
      error:
        "It couldn't be built. Ask for another; if it fails again, contact support.",
    }),
    remaining: 1,
    emails: false,
  };
  await page.route("**/api/account/data-export", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 429,
          json: {
            error: {
              code: "TOO_MANY_REQUESTS",
              message: "That's 3 exports today. Try again tomorrow.",
            },
          },
        })
      : route.fulfill({ json: state }),
  );

  await page.goto("/account?tab=privacy");
  const card = page.getByRole("region", { name: "Download my data" });
  await expect(
    card.getByText(
      "It couldn't be built. Ask for another; if it fails again, contact support.",
    ),
  ).toBeVisible();
  await card.getByRole("button", { name: "Ask for a new one" }).click();
  await expect(
    card.getByRole("alert").filter({
      hasText: "That's 3 exports today. Try again tomorrow.",
    }),
  ).toBeVisible();

  state.remaining = 0;
  await page.reload();
  await expect(
    card.getByText("That's 3 today. You can ask again tomorrow."),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Ask for a new one" }),
  ).toBeDisabled();
});

test("an organisation's owner exports it from General", async ({ page }) => {
  await signIn(page);
  const state: State = { export: null, remaining: 3, emails: false };
  const asked = await stubExports(
    page,
    `/api/organizations/${acme.id}/data-export`,
    state,
  );

  await page.goto("/organisation");
  const card = page.getByRole("region", { name: "Export" });
  await card.getByRole("button", { name: "Export the organisation" }).click();
  await expect.poll(() => asked.length).toBe(1);
  await expect(
    card.getByText("Building your zip. It shows here in a minute."),
  ).toBeVisible();
});

test("a plain member sees no export, and the read-only viewer can't ask", async ({
  page,
}) => {
  await signIn(page, { memberRole: "member" });
  await page.goto("/organisation");
  await expect(page.getByRole("heading", { name: "Details" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Export" })).toHaveCount(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await signIn(page, { role: "viewer" });
  await stubExports(page, "/api/account/data-export", {
    export: null,
    remaining: 3,
    emails: false,
  });
  await page.goto("/account?tab=privacy");
  await expect(
    page
      .getByRole("region", { name: "Download my data" })
      .getByRole("button", { name: "Ask for my data" }),
  ).toBeDisabled();
});
