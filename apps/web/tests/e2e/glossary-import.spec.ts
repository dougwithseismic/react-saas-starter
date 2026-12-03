import { expect, type Page, test } from "@playwright/test";
import {
  type AdminGlossaryList,
  type GlossaryImportResult,
  glossaryImportLimits,
  glossaryImportTooLarge,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Glossary import and export (PRD 96, part B), against a stubbed API: an
// admin opens Import from the glossary, picks Webflow, chooses a file,
// previews it (Add, Update, Unchanged and Skip, with reasons), imports it
// and reads the result, on a desktop and on a phone, where nothing runs
// off the side; a file over the limit is refused before it's sent; and the
// list links to the CSV export. Parsing, matching, the limits, idempotence
// and who may call what are tested against a database in apps/server.
const now = "2026-12-03T10:00:00.000Z";

const session = {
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
    role: "admin",
    createdAt: now,
    updatedAt: now,
  },
};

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
/** A row's note shows once: in Detail on wide screens, under the name on a phone. */
const note = (page: Page, table: string, text: string) =>
  page
    .getByRole("table", { name: table })
    .getByText(text)
    .filter({ visible: true });
/** Whether a table is wider than the box it sits in (it would scroll). */
const tableOverflows = (page: Page, name: string) =>
  page.getByRole("table", { name }).evaluate((table) => {
    const box = table.parentElement as HTMLElement;
    return table.scrollWidth > box.clientWidth + 1;
  });

const file = [
  "Name,Slug,Collection ID,Item ID,Archived,Draft,Short Definition,Explanation",
  'Churn rate,churn-rate,c1,i1,false,false,The share of customers who leave.,"<p>Lost customers over all customers.</p>"',
  "Lifetime value,ltv,c1,i2,false,false,,",
  "Monthly recurring revenue,mrr,c1,i3,false,false,Revenue each month.,",
  "Burn rate,burn-rate,c1,i4,false,false,How fast cash goes.,",
  "Old term,old-term,c1,i5,true,false,Gone.,",
].join("\n");

const rows: GlossaryImportResult["rows"] = [
  { line: 2, name: "Churn rate", slug: "churn-rate", action: "create" },
  {
    line: 3,
    name: "Lifetime value with a name long enough to need truncating on a phone screen",
    slug: "ltv",
    action: "create",
    reason:
      "Added as a draft until it's ready to publish. Write the short definition: it's what search results and the hover card show.",
  },
  {
    line: 4,
    name: "Monthly recurring revenue",
    slug: "mrr",
    action: "update",
    changes: ["short definition"],
  },
  { line: 5, name: "Burn rate", slug: "burn-rate", action: "unchanged" },
  {
    line: 6,
    name: "Old term",
    slug: "old-term",
    action: "skip",
    reason: "Archived in Webflow, so it was left out.",
  },
];
const counts = { create: 2, update: 1, unchanged: 1, skip: 1, published: 1 };
const preview: GlossaryImportResult = {
  source: "webflow",
  applied: false,
  total: 5,
  counts,
  rows,
  moreRows: 0,
};
const done: GlossaryImportResult = { ...preview, applied: true };

const emptyList: AdminGlossaryList = {
  terms: [],
  counts: { all: 0, draft: 0, published: 0, agent: 0, stale: 0 },
  letters: [],
};

async function importPage(page: Page) {
  await stubShell(page);
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session }),
  );
  const sent = { previews: [] as unknown[], applies: [] as unknown[] };
  let list = emptyList;
  await page.route(
    (url) => url.pathname === "/api/admin/glossary",
    (route) => route.fulfill({ json: list }),
  );
  await page.route("**/api/admin/glossary/import/preview", (route) => {
    sent.previews.push(route.request().postDataJSON());
    return route.fulfill({ json: preview });
  });
  await page.route(
    (url) => url.pathname === "/api/admin/glossary/import",
    (route) => {
      sent.applies.push(route.request().postDataJSON());
      list = { ...emptyList, counts: { ...emptyList.counts, all: 2 } };
      return route.fulfill({ json: done });
    },
  );
  return sent;
}

