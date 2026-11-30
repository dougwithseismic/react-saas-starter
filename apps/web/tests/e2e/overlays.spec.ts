import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type OverlaySettings,
  type OverlayStarter,
  type OverlaySummary,
  overlaySettingsOf,
  overlayStarterContent,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
} from "@repo/contracts";

// Overlays (PRD 79, part C), against a stubbed API: a button opens one on a
// live page and Escape closes it, a timed banner keeps to its frequency cap
// across a reload, heading to leave opens one on a computer only, and its
// form says it was sent from the overlay. Then an admin makes one, gives it
// a timer and links a page's button to it. The server's side is tested
// against a database in apps/server (tests/integration/overlays.test.ts).
const now = "2026-11-30T10:00:00.000Z";
const formId = "form_news";

const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        {
          id: "femail",
          key: "email",
          type: "email",
          label: "Email",
          required: true,
        },
      ],
    },
  ],
  settings: {
    ...defaultFormSettings,
    submitLabel: "Subscribe",
    successTitle: "Check your inbox",
  },
};

function overlay(
  starter: OverlayStarter,
  {
    id,
    name,
    title,
    change,
  }: {
    id: string;
    name: string;
    title: string;
    change: (settings: OverlaySettings) => OverlaySettings;
  },
): SiteOverlay {
  const kind = starter === "promo" ? "banner" : "modal";
  const content = overlayStarterContent(starter, { kind, title, formId });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings = change(start);
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  return { id, name, title, settings, content, targeted: true };
}

const noTriggers = {
  exitIntent: false,
  delay: null,
  scroll: null,
  countries: [],
};
const newsletter = overlay("newsletter", {
  id: "page_overlay_news",
  name: "newsletter",
  title: "Newsletter",
  change: (settings) => ({ ...settings, triggers: noTriggers }),
});

function offersPage(): PageContent {
  const page = starterPageContent("Offers");
  page.open = {
    type: { resolvedName: "Button" },
    isCanvas: false,
    props: {
      label: "Get the newsletter",
      href: "#overlay-newsletter",
      variant: "accent",
    },
    displayName: "Button",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  page.hero?.nodes.push("open");
  return page;
}

/** A visitor's stubbed site: the page, the overlays it carries and the form. */
async function visit(page: Page, overlays: SiteOverlay[]) {
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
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
            content: offersPage(),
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
  await page.route(`**/api/forms/${formId}`, (route) =>
    route.fulfill({
      json: {
        id: formId,
        slug: "newsletter",
        status: "live",
        definition,
        turnstileSiteKey: null,
      },
    }),
  );
  await page.route(`**/api/forms/${formId}/submissions`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, id: "sub_1" } });
  });
  return sent;
}

const focusInside = (page: Page, selector: string) =>
  page.evaluate(
    (css) => document.querySelector(css)?.contains(document.activeElement),
    selector,
  );
const scrollLocked = (page: Page) =>
  page.evaluate(() => document.documentElement.style.overflow === "hidden");

