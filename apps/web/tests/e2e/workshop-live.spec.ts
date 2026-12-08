import { expect, type Page, test } from "@playwright/test";
import {
  type DesignManifest,
  type DesignRecord,
  defaultSiteStyles,
  type SiteStyles,
  type SiteStylesState,
} from "@repo/contracts";

// The workshop's live edits (PRD 108, part B): a component's props and the
// tokens changed beside its frames, kept in the URL until Reset; site
// colours saved through the site styles' flow, app tokens only copied; and
// the code dock. The API is stubbed like workshop.spec.ts, which covers
// part A; the encoding and the tokens model are tested in
// tests/workshop-live.test.tsx.
const now = "2026-12-02T10:00:00.000Z";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a live card's
    // frame going away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

const record = (id: string, file: string, line = 1): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group: "Kit",
    file,
    line,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
  };
};
const manifest: DesignManifest = {
  version: 1,
  generatedAt: now,
  records: [
    record(
      "block:PageHero",
      "apps/web/src/features/site/blocks/pages/hero.tsx",
      3,
    ),
    record("ui:Button", "packages/ui/src/components/button.tsx"),
  ],
};

const stylesState = (draft: SiteStyles): SiteStylesState => ({
  draft,
  published: defaultSiteStyles,
  changed: JSON.stringify(draft) !== JSON.stringify(defaultSiteStyles),
  publishedAt: null,
  updatedAt: null,
});

