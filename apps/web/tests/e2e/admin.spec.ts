import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { starterPageContent } from "@repo/contracts";

// The API is stubbed: these runs prove the admin screens and the editor.
// Authorization, validation and publishing are tested against a database in
// apps/server.
const now = "2026-11-20T10:00:00.000Z";
// A 1×1 PNG, for images the page shows.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});

async function signedIn(page: BrowserPage, role: "user" | "admin") {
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
}

const overview = {
  users: 12,
  admins: 1,
  newUsers30d: 3,
  organisations: 4,
  activeSubscriptions: 2,
  pastDueSubscriptions: 0,
  affiliates: 1,
  pendingApplications: 0,
  pages: 1,
  publishedPages: 0,
};

test("someone who isn't an admin is told so", async ({ page }) => {
  await signedIn(page, "user");
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Admins only" }),
  ).toBeVisible();
});

test("the admin sidebar groups its sections, folds a group away and opens site settings into its pages", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The sidebar shows on wide screens; phones switch sections from the menu",
  );
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: { ...overview, pendingProposals: 2 } }),
  );
  await page.route("**/api/admin/site/redirects*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/site/redirect-rules"),
    (route) => route.fulfill({ json: { redirects: [] } }),
  );
  await page.goto("/admin/site/redirects");

  const nav = page.getByRole("navigation", { name: "Admin sections" });
  for (const group of ["Site", "SEO", "Growth", "Customers", "Settings"])
    await expect(nav.getByRole("button", { name: group })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  // Site settings is open into its pages, with the one showing marked, and
  // only that one: not Overview, Site settings or General above it.
  await expect(nav.getByRole("link", { name: "Redirects" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Renamed pages" }),
  ).toBeVisible();
  await nav.getByRole("link", { name: "Custom code" }).click();
  await expect(page).toHaveURL(/\/admin\/site\/code$/);
  if (testInfo.project.name === "desktop")
    await page.screenshot({ path: testInfo.outputPath("admin-sidebar.png") });

  // A folded group keeps the section you're in and says what's waiting.
  const settings = nav.getByRole("button", { name: /^Settings/ });
  await settings.click();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(settings).toContainText("2");
  await expect(nav.getByRole("link", { name: "Integrations" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Site settings" })).toBeVisible();
  await nav.getByRole("button", { name: "Customers" }).click();
  await expect(nav.getByRole("link", { name: /^Users/ })).toHaveCount(0);

  // This browser remembers what it folded.
  await page.reload();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: /^Users/ })).toHaveCount(0);
  await nav.getByRole("button", { name: "Customers" }).click();
  await expect(nav.getByRole("link", { name: /^Users/ })).toBeVisible();
});

test("an admin searches users and changes a role", async ({ page }) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/analytics/first-touch*", (route) =>
    route.fulfill({ json: { firstTouch: null } }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/admin/experiments/dashboard", (route) =>
    route.fulfill({
      json: {
        days: [],
        activity: [],
        counts: { draft: 0, running: 0, paused: 0, completed: 0 },
        record: { completed: 0, shipped: 0 },
        experiments: [],
      },
    }),
  );
  const ada = {
    id: "user_ada",
    name: "Ada Lovelace",
    email: "ada@example.com",
    emailVerified: true,
    role: "user",
    banned: false,
    createdAt: now,
    organisations: 1,
  };
  let role = "user";
  const searches: (string | null)[] = [];
  await page.route("**/api/admin/users?*", (route) => {
    searches.push(new URL(route.request().url()).searchParams.get("q"));
    return route.fulfill({
      json: { users: [{ ...ada, role }], total: 1, page: 1, pageSize: 50 },
    });
  });
  await page.route(`**/api/admin/users/${ada.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      expect(route.request().postDataJSON()).toEqual({ role: "admin" });
      role = "admin";
    }
    return route.fulfill({
      json: {
        ...ada,
        role,
        memberships: [
          {
            organisationId: "org_1",
            name: "Analytical",
            slug: "analytical",
            role: "owner",
          },
        ],
        activeSessions: 1,
        lastSeenAt: now,
        banReason: null,
        banExpires: null,
        twoFactorEnabled: false,
        passkeys: 0,
        sessions: [],
      },
    });
  });

  await page.goto("/admin");
  await expect(page.getByRole("link", { name: /Users/ })).toBeVisible();
  await page.getByRole("link", { name: /Users/ }).click();
  await page.getByPlaceholder("Search").fill("ada");
  await expect.poll(() => searches.at(-1)).toBe("ada");
  await page.getByRole("row", { name: /Ada Lovelace/ }).click();
  await expect(page).toHaveURL(/selected=user_ada/);
  await expect(page.getByText("Analytical")).toBeVisible();
  // Every role's name fits its button, the content editor's too.
  for (const name of ["User", "Viewer", "Content editor", "Admin"]) {
    const radio = page.getByRole("radio", { name, exact: true });
    await expect(radio).toBeVisible();
    expect(
      await radio.evaluate((item) => item.scrollWidth <= item.clientWidth),
      `"${name}" fits`,
    ).toBe(true);
  }
  await page.getByRole("radio", { name: "Admin" }).click();
  await expect.poll(() => role).toBe("admin");
});

test("an admin edits a page in place, it saves itself, and publishes", async ({
  page,
}) => {
  await signedIn(page, "admin");
  let draft = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Pricing"),
  };
  const summary = () => {
    const { description: _d, content: _c, ...rest } = draft;
    return rest;
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [summary()] } }),
  );
  const saves: unknown[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body, hasUnpublishedChanges: true };
    }
    return route.fulfill({ json: draft });
  });
  await page.route(`**/api/admin/pages/${draft.id}/publish`, (route) => {
    draft = {
      ...draft,
      status: "published",
      hasUnpublishedChanges: false,
      publishedAt: now,
    };
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const heading = page.locator('h1[data-block="text"]');
  await expect(heading).toHaveText("Pricing");
  await expect(page.getByRole("status")).toHaveText("Saved");

  // Double-click to type into the heading. In a heading Shift+Enter breaks
  // the line and Enter finishes, as Escape or clicking away does.
  const texts = () =>
    Object.values(
      (
        saves.at(-1) as {
          content: Record<string, { props: { text?: string } }>;
        }
      ).content,
    ).map((node) => node.props.text);
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Simple");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("pricing");
  await page.keyboard.press("Enter");
  await expect(heading).not.toHaveAttribute("contenteditable");
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  await expect.poll(texts).toContain("Simple\npricing");
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Simple pricing");
  await page.keyboard.press("Enter");
  await expect(heading).toHaveText("Simple pricing");
  await expect.poll(texts).toContain("Simple pricing");
  await expect(page.getByRole("status")).toHaveText("Saved");

  // The layer tree selects; the style panel edits the selection. Both panels
  // need a wide screen, as in Framer.
  if (test.info().project.name === "desktop") {
    await page.getByRole("tab", { name: "Layers" }).click();
    await page
      .getByRole("navigation", { name: "Layers" })
      .getByRole("button", { name: /^Button/ })
      .click();
    await page.getByLabel("Label").fill("Start free");
    await page.getByLabel("Label").blur();
    // The label rolls on hover over a copy hidden from readers.
    await expect(page.locator('[data-block="button"]')).toHaveAccessibleName(
      "Start free",
    );
  }

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "View live" })).toHaveAttribute(
    "href",
    "/pricing",
  );
});

test("an admin gives a page its own share image and keeps it out of search engines (PRD 80)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The page's settings are in the wide editor's panel");
  await signedIn(page, "admin");
  let draft = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Pricing"),
    headCode: "",
    shareImage: "",
    noindex: false,
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  const saves: unknown[] = [];
  // Each save names the draft it was made over.
  const bases: unknown[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const { baseUpdatedAt, ...change } = route.request().postDataJSON();
      saves.push(change);
      bases.push(baseUpdatedAt);
      draft = { ...draft, ...change, hasUnpublishedChanges: true };
    }
    return route.fulfill({ json: draft });
  });

  await page.route("https://cdn.example.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(
    panel.getByText("None: links use the site's share image"),
  ).toBeVisible();

  // An address that can't be shared is refused before it's saved.
  const image = panel.getByLabel("Share image", { exact: true });
  await image.fill("http://cdn.example.com/card.png");
  await image.blur();
  await expect(panel.getByText(/Use an https:\/\/ address/)).toBeVisible();
  expect(saves).toEqual([]);

  await image.fill("https://cdn.example.com/card.png");
  await image.blur();
  await expect(
    panel.locator('img[src="https://cdn.example.com/card.png"]'),
  ).toBeVisible();
  await expect
    .poll(() => saves)
    .toEqual([{ shareImage: "https://cdn.example.com/card.png" }]);

  const listed = panel.getByRole("switch", { name: "Show in search engines" });
  await expect(listed).toBeChecked();
  await listed.click();
  await expect(listed).not.toBeChecked();
  await expect(panel.getByText(/asked to leave this page out/)).toBeVisible();
  await expect.poll(() => saves.at(-1)).toEqual({ noindex: true });

  // An address that doesn't load says so.
  await image.fill("https://cdn.example.com/missing.png");
  await page.route("https://cdn.example.com/missing.png", (route) =>
    route.fulfill({ status: 404 }),
  );
  await image.blur();
  await expect(panel.getByText("This image didn't load.")).toBeVisible();

  // Removing the image goes back to the site's.
  await panel.getByRole("button", { name: "Remove the share image" }).click();
  await expect.poll(() => saves.at(-1)).toEqual({ shareImage: "" });
  await expect(
    panel.getByText("None: links use the site's share image"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();
  expect(new Set(bases)).toEqual(new Set([draft.updatedAt]));
});

test("an admin puts a page behind a password, changes it and takes it off (PRD 80)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The page's settings are in the wide editor's panel");
  await signedIn(page, "admin");
  let draft = {
    id: "page_1",
    slug: "board",
    title: "Board pack",
    description: "",
    status: "published",
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Board pack"),
    headCode: "",
    shareImage: "",
    noindex: false,
    passwordProtected: false,
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );
  const sent: unknown[] = [];
  let fail = false;
  await page.route(`**/api/admin/pages/${draft.id}/password`, (route) => {
    if (fail)
      return route.fulfill({
        status: 500,
        json: { error: { code: "INTERNAL", message: "The server stumbled." } },
      });
    const body = route.request().postDataJSON();
    sent.push(body);
    draft = { ...draft, passwordProtected: body.password !== null };
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(
    panel.getByText("Anyone with the link can see this page."),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Ask for a password" }).click();
  const field = panel.getByLabel("Password", { exact: true });
  await expect(field).toBeFocused();

  // Too short is refused before anything is sent.
  await field.fill("abc");
  await panel.getByRole("button", { name: "Ask for it" }).click();
  await expect(panel.getByText("Use at least 4 characters.")).toBeVisible();
  expect(sent).toEqual([]);

  await field.fill("board-2026");
  await field.press("Enter");
  await expect(panel.getByRole("status")).toHaveText(
    "Visitors now need the password to see this page.",
  );
  expect(sent).toEqual([{ password: "board-2026" }]);
  await expect(panel.getByText("Visitors need a password")).toBeVisible();
  // Not a draft change: nothing new to publish.
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();

  // A failed change says why and keeps what was typed.
  await panel.getByRole("button", { name: "Change password" }).click();
  const next = panel.getByLabel("New password", { exact: true });
  await next.fill("board-2027");
  fail = true;
  await panel.getByRole("button", { name: "Change password" }).click();
  await expect(panel.getByText("The server stumbled.")).toBeVisible();
  await expect(next).toHaveValue("board-2027");
  fail = false;
  await panel.getByRole("button", { name: "Change password" }).click();
  await expect(panel.getByRole("status")).toHaveText(
    "Password changed. Visitors who had the old one need the new one.",
  );

  await panel.getByRole("button", { name: "Remove" }).click();
  await expect(panel.getByRole("status")).toHaveText(
    "Anyone can see this page again.",
  );
  expect(sent.at(-1)).toEqual({ password: null });
  await expect(
    panel.getByText("Anyone with the link can see this page."),
  ).toBeVisible();
});

test("the editor stops saving over a page that changed elsewhere and offers to reload", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const loaded = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Pricing"),
  };
  // An agent saves a new draft while the editor is open.
  const agentContent = starterPageContent("Pricing");
  for (const node of Object.values(agentContent))
    if (node.props.text === "Pricing") node.props.text = "Drafted by an agent";
  let draft = loaded;
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  const saves: { baseUpdatedAt?: string }[] = [];
  await page.route(`**/api/admin/pages/${loaded.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      saves.push(route.request().postDataJSON());
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "CONFLICT",
            message: "This page changed elsewhere since you opened it.",
          },
        },
      });
    }
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${loaded.id}/edit`);
  const heading = page.locator('h1[data-block="text"]');
  await expect(heading).toHaveText("Pricing");
  draft = {
    ...loaded,
    updatedAt: "2026-11-20T10:05:00.000Z",
    content: agentContent,
  };

  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("My heading");
  await page.keyboard.press("Escape");
  const notice = page.getByRole("status");
  await expect(notice).toHaveText(/This page changed elsewhere/);
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  expect(saves[0]?.baseUpdatedAt).toBe(now);
  // The person's edits stay, and nothing more is saved over the draft.
  await expect(heading).toHaveText("My heading");
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Second try");
  await page.keyboard.press("Escape");
  await expect(heading).toHaveText("Second try");
  await page.waitForTimeout(1200);
  expect(saves).toHaveLength(1);
  await page.screenshot({
    path: test.info().outputPath("changed-elsewhere.png"),
  });

  await page.getByRole("button", { name: "Reload" }).click();
  await expect(heading).toHaveText("Drafted by an agent");
  await expect(notice).toHaveText("Saved");
  await expect(page.getByRole("button", { name: "Reload" })).toBeHidden();
});

// A stubbed server that keeps one draft and refuses a save whose base isn't
// it, as the real one does.
async function checkedDraft(page: BrowserPage) {
  const server = {
    draft: {
      id: "page_1",
      slug: "pricing",
      title: "Pricing",
      description: "",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null as string | null,
      updatedAt: now,
      updatedBy: "user_e2e",
      content: starterPageContent("Pricing"),
    },
    saves: [] as { baseUpdatedAt?: string; title?: string }[],
  };
  let minute = 0;
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route(`**/api/admin/pages/${server.draft.id}`, (route) => {
    if (route.request().method() !== "PATCH")
      return route.fulfill({ json: server.draft });
    const body = route.request().postDataJSON();
    server.saves.push(body);
    if (body.baseUpdatedAt && body.baseUpdatedAt !== server.draft.updatedAt)
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "CONFLICT",
            message: "This page changed elsewhere since you opened it.",
          },
        },
      });
    minute += 1;
    const { baseUpdatedAt: _base, ...change } = body;
    server.draft = {
      ...server.draft,
      ...change,
      updatedAt: `2026-11-20T10:${String(minute).padStart(2, "0")}:00.000Z`,
    };
    return route.fulfill({ json: server.draft });
  });
  return server;
}

test("a details save over a page that changed elsewhere is refused, and the editor offers to reload", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The page's details are in the right panel on a wide screen",
  );
  await signedIn(page, "admin");
  const server = await checkedDraft(page);
  await page.goto(`/admin/pages/${server.draft.id}/edit`);
  const heading = page.locator('h1[data-block="text"]');
  await expect(heading).toHaveText("Pricing");
  // An agent saves a new draft while the editor is open.
  server.draft = { ...server.draft, updatedAt: "2026-11-20T10:30:00.000Z" };

  const title = page.locator("#page-title");
  await title.fill("Plans and pricing");
  await title.press("Tab");
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.getByRole("status").first()).toHaveText(
    /This page changed elsewhere/,
  );
  expect(server.saves).toEqual([
    { title: "Plans and pricing", baseUpdatedAt: now },
  ]);
  // Nothing is saved over the agent's draft from this tab afterwards.
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("My heading");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
  expect(server.saves).toHaveLength(1);
});

test("a details save and the canvas's save from one tab never refuse each other", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The page's details are in the right panel on a wide screen",
  );
  await signedIn(page, "admin");
  const server = await checkedDraft(page);
  await page.goto(`/admin/pages/${server.draft.id}/edit`);
  const heading = page.locator('h1[data-block="text"]');
  await expect(heading).toHaveText("Pricing");

  const title = page.locator("#page-title");
  await title.fill("Plans and pricing");
  await title.press("Tab");
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("My heading");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await expect(page.getByRole("button", { name: "Reload" })).toBeHidden();
  // Each save went over the draft the one before it left.
  expect(server.saves.map((save) => save.baseUpdatedAt)).toEqual([
    now,
    "2026-11-20T10:01:00.000Z",
  ]);
  expect(server.draft.title).toBe("Plans and pricing");
});

test("an admin builds a layout from layers: a stack, a text dropped in, edited and published", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert and Layers panels need a wide screen",
  );
  await signedIn(page, "admin");
  let draft = {
    id: "page_2",
    slug: "launch",
    title: "Launch",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Launch"),
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      draft = {
        ...draft,
        ...route.request().postDataJSON(),
        hasUnpublishedChanges: true,
      };
    return route.fulfill({ json: draft });
  });
  let published: typeof draft.content | null = null;
  await page.route(`**/api/admin/pages/${draft.id}/publish`, (route) => {
    published = draft.content;
    draft = { ...draft, status: "published", hasUnpublishedChanges: false };
    return route.fulfill({ json: draft });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });

  // A click adds a Stack inside the selected section.
  await layers.getByRole("button", { name: /^Section/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: /^Stack/ }).click();
  const stack = page.locator('[data-block="stack"]');
  await expect(stack).toHaveCount(1);

  // Dragging Text from the Insert tab drops it into the Stack.
  await page.getByRole("button", { name: /^Text/ }).dragTo(stack);
  const dropped = stack.locator('[data-block="text"]');
  await expect(dropped).toHaveText("Write something here.");
  // The block pressed is the one that lands, alone.
  await expect(stack.locator("[data-block]")).toHaveCount(1);

  // The nested layer shows in Layers under its parent, with its own panel.
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(layers.getByRole("button", { name: /^Stack/ })).toBeVisible();
  await dropped.click();
  await expect(
    page.getByRole("navigation", { name: "Selected layer's parents" }),
  ).toContainText("Stack");
  await page.getByLabel("Text", { exact: true }).fill("Launching in May");
  await page.getByLabel("Text", { exact: true }).blur();
  await expect(dropped).toHaveText("Launching in May");

  // Styles for the shown breakpoint: a 32px gap on the stack.
  await page
    .getByRole("navigation", { name: "Selected layer's parents" })
    .getByRole("button", { name: "Stack" })
    .click();
  await page.getByLabel("Gap", { exact: true }).fill("32");
  await page.getByLabel("Gap", { exact: true }).blur();
  await expect(stack).toHaveCSS("row-gap", "32px");

  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
  const nodes = Object.values(published ?? {}) as {
    type: { resolvedName: string };
    props: { text?: string };
    parent: string | null;
  }[];
  const text = nodes.find((node) => node.props.text === "Launching in May");
  expect(text?.type.resolvedName).toBe("Text");
  expect(
    (
      published as unknown as Record<string, { type: { resolvedName: string } }>
    )[text?.parent ?? ""]?.type.resolvedName,
  ).toBe("Stack");
});

test("Insert's blocks wait for the site's components, so none moves under the pointer", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert panel needs a wide screen",
  );
  await signedIn(page, "admin");
  const draft = {
    id: "page_2",
    slug: "launch",
    title: "Launch",
    description: "",
    status: "draft",
    hasUnpublishedChanges: false,
    publishedAt: null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: starterPageContent("Launch"),
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );
  // The components answer only when let go.
  let letGo = () => {};
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route("**/api/admin/components", async (route) => {
    await held;
    await route.fulfill({ json: { components: [] } });
  });

  await page.goto(`/admin/pages/${draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByText("Loading components…")).toBeVisible();
  // The group above them grows as the list lands: a block shown now would be
  // pushed down, and a press on it would drag whatever slid under it.
  await expect(page.getByRole("button", { name: /^Text/ })).toHaveCount(0);

  letGo();
  await expect(page.getByText("No components yet")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Text/ })).toBeVisible();
});

