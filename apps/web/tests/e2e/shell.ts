import type { Page } from "@playwright/test";

/** A tab of organisation settings (PRD 90), by its label. */
export const organisationTab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Organisation settings" })
    .getByRole("link", { name, exact: true });

/**
 * The signed-in shell (org switcher, user menu, dashboard cards) reads a few
 * Better Auth lists in the background. With the session stubbed, the real
 * server would answer these with 401 and the app would send the run to
 * sign-in, so stub them empty. Call this before a spec's own routes: routes
 * added later win, so a spec can still answer any of these itself.
 */
export async function stubShell(
  page: Page,
  organisations: { id: string; name: string; slug?: string }[] = [],
) {
  const list = organisations.map((organisation) => ({
    slug: organisation.id,
    logo: null,
    metadata: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...organisation,
  }));
  await page.route("**/api/auth/organization/list*", (route) =>
    route.fulfill({ json: list }),
  );
  // Invitations to the signed-in person (the switcher and the dashboard).
  await page.route("**/api/auth/organization/list-user-invitations*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({
      json: list[0] ? { ...list[0], members: [], invitations: [] } : null,
    }),
  );
  await page.route("**/api/auth/multi-session/list-device-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/passkey/list-user-passkeys*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/list-accounts*", (route) =>
    route.fulfill({ json: [] }),
  );
  // The site's reusable components (PRD 78), which the page editor reads
  // with every page: none, unless a spec answers itself.
  await page.route("**/api/admin/components", (route) =>
    route.fulfill({ json: { components: [] } }),
  );
}
