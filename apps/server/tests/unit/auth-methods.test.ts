import assert from "node:assert/strict";
import test from "node:test";
import { authMethodsResponseSchema } from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import {
  authMethods,
  authMethodsRoutes,
  pwnedPasswordCheck,
  socialProviderCredentials,
} from "../../src/modules/auth/methods.js";

const raw = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_SECRET: "a".repeat(32),
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
};
const bare = readEnvironment(raw);

async function served(env: typeof bare) {
  const response = await authMethodsRoutes(env).request("/auth-methods");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return authMethodsResponseSchema.parse(await response.json());
}

test("a bare deploy offers passkeys and two-factor, and nothing that needs email or a provider", async () => {
  assert.deepEqual(await served(bare), {
    magicLink: false,
    passkey: true,
    twoFactor: true,
    social: [],
    emailVerification: false,
    passwordReset: false,
  });
});

test("configured email templates and providers are offered, providers in a fixed order", async () => {
  const env = readEnvironment({
    ...raw,
    LOOPS_API_KEY: "loops-key",
    LOOPS_MAGIC_LINK_TEMPLATE_ID: "magic",
    LOOPS_VERIFY_EMAIL_TEMPLATE_ID: "verify",
    LOOPS_RESET_PASSWORD_TEMPLATE_ID: "reset",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
  assert.deepEqual(await served(env), {
    magicLink: true,
    passkey: true,
    twoFactor: true,
    social: ["google", "github"],
    emailVerification: true,
    passwordReset: true,
  });
});

test("a template without the Loops key, or half a provider, is not offered", () => {
  const env = readEnvironment({
    ...raw,
    LOOPS_MAGIC_LINK_TEMPLATE_ID: "magic",
    LOOPS_VERIFY_EMAIL_TEMPLATE_ID: "verify",
    GOOGLE_CLIENT_ID: "google-id",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
  });
  const methods = authMethods(env);
  assert.equal(methods.magicLink, false);
  assert.equal(methods.emailVerification, false);
  assert.deepEqual(methods.social, ["github"]);
  assert.deepEqual(socialProviderCredentials(env), {
    github: { clientId: "github-id", clientSecret: "github-secret" },
  });
  // The response never carries a client id or secret.
  assert.ok(!JSON.stringify(methods).includes("github-id"));
});

test("the breach check is on in production and off elsewhere unless set", () => {
  assert.equal(pwnedPasswordCheck(bare), false);
  assert.equal(pwnedPasswordCheck({ ...bare, NODE_ENV: "development" }), false);
  assert.equal(pwnedPasswordCheck({ ...bare, NODE_ENV: "production" }), true);
  assert.equal(
    pwnedPasswordCheck({
      ...bare,
      NODE_ENV: "production",
      PWNED_PASSWORD_CHECK: "off",
    }),
    false,
  );
  assert.equal(
    pwnedPasswordCheck(readEnvironment({ ...raw, PWNED_PASSWORD_CHECK: "on" })),
    true,
  );
  assert.throws(() => readEnvironment({ ...raw, PWNED_PASSWORD_CHECK: "yes" }));
  assert.equal(
    readEnvironment({ ...raw, PWNED_PASSWORD_CHECK: "" }).PWNED_PASSWORD_CHECK,
    undefined,
  );
});

test("APP_NAME defaults to the starter's name", () => {
  assert.equal(bare.APP_NAME, "React SaaS Starter");
  assert.equal(
    readEnvironment({ ...raw, APP_NAME: "" }).APP_NAME,
    "React SaaS Starter",
  );
  assert.equal(
    readEnvironment({ ...raw, APP_NAME: "Kestrel" }).APP_NAME,
    "Kestrel",
  );
});
