import { expect, type Page, test } from "@playwright/test";
import {
  type OverlayResults,
  type OverlaySettings,
  type OverlayStarter,
  type OverlaySummary,
  overlaySettingsOf,
  overlayStarterContent,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
  withOverlaySamples,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Overlays' results, management and reach (PRD 88, part C), against a
// stubbed API. An admin: cards with a picture, status, summary and last
// week, filtered and sorted in the URL; Pause (links open or not), Resume,
// Duplicate and Change link name; Test it makes a split test and opens the
// editor; the results page reads by day, trigger, page, device and source,
// in a window kept in the URL, with its CSV and its answers; the editor's
// Teaser screen. A viewer reads it all and changes nothing. A visitor: a
// paused overlay stops opening by itself while its link still opens it; a
// teaser stays after a close and opens it again, without taking focus; a
// French page asks for the French overlay. The server's side is tested
// against a database in apps/server.
const now = "2026-11-30T10:00:00.000Z";

/** A starter as an admin publishes it: its braces and links filled in. */
function filledIn(tree: PageContent): PageContent {
  const out = withOverlaySamples(tree);
  for (const node of Object.values(out))
    if (node.type.resolvedName === "Button" && node.props.href === "")
      node.props = { ...node.props, href: "/" };
  return out;
}

function content(
  starter: OverlayStarter,
  title: string,
  change: (settings: OverlaySettings) => OverlaySettings = (s) => s,
) {
  const tree = filledIn(overlayStarterContent(starter, { title }));
  const start = overlaySettingsOf(tree);
  if (!start || !tree.ROOT) throw new Error("A starter has settings");
  tree.ROOT.props = { ...tree.ROOT.props, overlay: change(start) };
  return tree;
}

/** A teaser canvas on the overlay's root: a pill with these words. */
function withTeaser(tree: PageContent, words: string): PageContent {
  const root = tree.ROOT;
  if (!root) throw new Error("No root");
  return {
    ...tree,
    ROOT: { ...root, linkedNodes: { teaser: "teaser_box" } },
    teaser_box: {
      type: { resolvedName: "Stack" },
      isCanvas: true,
      props: {
        style: {
          desktop: {
            paddingTop: 10,
            paddingBottom: 10,
            paddingLeft: 16,
            paddingRight: 16,
            borderRadius: 999,
            background: "#111111",
            color: "#ffffff",
          },
        },
      },
      displayName: "Teaser",
      custom: { displayName: "Teaser" },
      hidden: false,
      nodes: ["teaser_words"],
      linkedNodes: {},
      parent: "ROOT",
    },
    teaser_words: {
      type: { resolvedName: "Text" },
      isCanvas: false,
      props: { text: words },
      displayName: "Text",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "teaser_box",
    },
  };
}

const linkOnly: Partial<OverlaySettings["triggers"]> = {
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
};

/* Admin ----------------------------------------------------------------- */

type Overlay = OverlaySummary & { content: PageContent };

function overlayFixture(
  id: string,
  starter: OverlayStarter,
  title: string,
  extra: Partial<OverlaySummary> = {},
  change?: (settings: OverlaySettings) => OverlaySettings,
): Overlay {
  const tree = content(starter, title, change);
  return {
    id,
    name: id.replace(/^page_/, "").replaceAll("_", "-"),
    title,
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    settings: overlaySettingsOf(tree),
    scheduledAt: null,
    goal: "announce",
    week: { shows: 0, conversions: 0 },
    content: tree,
    ...extra,
  };
}

const results = (overlay: Overlay, days: number): OverlayResults => ({
  id: overlay.id,
  title: overlay.title,
  name: overlay.name,
  days,
  totals: { shows: 240, closes: 150, conversions: 18, rate: 0.075 },
  daily: Array.from({ length: days }, (_, index) => ({
    day: new Date(Date.UTC(2026, 10, 30 - (days - 1 - index)))
      .toISOString()
      .slice(0, 10),
    shows: index % 3 === 0 ? 12 : 6,
    closes: 4,
    conversions: index % 4 === 0 ? 2 : 0,
  })),
  triggers: [
    { key: "delay", shows: 200, conversions: 12 },
    { key: "click", shows: 40, conversions: 6 },
  ],
  pages: [
    { key: "/pricing", shows: 160, conversions: 14 },
    { key: "/", shows: 80, conversions: 4 },
  ],
  devices: [
    { key: "desktop", shows: 180, conversions: 15 },
    { key: "phone", shows: 60, conversions: 3 },
  ],
  sources: [
    { key: "search", shows: 120, conversions: 10 },
    { key: null, shows: 120, conversions: 8 },
  ],
  closes: [
    { how: "button", closes: 100 },
    { how: "escape", closes: 50 },
  ],
  forms: [{ id: "form_news", name: "Newsletter" }],
});

async function adminSite(
  page: Page,
  { role = "admin" as "admin" | "viewer" } = {},
) {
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
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  const state = {
    overlays: [
      overlayFixture("page_launch", "launch", "Spring launch", {
        week: { shows: 240, conversions: 18 },
        updatedAt: "2026-11-29T10:00:00.000Z",
      }),
      overlayFixture(
        "page_top_bar",
        "top-bar",
        "Launch week bar",
        { week: { shows: 900, conversions: 9 } },
        (settings) => ({ ...settings, paused: true, pausedLinks: "open" }),
      ),
      overlayFixture("page_corner", "blank-corner", "Corner hello", {
        status: "draft",
        publishedAt: null,
        goal: "convert",
      }),
    ],
    calls: [] as { method: string; path: string; body: unknown }[],
    resultsAsked: [] as string[],
  };
  const summaries = () =>
    state.overlays.map(({ content: _content, ...summary }) => summary);
  const find = (id: string) => state.overlays.find((item) => item.id === id);
  const setPaused = (id: string, paused: boolean, links = "open") => {
    const item = find(id);
    if (!item?.settings) return;
    item.settings = {
      ...item.settings,
      paused,
      pausedLinks: links as OverlaySettings["pausedLinks"],
    };
  };
  await page.route("**/api/admin/overlays", (route) =>
    route.fulfill({ json: { overlays: summaries() } }),
  );
  await page.route("**/api/admin/overlays/rules", (route) =>
    route.fulfill({
      json: {
        quiet: "off",
        minutes: 10,
        timeZone: "UTC",
        order: state.overlays.map((item) => item.id),
        updatedAt: null,
      },
    }),
  );
  await page.route(/\/api\/admin\/overlays\/page_[a-z_]+\//, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , , , id, action, more] = url.pathname.split("/");
    if (!id) return route.fallback();
    const body = request.postData() ? request.postDataJSON() : null;
    if (request.method() !== "GET")
      state.calls.push({ method: request.method(), path: action ?? "", body });
    const item = find(id);
    if (!item)
      return route.fulfill({
        status: 404,
        json: { error: "That overlay doesn't exist" },
      });
    const { content: _content, ...summary } = item;
    if (action === "pause") {
      setPaused(id, true, (body as { links?: string })?.links ?? "open");
      return route.fulfill({ json: { ...summary, settings: item.settings } });
    }
    if (action === "resume") {
      setPaused(id, false);
      return route.fulfill({ json: { ...summary, settings: item.settings } });
    }
    if (action === "duplicate") {
      const copy = {
        ...item,
        id: `${item.id}_copy`,
        name: `${item.name}-copy`,
        title: `${item.title} (copy)`,
        status: "draft" as const,
        publishedAt: null,
        week: { shows: 0, conversions: 0 },
      };
      state.overlays.push(copy);
      const { content: _c, ...copySummary } = copy;
      return route.fulfill({ status: 201, json: copySummary });
    }
    if (action === "links")
      return route.fulfill({
        json: {
          pages: [
            {
              id: "page_pricing",
              title: "Pricing",
              path: "/pricing",
              draft: true,
              live: true,
            },
          ],
          elsewhere: [
            { id: "exp_hero", kind: "test", title: "Hero test on Home" },
          ],
        },
      });
    if (action === "name") {
      item.name = (body as { name: string }).name;
      const { content: _c, ...renamed } = item;
      return route.fulfill({
        json: {
          overlay: renamed,
          rewritten: [{ id: "page_pricing", title: "Pricing" }],
          publish: [{ id: "page_pricing", title: "Pricing" }],
          relinked: [
            { id: "exp_hero", kind: "test", title: "Hero test on Home" },
          ],
        },
      });
    }
    if (action === "results" && !more) {
      const days = Number(url.searchParams.get("days") ?? 30);
      state.resultsAsked.push(String(days));
      if (id === "page_corner")
        return route.fulfill({
          json: {
            ...results(item, days),
            totals: { shows: 0, closes: 0, conversions: 0, rate: 0 },
            daily: [],
            triggers: [],
            pages: [],
            devices: [],
            sources: [],
            closes: [],
            forms: [],
          },
        });
      return route.fulfill({ json: results(item, days) });
    }
    if (action === "test")
      return route.fulfill({
        status: 201,
        json: {
          experiment: { id: "exp_launch", name: "Spring launch overlay test" },
        },
      });
    return route.fallback();
  });
  await page.route(/\/api\/admin\/pages\/page_[a-z_]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    const item = state.overlays.find((each) => each.id === id);
    if (!item) return route.fallback();
    return route.fulfill({
      json: {
        id: item.id,
        slug: `overlays/${item.name}`,
        title: item.title,
        description: "",
        status: item.status,
        hasUnpublishedChanges: item.hasUnpublishedChanges,
        publishedAt: item.publishedAt,
        updatedAt: item.updatedAt,
        updatedBy: "user_e2e",
        content: item.content,
      },
    });
  });
  return state;
}

