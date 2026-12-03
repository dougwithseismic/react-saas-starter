import { expect, type Page, test } from "@playwright/test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  formFields,
  formQuestionCount,
  type Submission,
} from "@repo/contracts";

// A form's inbox drawer from the keyboard, against a stubbed API. The
// drawer is the shared Inspector (features/admin/list.tsx): Next and
// Previous show another submission in a new drawer without moving focus
// or scrolling the list, and closing it focuses the row shown last.
const now = "2026-12-01T10:00:00.000Z";
const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [{ id: "fname", key: "name", type: "text", label: "Name" }],
    },
  ],
  settings: defaultFormSettings,
};
const names = ["Ada", "Grace", "Hedy", "Katherine", "Margaret", "Radia"];
const form: FormDetail = {
  id: "form_inbox",
  name: "Contact",
  slug: "contact",
  status: "live",
  unpublished: false,
  submissions: names.length,
  newSubmissions: 0,
  lastSubmissionAt: now,
  updatedAt: now,
  publishedAt: now,
  fields: formQuestionCount(definition),
  draft: definition,
  published: definition,
  screens: {},
  publishedScreens: {},
  layout: null,
  publishedLayout: null,
  pages: [],
};
const submissions: Submission[] = names.map((name, index) => ({
  id: `sub_${index}`,
  formId: form.id,
  status: "read",
  starred: false,
  email: null,
  answers: { name },
  context: {
    page: "/contact",
    title: "Contact",
    referrer: null,
    utm: {},
    clickIds: {},
    firstTouch: null,
    locale: "en-GB",
    device: "desktop",
    country: null,
    variants: [],
    userId: null,
    userEmail: null,
    spamReason: null,
  },
  createdAt: now,
}));

async function stubInbox(page: Page) {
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
  const base = `**/api/admin/forms/${form.id}`;
  await page.route(base, (route) => route.fulfill({ json: form }));
  await page.route(`${base}/submissions?*`, (route) =>
    route.fulfill({
      json: {
        submissions,
        fields: formFields(definition),
        counts: { inbox: submissions.length, all: submissions.length },
        total: submissions.length,
        page: 1,
        pageSize: 25,
      },
    }),
  );
  await page.route(`${base}/submissions/*`, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop();
    const found = submissions.find((submission) => submission.id === id);
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  await page.route(`${base}/submissions/*/deliveries`, (route) =>
    route.fulfill({ json: { deliveries: [] } }),
  );
}

test("Next and Previous in the inbox drawer keep focus, and closing it focuses the row shown", async ({
  page,
  isMobile,
}) => {
  await stubInbox(page);
  await page.goto(`/admin/forms/${form.id}?tab=submissions`);
  const rows = page.locator("tr[data-row]");
  await expect(rows).toHaveCount(names.length);
  const drawer = page.getByRole("complementary", { name: "Details" });
  const opener = rows.nth(1);

  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/open=sub_1/);
  await expect(drawer.getByRole("heading", { name: "Grace" })).toBeVisible();
  // On a phone the drawer covers the page and takes focus.
  if (isMobile)
    await expect(drawer.getByRole("heading", { name: "Grace" })).toBeFocused();
  // Counts focus coming back to the row that opened it, and scrolling.
  await opener.evaluate((row) => {
    const seen = window as unknown as { openerFocus: number };
    seen.openerFocus = 0;
    row.addEventListener("focus", () => seen.openerFocus++);
  });
  const scroll = () =>
    page.evaluate(() =>
      [document.scrollingElement, ...document.querySelectorAll("*")]
        .filter((element) => element && element.scrollTop > 0)
        .map((element) => element?.scrollTop),
    );
  const scrolled = await scroll();

  const next = drawer.getByRole("button", { name: "Next" });
  const previous = drawer.getByRole("button", { name: "Previous" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/open=sub_2/);
  await expect(drawer.getByRole("heading", { name: "Hedy" })).toBeVisible();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/open=sub_3/);
  await expect(
    drawer.getByRole("heading", { name: "Katherine" }),
  ).toBeVisible();
  await expect(next).toBeFocused();
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/open=sub_2/);
  await expect(drawer.getByRole("heading", { name: "Hedy" })).toBeVisible();
  await expect(previous).toBeFocused();
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  expect(
    await page.evaluate(
      () => (window as unknown as { openerFocus: number }).openerFocus,
    ),
  ).toBe(0);
  expect(await scroll()).toEqual(scrolled);

  // Focus on Previous shows its tooltip, the layer on top: one Escape
  // closes that, the next one the drawer.
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toHaveText("Previous (k)");
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page).not.toHaveURL(/open=/);
  await expect(rows.nth(2)).toBeFocused();
});

test("once focus leaves the inbox drawer for the page, j leaves it there", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "on a phone the drawer covers the page");
  await stubInbox(page);
  await page.goto(`/admin/forms/${form.id}?tab=submissions&open=sub_1`);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer.getByRole("heading", { name: "Grace" })).toBeVisible();
  const next = drawer.getByRole("button", { name: "Next" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("heading", { name: "Hedy" })).toBeVisible();
  await expect(next).toBeFocused();
  // A click on a blank part of the page takes focus out of the drawer.
  await page.getByRole("columnheader", { name: "Received" }).click();
  await expect(next).not.toBeFocused();
  await page.keyboard.press("j");
  await expect(page).toHaveURL(/open=sub_3/);
  await expect(
    drawer.getByRole("heading", { name: "Katherine" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      document
        .querySelector("[data-inspector]")
        ?.contains(document.activeElement),
    ),
  ).toBe(false);
});

test("j and e wait while the drawer's delete confirm is open", async ({
  page,
}) => {
  await stubInbox(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/submissions"))
      writes.push(`${request.method()} ${request.url()}`);
  });
  await page.goto(`/admin/forms/${form.id}?tab=submissions&open=sub_1`);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer.getByRole("heading", { name: "Grace" })).toBeVisible();
  await drawer.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Delete this submission?",
  });
  await expect(confirm).toBeVisible();
  await page.keyboard.press("j");
  await page.keyboard.press("e");
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(/open=sub_1/);
  // The confirm hides the page from assistive tech while it's open, so the
  // drawer is checked once it's closed: still Grace, nothing archived.
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(drawer.getByRole("heading", { name: "Grace" })).toBeVisible();
  await expect(page).toHaveURL(/open=sub_1/);
  expect(writes).toEqual([]);
});
