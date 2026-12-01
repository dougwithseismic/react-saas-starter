import { expect, type Page, test } from "@playwright/test";
import {
  countdownStart,
  type FormDefinition,
  type OverlaySettings,
  type OverlayStarter,
  overlaySettingsOf,
  overlayStarterContent,
  overlayStarterForm,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The overlay starter library (PRD 95, part A), against a stubbed API. An
// admin: the gallery groups starters by goal, and its search and Fits
// filter live in the URL. A visitor: NPS asks why according to the score,
// How did you hear about us? takes Other with a box, a content upgrade
// stands in the page right after the article, and a countdown ticks, while
// one whose time has passed stops its overlay showing. The server's side
// (drafts, forms, scores) is tested against a database in apps/server.
const now = "2026-12-01T10:00:00.000Z";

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

/**
 * A starter as the site gets it: for everyone, after a second, every time,
 * so a test sees it at once. `change` edits its layers.
 */
function starter(
  id: OverlayStarter,
  title: string,
  formId?: string,
  change?: (content: PageContent) => void,
): SiteOverlay {
  const content = overlayStarterContent(id, { title, formId });
  const start = overlaySettingsOf(content);
  if (!start || !content.ROOT) throw new Error("A starter has settings");
  const settings: OverlaySettings = {
    ...start,
    audience: { match: "all", conditions: [] },
    pages: { show: "all", include: [], exclude: [] },
    triggers: { ...noTriggers, delay: start.kind === "inline" ? null : 1 },
    frequency: { ...start.frequency, cap: "always", stopWhen: "never" },
  };
  content.ROOT.props = { ...content.ROOT.props, overlay: settings };
  change?.(content);
  return {
    id: `page_${id}`,
    name: id,
    title,
    settings,
    content,
    targeted: true,
  };
}

const node = (
  name: string,
  props: Record<string, unknown>,
  parent: string,
  nodes: string[] = [],
) => ({
  type: { resolvedName: name },
  isCanvas: nodes.length > 0 || name === "Section" || name === "Stack",
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

/** A post: its title, the article (a Stack drawn as <article>), then more. */
function postPage(): PageContent {
  // Current primitives carry a style (ones without are read as PRD 20 ones).
  const block = { desktop: { display: "block" } };
  const page = starterPageContent("Planning a launch");
  page.ROOT = { ...page.ROOT, nodes: ["hero", "post", "more"] } as never;
  Object.assign(page, {
    post: node("Section", { style: block }, "ROOT", ["column"]),
    column: node("Stack", { tag: "article", style: block }, "post", ["body"]),
    body: node(
      "Text",
      { text: "Start with the date, then work back.", tag: "p" },
      "column",
    ),
    more: node("Section", { style: block }, "ROOT", ["moreTitle"]),
    moreTitle: node("Text", { text: "More reading", tag: "h2" }, "more"),
  });
  return page as PageContent;
}

/** A visitor's stubbed site, with these forms; returns what was sent. */
async function visit(
  page: Page,
  {
    overlays = [],
    inPlace = [],
    content = starterPageContent("Offers"),
    forms = {},
  }: {
    overlays?: SiteOverlay[];
    inPlace?: SiteOverlay[];
    content?: PageContent;
    forms?: Record<string, FormDefinition>;
  },
) {
  const sent: { form: string; body: Record<string, unknown> }[] = [];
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
            content,
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          ...(overlays.length ? { overlays } : {}),
          ...(inPlace.length ? { inPlace } : {}),
        },
      }),
  );
  for (const [id, definition] of Object.entries(forms)) {
    await page.route(`**/api/forms/${id}`, (route) =>
      route.fulfill({
        json: {
          id,
          slug: id,
          status: "live",
          definition,
          turnstileSiteKey: null,
        },
      }),
    );
    await page.route(`**/api/forms/${id}/submissions`, (route) => {
      sent.push({ form: id, body: route.request().postDataJSON() });
      return route.fulfill({ json: { ok: true, id: `sub_${sent.length}` } });
    });
  }
  return sent;
}

const form = (id: OverlayStarter) => {
  const definition = overlayStarterForm(id);
  if (!definition) throw new Error(`${id} has a form`);
  return definition;
};

test("the gallery groups starters by goal, and its search and Fits filter live in the URL", async ({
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
    // Refused, so the test stays on the gallery.
    return route.fulfill({ status: 409, json: { error: "Not now" } });
  });

  await page.goto("/admin/overlays/new");
  const gallery = page.getByRole("region", { name: "Starting points" });
  const cards = gallery.getByRole("listitem");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(32);
  for (const goal of [
    "Grow your list",
    "Ask your visitors",
    "Convert",
    "Announce",
    "Engage",
    "Start blank",
  ])
    await expect(
      gallery.getByRole("heading", { name: goal, exact: true }),
    ).toBeVisible();

  // Search finds a starter by what it is, and keeps it in the URL.
  await page
    .getByRole("searchbox", { name: "Search starting points" })
    .fill("nps");
  await expect(page).toHaveURL(/q=nps/);
  await expect(cards.first()).toContainText("NPS survey");
  await expect(gallery).not.toContainText("Top bar");
  await page.reload();
  await expect(cards.first()).toContainText("NPS survey");

  // Fits keeps its label on a phone, and narrows to where it suits.
  await page.goto("/admin/overlays/new");
  const fits = page.getByRole("navigation", { name: "Fits" });
  await expect(fits.getByText("Fits", { exact: true })).toBeVisible();
  await fits.getByRole("link", { name: /^Articles and docs/ }).click();
  await expect(page).toHaveURL(/fit=articles/);
  await expect(gallery).toContainText("Content upgrade");
  await expect(gallery).not.toContainText("Scheduled maintenance");

  await page.getByRole("button", { name: "Use this: Content upgrade" }).click();
  await expect.poll(() => created).toEqual({ starter: "content-upgrade" });
  expect(errors).toEqual([]);
});