test("a published page renders for visitors at its own address, without editing", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const published = (slug: string, title: string) => ({
    slug,
    title,
    description: `${title} description`,
    content: starterPageContent(title),
    publishedAt: now,
  });
  const requested: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      requested.push(path ?? "");
      if (path === "/pricing")
        return route.fulfill({
          json: {
            page: published("pricing", "Pricing"),
            header: null,
            footer: null,
          },
        });
      if (path === "/not-found")
        return route.fulfill({
          json: {
            page: published("not-found", "Page not found"),
            header: null,
            footer: null,
          },
        });
      return route.fulfill({
        status: 404,
        json: { message: "That page doesn't exist" },
      });
    },
  );
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Pricing");
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute(
    "href",
    "/sign-up",
  );
  await page.getByRole("heading", { level: 1 }).dblclick();
  await expect(page.locator("[contenteditable]")).toHaveCount(0);

  await page.goto("/missing");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  expect(requested).toEqual(["/pricing", "/missing", "/not-found"]);
});

test("old /p/ addresses move to the page's own address", async ({ page }) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        status: 404,
        json: { message: "That page doesn't exist" },
      }),
  );
  await page.goto("/p/pricing");
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(
    page.getByRole("heading", { name: "There is no site yet" }),
  ).toBeVisible();
});

