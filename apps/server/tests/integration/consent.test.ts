import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// The cookie banner (PRD 80, part D), against a database.
test("with opt-in, the server hands out no visitor id until the visitor says yes", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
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
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const before = await db.select().from(schema.siteSettings);

  async function call(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; country?: string } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: `203.0.113.${randomInt(1, 250)}`,
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.country ? { "cf-ipcountry": options.country } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  const cookies = (response: Response) => response.headers.getSetCookie();
  // Whether a tracking request was handed a visitor id.
  async function tracked(options: { cookie?: string; country?: string } = {}) {
    const response = await call("POST", "/api/events", {
      ...options,
      body: { events: [{ name: "page_viewed", path: `/consent-${suffix}` }] },
    });
    assert.equal(response.status, 204);
    return cookies(response).some((line) => /^exp_vid=[^;]+/.test(line));
  }
  const ask = async (country?: string) =>
    (await ok(await call("GET", "/api/site/consent", { country }))).required;
  const kept = "exp_vid=11111111-1111-4111-8111-111111111111";
  const dropped = (response: Response) =>
    cookies(response).some((line) => /^exp_vid=;.*Max-Age=0/.test(line));

  try {
    const admin = await signup("consent-admin");
    const member = await signup("consent-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const optIn = {
      mode: "opt-in",
      regional: false,
      text: "",
      policyUrl: "/privacy",
    };

    // Off by default: nothing asks, everyone is tracked.
    const off = await ok(
      await call("GET", "/api/admin/site/consent", { cookie: admin.cookie }),
    );
    assert.equal(off.mode, "off");
    assert.equal(off.countryKnown, false);
    assert.equal(await ask(), false);
    assert.equal(await tracked(), true);

    // Only admins change it, and a bad link is refused.
    assert.equal(
      (
        await call("PUT", "/api/admin/site/consent", {
          cookie: member.cookie,
          body: optIn,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/site/consent", {
          cookie: admin.cookie,
          body: { ...optIn, policyUrl: "javascript:alert(1)" },
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", "/api/admin/site/consent", {
        cookie: admin.cookie,
        body: optIn,
      }),
    );
    assert.equal(saved.mode, "opt-in");
    assert.equal(saved.policyUrl, "/privacy");
    const [logged] = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    assert.equal(logged?.action, "site.consent_updated");

    // Opt-in: asked, and untracked until a yes.
    assert.equal(await ask(), true);
    assert.equal(await tracked(), false);
    assert.equal(await tracked({ cookie: "site_consent=no" }), false);
    assert.equal(await tracked({ cookie: "site_consent=maybe" }), false);
    // Dismissing a notice earlier isn't a yes.
    assert.equal(await tracked({ cookie: "site_consent=seen" }), false);
    assert.equal(await tracked({ cookie: "site_consent=yes" }), true);
    const asked = await ok(await call("GET", "/api/site/consent"));
    assert.deepEqual(asked, {
      mode: "opt-in",
      regional: false,
      required: true,
    });
    // A visitor id kept from before is dropped on any API call, until a yes.
    assert.ok(
      dropped(await call("GET", "/api/site/consent", { cookie: kept })),
    );
    assert.ok(
      !dropped(
        await call("GET", "/api/site/consent", {
          cookie: `${kept}; site_consent=yes`,
        }),
      ),
    );
    // ...and the request still carries its body to the route.
    const joined = await call("POST", "/api/auth/sign-up/email", {
      cookie: kept,
      body: {
        email: `consent-joined-${suffix}@example.com`,
        name: "Joined",
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(joined.status, 200, await joined.clone().text());
    users.push((await joined.json()).user.id);
    assert.ok(dropped(joined));
    // A test shows control to an untracked visitor, and sets no cookie.
    const assigned = await call("POST", "/api/experiments/assign", {
      body: { experimentIds: [] },
    });
    assert.equal(assigned.status, 200);
    assert.ok(!cookies(assigned).some((line) => line.startsWith("exp_vid=")));

    // The answer: kept for 180 days, readable by the page; a no drops the id.
    const yes = await call("POST", "/api/site/consent", {
      body: { choice: "yes" },
    });
    assert.equal(yes.status, 204);
    const answer = cookies(yes).find((line) =>
      line.startsWith("site_consent="),
    );
    assert.match(answer ?? "", /^site_consent=yes;/);
    assert.match(answer ?? "", /Max-Age=15552000/);
    assert.doesNotMatch(answer ?? "", /HttpOnly/);
    const no = await call("POST", "/api/site/consent", {
      cookie: kept,
      body: { choice: "no" },
    });
    assert.ok(cookies(no).some((line) => /^site_consent=no;/.test(line)));
    assert.ok(dropped(no));
    assert.equal(
      (await call("POST", "/api/site/consent", { body: { choice: "sure" } }))
        .status,
      400,
    );

    // Only where the law expects it: by the country header.
    await ok(
      await call("PUT", "/api/admin/site/country", {
        cookie: admin.cookie,
        body: { header: "cf-ipcountry" },
      }),
    );
    await ok(
      await call("PUT", "/api/admin/site/consent", {
        cookie: admin.cookie,
        body: { ...optIn, regional: true },
      }),
    );
    assert.equal(
      (
        await ok(
          await call("GET", "/api/admin/site/consent", {
            cookie: admin.cookie,
          }),
        )
      ).countryKnown,
      true,
    );
    assert.equal(await ask("US"), false);
    assert.equal(await tracked({ country: "US" }), true);
    assert.equal(await ask("DE"), true);
    assert.equal(await tracked({ country: "DE" }), false);
    assert.equal(await ask("GB"), true);
    // Unknown is asked.
    assert.equal(await ask(), true);
    assert.equal(await tracked(), false);
    // An answer wins over the country.
    assert.equal(
      await tracked({ country: "US", cookie: "site_consent=no" }),
      false,
    );

    // A notice tells, and tracks from the start.
    await ok(
      await call("PUT", "/api/admin/site/consent", {
        cookie: admin.cookie,
        body: { ...optIn, mode: "notice" },
      }),
    );
    assert.equal(await ask(), true);
    assert.equal(await tracked(), true);
    assert.equal(await tracked({ cookie: "site_consent=seen" }), true);
    // A no given earlier still stands.
    assert.equal(await tracked({ cookie: "site_consent=no" }), false);
  } finally {
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
