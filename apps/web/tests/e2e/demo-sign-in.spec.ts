import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { featureByKey, featureTryHref, readOnlyMessage } from "@repo/contracts";
import { stubShell } from "./shell";

// One click into the read-only demo (PRD 106): a feature page's Try it signs
// into the demo by itself and opens the screen, and a write there is refused
// with the demo's message. The API is stubbed; the refusal itself is tested
// against a database in apps/server (read-only.test.ts).
const now = "2026-12-02T10:00:00.000Z";

const demo = {
  id: "user_demo",
  name: "Jordan Ellis",
  email: "jordan@northwind.example",
  emailVerified: true,
  onboardedAt: "2026-01-01T00:00:00.000Z",
  role: "viewer",
  createdAt: now,
  updatedAt: now,
};

function watchErrors(page: BrowserPage) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** Signed out until the demo signs in; counts the sign-ins. */
async function demoApi(page: BrowserPage, signedIn = false) {
  const state = { session: signedIn, signIns: 0 };
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    state.session
      ? route.fulfill({
          json: {
            session: {
              id: "session_demo",
              userId: demo.id,
              activeOrganizationId: null,
              expiresAt: "2027-01-01T00:00:00.000Z",
              createdAt: now,
              updatedAt: now,
            },
            user: demo,
          },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/demo-account", (route) =>
    route.fulfill({
      json: { account: { email: demo.email, password: "look-around" } },
    }),
  );
  await page.route("**/api/auth/sign-in/email", (route) => {
    state.signIns++;
    state.session = true;
    return route.fulfill({
      json: { redirect: false, token: "token_demo", user: demo },
    });
  });
  // The demo can't change anything: Better Auth's paths answer like this.
  await page.route("**/api/auth/update-user", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "READ_ONLY", message: readOnlyMessage },
    }),
  );
  return state;
}

test("Try it opens the screen in the read-only demo in one click, and a change there is refused kindly", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const state = await demoApi(page);
  const forms = featureByKey("forms");
  expect(forms && featureTryHref(forms)).toMatch(
    /^\/sign-in\?demo=1&redirect=%2Fadmin%2F/,
  );

  // A Try it link, to the account screen, where a change is one field.
  await page.goto("/sign-in?demo=1&redirect=%2Faccount");
  await expect(page).toHaveURL(/\/account$/);
  expect(state.signIns).toBe(1);

  await page.getByLabel("Name", { exact: true }).fill("Someone else");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(readOnlyMessage).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("someone already signed in goes straight to the screen, keeping their own session", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const state = await demoApi(page, true);
  await page.goto("/sign-in?demo=1&redirect=%2Faccount");
  await expect(page).toHaveURL(/\/account$/);
  expect(state.signIns).toBe(0);
  expect(errors).toEqual([]);
});

test("without demo=1 the sign-in page waits for a click", async ({ page }) => {
  const errors = watchErrors(page);
  const state = await demoApi(page);
  await page.goto("/sign-in?redirect=%2Faccount");
  const open = page.getByRole("button", { name: "Open the demo" });
  await expect(open).toBeVisible();
  expect(state.signIns).toBe(0);
  await open.click();
  await expect(page).toHaveURL(/\/account$/);
  expect(state.signIns).toBe(1);
  expect(errors).toEqual([]);
});