test("a button opens the overlay, Escape closes it, focus returns, and its form says so", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sent = await visit(page, [newsletter]);
  await page.goto("/offers");
  const opener = page.getByRole("link", { name: "Get the newsletter" });
  await expect(opener).toHaveAttribute("aria-haspopup", "dialog");
  // No overlay markup arrives with the page.
  await expect(page.locator(".site-overlay-root")).toHaveCount(0);

  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Newsletter" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => focusInside(page, '[role="dialog"]')).toBe(true);
  expect(await scrollLocked(page)).toBe(true);
  // Tab goes round the overlay's controls and never leaves it.
  for (let step = 0; step < 5; step++) {
    await page.keyboard.press("Tab");
    expect(await focusInside(page, '[role="dialog"]')).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await scrollLocked(page)).toBe(false);

  // Its form sends with the overlay, and thanks the visitor in place.
  await opener.click();
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByRole("button", { name: "Subscribe" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({
    overlay: newsletter.id,
    answers: { email: "ada@example.com" },
  });
  await expect(dialog.getByText("Check your inbox")).toBeVisible();
  // Its close button closes it too.
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("a timed banner leaves the page usable and keeps to once a visit after a reload", async ({
  page,
}) => {
  const sale = overlay("promo", {
    id: "page_overlay_sale",
    name: "spring-sale",
    title: "Spring sale",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, delay: 1 },
      frequency: { cap: "session", days: 7 },
    }),
  });
  await visit(page, [sale]);
  await page.goto("/offers");
  const opener = page.getByRole("link", { name: "Get the newsletter" });
  await opener.focus();
  const banner = page.getByRole("region", { name: "Spring sale" });
  await expect(banner).toBeVisible({ timeout: 5_000 });
  // It arrives without taking focus or holding the page still.
  await expect(opener).toBeFocused();
  expect(await scrollLocked(page)).toBe(false);
  await banner.getByRole("button", { name: "Close" }).click();
  await expect(banner).toBeHidden();

  // When it showed is kept in this browser's storage, never in a cookie.
  const stored = await page.evaluate(
    (id) => localStorage.getItem(`site-overlay:${id}`),
    sale.id,
  );
  expect(JSON.parse(stored ?? "{}").at).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    "site-overlay",
  );

  // Once a visit: a reload doesn't show it again.
  await page.reload();
  await expect(opener).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(banner).toBeHidden();
});

test("heading to leave opens it on a computer, and never on a touch screen", async ({
  page,
}) => {
  const exit = overlay("newsletter", {
    id: "page_overlay_exit",
    name: "newsletter",
    title: "Before you go",
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, exitIntent: true },
      frequency: { cap: "always", days: 7 },
    }),
  });
  await visit(page, [exit]);
  await page.goto("/offers");
  await expect(
    page.getByRole("link", { name: "Get the newsletter" }),
  ).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Before you go" });
  // The pointer leaving through the top of the window, towards the tabs.
  const leave = () =>
    page.evaluate(() =>
      document.documentElement.dispatchEvent(
        new MouseEvent("mouseout", {
          bubbles: true,
          clientX: 300,
          clientY: 0,
          relatedTarget: null,
        }),
      ),
    );
  const fine = await page.evaluate(
    () => matchMedia("(hover: hover) and (pointer: fine)").matches,
  );
  if (fine) {
    // Moving about inside the page doesn't count.
    await page.mouse.move(300, 300);
    await page.mouse.move(300, 20);
    await page.waitForTimeout(800);
    await expect(dialog).toBeHidden();
    await expect(async () => {
      await leave();
      await expect(dialog).toBeVisible({ timeout: 300 });
    }).toPass({ timeout: 5_000 });
  } else {
    await page.waitForTimeout(1_500);
    await leave();
    await page.waitForTimeout(500);
    await expect(dialog).toBeHidden();
  }
});

/* Admin ----------------------------------------------------------------- */

async function admin(page: Page) {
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

function draftPage(id: string, slug: string, title: string, content: unknown) {
  return {
    id,
    slug,
    title,
    description: "",
    status: "draft" as const,
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: content as PageContent,
  };
}

/** Admin's stubbed overlays and pages; `state` holds what was saved. */
async function adminSite(page: Page) {
  await admin(page);
  const state = {
    created: null as unknown,
    overlays: [] as OverlaySummary[],
    overlay: draftPage(
      "page_ovl",
      "overlays/newsletter-signup",
      "Newsletter signup",
      overlayStarterContent("newsletter", {
        kind: "modal",
        title: "Newsletter signup",
        formId,
      }),
    ),
    home: draftPage("page_home", "home", "Home", starterPageContent("Home")),
  };
  const summary = (): OverlaySummary => ({
    id: state.overlay.id,
    name: "newsletter-signup",
    title: state.overlay.title,
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: now,
    settings: overlaySettingsOf(state.overlay.content),
  });
  await page.route("**/api/admin/overlays", (route) => {
    if (route.request().method() === "POST") {
      state.created = route.request().postDataJSON();
      state.overlays = [summary()];
      return route.fulfill({ status: 201, json: summary() });
    }
    return route.fulfill({ json: { overlays: state.overlays } });
  });
  await page.route("**/api/admin/forms", (route) =>
    route.fulfill({ json: { forms: [] } }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [state.home], folderPasswords: [] } }),
  );
  for (const key of ["overlay", "home"] as const)
    await page.route(`**/api/admin/pages/${state[key].id}`, (route) => {
      if (route.request().method() === "PATCH")
        state[key] = { ...state[key], ...route.request().postDataJSON() };
      return route.fulfill({ json: state[key] });
    });
  return state;
}