const cards = (page: Page) =>
  page.getByRole("list", { name: "Overlays" }).locator(":scope > li");

test("cards show each overlay's picture, status, summary and week; filters and sort live in the URL", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await adminSite(page);
  await page.goto("/admin/overlays");
  await expect(cards(page)).toHaveCount(3);
  const launch = page.getByRole("listitem", {
    name: "Spring launch",
    exact: true,
  });
  await expect(launch.getByText("Live", { exact: true })).toBeVisible();
  await expect(launch).toContainText("240 shows");
  await expect(launch).toContainText("7.5% acted");
  // Its picture is drawn from its draft.
  await expect(
    launch.getByText("Meet Projects", { exact: true }),
  ).toBeAttached();
  const bar = page.getByRole("listitem", {
    name: "Launch week bar",
    exact: true,
  });
  await expect(bar.getByText("Paused", { exact: true })).toBeVisible();
  await expect(bar).toContainText("Paused: opens only from its link");
  const corner = page.getByRole("listitem", {
    name: "Corner hello",
    exact: true,
  });
  await expect(corner.getByText("Draft", { exact: true })).toBeVisible();
  await expect(corner).toContainText("No shows in the last 7 days");
  await expect(
    launch.getByRole("link", { name: "Results for Spring launch" }),
  ).toHaveAttribute("href", "/admin/overlays/page_launch");

  // Status, in the URL.
  const status = page.getByRole("navigation", { name: "Status" });
  await status.getByRole("link", { name: /^Paused/ }).click();
  await expect(page).toHaveURL(/status=paused/);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAccessibleName("Launch week bar");
  await status.getByRole("link", { name: /^All/ }).click();
  await expect(cards(page)).toHaveCount(3);

  // Kind.
  await page.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: "Corner" }).click();
  await expect(page).toHaveURL(/kind=corner/);
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(cards(page)).toHaveCount(3);

  // Sort: most shown first; priority order can't be changed while sorted.
  await page.getByRole("combobox", { name: "Sort by" }).click();
  await page.getByRole("option", { name: "Most shown" }).click();
  await expect(page).toHaveURL(/sort=shows/);
  await expect(cards(page).first()).toHaveAccessibleName("Launch week bar");
  await expect(page.getByRole("button", { name: /: priority / })).toHaveCount(
    0,
  );

  // A search that matches nothing says so, with a way back.
  await page.goto("/admin/overlays?q=zzz");
  await expect(page.getByText("No overlays match.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(cards(page)).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("an admin pauses with links off, resumes, duplicates and changes the link name", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto("/admin/overlays");
  const launch = page.getByRole("listitem", {
    name: "Spring launch",
    exact: true,
  });

  // Pause: links off.
  await launch.getByRole("button", { name: "Pause Spring launch" }).click();
  const pause = page.getByRole("dialog", { name: "Pause “Spring launch”?" });
  await pause.getByRole("radio", { name: /Nothing opens it/ }).click();
  await pause.getByRole("button", { name: "Pause overlay" }).click();
  await expect(pause).toBeHidden();
  expect(state.calls.at(-1)).toEqual({
    method: "POST",
    path: "pause",
    body: { links: "off" },
  });
  await expect(launch.getByText("Paused", { exact: true })).toBeVisible();
  await expect(launch).toContainText("Paused: nothing opens it");

  // Resume, at once.
  await launch.getByRole("button", { name: "Resume Spring launch" }).click();
  await expect(launch.getByText("Live", { exact: true })).toBeVisible();
  expect(state.calls.at(-1)?.path).toBe("resume");

  // Duplicate: a draft copy joins the list.
  await launch
    .getByRole("button", { name: "Actions for Spring launch" })
    .click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(
    page.getByRole("listitem", { name: "Spring launch (copy)", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Made “Spring launch (copy)” as a draft"),
  ).toBeVisible();

  // Change the link name: what links to it, then what to publish. A page
  // test has no publish step, so it follows at once.
  await launch
    .getByRole("button", { name: "Actions for Spring launch" })
    .click();
  await page.getByRole("menuitem", { name: "Change link name…" }).click();
  const rename = page.getByRole("dialog", { name: "Change the link name" });
  await expect(
    rename.getByRole("list", { name: "Linked from" }).getByText("Pricing"),
  ).toBeVisible();
  await expect(
    rename
      .getByRole("list", { name: "Tests and audiences" })
      .getByText("Hero test on Home"),
  ).toBeVisible();
  const field = rename.getByRole("textbox", { name: "Link name" });
  await field.fill("Spring Sale");
  await expect(field).toHaveValue("spring-sale");
  await rename.getByRole("button", { name: "Change link name" }).click();
  const done = page.getByRole("dialog", {
    name: "It opens with #overlay-spring-sale now",
  });
  await expect(
    done.getByRole("list", { name: "To publish" }).getByText("Pricing"),
  ).toBeVisible();
  await expect(
    done.getByRole("list", { name: "Relinked" }).getByText("Hero test on Home"),
  ).toBeVisible();
  expect(state.calls.at(-1)).toEqual({
    method: "PUT",
    path: "name",
    body: { name: "spring-sale" },
  });
  await done.getByRole("button", { name: "Done" }).click();
  await expect(launch).toContainText("#overlay-spring-sale");
  expect(errors).toEqual([]);
});

test("Test it makes a split test with the overlay's goal and opens the editor", async ({
  page,
}) => {
  const state = await adminSite(page);
  await page.goto("/admin/overlays");
  const launch = page.getByRole("listitem", {
    name: "Spring launch",
    exact: true,
  });
  await launch
    .getByRole("button", { name: "Actions for Spring launch" })
    .click();
  await page.getByRole("menuitem", { name: "Test it…" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Test “Spring launch” against a new version?",
  });
  await expect(confirm).toContainText("Acted on this overlay");
  await confirm.getByRole("button", { name: "Make split test" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_launch\/edit/);
  expect(state.calls.at(-1)?.path).toBe("test");
  await expect(page.getByText(/Split test made/)).toBeVisible();
});

test("the results page reads by day, trigger, page, device and source, in a window kept in the URL", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  await page.goto("/admin/overlays/page_launch");
  await expect(
    page.getByRole("heading", { name: "Results: Spring launch" }),
  ).toBeVisible();
  await expect(page.getByText("240", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("7.5%", { exact: true }).first()).toBeVisible();

  const opened = page.getByRole("region", { name: "What opened it" });
  await expect(
    opened.getByRole("row", { name: /A delay 200 12 6\.0%/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Pages" }).getByRole("row", {
      name: /\/pricing 160 14/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Devices" }).getByRole("row", {
      name: /Computer 180 15/,
    }),
  ).toBeVisible();
  const sources = page.getByRole("region", {
    name: "Where visitors came from",
  });
  await expect(
    sources.getByRole("row", { name: /Search 120 10/ }),
  ).toBeVisible();
  await expect(
    sources.getByRole("row", { name: /Not recorded 120 8/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "How it was closed" }).getByRole("row", {
      name: /Close button 100 67%/,
    }),
  ).toBeVisible();
  // Its form's answers: the inbox, filtered to this overlay.
  await expect(
    page.getByRole("link", { name: "Answers from this overlay" }),
  ).toHaveAttribute(
    "href",
    "/admin/forms/form_news?tab=submissions&overlay=page_launch",
  );
  const csv = page.getByRole("link", { name: /Export CSV/ });
  await expect(csv).toHaveAttribute(
    "href",
    "/api/admin/overlays/page_launch/results/export?days=30",
  );

  // 7 days: in the URL, asked for, and the CSV follows.
  await page
    .getByRole("radiogroup", { name: "Window" })
    .getByRole("radio", { name: "7 days" })
    .click();
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => state.resultsAsked.includes("7")).toBe(true);
  await expect(csv).toHaveAttribute("href", /days=7$/);

  // One with nothing yet says so.
  await page.goto("/admin/overlays/page_corner");
  await expect(page.getByText("No shows in the last 30 days")).toBeVisible();
  await expect(
    page.getByText("It has no form, so there are no answers to show."),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("results that fail to load offer Try again; one that doesn't exist says so", async ({
  page,
}) => {
  await adminSite(page);
  let fail = true;
  await page.route("**/api/admin/overlays/page_launch/results?*", (route) =>
    fail
      ? route.fulfill({ status: 500, json: { error: "Broken" } })
      : route.fallback(),
  );
  await page.goto("/admin/overlays/page_launch");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(
    page.getByRole("region", { name: "What opened it" }),
  ).toBeVisible();
  await page.goto("/admin/overlays/page_missing");
  await expect(page.getByText("That overlay doesn't exist")).toBeVisible();
});

test("a viewer reads the cards and results, with nothing to change", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await adminSite(page, { role: "viewer" });
  await page.goto("/admin/overlays");
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^Pause / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Resume / })).toHaveCount(0);
  await page
    .getByRole("listitem", { name: "Spring launch", exact: true })
    .getByRole("button", { name: "Actions for Spring launch" })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Open in the editor",
    "See results",
    "Copy link to open it",
  ]);
  await page.keyboard.press("Escape");
  await page.goto("/admin/overlays/page_launch");
  await expect(
    page.getByRole("region", { name: "What opened it" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pause / })).toHaveCount(0);
  // The export carries people whole, so the demo gets a disabled button that
  // says why instead of a download the server refuses (PRD 114).
  await expect(page.getByRole("link", { name: /Export CSV/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Export CSV/ })).toBeDisabled();
  await expect(
    page
      .locator('[data-export="read-only"]')
      .getByText(/Only admins can export/),
  ).toBeAttached();
  expect(errors).toEqual([]);
});

