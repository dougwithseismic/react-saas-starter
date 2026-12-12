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
  // An admin's open admin says so once a minute, for the bubble's "We're
  // here" (PRD 141, part B).
  await page.route("**/api/admin/support/here", (route) =>
    route.fulfill({ status: 204 }),
  );
  // App-wide notification center (PRD 168, Part A): stub empty defaults so
  // specs about other screens never see 401s or SSE errors.
  await page.route("**/api/notifications**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/unread-count")) {
      return route.fulfill({ json: { unreadCount: 0 } });
    }
    if (pathname.endsWith("/stream")) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": ok\n\n",
      });
    }
    if (pathname.endsWith("/preferences")) {
      return route.fulfill({
        json: {
          preferences: [
            { category: "billing", inApp: true, email: true },
            { category: "team", inApp: true, email: true },
            { category: "security", inApp: true, email: true },
            { category: "product", inApp: true, email: true },
            { category: "system", inApp: true, email: true },
          ],
        },
      });
    }
    return route.fulfill({ json: { items: [], unreadCount: 0 } });
  });
  // B2B tax & VAT profile (PRD 168, Part B): stub default empty profile on Billing.
  await page.route("**/api/organizations/*/billing/tax-profile", (route) =>
    route.fulfill({
      json: {
        legalName: null,
        taxId: null,
        taxIdType: null,
        billingCountry: null,
        billingAddress: null,
        automaticTaxEnabled: false,
        taxIdCollectionEnabled: true,
        updatedAt: null,
      },
    }),
  );
  // The support bubble asks on every app page (PRD 140). Off in the app,
  // so a spec about another screen sees it as it was (no bubble, no
  // Support in the sidebar); the bubble's own specs answer this themselves.
  // E2E_APP_BUBBLE=1 turns it on, to check it covers nothing a screen
  // needs (run the app's specs on a phone with it now and then).
  await page.route("**/api/support/me", (route) =>
    route.fulfill({
      json: {
        widget: {
          siteChat: true,
          appChat: process.env.E2E_APP_BUBBLE === "1",
          greeting: "Hi! Ask us anything and we'll answer right here.",
          replyTime: "hours",
          hours: null,
          pages: { mode: "all", paths: [] },
          teamFaces: false,
          suggestions: false,
          team: [],
        },
        contact: null,
        thread: null,
      },
    }),
  );
}

/**
 * For a frame stubbed out of a test: the snapshot renderer's side of
 * Admin → Design's snapshots (snapshots.ts). It says it's ready and
 * answers every job with a tiny image, so the cards show a snapshot.
 */
export const stubRenderer = `<script>
if (new URL(location.href).searchParams.get("render") === "1") {
  parent.postMessage({ source: "workshop", type: "renderer-ready" }, location.origin);
  addEventListener("message", (event) => {
    if (event.data?.type !== "render") return;
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 4;
    canvas.toBlob((image) => parent.postMessage({ source: "workshop", type: "rendered", key: event.data.key, image, height: 120, captured: 120 }, location.origin), "image/png");
  });
}
</script>`;
