import { expect, test } from "@playwright/test";
import {
  formatVital,
  type SpeedSummary,
  starterPageContent,
  type VitalsIngest,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Real-user speed (PRD 69). A sampled visit to a site page sends its Core Web
// Vitals in one beacon when the page is hidden; Admin → Analytics → Speed
// lays out what the server summarised. The API is stubbed; ingest and the
// percentiles are tested against a database in apps/server.
const now = "2026-11-29T10:00:00.000Z";

test("a sampled visit reports its vitals, and Speed shows them per page and variant", async ({
  page,
  browserName,
}) => {
  let role: "admin" | null = null;
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    // Playwright's WebKit reports the intercepted beacon's Blob as a blocked
    // blob: load; the page itself is fine.
    if (!/\/[0-9a-f-]{36} due to access control checks\.$/.test(error.message))
      errors.push(error.message);
  });
  await stubShell(page);
  await page.addInitScript(() => {
    window.__vitalsSample = 1;
    // WebKit hides a beacon's Blob body from request interception, so keep
    // a copy of what the page sends.
    const send = navigator.sendBeacon.bind(navigator);
    const sent: string[] = [];
    Object.assign(window, { sentVitals: sent });
    navigator.sendBeacon = (url, data) => {
      if (String(url).endsWith("/api/vitals") && data instanceof Blob)
        void data.text().then((text) => sent.push(text));
      return send(url, data);
    };
  });
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: role && {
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
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: null,
          footer: null,
        },
      }),
  );
  let beacons = 0;
  await page.route("**/api/vitals", (route) => {
    beacons += 1;
    return route.fulfill({ status: 204 });
  });

  await page.goto("/pricing?utm_source=newsletter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.getByRole("heading", { level: 1, name: "Pricing" }).click();
  // The visitor switches tabs: the page is hidden and the beacon goes.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const sent = () =>
    page.evaluate(
      () => (window as unknown as { sentVitals: string[] }).sentVitals,
    );
  await expect.poll(() => beacons).toBe(1);
  await expect.poll(async () => (await sent()).length).toBe(1);
  const beacon = JSON.parse((await sent())[0] ?? "{}") as VitalsIngest;
  expect(beacon.path).toBe("/pricing");
  expect(beacon.experimentIds).toEqual([]);
  const names = beacon.metrics.map((metric) => metric.name);
  expect(names).toContain("TTFB");
  // WebKit doesn't report LCP yet; Chromium does.
  if (browserName === "chromium") expect(names).toContain("LCP");
  expect(new Set(names).size).toBe(names.length);

  // What the server would answer from that sample.
  const ttfb = Math.round(
    beacon.metrics.find((metric) => metric.name === "TTFB")?.value ?? 0,
  );
  const stat = (p75: number | null, samples: number) => ({ p75, samples });
  const requested: string[] = [];
  const summary = (days: number, device: string | null): SpeedSummary => ({
    days,
    device: device as SpeedSummary["device"],
    site: {
      LCP: stat(4600, 120),
      CLS: stat(0.04, 120),
      INP: stat(150, 80),
      TTFB: stat(ttfb, 120),
    },
    pages: [
      {
        path: beacon.path,
        metrics: {
          LCP: stat(4600, 120),
          CLS: stat(0.04, 120),
          INP: stat(150, 80),
          TTFB: stat(ttfb, 120),
        },
      },
    ],
    experiments: [
      {
        experimentId: "exp_hero",
        name: "Hero headline",
        variants: [
          {
            variantId: "var_a",
            key: "a",
            name: "Control",
            lcp: stat(2000, 60),
            cls: stat(0.02, 60),
            verdict: "control",
          },
          {
            variantId: "var_b",
            key: "b",
            name: "Variant B",
            lcp: stat(2600, 60),
            cls: stat(0.03, 60),
            verdict: "slower",
          },
        ],
      },
    ],
  });
  await page.route("**/api/admin/analytics/speed?*", (route) => {
    const url = new URL(route.request().url());
    requested.push(url.search);
    return route.fulfill({
      json: summary(
        Number(url.searchParams.get("days")),
        url.searchParams.get("device"),
      ),
    });
  });
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 0,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );

  role = "admin";
  await page.goto("/admin/analytics");
  await page.getByRole("radio", { name: "Speed" }).click();
  await expect(page).toHaveURL(/view=speed/);
  const row = page.getByRole("row", { name: /\/pricing/ });
  await expect(row).toContainText("4.6 s");
  await expect(row).toContainText("Poor");
  await expect(row).toContainText(formatVital("TTFB", ttfb));
  await expect(page.getByRole("row", { name: /Variant B/ })).toBeVisible();
  expect(requested.at(-1)).toBe("?days=28");

  await page.getByRole("radio", { name: "7 days" }).click();
  await expect(page).toHaveURL(/range=7/);
  await expect.poll(() => requested.at(-1)).toBe("?days=7");
  await page.getByRole("radio", { name: "Mobile" }).click();
  await expect(page).toHaveURL(/device=mobile/);
  await expect.poll(() => requested.at(-1)).toBe("?days=7&device=mobile");
  expect(errors).toEqual([]);
});
