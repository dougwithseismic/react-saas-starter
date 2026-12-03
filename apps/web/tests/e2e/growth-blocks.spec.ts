import { expect, type Page, test } from "@playwright/test";
import {
  type OverlaySettings,
  type OverlayStarter,
  overlaySettingsOf,
  overlayStarterContent,
  type SiteOverlay,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The growth starters (PRD 95, part B), against a stubbed API: a Social
// proof corner says the real count it's given, a What's new corner shows
// the changelog's newest entry with a link to its day, and the plan quiz
// recommends a plan from three answers, with focus on the answer. In the
// gallery their cards show samples. Which overlays the server leaves out
// (no count yet, old news) is tested against a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";
const today = new Date().toISOString().slice(0, 10);

/** A starter as the site gets it: for everyone, after a second, every time. */
function starter(id: OverlayStarter, title: string): SiteOverlay {
  const content = overlayStarterContent(id, { title });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings: OverlaySettings = {
    ...start,
    audience: { match: "all", conditions: [] },
    pages: { show: "all", include: [], exclude: [] },
    triggers: {
      ...start.triggers,
      delay: 1,
      scroll: null,
      siteTime: null,
      exitIntent: false,
    },
    frequency: { ...start.frequency, cap: "always", stopWhen: "never" },
  };
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  return {
    id: `page_${id}`,
    name: id,
    title,
    settings,
    content,
    targeted: true,
  };
}

async function visit(page: Page, overlays: SiteOverlay[]) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/site/proof", (route) =>
    route.fulfill({ json: { signups: 1_200, customers: null } }),
  );
  await page.route("**/api/changelog", (route) =>
    route.fulfill({
      json: {
        days: [
          {
            date: today,
            entries: [
              {
                title: "Faster pages",
                kind: "Improved",
                points: ["Pages load in **half** the time."],
                tryIt: null,
              },
            ],
          },
        ],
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

test("a Social proof corner says the real count, with a way to start", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await visit(page, [starter("social-proof", "Join the others")]);
  await page.goto("/offers");
  // A corner doesn't hold focus, so it's a region rather than a dialog.
  const corner = page.getByRole("region", { name: "Join the others" });
  await expect(corner).toContainText("Join 1,200+ people already using it.");
  await expect(
    corner.getByRole("link", { name: "Start free" }),
  ).toHaveAttribute("href", "/sign-up");
  expect(errors).toEqual([]);
});

test("a What's new corner shows the newest entry and links to its day", async ({
  page,
}) => {
  await visit(page, [starter("whats-new", "What's new")]);
  await page.goto("/offers");
  const corner = page.getByRole("region", { name: "What's new" });
  await expect(corner).toContainText("Faster pages");
  await expect(corner).toContainText("Pages load in half the time.");
  await expect(corner.locator("time")).toHaveAttribute("datetime", today);
  // The label is editable and the title is a screen-reader span, so the
  // browser may read a space between them.
  await expect(
    corner.getByRole("link", { name: /^Read more ?: Faster pages$/ }),
  ).toHaveAttribute("href", `/changelog#${today}`);
});

test("the plan quiz recommends a plan from three answers", async ({ page }) => {
  await visit(page, [starter("plan-quiz", "Which plan?")]);
  await page.goto("/offers");
  const quiz = page.getByRole("dialog", { name: "Which plan?" });
  await expect(
    quiz.getByRole("heading", { name: "Which plan is right for you?" }),
  ).toBeVisible();
  await quiz.getByText("2 to 5", { exact: true }).click();
  await quiz.getByText("4 to 25", { exact: true }).click();
  await quiz.getByText("API access", { exact: true }).click();
  await quiz.getByRole("button", { name: "Show my plan" }).click();
  const answer = quiz.getByRole("heading", { name: "Pro is right for you" });
  await expect(answer).toBeFocused();
  await expect(quiz).toContainText("Up to 25 projects");
  await expect(
    quiz.getByRole("link", { name: "Try Pro free for 14 days" }),
  ).toHaveAttribute("href", "/sign-up");
  await expect(
    quiz.getByRole("link", { name: "Compare every plan" }),
  ).toHaveAttribute("href", "/pricing");
  // Start again, by keyboard: back on the first question.
  await quiz.getByRole("button", { name: "Start again" }).press("Enter");
  await expect(quiz.getByLabel("Just me")).toBeFocused();
});

test("the gallery's growth cards show samples", async ({ page }) => {
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/overlays", (route) =>
    route.fulfill({ json: { overlays: [] } }),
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
  await page.goto("/admin/overlays/new?q=join+the+others");
  const gallery = page.getByRole("region", { name: "Starting points" });
  await expect(gallery.locator("[data-starter='social-proof']")).toContainText(
    "Join 1,200+ people already using it.",
  );
  await page.goto("/admin/overlays/new?q=what%27s+new");
  await expect(gallery.locator("[data-starter='whats-new']")).toContainText(
    "Pick up where you left off",
  );
});
