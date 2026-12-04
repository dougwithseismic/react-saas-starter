import { expect, type Page, test } from "@playwright/test";
import {
  discountCodeBlockName,
  discountWords,
  type OverlaySettings,
  type OverlayStarter,
  overlaySettingsOf,
  overlayStarterContent,
  type PageContent,
  type PublicDiscount,
  type SiteOverlay,
  starterPageContent,
  withOverlayWords,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The store's overlay starters (PRD 95, part C), against a stubbed API. An
// admin: Sell in the store has the four, drawn with a sample store's amount
// and code. A visitor: Free delivery shows the amount where they are only
// when a rate ships free, and the first-order discount shows the code the
// server added, which copies. The server's side (the facts, the codes, the
// stock alerts) is tested against a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";

/** A starter as the site gets it, after a second; `change` edits its layers. */
function starter(
  id: OverlayStarter,
  change?: (content: PageContent) => void,
): SiteOverlay {
  const content = overlayStarterContent(id);
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings: OverlaySettings = {
    ...start,
    pages: { show: "all", include: [], exclude: [] },
    triggers: { ...start.triggers, delay: 1 },
    frequency: { ...start.frequency, cap: "always", stopWhen: "never" },
  };
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  change?.(content);
  return {
    id: `page_${id}`,
    name: id,
    title: id,
    settings,
    content,
    targeted: true,
  };
}

/** A visitor's stubbed site, with these overlays and what the server knows. */
async function visit(
  page: Page,
  overlays: SiteOverlay[],
  freeDelivery: { amount: number; currency: string } | null,
) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/site/visitor", (route) =>
    route.fulfill({
      json: {
        country: "GB",
        countryHeader: true,
        signedIn: false,
        plan: null,
        trial: false,
        ordered: false,
        freeDelivery,
      },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "offers",
            title: "Offers",
            description: "",
            content: starterPageContent("Offers"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          overlays,
        },
      }),
  );
}

test("Sell in the store has the four starters, drawn with a sample store", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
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
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  let created: unknown = null;
  await page.route("**/api/admin/overlays", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: { overlays: [] } });
    created = route.request().postDataJSON();
    return route.fulfill({ status: 409, json: { error: "Not now" } });
  });

  await page.goto("/admin/overlays/new");
  await page
    .getByRole("navigation", { name: "For" })
    .getByRole("link", { name: /^Sell in the store/ })
    .click();
  await expect(page).toHaveURL(/goal=shop/);
  const cards = page
    .getByRole("region", { name: "Starting points" })
    .getByRole("listitem");
  await expect(cards).toHaveCount(4);
  for (const name of [
    "Free delivery bar",
    "Cart reminder",
    "Back in stock",
    "First-order discount",
  ])
    await expect(
      cards.filter({ hasText: name }),
      `${name} is a starter`,
    ).toHaveCount(1);

  // The previews show a sample store's amount and code, not placeholders.
  const bar = cards.filter({ hasText: "Free delivery bar" });
  await bar.scrollIntoViewIfNeeded();
  await expect(bar).toContainText("Free delivery on orders over £50.00");
  const first = cards.filter({ hasText: "First-order discount" });
  await first.scrollIntoViewIfNeeded();
  await expect(first).toContainText("20% off your first order");
  await expect(first).toContainText("WELCOME20");
  await expect(first).not.toContainText("{discount}");

  await page
    .getByRole("button", { name: "Use this: First-order discount" })
    .click();
  await expect.poll(() => created).toEqual({ starter: "first-order" });
  expect(errors).toEqual([]);
});

test("Free delivery shows the amount where they are, only where a rate ships free", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await visit(page, [starter("free-delivery")], null);
  await page.goto("/offers");
  await expect(page.getByRole("heading", { name: "Offers" })).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(page.locator(".site-overlay-box")).toHaveCount(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await visit(page, [starter("free-delivery")], {
    amount: 4000,
    currency: "GBP",
  });
  await page.reload();
  const banner = page.locator(".site-overlay-box");
  await expect(banner).toBeVisible({ timeout: 5_000 });
  await expect(banner).toContainText("Free delivery on orders over £40.00");
  expect(errors).toEqual([]);
});

test("the first-order discount shows the code the server added, and copies it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { copied?: string }).copied = text;
          return Promise.resolve();
        },
      },
    });
  });
  // As the server sends it: the code's terms on the block, its words filled.
  const discount: PublicDiscount = {
    code: "WELCOME15",
    kind: "percent",
    value: 15,
    currency: "GBP",
    minimum: null,
    expiresAt: null,
  };
  const overlay = starter("first-order", (content) => {
    for (const item of Object.values(content))
      if (item.type.resolvedName === discountCodeBlockName)
        item.props = { ...item.props, code: discount.code, discount };
    Object.assign(content, withOverlayWords(content, discountWords(discount)));
  });
  await visit(page, [overlay], null);
  await page.goto("/offers");
  const box = page.locator(".site-overlay-box");
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(
    box.getByRole("heading", { name: "15% off your first order" }),
  ).toBeVisible();
  await expect(box.locator("code")).toHaveText("WELCOME15");
  await box.getByRole("button", { name: "Copy code" }).click();
  await expect(box.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { copied?: string }).copied,
    ),
  ).toBe("WELCOME15");
  expect(errors).toEqual([]);
});