/* Visitors -------------------------------------------------------------- */

function offersPage(href: string): PageContent {
  const tree = starterPageContent("Offers");
  tree.open = {
    type: { resolvedName: "Button" },
    isCanvas: false,
    props: { label: "See the offer", href, variant: "accent" },
    displayName: "Button",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  tree.hero?.nodes.push("open");
  return tree;
}

async function visit(
  page: Page,
  overlays: SiteOverlay[],
  {
    language,
    href = "#overlay-offer",
  }: { language?: string; href?: string } = {},
) {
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
            content: offersPage(href),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          overlays,
          ...(language ? { language, path: `/${language}/offers` } : {}),
        },
      }),
  );
}

function siteOverlay(
  id: string,
  title: string,
  change: (settings: OverlaySettings) => OverlaySettings,
  teaser?: string,
): SiteOverlay {
  const tree = content("launch", title, (settings) =>
    change({
      ...settings,
      triggers: { ...settings.triggers, ...linkOnly },
      frequency: { ...settings.frequency, cap: "always" },
    }),
  );
  const full = teaser ? withTeaser(tree, teaser) : tree;
  const settings = overlaySettingsOf(full);
  if (!settings) throw new Error("No settings");
  return {
    id,
    name: "offer",
    title,
    settings,
    content: full,
    targeted: true,
  };
}