async function chooseAndPreview(page: Page) {
  await page.getByRole("radio", { name: "Webflow" }).click();
  await expect(page).toHaveURL(/\/admin\/glossary\/import\?source=webflow$/);
  await page.getByLabel("CSV file").setInputFiles({
    name: "glossary.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(file),
  });
  await expect(page.getByText("Read glossary.csv.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Publish new terms" }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "2 to add · 1 to update · 1 unchanged · 1 skipped · 1 go live",
  );
}

test("an admin previews a Webflow export, imports it and reads the result", async ({
  page,
}) => {
  const sent = await importPage(page);
  await page.goto("/admin/glossary");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    "/api/admin/glossary/export.csv",
  );
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/glossary\/import$/);
  await expect(
    page.getByRole("heading", { name: "Import terms" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "CSV" })).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Preview", exact: true }),
  ).toBeDisabled();

  await chooseAndPreview(page);
  // The preview: every row's fate, and nothing written yet.
  await expect(page.getByText("5 rows read from glossary.csv.")).toBeVisible();
  const table = page.getByRole("table", { name: "Preview" });
  for (const badge of ["Add", "Update", "Unchanged", "Skip"])
    await expect(table.getByText(badge, { exact: true }).first()).toBeVisible();
  await expect(
    note(page, "Preview", "Archived in Webflow, so it was left out."),
  ).toHaveCount(1);
  await expect(
    note(page, "Preview", "Changes the short definition"),
  ).toHaveCount(1);
  expect(sent.applies).toEqual([]);
  expect(sent.previews).toEqual([
    { source: "webflow", text: file, publish: true, fileName: "glossary.csv" },
  ]);
  expect(await overflowsSideways(page)).toBe(false);

  await page.getByRole("button", { name: "Import 3 terms" }).click();
  await expect(page.getByTestId("import-result")).toHaveText(
    "2 added · 1 updated · 1 unchanged · 1 skipped · 1 published",
  );
  const toLook = page.getByRole("table", { name: "Rows to look at" });
  await expect(toLook.getByText("Old term")).toBeVisible();
  await expect(toLook.getByText("Burn rate")).toHaveCount(0);
  expect(sent.applies).toHaveLength(1);
  await page.getByRole("link", { name: "Back to the glossary" }).click();
  await expect(page).toHaveURL(/\/admin\/glossary$/);
});

test("a file over the limit is refused before it's sent", async ({ page }) => {
  const sent = await importPage(page);
  await page.goto("/admin/glossary/import?source=framer");
  await expect(page.getByRole("radio", { name: "Framer" })).toBeChecked();
  await page.getByLabel("CSV file").setInputFiles({
    name: "huge.csv",
    mimeType: "text/csv",
    buffer: Buffer.alloc(glossaryImportLimits.bytes + 1, "a"),
  });
  await expect(page.getByText(glossaryImportTooLarge)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Preview", exact: true }),
  ).toBeDisabled();
  expect(sent.previews).toEqual([]);
});

test("on a phone, the import page and its tables fit", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const sent = await importPage(page);
  await page.goto("/admin/glossary/import");
  await chooseAndPreview(page);
  expect(await overflowsSideways(page)).toBe(false);
  expect(await tableOverflows(page, "Preview")).toBe(false);
  // The reason shows under the name, where there's no Detail column.
  await expect(page.getByRole("columnheader", { name: "Detail" })).toBeHidden();
  await expect(
    note(page, "Preview", "Archived in Webflow, so it was left out."),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Import 3 terms" }).click();
  await expect(page.getByTestId("import-result")).toBeVisible();
  expect(await overflowsSideways(page)).toBe(false);
  expect(await tableOverflows(page, "Rows to look at")).toBe(false);
  expect(sent.applies).toHaveLength(1);
});
