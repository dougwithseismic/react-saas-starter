import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { createRequire, syncBuiltinESMExports } from "node:module";
import test, { mock } from "node:test";
import {
  and,
  createDatabase,
  eq,
  gt,
  inArray,
  like,
  or,
  schema,
} from "@repo/db";
import { createEmailVerificationToken } from "better-auth/api";
import { OAuth2Server } from "oauth2-mock-server";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { CookieJar } from "../fixtures/passkey.js";

// Better Auth's SSO plugin reads TXT records with node:dns. The test answers
// for each organisation's domain instead of the internet.
const dnsPromises = createRequire(import.meta.url)("node:dns/promises") as {
  resolveTxt: (name: string) => Promise<string[][]>;
};

const password = "correct-horse-battery-staple";

test("single sign-on refuses identities outside the domain, takes over unproven accounts, and Require SSO covers every session", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  // One local OpenID Connect provider serves both organisations' apps; what
  // it asserts is whatever `signingIn` says, like a hostile or misconfigured
  // tenant would.
  const idp = new OAuth2Server();
  await idp.issuer.keys.generate("RS256");
  await idp.start(0, "127.0.0.1");
  const issuer = idp.issuer.url ?? "";
  assert.ok(issuer);
  let signingIn = { sub: "", email: "", name: "" };
  idp.service.on("beforeTokenSigning", (token) => {
    Object.assign(token.payload, signingIn, { email_verified: true });
  });
  idp.service.on("beforeUserinfo", (userInfo) => {
    userInfo.body = { ...signingIn, email_verified: true };
  });

  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics, undefined, [
    new URL(issuer).origin,
  ]);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const domA = `a-${suffix}.example.net`;
  const domB = `b-${suffix}.example.net`;
  const domC = `c-${suffix}.example.net`;
  const organizations: string[] = [];
  const txt = new Map<string, string[][]>();
  mock.method(dnsPromises, "resolveTxt", async (name: string) => {
    for (const [domain, records] of txt)
      if (name.endsWith(`.${domain}`)) return records;
    throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
  });
  syncBuiltinESMExports();

  const ip = () =>
    `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  async function request(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  // Better Auth answers `{ code }`; the app's own routes `{ error: { code } }`.
  const code = async (response: Response) => {
    const body = (await response.clone().json()) as {
      code?: string;
      error?: { code?: string };
    };
    return body.code ?? body.error?.code;
  };
  async function account(email: string) {
    const response = await request("POST", "/api/auth/sign-up/email", {
      body: { email, name: email.split("@")[0], password },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    return {
      id: result.user.id,
      cookie: new CookieJar(response).header(),
      email,
    };
  }
  const passwordSignIn = (email: string) =>
    request("POST", "/api/auth/sign-in/email", { body: { email, password } });
  async function sessionUser(cookie: string) {
    const response = await request("GET", "/api/auth/get-session", { cookie });
    const body = (await response.json()) as {
      user: { id: string; email: string; emailVerified: boolean };
    } | null;
    return body?.user ?? null;
  }
  async function userRow(email: string) {
    const [row] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, email));
    return row;
  }
  const accounts = (userId: string) =>
    db
      .select({ providerId: schema.account.providerId })
      .from(schema.account)
      .where(eq(schema.account.userId, userId));
  const sessionCount = async (userId: string) =>
    (
      await db
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.userId, userId))
    ).length;
  async function organization(owner: { cookie: string }, slug: string) {
    const made = await request("POST", "/api/auth/organization/create", {
      cookie: owner.cookie,
      body: { name: slug, slug: `${slug}-${suffix}` },
    });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = (await made.json()) as { id: string };
    organizations.push(id);
    return id;
  }
  const ssoBase = (organizationId: string) =>
    `/api/organizations/${organizationId}/sso`;
  /** Saves a provider for the organisation and proves its domain. */
  async function setUp(
    owner: { cookie: string },
    orgId: string,
    domain: string,
  ) {
    let response = await request("PUT", ssoBase(orgId), {
      cookie: owner.cookie,
      body: {
        issuer,
        clientId: `client-${orgId}`,
        clientSecret: `secret-${orgId}`,
        domain,
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const settings = (await response.json()) as {
      provider: { domainRecord: { value: string } | null };
    };
    txt.set(domain, [[settings.provider.domainRecord?.value ?? ""]]);
    response = await request("POST", `${ssoBase(orgId)}/verify-domain`, {
      cookie: owner.cookie,
    });
    assert.equal(response.status, 200, await response.clone().text());
    return `org-${orgId}`;
  }
  /**
   * Starts SSO for `routeEmail`, lets the identity provider assert
   * `identity`, and follows the redirect back to our callback.
   */
  async function ssoSignIn(
    routeEmail: string,
    identity: { sub: string; email: string },
  ) {
    const jar = new CookieJar();
    let response = await request("POST", "/api/auth/sign-in/sso", {
      body: { email: routeEmail, callbackURL: `${env.APP_ORIGIN}/dashboard` },
    });
    assert.equal(response.status, 200, await response.clone().text());
    jar.take(response);
    const started = (await response.json()) as { url: string };
    signingIn = { ...identity, name: identity.email.split("@")[0] ?? "" };
    const atIdp = await fetch(started.url, { redirect: "manual" });
    const back = new URL(atIdp.headers.get("location") ?? "");
    response = await app.request(`${back.pathname}${back.search}`, {
      headers: { cookie: jar.header(), [CLIENT_IP_HEADER]: ip() },
    });
    jar.take(response);
    const location = new URL(
      response.headers.get("location") ?? "/",
      env.APP_ORIGIN,
    );
    return { response, jar, location };
  }

  try {
    const ownerA = await account(`owner@${domA}`);
    const ownerB = await account(`owner@${domB}`);
    const ownerC = await account(`owner@${domC}`);
    const orgA = await organization(ownerA, "acme");
    const orgB = await organization(ownerB, "rival");
    const orgC = await organization(ownerC, "third");
    const providerA = await setUp(ownerA, orgA, domA);
    const providerB = await setUp(ownerB, orgB, domB);

    await t.test(
      "an identity provider can't vouch for another organisation's domain",
      async () => {
        // A new person: the rival's provider asserts an address at Acme.
        const victim = `victim@${domA}`;
        let signedIn = await ssoSignIn(`mallory@${domB}`, {
          sub: `victim-${suffix}`,
          email: victim,
        });
        assert.equal(signedIn.response.status, 302);
        assert.equal(
          signedIn.location.searchParams.get("error"),
          "SSO_EMAIL_OUTSIDE_DOMAIN",
        );
        assert.equal(await userRow(victim), undefined, "no account made");
        assert.equal(await sessionUser(signedIn.jar.header()), null);

        // An existing, verified account: nothing is linked or signed in. The
        // plugin refuses first here (it treats an address outside the
        // provider's domain as unverified, so won't link it); the
        // validateUserInfo check is the backstop if that ever changes.
        const erin = await account(`erin@${domA}`);
        await db
          .update(schema.user)
          .set({ emailVerified: true })
          .where(eq(schema.user.id, erin.id));
        const before = await sessionCount(erin.id);
        signedIn = await ssoSignIn(`mallory@${domB}`, {
          sub: `erin-at-b-${suffix}`,
          email: erin.email,
        });
        assert.equal(signedIn.response.status, 302);
        assert.ok(signedIn.location.searchParams.get("error"));
        assert.equal(await sessionUser(signedIn.jar.header()), null);
        assert.deepEqual(
          (await accounts(erin.id)).map((row) => row.providerId),
          ["credential"],
        );
        assert.equal(await sessionCount(erin.id), before);

        // The browser can't choose the provider: an email at Acme goes to
        // Acme's app whatever provider id it names, and a provider id alone
        // is refused.
        let response = await request("POST", "/api/auth/sign-in/sso", {
          body: {
            email: `mallory@${domA}`,
            providerId: providerB,
            callbackURL: `${env.APP_ORIGIN}/dashboard`,
          },
        });
        assert.equal(response.status, 200, await response.clone().text());
        const url = new URL(((await response.json()) as { url: string }).url);
        assert.equal(url.searchParams.get("client_id"), `client-${orgA}`);
        response = await request("POST", "/api/auth/sign-in/sso", {
          body: { providerId: providerB, callbackURL: "/dashboard" },
        });
        assert.equal(response.status, 400);
        // A private identity provider is trusted for the sign-in, never as
        // the place to land afterwards.
        response = await request("POST", "/api/auth/sign-in/sso", {
          body: {
            email: `jane@${domA}`,
            callbackURL: `${new URL(issuer).origin}/steal`,
          },
        });
        assert.equal(response.status, 403);
        assert.equal(await code(response), "INVALID_CALLBACK_URL");
      },
    );

    await t.test(
      "an SSO sign-in verifies the email and takes over an unproven account",
      async () => {
        // A new person arrives verified.
        let signedIn = await ssoSignIn(`jane@${domA}`, {
          sub: `jane-${suffix}`,
          email: `jane@${domA}`,
        });
        assert.equal(signedIn.location.pathname, "/dashboard");
        assert.equal((await userRow(`jane@${domA}`))?.emailVerified, true);

        // Someone registered dave@ with a password but never proved the
        // address. Dave's SSO sign-in links, and the squatter's password and
        // sessions are gone.
        const dave = await account(`dave@${domA}`);
        assert.equal((await userRow(dave.email))?.emailVerified, false);
        signedIn = await ssoSignIn(dave.email, {
          sub: `dave-${suffix}`,
          email: dave.email,
        });
        assert.equal(signedIn.response.status, 302);
        assert.equal(signedIn.location.pathname, "/dashboard");
        assert.deepEqual(
          (await accounts(dave.id)).map((row) => row.providerId),
          [providerA],
        );
        assert.equal((await userRow(dave.email))?.emailVerified, true);
        assert.equal(
          await sessionUser(dave.cookie),
          null,
          "old session revoked",
        );
        assert.equal((await sessionUser(signedIn.jar.header()))?.id, dave.id);
        assert.equal((await passwordSignIn(dave.email)).status, 401);

        // A verified account links and keeps its password.
        const erin = await userRow(`erin@${domA}`);
        assert.ok(erin?.emailVerified);
        signedIn = await ssoSignIn(erin.email, {
          sub: `erin-${suffix}`,
          email: erin.email,
        });
        assert.equal(signedIn.location.pathname, "/dashboard");
        assert.deepEqual(
          (await accounts(erin.id)).map((row) => row.providerId).sort(),
          ["credential", providerA].sort(),
        );
        assert.equal((await passwordSignIn(erin.email)).status, 200);

        // The organisation's owner keeps their password even unverified: it's
        // their way in if the provider breaks.
        assert.equal((await userRow(ownerA.email))?.emailVerified, false);
        signedIn = await ssoSignIn(ownerA.email, {
          sub: `owner-a-${suffix}`,
          email: ownerA.email,
        });
        assert.equal(signedIn.location.pathname, "/dashboard");
        assert.equal((await userRow(ownerA.email))?.emailVerified, true);
        assert.ok(
          (await accounts(ownerA.id)).some(
            (row) => row.providerId === "credential",
          ),
        );
        assert.ok(await sessionUser(ownerA.cookie));
      },
    );

    await t.test(
      "Require SSO signs people out and refuses every other way in",
      async () => {
        const bob = await account(`bob@${domA}`);
        assert.ok(await sessionUser(bob.cookie));
        let response = await request("PUT", `${ssoBase(orgA)}/require`, {
          cookie: ownerA.cookie,
          body: { required: true },
        });
        assert.equal(response.status, 200, await response.clone().text());
        // Turning it on ends the domain's sessions, except the owners'.
        assert.equal(await sessionUser(bob.cookie), null);
        assert.equal(await sessionCount(bob.id), 0);
        assert.ok(await sessionUser(ownerA.cookie));
        // Other domains keep theirs.
        assert.ok(await sessionUser(ownerB.cookie));

        // Verify-email's automatic sign-in: the link still verifies, but makes
        // no session. The owner's still does.
        const verifyLink = async (who: { id: string; email: string }) => {
          const token = await createEmailVerificationToken(
            env.BETTER_AUTH_SECRET,
            who.email,
            undefined,
            3600,
            { userId: who.id },
          );
          return request(
            "GET",
            `/api/auth/verify-email?token=${encodeURIComponent(token)}`,
          );
        };
        response = await verifyLink(bob);
        assert.equal(response.status, 403, await response.clone().text());
        assert.equal(await code(response), "SSO_REQUIRED");
        assert.equal(await sessionCount(bob.id), 0);
        await db
          .update(schema.user)
          .set({ emailVerified: false })
          .where(eq(schema.user.id, ownerA.id));
        response = await verifyLink(ownerA);
        assert.equal(response.status, 200, await response.clone().text());
        assert.equal(
          (await sessionUser(new CookieJar(response).header()))?.id,
          ownerA.id,
        );

        // Emailed sign-in links sent before it was turned on.
        const context = await auth.$context;
        const magicLink = async (email: string) => {
          const token = `link-${crypto.randomUUID()}`;
          await context.internalAdapter.createVerificationValue({
            identifier: `magic-link:${token}`,
            value: JSON.stringify({ type: "magic-link", email, name: "" }),
            expiresAt: new Date(Date.now() + 5 * 60_000),
          });
          return request("GET", `/api/auth/magic-link/verify?token=${token}`);
        };
        response = await magicLink(bob.email);
        assert.equal(response.status, 403, await response.clone().text());
        assert.equal(await sessionCount(bob.id), 0);
        response = await magicLink(`newcomer@${domA}`);
        assert.notEqual(response.status, 200);
        assert.equal(await userRow(`newcomer@${domA}`), undefined);
        response = await magicLink(ownerA.email);
        assert.equal(response.status, 200, await response.clone().text());
        assert.equal(
          (await sessionUser(new CookieJar(response).header()))?.id,
          ownerA.id,
        );

        // The provider is still the way in.
        const signedIn = await ssoSignIn(`jane@${domA}`, {
          sub: `jane-${suffix}`,
          email: `jane@${domA}`,
        });
        assert.equal(signedIn.location.pathname, "/dashboard");
        assert.ok(await sessionUser(signedIn.jar.header()));
      },
    );

    await t.test("organisations can't claim overlapping domains", async () => {
      for (const domain of [`eng.${domA}`, "example.net"]) {
        const response = await request("PUT", ssoBase(orgC), {
          cookie: ownerC.cookie,
          body: {
            issuer,
            clientId: `client-${orgC}`,
            clientSecret: `secret-${orgC}`,
            domain,
          },
        });
        assert.equal(response.status, 409, domain);
        assert.equal(await code(response), "SSO_DOMAIN_TAKEN");
      }
      // And the database holds one verified row per domain.
      await assert.rejects(
        db.insert(schema.ssoProvider).values({
          id: `dup-${suffix}`,
          issuer,
          providerId: `dup-${suffix}`,
          organizationId: orgC,
          domain: domA,
          domainVerified: true,
        }),
      );
    });

    await t.test(
      "reading the settings never makes a new TXT record",
      async () => {
        let response = await request("PUT", ssoBase(orgC), {
          cookie: ownerC.cookie,
          body: {
            issuer,
            clientId: `client-${orgC}`,
            clientSecret: `secret-${orgC}`,
            domain: domC,
          },
        });
        assert.equal(response.status, 200, await response.clone().text());
        const identifier = `_sso-verification-org-${orgC}`;
        const live = async () =>
          (
            await db
              .select({ id: schema.verification.id })
              .from(schema.verification)
              .where(
                and(
                  eq(schema.verification.identifier, identifier),
                  gt(schema.verification.expiresAt, new Date()),
                ),
              )
          ).length;
        assert.equal(await live(), 1);
        await db
          .update(schema.verification)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.verification.identifier, identifier));
        response = await request("GET", ssoBase(orgC), {
          cookie: ownerC.cookie,
        });
        assert.equal(response.status, 200);
        const settings = (await response.json()) as {
          provider: { domainRecord: unknown };
        };
        assert.equal(settings.provider.domainRecord, null);
        assert.equal(await live(), 0);
        // Checking makes a new one and says so.
        response = await request("POST", `${ssoBase(orgC)}/verify-domain`, {
          cookie: ownerC.cookie,
        });
        assert.equal(response.status, 409);
        assert.equal(await code(response), "SSO_DOMAIN_RECORD_RENEWED");
        assert.equal(await live(), 1);
      },
    );

    await t.test("SAML and the shared callback are off", async () => {
      for (const [method, path] of [
        ["GET", "/api/auth/sso/saml2/sp/metadata?providerId=x"],
        ["GET", "/api/auth/sso/saml2/sp/acs/x"],
        ["POST", "/api/auth/sso/saml2/sp/acs/x"],
        ["GET", "/api/auth/sso/saml2/sp/slo/x"],
        ["POST", "/api/auth/sso/saml2/sp/slo/x"],
        ["POST", "/api/auth/sso/saml2/logout/x"],
        ["GET", "/api/auth/sso/callback?code=a&state=b"],
      ] as const) {
        const response = await request(method, path, {
          ...(method === "POST" ? { body: {} } : {}),
        });
        assert.equal(response.status, 404, `${method} ${path}`);
        assert.equal(
          await code(response),
          "SSO_ROUTE_OFF",
          `${method} ${path}`,
        );
      }
    });
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
    await idp.stop();
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    await db
      .delete(schema.user)
      .where(
        or(
          like(schema.user.email, `%@${domA}`),
          like(schema.user.email, `%@${domB}`),
          like(schema.user.email, `%@${domC}`),
        ),
      );
    if (organizations.length)
      await db.delete(schema.verification).where(
        inArray(
          schema.verification.identifier,
          organizations.map((id) => `_sso-verification-org-${id}`),
        ),
      );
    await pool.end();
  }
});