/** Signed in, and every write to the admin API kept to look at. */
async function signedIn(page: Page, role = "admin") {
  const writes: { method: string; url: string; body: unknown }[] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "GET" &&
      request.url().includes("/api/admin/") &&
      // The open admin saying the team's here (PRD 141) isn't a change.
      !request.url().endsWith("/api/admin/support/here")
    )
      writes.push({
        method: request.method(),
        url: new URL(request.url()).pathname,
        body: request.postDataJSON(),
      });
  });
  // Anything else the admin asks for isn't there (a 401 would sign out);
  // routes added later are tried first.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  // Every frame runs the app and asks too: the routes cover them as well.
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
  await page.route("**/api/admin/site/status", (route) =>
    route.fulfill({
      json: {
        mode: "live",
        launchAt: null,
        backBy: null,
        timeZone: "UTC",
        changedAt: null,
        changedBy: null,
        pages: { comingSoon: null, maintenance: null },
        open: [],
        rendering: true,
      },
    }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          json: stylesState(route.request().postDataJSON() as SiteStyles),
        })
      : route.fulfill({ json: stylesState(defaultSiteStyles) }),
  );
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ json: manifest }),
  );
  await page.route("**/api/admin/design/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  return writes;
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** What the address keeps for an edit, read back. */
const kept = (page: Page, name: "props" | "tokens") => {
  const param = new URL(page.url()).searchParams.get(name);
  return param
    ? JSON.parse(Buffer.from(param, "base64url").toString("utf8"))
    : null;
};

test("a site block's props change live in its frame, kept in the URL until Reset, and no page changes", async ({
  page,
}, testInfo) => {
  const writes = await signedIn(page);
  await page.goto(
    "/admin/design/c/block:PageHero?state=example&width=1280&panel=props",
  );
  const frame = page.frameLocator(
    'iframe[title="PageHero, example at 1280 px"]',
  );
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible({ timeout: 30_000 });

  // The page editor's own field for the block's title.
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toHaveValue("Pricing that grows with you", {
    timeout: 30_000,
  });
  await title.fill("Live from the workshop");
  await title.blur();
  await expect(
    frame.getByRole("heading", { name: "Live from the workshop" }),
  ).toBeVisible();
  await expect
    .poll(() => kept(page, "props"))
    .toEqual({
      title: "Live from the workshop",
    });
  await expect(page.getByText("1 changed in the example state.")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("workshop-props.png") });

  // A reload keeps it, in the frame and the field.
  await page.reload();
  await expect(
    frame.getByRole("heading", { name: "Live from the workshop" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(title).toHaveValue("Live from the workshop", {
    timeout: 30_000,
  });

  // Reset puts the state's own back.
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible();
  await expect(title).toHaveValue("Pricing that grows with you");
  await expect.poll(() => kept(page, "props")).toBeNull();
  // Nothing is saved: no page, no styles.
  expect(writes).toEqual([]);
});

test("a link's props edit never puts HTML in a frame", async ({ page }) => {
  const writes = await signedIn(page);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  // What anyone could send an admin: HTML for the button, with a script.
  const attack = Buffer.from(
    JSON.stringify({
      children: null,
      dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
    }),
  ).toString("base64url");
  await page.goto(
    `/admin/design/c/ui:Button?state=default&width=390&props=${attack}`,
  );
  const title = 'iframe[title="Button, default at 390 px"]';
  await expect(page.locator(title)).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  const button = page
    .frameLocator(title)
    .locator("[data-workshop-state] button");
  // The edit the panel could make (no label) shows; the HTML doesn't.
  await expect(button).toHaveText("");
  await expect(page.frameLocator(title).locator("img")).toHaveCount(0);
  expect(dialogs).toEqual([]);
  expect(writes).toEqual([]);
});

test("--color-accent changes every frame at once, and app tokens are copied, never saved", async ({
  page,
}) => {
  const writes = await signedIn(page);
  await page.goto("/admin/design/c/ui:Button?width=all&panel=tokens");
  const frames = [390, 768, 1280].map((width) =>
    page.locator(`iframe[title="Button at ${width} px"]`),
  );
  for (const frame of frames)
    await expect(frame).toHaveAttribute("data-ready", "true", {
      timeout: 30_000,
    });
  const accents = () =>
    Promise.all(
      [390, 768, 1280].map((width) =>
        page
          .frameLocator(`iframe[title="Button at ${width} px"]`)
          .locator("html")
          .evaluate((html) =>
            getComputedStyle(html).getPropertyValue("--accent").trim(),
          ),
      ),
    );
  const before = await accents();
  expect(before[0]).not.toBe("#e5484d");

  await page.getByRole("searchbox", { name: "Search tokens" }).fill("accent");
  const accent = page.getByRole("textbox", {
    name: "--color-accent",
    exact: true,
  });
  // Pasted from a stylesheet, its ; is let go.
  await accent.fill("#e5484d;");
  await accent.press("Enter");
  await expect.poll(accents).toEqual(["#e5484d", "#e5484d", "#e5484d"]);
  // An alias edits the token it names; the admin around the frames keeps
  // its own.
  await expect
    .poll(() => kept(page, "tokens"))
    .toEqual({
      a: { "--accent": "#e5484d" },
    });
  // A value that would load a file is refused where it's typed, and the
  // edit already made stays.
  await accent.fill("url(https://example.com/x.png)");
  await accent.press("Enter");
  await expect(accent).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByRole("alert").filter({ hasText: "Can't load a file" }),
  ).toBeVisible();
  expect(kept(page, "tokens")).toEqual({ a: { "--accent": "#e5484d" } });
  await expect.poll(accents).toEqual(["#e5484d", "#e5484d", "#e5484d"]);
  await accent.fill("#e5484d");
  await accent.press("Enter");
  await expect(accent).not.toHaveAttribute("aria-invalid", "true");
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--accent")
        .trim(),
    ),
  ).toBe(before[0]);

  // Only the changed lines, to copy; no Save for app tokens.
  await expect(page.getByRole("region", { name: "Changed lines" })).toHaveText(
    /--accent: #e5484d;/,
  );
  await expect(page.getByRole("button", { name: "Copy as CSS" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // A reload keeps it; Reset takes it away.
  await page.reload();
  await expect
    .poll(accents, { timeout: 30_000 })
    .toEqual(["#e5484d", "#e5484d", "#e5484d"]);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect.poll(accents).toEqual(before);
  await expect.poll(() => kept(page, "tokens")).toBeNull();
  expect(writes).toEqual([]);
});

test("a site colour shows live and saves to the site's draft styles", async ({
  page,
}, testInfo) => {
  const writes = await signedIn(page);
  await page.goto(
    "/admin/design/c/block:PageHero?state=example&width=1280&panel=tokens",
  );
  const frame = page.frameLocator(
    'iframe[title="PageHero, example at 1280 px"]',
  );
  await expect(
    frame.getByRole("heading", { name: "Pricing that grows with you" }),
  ).toBeVisible({ timeout: 30_000 });
  const primary = () =>
    frame
      .locator(".site")
      .first()
      .evaluate((site) =>
        getComputedStyle(site).getPropertyValue("--primary").trim(),
      );

  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  const colour = page.getByRole("textbox", {
    name: "Primary colour",
    exact: true,
  });
  await colour.fill("#2f6fed");
  await colour.press("Enter");
  await expect.poll(primary).toBe("#2f6fed");
  await expect
    .poll(() => kept(page, "tokens"))
    .toEqual({
      s: { primary: { l: "#2f6fed" } },
    });
  expect(writes).toEqual([]);
  if (testInfo.project.name === "mobile")
    await page.screenshot({ path: testInfo.outputPath("workshop-tokens.png") });

  await save.click();
  await expect(
    page.getByText("Saved to the site's draft styles"),
  ).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    method: "PUT",
    url: "/api/admin/site/styles",
  });
  const saved = writes[0]?.body as SiteStyles;
  expect(saved.colors.find((color) => color.id === "primary")?.light).toBe(
    "#2f6fed",
  );
  // Saved, it's the draft's own: no edit left to keep, and it still shows.
  await expect.poll(() => kept(page, "tokens")).toBeNull();
  await expect.poll(primary).toBe("#2f6fed");
  // App tokens beside it have no Save of their own.
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Copy as CSS" })).toHaveCount(
    1,
  );
});

