import { expect, type Page, type Route, test } from "@playwright/test";

const runtimeErrors = new WeakMap<Page, string[]>();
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
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "null",
    }),
  );
});
test("private account URL leads to a working sign-in form", async ({
  page,
}) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
});
test("server authentication errors remain actionable", async ({ page }) => {
  await page.route("**/api/auth/sign-in/email", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      }),
    }),
  );
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill("member@example.com");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByRole("alert")).toContainText(
    /invalid email or password/i,
  );
  await expect(page.getByRole("button", { name: /sign in/i })).toBeEnabled();
});

test("invitation links preserve the return destination through sign-in", async ({
  page,
}) => {
  await page.goto("/invitations/example");
  await expect(page).toHaveURL(/\/sign-in/);
  expect(new URL(page.url()).searchParams.get("redirect")).toBe(
    "/invitations/example",
  );
});

test("missing reset tokens give a recovery link instead of submitting an invalid request", async ({
  page,
}) => {
  await page.goto("/reset-password");
  await expect(page.getByRole("alert")).toContainText(/invalid or expired/i);
  await expect(page.getByRole("alert")).toContainText(
    "Reset links work once and expire after an hour.",
  );
  await expect(
    page.getByRole("link", { name: "Get a new reset link" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save new password" }),
  ).toHaveCount(0);
});

test("the inbox screens say how long each emailed link works", async ({
  page,
}) => {
  const ok = (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: true }),
    });
  await page.route("**/api/auth/request-password-reset", ok);
  await page.route("**/api/auth/sign-in/magic-link", ok);
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        magicLink: true,
        passkey: false,
        twoFactor: true,
        social: [],
        emailVerification: true,
        passwordReset: true,
      }),
    }),
  );

  await page.goto("/forgot-password");
  await page.getByLabel("Email", { exact: true }).fill("member@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("It expires in an hour.")).toBeVisible();

  await page.goto("/sign-in");
  await page.getByRole("button", { name: /email me a link instead/i }).click();
  await page.getByLabel("Email", { exact: true }).fill("member@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("It expires in 5 minutes.")).toBeVisible();
});

test("sign-up shows password strength and keeps the destination", async ({
  page,
}) => {
  await page.goto("/sign-up?redirect=%2Finvitations%2Fexample");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await expect(page.getByText("7 more characters")).toBeVisible();
  await page
    .getByLabel("Password", { exact: true })
    .fill("a long passphrase of words");
  await expect(page.getByText("Strong password")).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Finvitations%2Fexample/);
});

test("sign-in offers only the methods the server has configured", async ({
  page,
}) => {
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        magicLink: true,
        passkey: false,
        twoFactor: true,
        social: ["github"],
        emailVerification: true,
        passwordReset: true,
      }),
    }),
  );
  await page.goto("/sign-in");
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /google/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /passkey/i })).toHaveCount(0);
  await page.getByRole("button", { name: /email me a link instead/i }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Email me a sign-in link" }),
  ).toBeVisible();
});

test("the two-factor step submits a full code and offers backup codes", async ({
  page,
}) => {
  let body: unknown = null;
  await page.route("**/api/auth/two-factor/verify-totp", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ code: "INVALID_CODE", message: "Invalid code" }),
    });
  });
  await page.goto("/two-factor");
  await page
    .getByRole("textbox", { name: "Authentication code" })
    .fill("123456");
  await expect(page.getByRole("alert")).toContainText(/code isn't right/i);
  expect(body).toMatchObject({ code: "123456", trustDevice: true });
  await page.getByRole("button", { name: /backup code instead/i }).click();
  await expect(page.getByLabel("Backup code")).toBeVisible();
});

test("the design system renders without an account", async ({ page }) => {
  await page.goto("/design-system");
  await expect(
    page.getByRole("heading", { level: 1, name: /building blocks/i }),
  ).toBeVisible();
  for (const name of ["Foundations", "Buttons", "Patterns"])
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
});