test("a paused overlay stops opening by itself; its link still opens it", async ({
  page,
}) => {
  const paused = siteOverlay("page_offer", "Spring offer", (settings) => ({
    ...settings,
    triggers: { ...settings.triggers, delay: 1 },
    paused: true,
    pausedLinks: "open",
  }));
  await visit(page, [paused]);
  await page.goto("/offers");
  const dialog = page.getByRole("dialog", { name: "Spring offer" });
  await page.waitForTimeout(2_000);
  await expect(dialog).toBeHidden();
  await page.getByRole("link", { name: "See the offer" }).click();
  await expect(dialog).toBeVisible();
});

test("a teaser stays after a close, opens it again and never takes focus by itself", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const offer = siteOverlay(
    "page_offer",
    "Spring offer",
    (settings) => ({
      ...settings,
      teaser: { on: true, position: "bottom-left" },
    }),
    "10% off today",
  );
  await visit(page, [offer]);
  await page.goto("/offers");
  const opener = page.getByRole("link", { name: "See the offer" });
  const teaser = page.getByRole("button", { name: "10% off today" });
  // Nothing until it's been closed.
  await expect(opener).toBeVisible();
  await expect(teaser).toHaveCount(0);

  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Spring offer" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // The teaser arrives in its corner; focus goes back to the link.
  await expect(teaser).toBeVisible();
  await expect(teaser).toHaveAttribute("aria-haspopup", "dialog");
  await expect(opener).toBeFocused();
  const box = await teaser.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.x < viewport.width / 2).toBe(true);
  expect(box && viewport && box.y > viewport.height / 2).toBe(true);

  // It opens the overlay again, out of sight meanwhile, and focus comes back.
  await teaser.click();
  await expect(dialog).toBeVisible();
  await expect(teaser).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(teaser).toBeVisible();
  await expect(teaser).toBeFocused();

  // It stays for the visit, across a reload, until it's hidden.
  await page.reload();
  await expect(teaser).toBeVisible();
  await expect(teaser).not.toBeFocused();
  await page
    .getByRole("button", { name: 'Hide "Spring offer" for now' })
    .click();
  await expect(teaser).toHaveCount(0);
  await page.reload();
  await expect(opener).toBeVisible();
  await expect(teaser).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a teaser honours reduced motion and goes once the overlay is acted on", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const offer = siteOverlay(
    "page_offer",
    "Spring offer",
    (settings) => ({
      ...settings,
      teaser: { on: true, position: "top-right" },
    }),
    "Open the offer",
  );
  await visit(page, [offer]);
  await page.goto("/offers");
  await page.getByRole("link", { name: "See the offer" }).click();
  const dialog = page.getByRole("dialog", { name: "Spring offer" });
  await dialog.getByRole("link", { name: "Maybe later" }).click();
  const teaser = page.getByRole("button", { name: "Open the offer" });
  await expect(teaser).toBeVisible();
  const moves = await page
    .locator(".site-overlay-teaser")
    .evaluate((element) => getComputedStyle(element).animationName);
  expect(moves).toBe("site-overlay-fade");
  // Acting on it (a link that leads somewhere) ends its teaser.
  await teaser.click();
  await dialog
    .getByRole("link", { name: "See what's new" })
    .evaluate((link) => {
      link.addEventListener("click", (event) => event.preventDefault(), {
        once: true,
      });
      (link as HTMLElement).click();
    });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(teaser).toHaveCount(0);
});