test("NPS asks why according to the score, and sends both answers", async ({
  page,
}) => {
  const nps = starter("nps", "NPS survey", "form_nps");
  const sent = await visit(page, {
    overlays: [nps],
    forms: { form_nps: form("nps") },
  });
  await page.goto("/offers");
  const box = page.locator(".site-overlay-box");
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(box.getByText("Got a moment?")).toBeVisible();
  const scale = box.getByRole("group", {
    name: "How likely are you to recommend us to a friend or colleague?",
  });
  // Eleven points, the ends named in words.
  await expect(scale.getByRole("radio")).toHaveCount(11);
  await expect(scale.getByRole("radio", { name: "0: Not likely" })).toHaveCount(
    1,
  );

  // A promoter is asked what they love; a detractor what would make it a 10.
  // Each point is a radio inside its label, which takes the tap.
  await scale.getByTitle("9 of 10", { exact: true }).click();
  await expect(scale.getByRole("radio", { name: "9 of 10" })).toBeChecked();
  await expect(box.getByLabel("What do you love most?")).toBeVisible();
  await expect(box.getByLabel("What would make it a 10?")).toHaveCount(0);
  await scale.getByTitle("6 of 10", { exact: true }).click();
  await expect(box.getByLabel("What do you love most?")).toHaveCount(0);
  await box.getByLabel("What would make it a 10?").fill("Faster exports");
  await box.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.body).toMatchObject({
    overlay: nps.id,
    answers: { recommend: 6, improve: "Faster exports" },
  });
  await expect(box.getByText("Thank you")).toBeVisible();
});

test("How did you hear about us? takes Other with a box, stored with its text", async ({
  page,
}) => {
  const heard = starter("heard-about", "How did you hear about us?", "form_hd");
  const sent = await visit(page, {
    overlays: [heard],
    forms: { form_hd: form("heard-about") },
  });
  await page.goto("/offers");
  const box = page.locator(".site-overlay-box");
  await expect(box).toBeVisible({ timeout: 5_000 });
  const choices = box.getByRole("group", {
    name: "How did you hear about us?",
  });
  await expect(
    choices.getByRole("radio", { name: /An AI assistant/ }),
  ).toHaveCount(1);
  const other = box.getByLabel("Other: tell us more");
  await expect(other).toHaveCount(0);
  // Picking Other shows its box, which takes the keyboard.
  await choices.locator("label", { hasText: /^Other$/ }).click();
  await expect(other).toBeFocused();
  await other.fill("A meetup in Leeds");
  await box.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.body).toMatchObject({
    answers: { heard_from: "other:A meetup in Leeds" },
  });
  await expect(box.getByText("Thanks for telling us")).toBeVisible();
});

test("a content upgrade stands in the page after the article, and sends from there", async ({
  page,
}) => {
  const upgrade = starter("content-upgrade", "Content upgrade", "form_up");
  const sent = await visit(page, {
    content: postPage(),
    inPlace: [upgrade],
    forms: { form_up: form("content-upgrade") },
  });
  await page.goto("/offers");
  const box = page.locator(".site-in-place .site-overlay-box");
  await expect(box).toBeVisible();
  // Part of the page: no dialog, no close button, and after the article,
  // before what follows it.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Close" })).toHaveCount(0);
  const order = await page.evaluate(() => {
    const article = document.querySelector("article");
    const placed = document.querySelector(".site-in-place");
    const more = [...document.querySelectorAll("h2")].find(
      (heading) => heading.textContent === "More reading",
    );
    if (!article || !placed || !more) return null;
    return {
      afterArticle: Boolean(
        article.compareDocumentPosition(placed) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      beforeMore: Boolean(
        placed.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    };
  });
  expect(order).toEqual({ afterArticle: true, beforeMore: true });
  // A draft keeps its words in braces for the admin to fill in.
  await expect(box).toContainText("Get {download} for this post");
  await box.getByLabel("Email").fill("reader@example.com");
  await box.getByRole("button", { name: "Send it to me" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.body).toMatchObject({
    overlay: upgrade.id,
    answers: { email: "reader@example.com" },
  });
  await expect(box.getByText("Check your inbox")).toBeVisible();
});

test("a countdown ticks in its overlay, and one whose time has passed stops it showing", async ({
  page,
}) => {
  const ended = starter(
    "limited-offer",
    "Ended offer",
    undefined,
    (content) => {
      for (const item of Object.values(content))
        if (item.type.resolvedName === "Countdown")
          item.props = { ...item.props, at: "2026-01-05T09:00" };
    },
  );
  await visit(page, { overlays: [ended] });
  await page.goto("/offers");
  await expect(page.getByRole("heading", { name: "Offers" })).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(page.locator(".site-overlay-box")).toHaveCount(0);

  // A starter's countdown has no time until the admin picks one.
  const live = starter(
    "limited-offer",
    "Limited offer",
    undefined,
    (content) => {
      for (const item of Object.values(content))
        if (item.type.resolvedName === "Countdown")
          item.props = { ...item.props, at: countdownStart(Date.now(), "UTC") };
    },
  );
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await visit(page, { overlays: [live] });
  await page.reload();
  const box = page.locator(".site-overlay-box");
  await expect(box).toBeVisible({ timeout: 5_000 });
  const clock = box.locator(".site-countdown");
  await expect(clock).toBeVisible();
  // A week to go, counting down each second.
  await expect(clock).not.toContainText("--");
  const first = await clock.innerText();
  await expect
    .poll(() => clock.innerText(), { timeout: 4_000 })
    .not.toBe(first);
});
