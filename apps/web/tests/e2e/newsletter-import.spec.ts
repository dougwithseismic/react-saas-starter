import { expect, type Page, test } from "@playwright/test";
import {
  emptyNewsletterImportCounts,
  type NewsletterImportCheck,
  type NewsletterImportDone,
} from "@repo/contracts";
import { strToU8, zipSync } from "fflate";
import { stubShell } from "./shell";

// Newsletter import (PRD 100, part C1), against a stubbed API: an admin
// picks Import from the newsletter's tabs, chooses Substack's zip (unpacked
// in the browser, its delivery logs and subscriber list left out of a posts
// import), dry-runs it, imports it and reads the report; a Kit list can't
// be imported until the admin says its people subscribed there; Ghost asks
// for the old site's address; a viewer can look but not import; and it
// fits a phone. A Ghost list's paying members (part C3): the check says
// which Stripe subscriptions move and why the rest can't, and the earlier
// imports count them as they link. Parsing, idempotence, consent,
// suppressions, Stripe's side and who may call what are tested against a
// database in apps/server.
const now = "2026-12-04T10:00:00.000Z";

const session = (role: "admin" | "viewer") => ({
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
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

const postsCsv = [
  "post_id,post_date,is_published,email_sent_at,inbox_sent_at,type,audience,title,subtitle,podcast_url",
  "101.why-we-moved,2025-03-04T14:00:12.345Z,true,,,newsletter,only_paid,Why we moved,,",
  "102.hello-world,2025-01-10T09:00:00.000Z,true,,,newsletter,everyone,Hello world,,",
].join("\n");
const substackZip = Buffer.from(
  zipSync({
    "posts.csv": strToU8(postsCsv),
    "posts/101.why-we-moved.html": strToU8(
      '<p>Free.</p><div class="paywall-jump"></div><p>Paid.</p>',
    ),
    "posts/102.hello-world.html": strToU8("<p>Hi.</p>"),
    "posts/101.delivers.csv": strToU8("email,delivered_at\na@example.com,x\n"),
    "email_list.example.csv": strToU8("email,active_subscription\n"),
  }),
);

const postsCheck: NewsletterImportCheck = {
  platform: "substack",
  kind: "posts",
  rows: 2,
  counts: { ...emptyNewsletterImportCounts(), posts: 2, paidPosts: 1 },
  sample: [
    {
      line: 2,
      label: "Why we moved",
      action: "create",
      detail: "Published 2025-03-04 · paid after the break",
    },
    {
      line: 3,
      label: "Hello world",
      action: "create",
      detail: "Published 2025-01-10",
    },
  ],
  problems: [],
  moreProblems: 0,
  notes: [],
};
const peopleCheck: NewsletterImportCheck = {
  platform: "kit",
  kind: "subscribers",
  rows: 3,
  counts: {
    ...emptyNewsletterImportCounts(),
    subscribers: 1,
    suppressed: 1,
    skipped: 1,
  },
  sample: [
    {
      line: 2,
      label: "ana@example.com",
      action: "create",
      detail: "Subscribed · since 2024-02-01",
    },
    {
      line: 3,
      label: "cy@example.com",
      action: "create",
      detail: "Bounced there: suppressed",
    },
  ],
  problems: [
    { line: 4, message: "Never confirmed on Kit: skipped", skipped: true },
  ],
  moreProblems: 0,
  notes: [],
};
const paidCheck: NewsletterImportCheck = {
  platform: "ghost",
  kind: "subscribers",
  rows: 3,
  counts: {
    ...emptyNewsletterImportCounts(),
    subscribers: 3,
    paid: 3,
    subscriptions: 1,
    unmatched: 2,
  },
  sample: [
    {
      line: 2,
      label: "ana@example.com",
      action: "create",
      detail:
        "Subscribed · pays £5.00 a month on Pro: moves when they sign in with this address",
    },
  ],
  problems: [
    {
      line: 3,
      message:
        "cus_Bo2 has another address in Stripe: not moved, the free copy",
      skipped: false,
    },
  ],
  moreProblems: 0,
  notes: [
    "1 paying subscriber has no Stripe customer in the file, so their subscription can't move: they join with the free copy. Comped and gifted subscribers never had one.",
  ],
};
const doneOf = (check: NewsletterImportCheck): NewsletterImportDone => ({
  id: `import_${check.kind}`,
  platform: check.platform,
  kind: check.kind,
  rows: check.rows,
  counts: check.counts,
  createdAt: now,
  problems: check.problems,
  moreProblems: check.moreProblems,
  notes: check.notes,
});

async function importPage(page: Page, role: "admin" | "viewer" = "admin") {
  await stubShell(page);
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  const sent = {
    checks: [] as Record<string, unknown>[],
    applies: [] as Record<string, unknown>[],
  };
  let imports: NewsletterImportDone[] = [];
  const subscribersCheck = (platform: string) =>
    platform === "ghost" ? paidCheck : peopleCheck;
  await page.route("**/api/admin/newsletter/imports/check", (route) => {
    const body = route.request().postDataJSON();
    sent.checks.push(body);
    return route.fulfill({
      json:
        body.kind === "subscribers"
          ? subscribersCheck(body.platform)
          : { ...postsCheck, platform: body.platform },
    });
  });
  await page.route(
    (url) => url.pathname === "/api/admin/newsletter/imports",
    (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        sent.applies.push(body);
        const done = doneOf(
          body.kind === "subscribers"
            ? subscribersCheck(body.platform)
            : postsCheck,
        );
        imports = [done];
        return route.fulfill({ json: done });
      }
      return route.fulfill({
        json: {
          imports: imports.map(
            ({ problems, moreProblems, notes, ...row }) => row,
          ),
          // The moved subscription is waiting for its person to sign in.
          subscriptions: {
            linked: 0,
            requested: 0,
            waiting: imports.reduce(
              (sum, row) => sum + row.counts.subscriptions,
              0,
            ),
            failed: 0,
          },
        },
      });
    },
  );
  return sent;
}

const fileNames = (body: Record<string, unknown> | undefined) =>
  ((body?.files ?? []) as { name: string }[]).map((file) => file.name).sort();

test("an admin imports Substack's zip: unpacked here, dry-run, imported, reported", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/newsletter/sending");
  await page
    .getByRole("navigation", { name: "Newsletter" })
    .getByRole("link", { name: "Import" })
    .click();
  await expect(page).toHaveURL(/\/admin\/newsletter\/import$/);
  await expect(page.getByRole("radio", { name: /Substack/ })).toBeChecked();
  const importButton = page.getByRole("button", {
    name: "Import",
    exact: true,
  });
  await expect(importButton).toBeDisabled();
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "export.zip",
    mimeType: "application/zip",
    buffer: substackZip,
  });
  await expect(
    page.getByText("Read export.zip: 3 files to import."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "2 posts · 1 for paid subscribers",
  );
  await expect(page.getByText("Nothing has been written yet.")).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "The first rows" })
      .getByText("Why we moved"),
  ).toBeVisible();
  // The delivery log and the subscriber list stayed in the browser.
  expect(fileNames(sent.checks[0])).toEqual([
    "posts.csv",
    "posts/101.why-we-moved.html",
    "posts/102.hello-world.html",
  ]);
  expect(sent.checks[0]).toMatchObject({
    platform: "substack",
    kind: "posts",
    consent: false,
  });
  expect(sent.applies).toEqual([]);
  expect(await overflowsSideways(page)).toBe(false);

  await importButton.click();
  await expect(page.getByTestId("import-report")).toHaveText(
    "2 posts · 1 for paid subscribers",
  );
  await expect(
    page.getByRole("link", { name: "Open the posts" }),
  ).toHaveAttribute("href", "/admin/newsletter");
  await expect(page.getByText("Earlier imports")).toBeVisible();
  expect(sent.applies).toHaveLength(1);
});