test("the demo viewer tries colours and can't save them", async ({ page }) => {
  const writes = await signedIn(page, "viewer");
  await page.goto(
    "/admin/design/c/block:PageHero?state=example&width=1280&panel=tokens",
  );
  await expect(
    page.getByText(
      "The demo account can try colours here; it can't save them.",
    ),
  ).toBeVisible({ timeout: 30_000 });
  const colour = page.getByRole("textbox", {
    name: "Primary colour",
    exact: true,
  });
  await colour.fill("#2f6fed");
  await colour.press("Enter");
  await expect
    .poll(() => kept(page, "tokens"))
    .toEqual({
      s: { primary: { l: "#2f6fed" } },
    });
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("the code dock shows the component's source, read-only, at its line", async ({
  page,
}, testInfo) => {
  await signedIn(page);
  const lines = Array.from(
    { length: 40 },
    (_, index) => `// line ${index + 1}`,
  );
  await page.route("**/api/admin/design/source*", (route) =>
    route.fulfill({
      json: {
        file: "apps/web/src/features/site/blocks/pages/hero.tsx",
        text: lines.join("\n"),
      },
    }),
  );
  await page.goto("/admin/design/c/block:PageHero?state=example&width=1280");
  await page.getByRole("button", { name: "Source" }).click();
  await expect(page).toHaveURL(/code=true/);
  const dock = page.getByRole("region", { name: "Source" });
  // The line the manifest records it at, marked.
  await expect(dock.locator("[data-declared]")).toHaveText(/\/\/ line 3$/);
  if (testInfo.project.name === "desktop")
    await expect(dock.getByText("Read-only, from this machine")).toBeVisible();
  await expect(dock.locator("textarea, [contenteditable]")).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await dock.getByRole("button", { name: "Close the source" }).click();
  await expect(page).not.toHaveURL(/code=/);
});
