import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { stubShell } from "./shell";

// The API is stubbed; saving, validation and redirects are tested against a
// database in apps/server.
const now = "2026-11-20T10:00:00.000Z";

async function signedInAdmin(page: BrowserPage) {
  await stubShell(page);
  // Cards a test doesn't touch. Each test's own routes, added later, win.
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/site/country", (route) =>
    route.fulfill({
      json: {
        header: "",
        updatedAt: null,
        yours: { country: null, present: [] },
      },
    }),
  );
  await page.route("**/api/admin/site/code", (route) =>
    route.fulfill({ json: { headCode: "", bodyEndCode: "", updatedAt: null } }),
  );
  await page.route("**/api/admin/site/consent", (route) =>
    route.fulfill({
      json: {
        mode: "off",
        regional: false,
        text: "",
        policyUrl: "",
        updatedAt: null,
        countryKnown: false,
      },
    }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/site/redirect-rules"),
    (route) => route.fulfill({ json: { redirects: [] } }),
  );
  // The admin shell's counts.
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 9,
        publishedPages: 8,
      },
    }),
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
}

test("an admin names the site, previews its link, verifies Search Console and drops a redirect", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  const defaults = {
    name: "React SaaS Starter",
    summary: "A starter with auth, billing and a page editor.",
  };
  let settings = {
    name: "",
    summary: "",
    shareImage: "",
    robots: "",
    googleVerification: "",
    updatedAt: null as string | null,
    defaults,
  };
  const saves: unknown[] = [];
  await page.route("**/api/admin/site/settings", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      settings = {
        ...settings,
        ...body,
        googleVerification: "tok-1",
        updatedAt: now,
      };
    }
    await route.fulfill({ json: settings });
  });
  let redirects = [
    {
      from: "/about-us",
      to: "/about",
      title: "About",
      createdAt: now,
    },
  ];
  await page.route("**/api/admin/site/redirects*", async (route) => {
    if (route.request().method() === "DELETE") {
      expect(new URL(route.request().url()).searchParams.get("from")).toBe(
        "/about-us",
      );
      redirects = [];
      return route.fulfill({ status: 204 });
    }
    await route.fulfill({ json: redirects });
  });

  await page.goto("/admin/site");
  await expect(
    page.getByRole("heading", { name: "Site settings" }),
  ).toBeVisible();
  const preview = page.locator("figure figcaption");
  await expect(preview).toContainText(defaults.name);
  await expect(page.getByText("Using the defaults.")).toBeVisible();

  // The preview follows the name as it's typed.
  await page.getByLabel("Site name").fill("Acme");
  await expect(preview).toContainText("Acme");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();

  // An insecure image is refused before saving.
  const image = page.getByLabel(/Share image/);
  await image.fill("http://cdn.example.com/a.png");
  await expect(page.getByText(/Use an https:\/\/ address/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await image.fill("");

  await page
    .getByLabel(/Google Search Console/)
    .fill('<meta name="google-site-verification" content="tok-1" />');
  // The tab's icon, shown beside its address (PRD 80).
  await page.route("**/media/icon/original.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.getByLabel(/Favicon/).fill("/media/icon/original.png");
  await expect(
    page.locator('img[src="/media/icon/original.png"]'),
  ).toBeVisible();
  if (testInfo.project.name === "desktop")
    await page.screenshot({
      path: testInfo.outputPath("site-settings.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Site settings saved/)).toBeVisible();
  expect(saves).toEqual([
    {
      name: "Acme",
      summary: "",
      shareImage: "",
      favicon: "/media/icon/original.png",
      appIcon: "",
      robots: "",
      googleVerification: "tok-1",
    },
  ]);
  await expect(page.getByText(/^Saved /)).toBeVisible();

  // Redirects: listed, and one removed.
  await expect(page.getByText("/about-us")).toBeVisible();
  await page
    .getByRole("button", { name: "Stop redirecting /about-us" })
    .click();
  await expect(
    page.getByText(/None yet\. Rename a published page/),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("an admin names the country header for their host and sees it arrive", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  // The page's other cards, untouched here.
  await page.route("**/api/admin/site/settings", (route) =>
    route.fulfill({
      json: {
        name: "Acme",
        summary: "",
        shareImage: "",
        robots: "",
        googleVerification: "",
        updatedAt: now,
        defaults: { name: "Acme", summary: "" },
      },
    }),
  );
  await page.route("**/api/admin/site/redirects*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  let country = {
    header: "",
    updatedAt: null as string | null,
    yours: { country: "DE" as string | null, present: ["cf-ipcountry"] },
  };
  const saves: unknown[] = [];
  await page.route("**/api/admin/site/country", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      country = { ...country, ...body, updatedAt: now };
    }
    await route.fulfill({ json: country });
  });

  await page.goto("/admin/site#countries");
  const card = page.locator("#countries");
  await expect(card.getByRole("heading", { name: "Countries" })).toBeVisible();
  await expect(card).toContainText("Railway");
  // The admin's own request carries Cloudflare's header: offered, not saved.
  await expect(card).toContainText("Your request carries cf-ipcountry");
  const save = card.getByRole("button", { name: "Save country header" });
  await expect(save).toBeDisabled();

  // A name that isn't a header is refused before saving.
  const input = card.getByLabel("Country header");
  await input.fill("cf ipcountry");
  await expect(save).toBeDisabled();

  const cloudflare = card.getByRole("button", { name: "Cloudflare" });
  await cloudflare.click();
  await expect(input).toHaveValue("cf-ipcountry");
  await expect(cloudflare).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect(
    page.getByText("New visitors are counted by country from cf-ipcountry."),
  ).toBeVisible();
  expect(saves).toEqual([{ header: "cf-ipcountry" }]);
  await expect(card).toContainText("Working: your own request says");
  await expect(card).toContainText("Germany");
  await expect(card).not.toContainText("Your request carries");
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: testInfo.outputPath("site-countries.png") });
  expect(errors).toEqual([]);
});

test("an admin adds a redirect, imports a CSV, deletes several at once and adds site code (PRD 80)", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  await page.route("**/api/admin/site/settings", (route) =>
    route.fulfill({
      json: {
        name: "Acme",
        summary: "",
        shareImage: "",
        robots: "",
        googleVerification: "",
        updatedAt: now,
        defaults: { name: "Acme", summary: "" },
      },
    }),
  );
  await page.route("**/api/admin/site/redirects*", (route) =>
    route.fulfill({ json: [] }),
  );
  type Row = {
    id: string;
    from: string;
    to: string;
    status: number;
    hits: number;
    lastHitAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  let rows: Row[] = [];
  const row = (from: string, to: string, status = 301): Row => ({
    id: `r-${rows.length + 1}`,
    from,
    to,
    status,
    hits: 0,
    lastHitAt: null,
    createdAt: now,
    updatedAt: now,
  });
  const sent: { path: string; body: unknown }[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/site/redirect-rules"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace(
        "/api/admin/site/redirect-rules",
        "",
      );
      if (request.method() === "GET")
        return route.fulfill({ json: { redirects: rows } });
      const body = request.postDataJSON();
      sent.push({ path, body });
      if (path === "") {
        const added = row(body.from, body.to, body.status);
        rows = [added, ...rows];
        return route.fulfill({ status: 201, json: added });
      }
      if (path === "/import") {
        rows = [
          row("/old-b", "https://example.com/b", 302),
          row("/old-a", "/new-a"),
          ...rows,
        ];
        return route.fulfill({ json: { added: 2, updated: 0, refused: [] } });
      }
      if (path === "/delete") {
        const before = rows.length;
        rows = rows.filter((item) => !body.ids.includes(item.id));
        return route.fulfill({ json: { deleted: before - rows.length } });
      }
      return route.fulfill({ status: 404, json: { error: "No such route" } });
    },
  );
  const codeSaves: unknown[] = [];
  await page.route("**/api/admin/site/code", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      codeSaves.push(body);
      return route.fulfill({ json: { ...body, updatedAt: now } });
    }
    await route.fulfill({
      json: { headCode: "", bodyEndCode: "", updatedAt: null },
    });
  });

  await page.goto("/admin/site#redirects");
  const card = page.locator("#redirects");
  await expect(card.getByText("No redirects yet")).toBeVisible();

  // The app's own addresses are refused as they're typed.
  const from = card.getByLabel("Old address");
  const to = card.getByLabel("New address");
  await from.fill("/admin/users");
  await expect(card.getByText(/belongs to the app/)).toBeVisible();

  // A prefix says what it covers before it's added.
  await from.fill("/blog/*");
  await to.fill("/articles/*");
  await expect(card.getByText(/goes to/)).toContainText("/articles/hello");
  await card.getByRole("button", { name: "Add redirect" }).click();
  await expect(page.getByText("/blog/* now redirects")).toBeVisible();
  await expect(card.getByText("Not followed yet")).toBeVisible();
  await expect(from).toHaveValue("");
  expect(sent[0]).toEqual({
    path: "",
    body: { from: "/blog/*", to: "/articles/*", status: 301 },
  });

  // A CSV is checked line by line before it's sent.
  await card.getByRole("button", { name: "Import CSV" }).click();
  const dialog = page.getByRole("dialog", { name: "Import redirects" });
  await dialog
    .getByLabel("Redirect lines")
    .fill(
      "from,to,status\n/old-a,/new-a\n/admin,/x\n/old-b,https://example.com/b,302",
    );
  await expect(dialog).toContainText("2 redirects ready, 1 line can't be used");
  await expect(dialog).toContainText("Line 3: /admin,/x");
  if (testInfo.project.name === "desktop")
    await dialog.screenshot({
      path: testInfo.outputPath("redirect-import.png"),
    });
  await dialog.getByRole("button", { name: "Import 2 redirects" }).click();
  await expect(
    page.getByText("Redirects imported: 2 added, 0 updated"),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(card.getByText("302 temporary")).toBeVisible();
  await expect(card.getByText("3 redirects")).toBeVisible();

  // Several at once, after a confirmation.
  await card.getByLabel("Select every redirect shown").click();
  await expect(card.getByText("3 selected")).toBeVisible();
  await card.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Delete 3 redirects?",
  });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("3 redirects deleted")).toBeVisible();
  await expect(card.getByText("No redirects yet")).toBeVisible();
  expect(sent.at(-1)?.path).toBe("/delete");

  // Site code, saved for every live page.
  const code = page.locator("#custom-code");
  const tag =
    '<script defer data-domain="acme.com" src="https://plausible.io/js/script.js"></script>';
  await code.getByLabel(/In the head/).fill(tag);
  await expect(code.getByText(/^86 \/ 20,000$/)).toBeVisible();
  await code.getByRole("button", { name: "Save code" }).click();
  await expect(page.getByText(/Custom code saved/)).toBeVisible();
  expect(codeSaves).toEqual([{ headCode: tag, bodyEndCode: "" }]);
  await expect(code.getByRole("button", { name: "Save code" })).toBeDisabled();
  if (testInfo.project.name === "desktop")
    await page.screenshot({
      path: testInfo.outputPath("site-code-redirects.png"),
      fullPage: true,
    });
  expect(errors).toEqual([]);
});

