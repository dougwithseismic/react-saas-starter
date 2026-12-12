import { expect, type Page, test } from "@playwright/test";
import type { FeatureFlag } from "@repo/contracts";

const now = "2026-12-12T03:00:00.000Z";

function makeFlag(
  overrides: Partial<FeatureFlag> & Pick<FeatureFlag, "key" | "name">,
): FeatureFlag {
  return {
    id: `flag_${overrides.key}`,
    description: "",
    enabled: false,
    rolloutPercent: 100,
    plans: [],
    allowOrganizations: [],
    denyOrganizations: [],
    allowUsers: [],
    denyUsers: [],
    updatedBy: "user_admin",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function setupAdminFlags(
  page: Page,
  initial: FeatureFlag[],
  role: "admin" | "viewer" = "admin",
) {
  let flags = [...initial];
  const requests: { method: string; url: string; body?: unknown }[] = [];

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
          name: role === "admin" ? "Ada Admin" : "Victor Viewer",
          email: `${role}@example.com`,
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );

  await page.route("**/api/flags", (route) =>
    route.fulfill({
      json: {
        flags: Object.fromEntries(flags.map((f) => [f.key, f.enabled])),
      },
    }),
  );

  await page.route("**/api/admin/flags", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      return route.fulfill({ json: { flags } });
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Partial<FeatureFlag> & {
        key: string;
        name: string;
      };
      requests.push({ method, url: route.request().url(), body });
      const created = makeFlag({
        key: body.key,
        name: body.name,
        description: body.description ?? "",
        enabled: body.enabled ?? false,
        rolloutPercent: body.rolloutPercent ?? 100,
        plans: body.plans ?? [],
        allowOrganizations: body.allowOrganizations ?? [],
        denyOrganizations: body.denyOrganizations ?? [],
        allowUsers: body.allowUsers ?? [],
        denyUsers: body.denyUsers ?? [],
      });
      flags = [...flags, created].sort((a, b) => a.key.localeCompare(b.key));
      return route.fulfill({ status: 201, json: created });
    }
    return route.fallback();
  });

  await page.route("**/api/admin/flags/*", async (route) => {
    const method = route.request().method();
    const key = decodeURIComponent(
      route.request().url().split("/api/admin/flags/")[1]?.split("?")[0] ?? "",
    );
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as Partial<FeatureFlag>;
      requests.push({ method, url: route.request().url(), body });
      let updated: FeatureFlag | undefined;
      flags = flags.map((flag) => {
        if (flag.key !== key) return flag;
        updated = { ...flag, ...body, updatedAt: now };
        return updated;
      });
      if (!updated) {
        return route.fulfill({
          status: 404,
          json: { error: { code: "NOT_FOUND", message: "Not found" } },
        });
      }
      return route.fulfill({ json: updated });
    }
    if (method === "DELETE") {
      requests.push({ method, url: route.request().url() });
      flags = flags.filter((flag) => flag.key !== key);
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fallback();
  });

  return { requests };
}

test("admin creates, toggles, edits, and deletes runtime feature flags", async ({
  page,
}) => {
  const stub = await setupAdminFlags(page, [
    makeFlag({
      key: "ai_composer",
      name: "AI Composer",
      description: "Inline assistant in the editor",
      enabled: true,
      rolloutPercent: 50,
      plans: ["pro", "team"],
    }),
  ]);

  await page.goto("/admin/flags");
  await expect(
    page.getByRole("heading", { name: "Feature flags", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("AI Composer")).toBeVisible();
  await expect(page.getByText("50%")).toBeVisible();
  await expect(page.getByText("Pro, Team")).toBeVisible();

  // Create a new flag
  await page.getByRole("button", { name: "New flag" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Flag key").fill("checkout.v2");
  await dialog.getByLabel("Name", { exact: true }).fill("Checkout v2");
  await dialog
    .getByLabel("Description")
    .fill("Gradual rollout of new checkout");
  await dialog.getByRole("switch", { name: "Enabled" }).click();
  await dialog.getByLabel("Rollout percentage", { exact: true }).fill("25");
  await dialog.getByRole("checkbox", { name: "Pro", exact: true }).click();
  await dialog.getByLabel("Allow organisations").fill("org_alpha\norg_beta");
  await dialog.getByRole("button", { name: "Create flag" }).click();

  await expect(page.getByText("Checkout v2")).toBeVisible();
  await expect(page.getByText("checkout.v2", { exact: true })).toBeVisible();
  await expect(page.getByText("25%")).toBeVisible();
  await expect(page.getByText("+2 orgs")).toBeVisible();

  // Quick toggle kill switch off
  await page.getByRole("switch", { name: "Toggle checkout.v2" }).click();
  await expect(
    stub.requests.some(
      (req) =>
        req.method === "PATCH" &&
        req.url.endsWith("/api/admin/flags/checkout.v2"),
    ),
  ).toBe(true);

  // Edit existing flag
  await page.getByRole("button", { name: "Edit ai_composer" }).click();
  const editDialog = page.getByRole("dialog");
  await expect(editDialog.getByLabel("Flag key")).toBeDisabled();
  await editDialog.getByLabel("Rollout percentage", { exact: true }).fill("75");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("75%")).toBeVisible();

  // Delete flag with confirmation
  const row = page.getByRole("row", { name: /checkout\.v2/ });
  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete flag" }).click();
  await expect(page.getByText("Checkout v2")).toBeHidden();
});

test("read-only viewer sees flags and targeting with mutations disabled", async ({
  page,
}) => {
  await setupAdminFlags(
    page,
    [
      makeFlag({
        key: "dark_charts",
        name: "Dark charts",
        enabled: true,
        rolloutPercent: 100,
      }),
    ],
    "viewer",
  );

  await page.goto("/admin/flags");
  await expect(page.getByText("Dark charts")).toBeVisible();
  await expect(page.getByRole("button", { name: "New flag" })).toBeDisabled();
  await expect(
    page.getByRole("switch", { name: "Toggle dark_charts" }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("row", { name: /dark_charts/ })
      .getByRole("button", { name: "Delete" }),
  ).toBeDisabled();

  // Viewer can inspect targeting in read-only dialog
  await page.getByRole("button", { name: "Inspect dark_charts" }).click();
  const inspectDialog = page.getByRole("dialog");
  await expect(
    inspectDialog.getByLabel("Name", { exact: true }),
  ).toBeDisabled();
  await expect(
    inspectDialog.getByRole("button", { name: "Save changes" }),
  ).toHaveCount(0);
});
