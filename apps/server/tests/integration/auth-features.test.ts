import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// RFC 6238 code for the secret in an otpauth:// URI, as an authenticator app
// would show it.
function totp(uri: string) {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, ""))
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = (hash.at(-1) ?? 0) & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(
    6,
    "0",
  );
}

test("2FA, magic links, multi-session, the last-used method and the active organisation", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    LOOPS_API_KEY: "loops-test-key",
    LOOPS_VERIFY_EMAIL_TEMPLATE_ID: "verify",
    LOOPS_MAGIC_LINK_TEMPLATE_ID: "magic",
  });
  // Loops is stubbed: requests are recorded, and fail while `loopsDown`.
  // Anything else that tries the network is recorded too.
  const sent: {
    transactionalId: string;
    email: string;
    dataVariables: { url: string; name: string };
  }[] = [];
  const elsewhere: string[] = [];
  let loopsDown = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    if (String(input).startsWith("https://app.loops.so/")) {
      sent.push(JSON.parse(String(init?.body)));
      if (loopsDown) throw new Error("loops unreachable");
      return Response.json({ success: true });
    }
    elsewhere.push(String(input));
    return realFetch(input, init);
  }) as typeof fetch;
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const emails: string[] = [];
  const password = "correct-horse-battery-staple";

  // A cookie jar per browser. Each request comes from a new address so
  // Better Auth's per-address sign-in limits don't trip mid-test.
  type Jar = Map<string, string>;
  const header = (jar: Jar) =>
    [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  function remember(jar: Jar, response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
      if (expired || !value) jar.delete(name);
      else jar.set(name, value);
    }
  }
  async function call(jar: Jar, method: string, path: string, body?: unknown) {
    const response = await app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `10.${[1, 2, 3].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`,
        ...(jar.size ? { cookie: header(jar) } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    remember(jar, response);
    return response;
  }
  async function ok(response: Response, expected = 200) {
    assert.equal(response.status, expected, await response.clone().text());
    return response.status === 200 ? response.json() : null;
  }
  const emailFor = (name: string) => {
    const email = `${name}-${suffix}@example.com`;
    emails.push(email);
    return email;
  };
  const session = async (jar: Jar) =>
    ok(await call(jar, "GET", "/api/auth/get-session"));

  try {
    // Sign-up sends the verification email, and a failing provider doesn't
    // fail it.
    const alice: Jar = new Map();
    const aliceEmail = emailFor("alice");
    const signedUp = await ok(
      await call(alice, "POST", "/api/auth/sign-up/email", {
        email: aliceEmail,
        name: "Alice",
        password,
      }),
    );
    assert.equal(signedUp.user.emailVerified, false);
    assert.deepEqual(
      sent.map((m) => [m.transactionalId, m.email]),
      [["verify", aliceEmail]],
    );
    assert.equal(signedUp.user.twoFactorEnabled, false);
    // New accounts haven't onboarded.
    assert.equal((await session(alice)).user.onboardedAt ?? null, null);
    loopsDown = false;

    // The web app marks onboarding done on the user.
    const onboardedAt = new Date("2026-11-01T12:00:00.000Z");
    await ok(
      await call(alice, "POST", "/api/auth/update-user", {
        onboardedAt: onboardedAt.toISOString(),
      }),
    );
    const [aliceRow] = await db
      .select({ onboardedAt: schema.user.onboardedAt })
      .from(schema.user)
      .where(eq(schema.user.email, aliceEmail));
    assert.equal(
      aliceRow?.onboardedAt?.toISOString(),
      onboardedAt.toISOString(),
    );

    // A new session opens on the earliest organisation.
    const first = await ok(
      await call(alice, "POST", "/api/auth/organization/create", {
        name: "First",
        slug: `first-${suffix}`,
      }),
    );
    await ok(
      await call(alice, "POST", "/api/auth/organization/create", {
        name: "Second",
        slug: `second-${suffix}`,
      }),
    );
    const laptop: Jar = new Map();
    const signedIn = await call(laptop, "POST", "/api/auth/sign-in/email", {
      email: aliceEmail,
      password,
    });
    await ok(signedIn);
    assert.equal(
      (await session(laptop)).session.activeOrganizationId,
      first.id,
    );
    // The last-used method is a cookie the web app can read.
    const methodCookie = signedIn.headers
      .getSetCookie()
      .find((line) => line.startsWith("better-auth.last_used_login_method="));
    assert.ok(
      methodCookie?.startsWith("better-auth.last_used_login_method=email;"),
    );
    assert.ok(!/httponly/i.test(methodCookie ?? ""));

    // Two-factor: enable with the password, confirm with a code, then
    // signing in asks for the second factor. A backup code answers it.
    const enabled = await ok(
      await call(laptop, "POST", "/api/auth/two-factor/enable", { password }),
    );
    assert.ok(enabled.totpURI.startsWith("otpauth://totp/"));
    assert.equal(
      new URL(enabled.totpURI).searchParams.get("issuer"),
      "React SaaS Starter",
    );
    assert.equal(enabled.backupCodes.length, 10);
    await ok(
      await call(laptop, "POST", "/api/auth/two-factor/verify-totp", {
        code: totp(enabled.totpURI),
      }),
    );
    assert.equal((await session(laptop)).user.twoFactorEnabled, true);
    const phone: Jar = new Map();
    const challenged = await ok(
      await call(phone, "POST", "/api/auth/sign-in/email", {
        email: aliceEmail,
        password,
      }),
    );
    assert.deepEqual(challenged, {
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    assert.equal(await session(phone), null);
    await ok(
      await call(phone, "POST", "/api/auth/two-factor/verify-backup-code", {
        code: enabled.backupCodes[0],
      }),
    );
    assert.equal((await session(phone)).user.email, aliceEmail);

    // Multi-session: two accounts on one device, switched without a password.
    const desk: Jar = new Map();
    const bobEmail = emailFor("bob");
    const carolEmail = emailFor("carol");
    for (const [name, email] of [
      ["Bob", bobEmail],
      ["Carol", carolEmail],
    ] as const)
      await auth.api.signUpEmail({ body: { email, name, password } });
    await ok(
      await call(desk, "POST", "/api/auth/sign-in/email", {
        email: bobEmail,
        password,
      }),
    );
    await ok(
      await call(desk, "POST", "/api/auth/sign-in/email", {
        email: carolEmail,
        password,
      }),
    );
    assert.equal((await session(desk)).user.email, carolEmail);
    const devices: { session: { token: string }; user: { email: string } }[] =
      await ok(
        await call(desk, "GET", "/api/auth/multi-session/list-device-sessions"),
      );
    assert.deepEqual(devices.map((d) => d.user.email).sort(), [
      bobEmail,
      carolEmail,
    ]);
    const bobSession = devices.find((d) => d.user.email === bobEmail);
    await ok(
      await call(desk, "POST", "/api/auth/multi-session/set-active", {
        sessionToken: bobSession?.session.token,
      }),
    );
    assert.equal((await session(desk)).user.email, bobEmail);

    // Magic link: the link goes out through Loops with its own template, and
    // following it signs in and marks the email verified.
    const inbox: Jar = new Map();
    const daveEmail = emailFor("dave");
    await ok(
      await call(inbox, "POST", "/api/auth/sign-in/magic-link", {
        email: daveEmail,
        callbackURL: "/",
      }),
    );
    const link = sent.find((m) => m.email === daveEmail);
    assert.equal(link?.transactionalId, "magic");
    const url = new URL(link?.dataVariables.url ?? "");
    assert.equal(url.origin, env.APP_ORIGIN);
    assert.equal(url.pathname, "/api/auth/magic-link/verify");
    const followed = await call(inbox, "GET", url.pathname + url.search);
    assert.equal(followed.status, 302, await followed.clone().text());
    assert.equal(inbox.get("better-auth.last_used_login_method"), "magic-link");
    const dave = await session(inbox);
    assert.equal(dave.user.email, daveEmail);
    assert.equal(dave.user.emailVerified, true);
    // An existing user's name goes into the email.
    await ok(
      await call(new Map(), "POST", "/api/auth/sign-in/magic-link", {
        email: bobEmail,
      }),
    );
    assert.equal(
      sent.find((m) => m.email === bobEmail)?.dataVariables.name,
      "Bob",
    );

    // Passkeys: the relying party is the app's own host.
    const options = await ok(
      await call(
        new Map(),
        "GET",
        "/api/auth/passkey/generate-authenticate-options",
      ),
    );
    assert.equal(options.rpId, "localhost");
    assert.ok(options.challenge);

    // The breach check is off outside production: nothing but Loops was
    // called.
    assert.deepEqual(elsewhere, []);
  } finally {
    globalThis.fetch = realFetch;
    // Organisations first: the final-owner trigger refuses removing an
    // owner while their organisation stands.
    await db
      .delete(schema.organization)
      .where(
        inArray(schema.organization.slug, [
          `first-${suffix}`,
          `second-${suffix}`,
        ]),
      );
    if (emails.length)
      await db.delete(schema.user).where(inArray(schema.user.email, emails));
    await pool.end();
  }
});
