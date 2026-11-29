import { expect, type Page, test } from "@playwright/test";
import type { SsoProvider } from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: these runs prove the screens. Better Auth's SSO plugin,
// the identity provider round trip, domain proof and "Require SSO" are tested
// against a local OpenID Connect provider in apps/server.
const organization = { id: "org_e2e", name: "Acme" };
const ssoUrl = `**/api/organizations/${organization.id}/sso`;
const callbackUrl = `http://127.0.0.1:4301/api/auth/sso/callback/org-${organization.id}`;
const record = {
  name: `_sso-verification-org-${organization.id}.acme.com`,
  value: "sso-verification-org-org_e2e=test-token",
};
const provider: SsoProvider = {
  issuer: "https://acme.okta.com",
  discoveryUrl: null,
  clientId: "0oa-test-client",
  clientSecretSet: true,
  domain: "acme.com",
  domainVerified: false,
  domainRecord: record,
  requireSso: false,
  createdAt: "2026-11-29T00:00:00.000Z",
};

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
});

async function signedInAsOwner(page: Page) {
  const now = new Date().toISOString();
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: organization.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Owner",
          email: "owner@acme.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
}

test("an owner connects a provider, proves the domain and requires SSO", async ({
  page,
}) => {
  await signedInAsOwner(page);
  let state: { callbackUrl: string; provider: SsoProvider | null } = {
    callbackUrl,
    provider: null,
  };
  const sent: unknown[] = [];
  await page.route(ssoUrl, async (route) => {
    const method = route.request().method();
    if (method === "PUT") {
      const body = route.request().postDataJSON();
      sent.push(body);
      state = {
        callbackUrl,
        provider: {
          ...provider,
          issuer: body.issuer,
          clientId: body.clientId,
          domain: body.domain,
        },
      };
    }
    if (method === "DELETE") state = { callbackUrl, provider: null };
    await route.fulfill({ json: state });
  });
  await page.route(`${ssoUrl}/verify-domain`, (route) => {
    if (!state.provider) return route.fulfill({ status: 404, json: {} });
    state = {
      callbackUrl,
      provider: { ...state.provider, domainVerified: true, domainRecord: null },
    };
    return route.fulfill({ json: state });
  });
  await page.route(`${ssoUrl}/require`, (route) => {
    const { required } = route.request().postDataJSON();
    if (!state.provider) return route.fulfill({ status: 404, json: {} });
    state = {
      callbackUrl,
      provider: { ...state.provider, requireSso: required },
    };
    return route.fulfill({ json: state });
  });

  await page.goto(`/organisations/${organization.id}/sso`);
  await expect(
    page.getByRole("heading", { name: "Single sign-on", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(callbackUrl)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy" })).toBeVisible();

  await page.getByLabel("Issuer URL").fill("https://acme.okta.com");
  await page.getByLabel("Client ID").fill("0oa-test-client");
  await page.getByLabel("Client secret").fill("test-client-secret");
  await page.getByLabel("Email domain").fill("acme.com");
  await page.getByRole("button", { name: "Save provider" }).click();
  await expect(
    page.getByText("Saved. Next, prove your organisation owns the domain."),
  ).toBeVisible();
  expect(sent[0]).toEqual({
    issuer: "https://acme.okta.com",
    clientId: "0oa-test-client",
    clientSecret: "test-client-secret",
    domain: "acme.com",
  });
  // The secret is never shown back.
  await expect(page.getByLabel("Client secret")).toHaveValue("");
  await expect(
    page.getByText("Saved, and never shown again.", { exact: false }),
  ).toBeVisible();

  // Not required until the domain is proven.
  await expect(page.getByText("Not verified")).toBeVisible();
  await expect(page.getByText(record.name)).toBeVisible();
  await expect(page.getByText(record.value)).toBeVisible();
  await expect(page.getByRole("switch")).toBeDisabled();
  await snap(page, "settings-unverified");
  await page.getByRole("button", { name: "Check the record" }).click();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  await page.getByRole("switch").click();
  await expect(
    page.getByText("Single sign-on is now required for your domain."),
  ).toBeVisible();
  await expect(page.getByRole("switch")).toBeChecked();
  await snap(page, "settings");

  // Saving again without a secret keeps the stored one.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent[1]).not.toHaveProperty("clientSecret");

  await page.getByRole("button", { name: "Remove single sign-on" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Single sign-on removed.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save provider" }),
  ).toBeVisible();
});

test("a non-owner is told only owners manage single sign-on", async ({
  page,
}) => {
  await signedInAsOwner(page);
  await page.route(ssoUrl, (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "OWNER_REQUIRED",
          message: "Only the organisation's owners can manage single sign-on",
          requestId: "e2e",
        },
      },
    }),
  );
  await page.goto(`/organisations/${organization.id}/sso`);
  await expect(page.getByRole("alert")).toContainText(
    "Only the organisation's owners can manage single sign-on",
  );
  await expect(page.getByLabel("Client secret")).toHaveCount(0);
});

test.describe("signing in", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/auth/get-session*", (route) =>
      route.fulfill({ contentType: "application/json", body: "null" }),
    );
  });

  test("a work email goes to the organisation's identity provider", async ({
    page,
  }) => {
    let asked: Record<string, unknown> | null = null;
    await page.route("**/api/auth/sign-in/sso", (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({
        json: {
          url: "https://acme.okta.com/oauth2/v1/authorize?client_id=0oa-test-client",
          redirect: true,
        },
      });
    });
    await page.route("https://acme.okta.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Okta</title><h1>Acme sign-in</h1>",
      }),
    );
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Sign in with SSO" }).click();
    await expect(page).toHaveURL(/method=sso/);
    await expect(
      page.getByRole("heading", { name: "Sign in with SSO" }),
    ).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
    await page.getByLabel("Email", { exact: true }).fill("jane@acme.com");
    await snap(page, "sign-in");
    await page.getByRole("button", { name: "Continue with SSO" }).click();
    await expect(page).toHaveURL(/^https:\/\/acme\.okta\.com\//);
    expect(asked).toMatchObject({
      email: "jane@acme.com",
      errorCallbackURL: expect.stringMatching(/\/sign-in\?method=sso$/),
    });
  });

  test("a domain without single sign-on says so", async ({ page }) => {
    await page.route("**/api/auth/sign-in/sso", (route) =>
      route.fulfill({
        status: 404,
        json: {
          code: "SSO_NOT_SET_UP",
          message:
            "Single sign-on isn't set up for example.org. Sign in another way, or ask your organisation's owner.",
        },
      }),
    );
    await page.goto("/sign-in?method=sso");
    await page.getByLabel("Email", { exact: true }).fill("sam@example.org");
    await page.getByRole("button", { name: "Continue with SSO" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Single sign-on isn't set up for example.org",
    );
    await page
      .getByRole("link", { name: "Use another way to sign in" })
      .click();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  });

  test("a password refused for a required-SSO domain points to SSO", async ({
    page,
  }) => {
    await page.route("**/api/auth/sign-in/email", (route) =>
      route.fulfill({
        status: 403,
        json: {
          code: "SSO_REQUIRED",
          message:
            "Your organisation signs in with single sign-on. Choose “Sign in with SSO” and use your work email.",
        },
      }),
    );
    await page.goto("/sign-in");
    await page.getByLabel("Email", { exact: true }).fill("bob@acme.com");
    await page.getByLabel("Password", { exact: true }).fill("a-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("signs in with single sign-on");
    await alert.getByRole("link", { name: "Sign in with SSO" }).click();
    await expect(page).toHaveURL(/method=sso/);
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      "bob@acme.com",
    );
    await expect(
      page.getByRole("button", { name: "Continue with SSO" }),
    ).toBeVisible();
  });

  test("an error back from the provider is explained", async ({ page }) => {
    await page.goto("/sign-in?method=sso&error=invalid_provider");
    await expect(page.getByRole("alert")).toContainText(
      "Single sign-on didn't finish.",
    );
  });
});

// Screenshots for review, kept out of the repo.
function shot(name: string) {
  const project = test.info().project.name;
  const folder = process.env.SSO_SHOTS ?? test.info().outputPath();
  return `${folder}/${name}-${project}.png`;
}

/** A full-page screenshot once the page's transitions have finished. */
async function snap(page: Page, name: string) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
  await page.screenshot({ path: shot(name), fullPage: true });
}
