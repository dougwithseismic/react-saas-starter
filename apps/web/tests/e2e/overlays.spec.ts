import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  formQuestionCount,
  type OverlayChecks,
  type OverlaySettings,
  type OverlayStarter,
  type OverlaySummary,
  overlaySettingsOf,
  overlayStarterContent,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Overlays (PRD 79, part C; PRD 88), against a stubbed API. A visitor: a
// button opens one and Escape closes it, a timed banner keeps to its cap
// across a reload, a corner arrives without taking focus while a full
// screen is a modal dialog, and heading to leave opens one on a computer
// only. An admin: the gallery's filters live in the URL and Use this lands
// in the editor over a page; the frame's kind, backdrop and look change
// and undo; a form is made and shown in place, and publishes with the
// overlay; and the checks say when nothing can open it. The server's side
// is tested against a database in apps/server.
const now = "2026-11-30T10:00:00.000Z";
const formId = "form_news";

function definitionWith(successTitle: string): FormDefinition {
  return {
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
      successTitle,
    },
  };
}
const definition = definitionWith("Check your inbox");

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
  const content = overlayStarterContent(starter, { title, formId });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings = change(start);
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  return { id, name, title, settings, content, targeted: true };
}

const noTriggers: OverlaySettings["triggers"] = {
  load: false,
  exitIntent: false,
  delay: null,
  scroll: null,
  view: null,
  idle: null,
  visitPages: null,
  siteTime: null,
  click: null,
  afterForm: null,
  countries: [],
};
const often = (
  cap: OverlaySettings["frequency"]["cap"],
  days = 7,
): OverlaySettings["frequency"] => ({
  cap,
  days,
  closes: null,
  closeWait: null,
  stopWhen: "sent",
});
const newsletter = overlay("newsletter", {
  id: "page_overlay_news",
  name: "newsletter",
  title: "Newsletter",
  change: (settings) => ({ ...settings, triggers: noTriggers }),
});
/** A starter that opens itself after a second, every time. */
const timed = (
  starter: OverlayStarter,
  id: string,
  title: string,
  frequency: OverlaySettings["frequency"] = often("always"),
) =>
  overlay(starter, {
    id,
    name: id,
    title,
    change: (settings) => ({
      ...settings,
      triggers: { ...noTriggers, delay: 1 },
      frequency,
    }),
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
  const sale = timed("bottom-bar", "page_overlay_sale", "Spring sale", {
    ...often("session"),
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

test("a corner arrives without taking focus; a full screen is a modal dialog with focus inside", async ({
  page,
}) => {
  await visit(page, [timed("blank-corner", "page_overlay_corner", "Hello")]);
  await page.goto("/offers");
  const opener = page.getByRole("link", { name: "Get the newsletter" });
  await opener.focus();
  const corner = page.getByRole("region", { name: "Hello" });
  await expect(corner).toBeVisible({ timeout: 5_000 });
  await expect(page.locator(".site-overlay-root")).toHaveAttribute(
    "data-kind",
    "corner",
  );
  // The page stays as it was: focus where it was, scrolling free, no
  // backdrop, and the page around it still takes clicks.
  await expect(opener).toBeFocused();
  expect(await scrollLocked(page)).toBe(false);
  await expect(page.locator(".site-overlay-backdrop")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await corner.getByRole("button", { name: "Close" }).click();
  await expect(corner).toBeHidden();
  await expect(opener).toBeFocused();

  // A full screen takes over: a modal dialog with focus inside, the page
  // held still, until Escape.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await visit(page, [
    timed("blank-fullscreen", "page_overlay_full", "Big news"),
  ]);
  await page.reload();
  const takeover = page.getByRole("dialog", { name: "Big news" });
  await expect(takeover).toBeVisible({ timeout: 5_000 });
  await expect(takeover).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => focusInside(page, '[role="dialog"]')).toBe(true);
  expect(await scrollLocked(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(takeover).toBeHidden();
  expect(await scrollLocked(page)).toBe(false);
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
      frequency: often("always"),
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
  // Whatever the editor asks that these tests don't answer (comments,
  // presence, the schedule) finds nothing, as with no server at all. Routes
  // added later win over this one.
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
}

function draftPage(id: string, slug: string, title: string, content: unknown) {
  return {
    id,
    slug,
    title,
    description: "",
    status: "draft" as "draft" | "published",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: content as PageContent,
  };
}

function formDetail(
  id: string,
  name: string,
  status: "draft" | "live",
  draft: FormDefinition = definition,
): FormDetail {
  return {
    id,
    name,
    slug: id,
    status,
    unpublished: status === "draft",
    submissions: 0,
    newSubmissions: 0,
    lastSubmissionAt: null,
    updatedAt: now,
    publishedAt: status === "live" ? now : null,
    fields: formQuestionCount(draft),
    draft,
    published: status === "live" ? draft : null,
    screens: {},
    publishedScreens: null,
    layout: null,
    publishedLayout: null,
    pages: [],
  };
}

/** The Form block's props in some content. */
const formBlockProps = (content: PageContent) =>
  Object.values(content).find((node) => node.type.resolvedName === "Form")
    ?.props as { formId?: string } | undefined;

/** Admin's stubbed overlays, pages and forms; `state` holds what was saved. */
async function adminSite(
  page: Page,
  { triggers = true }: { triggers?: boolean } = {},
) {
  await admin(page);
  const content = overlayStarterContent("newsletter", {
    title: "Newsletter signup",
    formId,
  });
  if (!triggers && content.ROOT) {
    const settings = overlaySettingsOf(content);
    content.ROOT.props = {
      ...content.ROOT.props,
      overlay: settings && { ...settings, triggers: noTriggers },
    };
  }
  const state = {
    created: null as unknown,
    overlays: [] as OverlaySummary[],
    overlay: draftPage(
      "page_ovl",
      "overlays/newsletter-signup",
      "Newsletter signup",
      content,
    ),
    home: draftPage("page_home", "home", "Home", starterPageContent("Home")),
    pricing: draftPage(
      "page_pricing",
      "pricing",
      "Pricing",
      starterPageContent("Pricing"),
    ),
    forms: [formDetail(formId, "Newsletter", "live")],
    madeForm: null as unknown,
    savedFields: [] as string[],
    published: [] as string[],
    checks: { linked: false, missingTargets: [], forms: [] } as OverlayChecks,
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
    scheduledAt: null,
    goal: "announce",
    week: { shows: 0, conversions: 0 },
  });
  await page.route("**/api/admin/overlays", (route) => {
    if (route.request().method() === "POST") {
      state.created = route.request().postDataJSON();
      state.overlays = [summary()];
      return route.fulfill({ status: 201, json: summary() });
    }
    return route.fulfill({ json: { overlays: state.overlays } });
  });
  await page.route(
    `**/api/admin/overlays/${state.overlay.id}/checks`,
    (route) => route.fulfill({ json: state.checks }),
  );
  await page.route("**/api/admin/forms", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { name: string };
      state.madeForm = body;
      const made = formDetail(
        "form_new",
        body.name,
        "draft",
        definitionWith("You're on the list"),
      );
      state.forms.push(made);
      return route.fulfill({ status: 201, json: made });
    }
    return route.fulfill({ json: { forms: state.forms } });
  });
  await page.route(/\/api\/admin\/forms\/[^/]+(\/publish)?$/, (route) => {
    const url = new URL(route.request().url());
    const [, id, action] =
      url.pathname.match(/\/api\/admin\/forms\/([^/]+)(?:\/(\w+))?$/) ?? [];
    const form = state.forms.find((item) => item.id === id);
    if (!form) return route.fulfill({ status: 404, json: {} });
    if (route.request().method() === "PATCH") {
      const { draft } = route.request().postDataJSON() as {
        draft: FormDefinition;
      };
      Object.assign(form, { draft, fields: formQuestionCount(draft) });
      state.savedFields.push(draft.steps[0]?.fields[0]?.label ?? "");
    }
    if (action === "publish") {
      state.published.push(`form:${id}`);
      Object.assign(form, { status: "live", unpublished: false });
    }
    return route.fulfill({ json: form });
  });
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({
      json: { pages: [state.home, state.pricing], folderPasswords: [] },
    }),
  );
  for (const key of ["overlay", "home", "pricing"] as const) {
    await page.route(`**/api/admin/pages/${state[key].id}`, (route) => {
      if (route.request().method() === "PATCH")
        state[key] = { ...state[key], ...route.request().postDataJSON() };
      return route.fulfill({ json: state[key] });
    });
    await page.route(`**/api/admin/pages/${state[key].id}/publish`, (route) => {
      // Draft forms on it go live with it, in one call.
      const { forms = [] } = (route.request().postDataJSON() ?? {}) as {
        forms?: string[];
      };
      state.published.push(
        [`page:${state[key].id}`, ...forms.map((id) => `form:${id}`)].join("+"),
      );
      for (const form of state.forms)
        if (forms.includes(form.id))
          Object.assign(form, { status: "live", unpublished: false });
      state[key] = {
        ...state[key],
        status: "published",
        hasUnpublishedChanges: false,
        publishedAt: now,
      };
      return route.fulfill({ json: state[key] });
    });
  }
  return state;
}

test("an admin filters the gallery by its URL and starts from a card, at any width", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto("/admin/overlays");
  await expect(
    page.getByRole("heading", {
      name: "Pop up a signup, an offer or a notice",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "New overlay" }).first().click();
  await expect(page).toHaveURL(/\/admin\/overlays\/new$/);
  const cards = page
    .getByRole("region", { name: "Starting points" })
    .getByRole("listitem");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(12);

  // What it's for and how it shows are links that keep each other.
  const goal = page.getByRole("navigation", { name: "For" });
  const kind = page.getByRole("navigation", { name: "Shows as" });
  await goal.getByRole("link", { name: /^Grow your list/ }).click();
  await expect(page).toHaveURL(/goal=list/);
  await kind.getByRole("link", { name: /^Slide-in/ }).click();
  await expect(page).toHaveURL(/goal=list/);
  await expect(page).toHaveURL(/kind=drawer/);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Free guide");
  // The URL holds them across a reload.
  await page.reload();
  await expect(kind.getByRole("link", { name: /^Slide-in/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(kind.getByRole("link", { name: /^All/ })).not.toHaveAttribute(
    "aria-current",
  );
  await expect(cards).toHaveCount(1);
  // None of a kind for a goal says so, with a way back to them all.
  await goal.getByRole("link", { name: /^Ask/ }).click();
  await expect(page.getByText(/No starting point is both/)).toBeVisible();
  await page.getByRole("link", { name: "Show them all" }).click();
  await expect(page).toHaveURL(/\/admin\/overlays\/new$/);
  // The URL changes before the router settles: wait for the cleared filters
  // to show, as someone would, or a tap on Corner meanwhile is overtaken.
  await expect(page.getByText(/No starting point is both/)).toBeHidden();
  await expect(goal.getByRole("link", { name: /^All/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await kind.getByRole("link", { name: /^Corner/ }).click();
  await expect(page).toHaveURL(/kind=corner/);
  await expect(cards).toHaveCount(21);

  // The keyboard reaches Use this, and Enter makes it.
  const use = page.getByRole("button", { name: "Use this: Pricing nudge" });
  await use.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.created).toEqual({ starter: "pricing-nudge" });
  await expect(page).toHaveURL(/\/admin\/pages\/page_ovl\/edit/);
  // The editor shows it over a page of the site, as visitors meet it.
  const stage = page.locator(".page-editor-frame .site-overlay-root");
  await expect(stage).toHaveAttribute("data-stage", "true");
  await expect(stage.locator(".site-overlay-box")).toBeVisible();
  expect(errors).toEqual([]);
});

test("an admin changes the frame's kind, backdrop and look, and undoes it", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  const settings = () => overlaySettingsOf(state.overlay.content);
  await page.goto(`/admin/pages/${state.overlay.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");

  // Over the home page, dimmed by its backdrop, until a plain canvas.
  const stage = page.locator(".page-editor-frame .site-overlay-root");
  await expect(stage).toHaveAttribute("data-kind", "modal");
  await expect(stage.locator(".site-overlay-backdrop")).toBeVisible();
  const behind = page.getByRole("button", { name: /^Behind it: Home/ });
  await expect(behind).toBeVisible();
  await behind.click();
  await page.getByRole("option", { name: "Plain canvas" }).click();
  await expect(page).toHaveURL(/behind=none/);
  await expect(
    page.getByRole("button", { name: "Behind it: Plain canvas" }),
  ).toBeVisible();

  const layers = page.getByRole("navigation", { name: "Layers" });
  const panel = page.getByRole("complementary", { name: "Style" });
  await layers.getByRole("button", { name: /^Frame/ }).click();
  await panel.getByRole("tab", { name: "Overlay" }).click();
  // A corner: no backdrop, at its own place and width.
  await panel.getByRole("radio", { name: "Corner" }).click();
  await expect.poll(() => settings()?.kind).toBe("corner");
  await expect(stage).toHaveAttribute("data-kind", "corner");
  await expect(stage.locator(".site-overlay-backdrop")).toHaveCount(0);
  await expect(panel.getByRole("textbox", { name: "Width" })).toHaveValue(
    "360",
  );
  // Undo puts the modal back, saved.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(stage).toHaveAttribute("data-kind", "modal");
  await expect.poll(() => settings()?.kind).toBe("modal");
  // The backdrop, lighter.
  const opacity = panel.getByRole("textbox", { name: "Opacity" });
  await opacity.fill("30");
  await opacity.press("Enter");
  await expect.poll(() => settings()?.backdrop.opacity).toBe(30);

  // The frame's look, in Style.
  await panel.getByRole("tab", { name: "Style" }).click();
  const fill = panel.getByRole("textbox", { name: "Fill", exact: true });
  await fill.fill("#0f172a");
  await fill.press("Enter");
  await expect
    .poll(() => state.overlay.content.ROOT?.props.background)
    .toBe("#0f172a");
  await expect(stage.locator(".site-overlay-frame")).toHaveCSS(
    "background-color",
    "rgb(15, 23, 42)",
  );
  const radius = panel.getByRole("textbox", { name: /^Radius/ });
  await radius.fill("24");
  await radius.press("Enter");
  await expect
    .poll(() => JSON.stringify(state.overlay.content.ROOT?.props.style ?? {}))
    .toContain("24");
  expect(errors).toEqual([]);
});

test("the list's Publish checks the overlay and says why it didn't publish", async ({
  page,
}) => {
  const state = await adminSite(page);
  state.overlays = [
    {
      id: state.overlay.id,
      name: "newsletter-signup",
      title: "Newsletter signup",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null,
      updatedAt: now,
      settings: overlaySettingsOf(state.overlay.content),
      scheduledAt: null,
      goal: "announce",
      week: { shows: 0, conversions: 0 },
    },
  ];
  let tries = 0;
  await page.route(
    `**/api/admin/pages/${state.overlay.id}/publish`,
    (route) => {
      tries += 1;
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "CONFLICT",
            message: "The newsletter form was deleted. Choose another first.",
          },
        },
      });
    },
  );
  await page.goto("/admin/overlays");
  await page
    .getByRole("button", { name: "Actions for Newsletter signup" })
    .click();
  await page.getByRole("menuitem", { name: "Publish" }).click();
  await expect(
    page.getByText("The newsletter form was deleted. Choose another first."),
  ).toBeVisible();
  expect(tries).toBe(1);
  expect(state.published).toEqual([]);
});

test("the page behind follows the choice, from Home to Pricing and back", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto(`/admin/pages/${state.overlay.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  // The page behind is out of reach (aria-hidden), so it's found by markup.
  const behind = page.locator(".page-editor-frame [data-stage-behind]");
  const heading = behind.locator("h1");
  const choose = async (from: string, to: string) => {
    await page.getByRole("button", { name: `Behind it: ${from}` }).click();
    await page.getByRole("option", { name: new RegExp(`^${to}`) }).click();
    await expect(
      page.getByRole("button", { name: `Behind it: ${to}` }),
    ).toBeVisible();
  };
  await expect(behind).toHaveAttribute("data-stage-behind", state.home.id);
  await expect(heading).toHaveText("Home");
  await choose("Home", "Pricing");
  await expect(page).toHaveURL(/behind=page_pricing/);
  await expect(behind).toHaveAttribute("data-stage-behind", state.pricing.id);
  await expect(heading).toHaveText("Pricing");
  await choose("Pricing", "Home");
  await expect(behind).toHaveAttribute("data-stage-behind", state.home.id);
  await expect(heading).toHaveText("Home");
  await expect(behind).toHaveCount(1);
  // The overlay stays over it all along.
  await expect(
    page.locator(".page-editor-frame .site-overlay-box"),
  ).toBeVisible();
  expect(errors).toEqual([]);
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
      scheduledAt: null,
      goal: "announce",
      week: { shows: 0, conversions: 0 },
    },
  ];
  const settings = () => overlaySettingsOf(state.overlay.content);

  await page.goto(`/admin/pages/${state.overlay.id}/edit?section=opens`);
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
  await expect(panel.getByText("Not saved yet").first()).toBeVisible();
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

test("an admin makes a form in place, shows its Thank you screen and publishes it with the overlay", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto(`/admin/pages/${state.overlay.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  const panel = page.getByRole("complementary", { name: "Style" });
  await layers.getByRole("button", { name: /^Form/ }).click();

  // The picker: the site's forms, with their status and questions.
  await panel.getByRole("button", { name: "Form: Newsletter" }).click();
  await expect(
    page.getByRole("option", { name: /Newsletter.*Live.*1 question/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // New form: a draft named after the overlay, chosen at once.
  await panel.getByRole("button", { name: "New form" }).click();
  await expect
    .poll(() => state.madeForm)
    .toEqual({ name: "Newsletter signup", template: "email" });
  await expect
    .poll(() => formBlockProps(state.overlay.content)?.formId)
    .toBe("form_new");
  await expect(
    panel.getByRole("button", { name: "Form: Newsletter signup" }),
  ).toBeVisible();
  const stage = page.locator(".page-editor-frame .site-overlay-root");

  // Edit fields: the form's Form screen canvas in a sheet, saved as it
  // changes; Done shows the new draft on the overlay.
  await panel.getByRole("button", { name: "Edit fields" }).click();
  const sheet = page.getByRole("dialog", { name: "Newsletter signup" });
  await sheet.getByRole("button", { name: "Edit Email" }).click();
  const label = sheet
    .getByRole("complementary", { name: "Settings" })
    .getByRole("textbox", { name: "Label", exact: true });
  await expect(label).toHaveValue("Email");
  await label.fill("Your work email");
  await expect.poll(() => state.savedFields.at(-1)).toBe("Your work email");
  // Escape leaves the label, not the sheet; the page editor behind keeps
  // its own selection.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeVisible();
  await expect(label).not.toBeFocused();
  // A label left empty can't save: Done says so and stays open, until
  // asked to close without it.
  await label.fill("");
  await sheet.getByRole("button", { name: "Done" }).click();
  const unsaved = sheet.getByRole("alert").filter({ hasText: /lose them/ });
  await expect(unsaved).toBeVisible();
  await expect(
    unsaved.getByRole("button", { name: "Keep editing" }),
  ).toBeFocused();
  await unsaved.getByRole("button", { name: "Keep editing" }).click();
  await expect(unsaved).toBeHidden();
  await label.fill("Your work email");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(stage.getByLabel("Your work email")).toBeVisible();

  // Its Thank you screen, shown in the overlay, and back.
  await panel.getByRole("radio", { name: "Thank you" }).click();
  await expect(stage.getByText("Showing its Thank you screen")).toBeVisible();
  await expect(
    stage.getByRole("heading", { name: "You're on the list" }),
  ).toBeVisible();
  await stage.getByRole("button", { name: "Show the form" }).click();
  await expect(panel.getByRole("radio", { name: "Form" })).toBeChecked();
  await expect(stage.getByLabel("Your work email")).toBeVisible();

  // Publishing offers the draft form too.
  state.checks = {
    linked: false,
    missingTargets: [],
    forms: [{ id: "form_new", name: "Newsletter signup", status: "draft" }],
  };
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Publish “Newsletter signup”?",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", {
      name: /Publish the form “Newsletter signup” too/,
    }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Publish both" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => state.published)
    .toEqual([`page:${state.overlay.id}+form:form_new`]);
  expect(errors).toEqual([]);
});

test("publishing warns when nothing can open the overlay, and Fix goes there", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const state = await adminSite(page, { triggers: false });
  await page.goto(`/admin/pages/${state.overlay.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Nothing opens it yet/)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Publish anyway" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Fix" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/section=opens/);
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(
    panel.getByRole("switch", { name: "After a delay" }),
  ).toBeVisible();
  expect(state.published).toEqual([]);
});
