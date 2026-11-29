import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { createRequire, syncBuiltinESMExports } from "node:module";
import test, { mock } from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { OAuth2Server } from "oauth2-mock-server";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { CookieJar } from "../fixtures/passkey.js";

// Better Auth's SSO plugin reads TXT records with node:dns. The test answers
// for the organisation's domain instead of the internet.
const dnsPromises = createRequire(import.meta.url)("node:dns/promises") as {
  resolveTxt: (name: string) => Promise<string[][]>;
};

test("single sign-on: owners set it up, domain users sign in through it, and SSO can be required", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  // A local OpenID Connect provider standing in for Okta or Entra.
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
  const domain = `sso-${suffix}.example.com`;
  const clientSecret = `test-client-secret-${suffix}`;
  const users: string[] = [];
  const organizations: string[] = [];
  const answers: string[] = [];
  let txt: string[][] = [];
  mock.method(dnsPromises, "resolveTxt", async (name: string) => {
    if (!name.endsWith(`.${domain}`))
      throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    return txt;
  });
  syncBuiltinESMExports();

  // Each request from its own address, so Better Auth's sign-in rate limit
  // never decides a result here.
  const ip = () =>
    `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  async function request(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown } = {},
  ) {
    const response = await app.request(path, {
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
    answers.push(await response.clone().text());
    return response;
  }
  async function account(email: string) {
    const response = await request("POST", "/api/auth/sign-up/email", {
      body: {
        email,
        name: email.split("@")[0],
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    users.push(result.user.id);
    return {
      id: result.user.id,
      cookie: new CookieJar(response).header(),
      email,
    };
  }
  const passwordSignIn = (email: string) =>
    request("POST", "/api/auth/sign-in/email", {
      body: { email, password: "correct-horse-battery-staple" },
    });
  const audited = (actorId: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, actorId));

  try {
    const owner = await account(`owner@${domain}`);
    const admin = await account(`admin@${domain}`);
    const bob = await account(`bob@${domain}`);
    const outsider = await account(`someone-${suffix}@example.org`);
    const made = await request("POST", "/api/auth/organization/create", {
      cookie: owner.cookie,
      body: { name: "Acme", slug: `acme-${suffix}` },
    });
    assert.equal(made.status, 200, await made.clone().text());
    const org = (await made.json()) as { id: string };
    organizations.push(org.id);
    await db.insert(schema.member).values([
      {
        id: `m-admin-${suffix}`,
        organizationId: org.id,
        userId: admin.id,
        role: "admin",
      },
      {
        id: `m-bob-${suffix}`,
        organizationId: org.id,
        userId: bob.id,
        role: "member",
      },
    ]);
    const base = `/api/organizations/${org.id}/sso`;
    const providerInput = {
      issuer,
      clientId: `client-${suffix}`,
      clientSecret,
      domain: `@${domain.toUpperCase()}`,
    };

    // The callback URL is known before anything is saved.
    let response = await request("GET", base, { cookie: owner.cookie });
    assert.equal(response.status, 200, await response.clone().text());
    let settings = (await response.json()) as {
      callbackUrl: string;
      provider: null | {
        domain: string;
        domainVerified: boolean;
        domainRecord: { name: string; value: string } | null;
        clientId: string;
        clientSecretSet: boolean;
        requireSso: boolean;
      };
    };
    assert.equal(
      settings.callbackUrl,
      `http://localhost:4300/api/auth/sso/callback/org-${org.id}`,
    );
    assert.equal(settings.provider, null);

    // Only owners manage it: not an admin, not an outsider, not signed out.
    for (const who of [admin, outsider]) {
      response = await request("GET", base, { cookie: who.cookie });
      assert.equal(response.status, 403);
      response = await request("PUT", base, {
        cookie: who.cookie,
        body: providerInput,
      });
      assert.equal(response.status, 403);
    }
    assert.equal((await request("GET", base)).status, 401);
    // The plugin's own endpoints answer only the server.
    response = await request("POST", "/api/auth/sso/register", {
      cookie: admin.cookie,
      body: {
        providerId: `stolen-${suffix}`,
        issuer,
        domain,
        organizationId: org.id,
        oidcConfig: { clientId: "x", clientSecret: "y", skipDiscovery: true },
      },
    });
    assert.equal(response.status, 403);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "SSO_MANAGED_IN_SETTINGS",
    );
    response = await request("GET", "/api/auth/sso/providers", {
      cookie: owner.cookie,
    });
    assert.equal(response.status, 403);

    // The owner adds the provider. Its endpoints come from discovery.
    response = await request("PUT", base, {
      cookie: owner.cookie,
      body: providerInput,
    });
    assert.equal(response.status, 200, await response.clone().text());
    settings = await response.json();
    assert.equal(settings.provider?.domain, domain);
    assert.equal(settings.provider?.domainVerified, false);
    assert.equal(settings.provider?.clientSecretSet, true);
    assert.equal(settings.provider?.clientId, `client-${suffix}`);
    const record = settings.provider?.domainRecord;
    assert.equal(record?.name, `_sso-verification-org-${org.id}.${domain}`);
    assert.ok(record?.value);
    const [row] = await db
      .select()
      .from(schema.ssoProvider)
      .where(eq(schema.ssoProvider.organizationId, org.id));
    assert.ok(row?.oidcConfig?.includes(clientSecret), "stored on the server");
    assert.ok(row?.oidcConfig?.includes(`"tokenEndpoint":"${issuer}/token"`));

    // Saving again without a secret keeps it.
    response = await request("PUT", base, {
      cookie: owner.cookie,
      body: { ...providerInput, clientSecret: "" },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const [kept] = await db
      .select({ oidcConfig: schema.ssoProvider.oidcConfig })
      .from(schema.ssoProvider)
      .where(eq(schema.ssoProvider.organizationId, org.id));
    assert.ok(kept?.oidcConfig?.includes(clientSecret));

    // Nobody is sent to an unproven provider, and it can't be required yet.
    response = await request("POST", "/api/auth/sign-in/sso", {
      body: {
        email: `jane@${domain}`,
        callbackURL: `${env.APP_ORIGIN}/dashboard`,
      },
    });
    assert.equal(response.status, 404);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "SSO_NOT_SET_UP",
    );
    response = await request("PUT", `${base}/require`, {
      cookie: owner.cookie,
      body: { required: true },
    });
    assert.equal(response.status, 409);

    // The domain is proven by its TXT record.
    response = await request("POST", `${base}/verify-domain`, {
      cookie: owner.cookie,
    });
    assert.equal(response.status, 409, await response.clone().text());
    txt = [[record?.value ?? ""]];
    response = await request("POST", `${base}/verify-domain`, {
      cookie: owner.cookie,
    });
    assert.equal(response.status, 200, await response.clone().text());
    settings = await response.json();
    assert.equal(settings.provider?.domainVerified, true);
    assert.equal(settings.provider?.domainRecord, null);

    // A domain user is sent to the provider and lands signed in to the
    // organisation, a member from their first sign-in.
    const jar = new CookieJar();
    response = await request("POST", "/api/auth/sign-in/sso", {
      body: {
        email: `jane@${domain}`,
        callbackURL: `${env.APP_ORIGIN}/dashboard`,
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    jar.take(response);
    const started = (await response.json()) as { url: string };
    assert.ok(started.url.startsWith(`${issuer}/authorize`));
    signingIn = {
      sub: `jane-${suffix}`,
      email: `jane@${domain}`,
      name: "Jane",
    };
    const atIdp = await fetch(started.url, { redirect: "manual" });
    const back = new URL(atIdp.headers.get("location") ?? "");
    assert.equal(`${back.origin}${back.pathname}`, settings.callbackUrl);
    response = await app.request(`${back.pathname}${back.search}`, {
      headers: { cookie: jar.header(), [CLIENT_IP_HEADER]: ip() },
    });
    assert.equal(response.status, 302, await response.clone().text());
    assert.equal(
      response.headers.get("location"),
      `${env.APP_ORIGIN}/dashboard`,
    );
    jar.take(response);
    response = await request("GET", "/api/auth/get-session", {
      cookie: jar.header(),
    });
    const session = (await response.json()) as {
      user: { id: string; email: string };
      session: { activeOrganizationId: string | null };
    };
    users.push(session.user.id);
    assert.equal(session.user.email, `jane@${domain}`);
    assert.equal(session.session.activeOrganizationId, org.id);
    const [jane] = await db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, org.id),
          eq(schema.member.userId, session.user.id),
        ),
      );
    assert.equal(jane?.role, "member");

    // Required: members of the domain can't use a password or an emailed
    // link, and nobody new signs up with one. The owner still can.
    response = await request("PUT", `${base}/require`, {
      cookie: owner.cookie,
      body: { required: true },
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await passwordSignIn(bob.email);
    assert.equal(response.status, 403);
    const refused = (await response.json()) as {
      code: string;
      message: string;
    };
    assert.equal(refused.code, "SSO_REQUIRED");
    assert.match(refused.message, /single sign-on/i);
    response = await passwordSignIn(`BOB@${domain}`);
    assert.equal(response.status, 403);
    response = await request("POST", "/api/auth/sign-in/magic-link", {
      body: { email: bob.email, callbackURL: "/dashboard" },
    });
    assert.equal(response.status, 403);
    response = await request("POST", "/api/auth/sign-up/email", {
      body: {
        email: `carol@eng.${domain}`,
        name: "Carol",
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 403);
    response = await passwordSignIn(owner.email);
    assert.equal(response.status, 200, await response.clone().text());
    // Other domains are untouched.
    response = await passwordSignIn(outsider.email);
    assert.equal(response.status, 200);

    // Audit: each owner change, never the secret; nothing for refusals.
    const rows = await audited(owner.id);
    const actions = rows.map((entry) => entry.action);
    for (const action of [
      "organization.sso_saved",
      "organization.sso_domain_verified",
      "organization.sso_required_changed",
    ])
      assert.ok(actions.includes(action), `${action} recorded`);
    const saved = rows.find(
      (entry) => entry.action === "organization.sso_saved",
    );
    assert.equal(saved?.targetType, "organization");
    assert.equal(saved?.targetId, org.id);
    assert.equal(saved?.targetLabel, "Acme");
    assert.equal(saved?.details.domain, `@${domain.toUpperCase()}`);
    assert.ok(!JSON.stringify(rows).includes(clientSecret));
    assert.equal((await audited(admin.id)).length, 0);

    // Removing it lifts the requirement with it.
    response = await request("DELETE", base, { cookie: owner.cookie });
    assert.equal(response.status, 200, await response.clone().text());
    settings = await response.json();
    assert.equal(settings.provider, null);
    assert.ok(
      (await audited(owner.id)).some(
        (entry) => entry.action === "organization.sso_removed",
      ),
    );
    response = await passwordSignIn(bob.email);
    assert.equal(response.status, 200);

    // The secret was never in any answer.
    assert.ok(answers.length > 20);
    for (const answer of answers) assert.ok(!answer.includes(clientSecret));
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
    await idp.stop();
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