test("an admin edits the live page in place and publishes it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const published = {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: starterPageContent("Pricing"),
    publishedAt: now,
  };
  let draft = {
    ...published,
    id: "page_1",
    status: "published",
    hasUnpublishedChanges: false,
    updatedAt: now,
    updatedBy: "user_e2e",
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({ json: { page: published, header: null, footer: null } }),
  );
  await page.route("**/api/admin/pages", (route) => {
    const { description: _d, content: _c, ...summary } = draft;
    return route.fulfill({ json: { pages: [summary] } });
  });
  const saves: { content: typeof draft.content }[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body, hasUnpublishedChanges: true };
    }
    return route.fulfill({ json: draft });
  });
  let publishes = 0;
  await page.route(`**/api/admin/pages/${draft.id}/publish`, (route) => {
    publishes += 1;
    draft = { ...draft, hasUnpublishedChanges: false, publishedAt: now };
    return route.fulfill({ json: draft });
  });

  // The page is drawn once: the admin tools arriving must not draw it again
  // (each redraw replayed the entrances, which read as flashes).
  await page.addInitScript(() => {
    const counts = { removed: 0 };
    Object.assign(window, { __mainRemoved: counts });
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.removedNodes)
          if (node instanceof HTMLElement && node.id === "main-content")
            counts.removed += 1;
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto("/pricing");
  await expect(page.getByRole("toolbar", { name: "Admin" })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __mainRemoved: { removed: number } })
          .__mainRemoved.removed,
    ),
  ).toBe(0);
  // While the admin writes in the page the bar steps aside, and it comes
  // back when the field goes, even with no focus event (a room closing).
  const adminBar = page.getByRole("toolbar", { name: "Admin" });
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    field.setAttribute("aria-label", "A field on the page");
    document.body.append(field);
  });
  await page.getByLabel("A field on the page").focus();
  await expect(adminBar).toHaveCSS("opacity", "0");
  await expect(adminBar).toHaveCSS("pointer-events", "none");
  await page.evaluate(() =>
    document.querySelector('[aria-label="A field on the page"]')?.remove(),
  );
  await expect(adminBar).toHaveCSS("opacity", "1");
  await expect(adminBar).toHaveCSS("pointer-events", "auto");
  await page.getByRole("button", { name: "Edit page" }).click();
  const editing = page.getByRole("toolbar", { name: "Editing" });
  await expect(editing.getByRole("status")).toHaveText("Published");

  const heading = page.getByRole("heading", { level: 1, name: "Pricing" });
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Simple pricing");
  // Enter finishes a heading, on the live page as in the editor.
  await page.keyboard.press("Enter");
  await expect(editing.getByRole("status")).toHaveText(
    "Draft saved, not published",
  );
  expect(
    Object.values(saves.at(-1)?.content ?? {}).some(
      (node) => node.props.text === "Simple pricing",
    ),
  ).toBe(true);

  await editing.getByRole("button", { name: "Publish" }).click();
  await expect(editing.getByRole("status")).toHaveText("Published");
  expect(publishes).toBe(1);
  await editing.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("toolbar", { name: "Admin" })).toBeVisible();
});

test("editing tools need the server to agree the visitor is an admin", async ({
  page,
}) => {
  const published = {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: starterPageContent("Pricing"),
    publishedAt: now,
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({ json: { page: published, header: null, footer: null } }),
  );
  const adminCalls: string[] = [];
  await page.route("**/api/admin/**", (route) => {
    adminCalls.push(route.request().url());
    return route.fulfill({ status: 403, json: { message: "Admins only" } });
  });

  // A member never asks.
  await signedIn(page, "user");
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Admin" })).toHaveCount(0);
  expect(adminCalls).toEqual([]);

  // A session claiming admin that the server refuses gets nothing either.
  await page.unroute("**/api/auth/get-session*");
  await signedIn(page, "admin");
  await page.reload();
  await expect.poll(() => adminCalls.length).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Edit page" })).toHaveCount(0);
});