test("a French page asks for the overlay a link opens in French", async ({
  page,
}) => {
  const asked: string[] = [];
  await visit(page, [], { language: "fr", href: "#overlay-offer" });
  await page.route("**/api/site/overlays/offer*", (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      json: siteOverlay(
        "page_offer",
        "Offre de printemps",
        (settings) => settings,
      ),
    });
  });
  await page.goto("/fr/offers");
  await page.getByRole("link", { name: "See the offer" }).click();
  await expect(
    page.getByRole("dialog", { name: "Offre de printemps" }),
  ).toBeVisible();
  expect(
    asked.some((url) => new URL(url).searchParams.get("language") === "fr"),
  ).toBe(true);
});

/* The editor's Teaser screen ---------------------------------------------- */

test("an admin turns on a teaser and designs it on its own screen", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Style panel needs a wide screen",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await adminSite(page);
  let saved: PageContent | null = null;
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_launch", (route) => {
    const request = route.request();
    const item = state.overlays[0];
    if (!item) return route.fallback();
    if (request.method() === "PATCH") {
      const body = request.postDataJSON() as { content?: PageContent };
      if (body.content) {
        saved = body.content;
        item.content = body.content;
      }
    }
    return route.fulfill({
      json: {
        id: item.id,
        slug: `overlays/${item.name}`,
        title: item.title,
        description: "",
        status: "draft",
        hasUnpublishedChanges: true,
        publishedAt: null,
        updatedAt: now,
        updatedBy: "user_e2e",
        content: item.content,
      },
    });
  });
  await page.goto("/admin/pages/page_launch/edit?section=teaser");
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await panel.getByRole("switch", { name: "Show a teaser" }).click();
  await expect(page).toHaveURL(/screen=teaser/);
  const canvas = page.locator(".page-editor-frame");
  await expect(canvas.getByText("Open the offer")).toBeVisible();
  await expect(canvas.getByText("Meet Projects", { exact: true })).toBeHidden();
  // The canvas toolbar switches screens.
  const screens = page.getByRole("group", { name: "Screen" });
  await screens.getByRole("button", { name: "Overlay" }).click();
  await expect(page).not.toHaveURL(/screen=teaser/);
  await expect(
    canvas.getByText("Meet Projects", { exact: true }),
  ).toBeVisible();
  await expect(canvas.getByText("Open the offer")).toBeHidden();
  await screens.getByRole("button", { name: "Teaser" }).click();
  await expect(canvas.getByText("Open the offer")).toBeVisible();
  // It saves with the draft: the setting and its canvas.
  await expect
    .poll(() => {
      const root = (saved as PageContent | null)?.ROOT as
        | {
            props?: { overlay?: OverlaySettings };
            linkedNodes?: Record<string, string>;
          }
        | undefined;
      return [
        root?.props?.overlay?.teaser.on,
        Boolean(root?.linkedNodes?.teaser),
      ];
    })
    .toEqual([true, true]);
  expect(errors).toEqual([]);
});