test("a Kit list waits for the admin's word that its people subscribed there", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/newsletter/import?platform=kit&kind=subscribers");
  await expect(page.getByRole("radio", { name: /Kit/ })).toBeChecked();
  const consent = page.getByRole("checkbox", {
    name: "These people subscribed to my newsletter on Kit",
  });
  await expect(consent).not.toBeChecked();
  await expect(
    page.getByText(/Nobody imported gets an email now/),
  ).toBeVisible();
  const list =
    "first_name,email,created_at,status\nAna,ana@example.com,2024-02-01,active\n";
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "subscribers.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(list),
  });
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "1 subscriber · 1 bounced or complained · 1 skipped",
  );
  await expect(
    page.getByRole("table", { name: "Rows to look at" }).getByText("Line 4"),
  ).toBeVisible();
  const importButton = page.getByRole("button", {
    name: "Import",
    exact: true,
  });
  await expect(importButton).toBeDisabled();
  await consent.check();
  await importButton.click();
  await expect(page.getByTestId("import-report")).toHaveText(
    "1 subscriber · 1 bounced or complained · 1 skipped",
  );
  await expect(
    page.getByRole("link", { name: "Open the subscribers" }),
  ).toHaveAttribute(
    "href",
    "/admin/audience?tab=subscribers&source=import%3Akit",
  );
  expect(sent.applies).toEqual([
    {
      platform: "kit",
      kind: "subscribers",
      consent: true,
      files: [{ name: "subscribers.csv", text: list }],
    },
  ]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("a Ghost list's paying members: the check says whose subscription moves", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/newsletter/import?platform=ghost&kind=subscribers");
  const list =
    "email,name,status,stripe_customer_id\nana@example.com,Ana,paid,cus_Q1w2E3r4\n";
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "members.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(list),
  });
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "3 subscribers · 3 paying there · 1 paid subscription moves · 2 paid subscriptions can't move",
  );
  await expect(page.getByText(/at the price they pay now/)).toBeVisible();
  await expect(
    page.getByText(/1 paying subscriber has no Stripe customer/),
  ).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Rows to look at" }).getByText("Line 3"),
  ).toBeVisible();
  await page
    .getByRole("checkbox", {
      name: "These people subscribed to my newsletter on Ghost",
    })
    .check();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toHaveText(
    "3 subscribers · 3 paying there · 1 paid subscription moves · 2 paid subscriptions can't move",
  );
  await expect(
    page.getByText(
      "Paid subscriptions brought over: 1 waiting for their person to sign in.",
    ),
  ).toBeVisible();
  expect(sent.applies).toHaveLength(1);
  expect(await overflowsSideways(page)).toBe(false);
});

test("Ghost posts take the old site's address, for its images", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/newsletter/import?platform=ghost");
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "ghost-export.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"db":[{"data":{"posts":[]}}]}'),
  });
  await page
    .getByLabel(/Your Ghost site's address/)
    .fill("https://example.ghost.io");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toBeVisible();
  expect(sent.checks[0]).toMatchObject({
    platform: "ghost",
    kind: "posts",
    siteUrl: "https://example.ghost.io",
  });
});

test("the demo viewer can look at the import page but not import", async ({
  page,
}) => {
  await importPage(page, "viewer");
  await page.goto("/admin/newsletter/import");
  await expect(
    page.getByText("Importing is for the site's admins"),
  ).toBeVisible();
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "export.zip",
    mimeType: "application/zip",
    buffer: substackZip,
  });
  await expect(page.getByRole("button", { name: "Check" })).toBeDisabled();
});

test("on a phone, the newsletter import page fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importPage(page);
  await page.goto("/admin/newsletter/import");
  await page.getByLabel("Export (zip, CSV, JSON or feed)").setInputFiles({
    name: "export.zip",
    mimeType: "application/zip",
    buffer: substackZip,
  });
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByTestId("import-summary")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
});