test("an admin starts a newsletter overlay from the list, at any width", async ({
  page,
}) => {
  const state = await adminSite(page);
  await page.goto("/admin/overlays");
  await expect(
    page.getByRole("heading", {
      name: "Pop up a signup, an offer or a notice",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "New overlay" }).first().click();
  await expect(page).toHaveURL(/\/admin\/overlays\/new$/);
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue("Newsletter signup");
  // An empty name is refused in place.
  await name.fill("");
  await page.getByRole("button", { name: "Create overlay" }).click();
  await expect(page.getByText("Name the overlay")).toBeVisible();
  await expect(name).toBeFocused();
  await name.fill("Newsletter signup");
  // A promotion is a banner; back to the newsletter, a modal.
  await page.getByRole("radio", { name: /Promotion/ }).click();
  await expect(page.getByRole("radio", { name: /Banner/ })).toBeChecked();
  await page.getByRole("radio", { name: /Newsletter signup/ }).click();
  await expect(page.getByRole("radio", { name: /Modal/ })).toBeChecked();
  await page.getByRole("button", { name: "Create overlay" }).click();
  await expect
    .poll(() => state.created)
    .toEqual({
      title: "Newsletter signup",
      kind: "modal",
      starter: "newsletter",
    });
  await expect(page).toHaveURL(/\/admin\/pages\/page_ovl\/edit$/);
});

test("an admin gives an overlay a timer and links a page's button to it", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  state.overlays = [
    {
      id: state.overlay.id,
      name: "newsletter-signup",
      title: "Newsletter signup",
      status: "published",
      hasUnpublishedChanges: false,
      publishedAt: now,
      updatedAt: now,
      settings: overlaySettingsOf(state.overlay.content),
    },
  ];
  const settings = () => overlaySettingsOf(state.overlay.content);

  await page.goto(`/admin/pages/${state.overlay.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(
    page.getByText("#overlay-newsletter-signup").first(),
  ).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Style" });
  // A timer: on after 5 seconds, then 8.
  await panel.getByRole("switch", { name: "After a delay" }).click();
  await expect.poll(() => settings()?.triggers.delay).toBe(5);
  const wait = panel.getByRole("textbox", { name: "Wait" });
  await wait.fill("8");
  await wait.press("Enter");
  await expect.poll(() => settings()?.triggers.delay).toBe(8);
  // A wrong number stays in the panel with why, and isn't saved.
  await wait.fill("900");
  await wait.press("Enter");
  await expect(
    panel.getByRole("alert").filter({ hasText: "Wait at most 600 seconds" }),
  ).toBeVisible();
  await expect(panel.getByText("Not saved yet")).toBeVisible();
  await page.waitForTimeout(600);
  expect(settings()?.triggers.delay).toBe(8);
  await wait.fill("8");
  await wait.press("Enter");

  // On the home page, its button opens the overlay.
  await page.goto(`/admin/pages/${state.home.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers
    .getByRole("button", { name: /^Button/ })
    .first()
    .click();
  await panel.getByRole("combobox", { name: "Link to: kind" }).click();
  await page.getByRole("option", { name: "Open an overlay" }).click();
  await panel.getByRole("combobox", { name: "Overlay to open" }).click();
  await page.getByRole("option", { name: "Newsletter signup" }).click();
  await expect
    .poll(() => state.home.content.cta?.props.href)
    .toBe("#overlay-newsletter-signup");
  // And back to an address.
  await panel.getByRole("combobox", { name: "Link to: kind" }).click();
  await page.getByRole("option", { name: "An address" }).click();
  await expect.poll(() => state.home.content.cta?.props.href).toBe("");
  expect(errors).toEqual([]);
});