test("an admin asks visitors before tracking them, with a preview of the banner", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signedInAdmin(page);
  await page.route("**/api/admin/site/settings", (route) =>
    route.fulfill({
      json: {
        name: "",
        summary: "",
        shareImage: "",
        favicon: "",
        appIcon: "",
        robots: "",
        googleVerification: "",
        updatedAt: null,
        defaults: { name: "Starter", summary: "" },
      },
    }),
  );
  let consent = {
    mode: "off",
    regional: false,
    text: "",
    policyUrl: "",
    updatedAt: null as string | null,
    countryKnown: false,
  };
  const saves: unknown[] = [];
  await page.route("**/api/admin/site/consent", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      consent = { ...consent, ...body, updatedAt: now };
    }
    await route.fulfill({ json: consent });
  });

  await page.goto("/admin/site#cookies");
  const card = page.locator("#cookies");
  await expect(
    card.getByRole("heading", { name: "Cookie banner" }),
  ).toBeVisible();
  await expect(card.getByRole("radio", { name: /Off/ })).toBeChecked();
  const save = card.getByRole("button", { name: "Save cookie banner" });
  await expect(save).toBeDisabled();

  await card.getByRole("radio", { name: /Ask first/ }).click();
  const preview = card.getByRole("region", { name: "Cookies" });
  await expect(preview.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Decline" })).toBeVisible();
  await card
    .getByRole("checkbox", { name: "Only where the law expects it" })
    .click();
  await expect(card).toContainText("No country header is set");
  await card.getByLabel("Banner text").fill("Can we count your visit?");
  await expect(preview).toContainText("Can we count your visit?");
  const policy = card.getByLabel("Cookie policy");
  await policy.fill("javascript:alert(1)");
  await expect(card).toContainText("Use a path on this site");
  await expect(save).toBeDisabled();
  await policy.fill("/privacy");
  await expect(
    preview.getByRole("link", { name: "Cookie policy" }),
  ).toHaveAttribute("href", "/privacy");
  await save.click();
  await expect(
    page.getByText("Visitors are asked before anything is tracked."),
  ).toBeVisible();
  expect(saves).toEqual([
    {
      mode: "opt-in",
      regional: true,
      text: "Can we count your visit?",
      policyUrl: "/privacy",
    },
  ]);
  await expect(save).toBeDisabled();
  expect(errors).toEqual([]);
});
