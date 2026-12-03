import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormDetail,
  type FormScores,
  type OverlayCondition,
  type OverlaySummary,
  overlayStarterOwnForm,
  type Subscriber,
} from "@repo/contracts";
import { createDatabase, eq, ilike, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { testIp } from "./client-ip.js";

// PRD 95, part B: "Which best describes you?" and "How did you hear about
// us?" from the starters, answered in a browser, saved on its audience
// record, shown beside the subscriber with that address (masked where the
// visitor typed, for a read-only account), in the export, erased with the
// subscriber; and what they said beside what was tracked.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("answers go on the visitor's audience record and show beside the subscriber", {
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
    LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: "tpl-confirm",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  // Nothing leaves the process: Loops is a fake.
  const loops = (async () =>
    new Response(JSON.stringify({ success: true }), {
      status: 200,
    })) as unknown as typeof fetch;
  const auth = createAuth(db, env);
  const audience = createAudience(db, env, {
    logger: { warn() {}, info() {} } as never,
    sendEmail: createEmailSender(env, loops),
    transport: loops,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    audience,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const address = (name: string) => `${name}-${suffix}@example.com`;
  const source = `site-${suffix}`;
  const users: string[] = [];
  const pageIds: string[] = [];
  const formIds: string[] = [];
  const visitors: string[] = [];
  const visitor = () => {
    const id = crypto.randomUUID();
    visitors.push(id);
    return `exp_vid=${id}`;
  };

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (status === 204 ? null : response.json()) as Promise<T>;
  }
  async function signup(name: string) {
    const response = await call("POST", "/api/auth/sign-up/email", undefined, {
      email: address(name),
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id };
  }
  /** A starter's overlay with its own form, published to be sent. */
  async function starter(name: "describes-you" | "heard-about" | "newsletter") {
    const overlay = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        title: `${name} ${suffix}`,
        starter: name,
      }),
      201,
    );
    pageIds.push(overlay.id);
    const [made] = await db
      .select({ id: schema.forms.id })
      .from(schema.forms)
      .where(eq(schema.forms.name, overlay.title));
    assert.ok(made);
    formIds.push(made.id);
    await ok(
      await call("POST", `/api/admin/forms/${made.id}/publish`, admin.cookie),
    );
    const form = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${made.id}`, admin.cookie),
    );
    return { overlay, form };
  }
  const send = (
    slug: string,
    cookie: string | undefined,
    answers: Record<string, unknown>,
    more: object = {},
  ) =>
    call("POST", `/api/forms/${slug}/submissions`, cookie, {
      elapsedMs: 6000,
      nickname: "",
      page: `/props-${suffix}`,
      answers,
      ...more,
    });
  const recordOf = async (cookie: string) =>
    (
      await db
        .select()
        .from(schema.audienceProperties)
        .where(
          eq(
            schema.audienceProperties.visitorId,
            cookie.replace("exp_vid=", ""),
          ),
        )
    )[0];

  const admin = await signup("props-admin");
  try {
    const viewer = await signup("props-viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    // The starter's "until they answer" names the form made with it.
    const role = await starter("describes-you");
    const conditions = (role.overlay.settings?.audience.conditions ??
      []) as OverlayCondition[];
    const answered = conditions.find((item) => item.type === "form");
    assert.ok(answered?.type === "form");
    assert.equal(answered.formId, role.form.id);
    assert.notEqual(answered.formId, overlayStarterOwnForm);
    assert.equal(answered.not, true);

    // A browser answers "Which best describes you?" with Other's box.
    const reader = visitor();
    await ok(
      await send(role.form.slug, reader, { role: "other:Head of growth" }),
    );
    const saved = await recordOf(reader);
    assert.ok(saved);
    assert.equal(saved.email, null);
    assert.equal(saved.properties.role?.typed, true);
    assert.match(saved.properties.role?.label ?? "", /Head of growth/);
    // A newer answer replaces it.
    await ok(await send(role.form.slug, reader, { role: "marketing" }));
    assert.equal((await recordOf(reader))?.properties.role?.label, "Marketing");

    // No visitor (a browser the cookie banner hasn't cleared): nothing kept.
    await ok(await send(role.form.slug, undefined, { role: "founder" }));
    const [kept] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.audienceProperties)
      .where(
        sql`${schema.audienceProperties.properties} -> 'role' ->> 'formId' = ${role.form.id}`,
      );
    assert.equal(kept?.n, 1);

    // "How did you hear about us?": from search for one, direct for another.
    const heard = await starter("heard-about");
    await ok(
      await send(
        heard.form.slug,
        reader,
        { heard_from: "search" },
        { referrer: "https://www.google.com/search?q=starter" },
      ),
    );
    const friend = visitor();
    await ok(await send(heard.form.slug, friend, { heard_from: "friend" }));

    // The reader signs up in that browser: the record takes the address.
    const email = address("Reader");
    await ok(
      await call("POST", "/api/audience/subscribe", reader, {
        email,
        source,
        consent: "Email me when a new version ships.",
        elapsedMs: 4000,
        nickname: "",
      }),
    );
    assert.equal((await recordOf(reader))?.email, email.toLowerCase());
    // A signup in another browser links nothing to this one.
    assert.equal((await recordOf(friend))?.email, null);

    // Admin → Audience shows what they told us beside the subscriber.
    const listed = await ok<{ subscribers: Subscriber[] }>(
      await call(
        "GET",
        `/api/admin/audience/subscribers?source=${source}`,
        admin.cookie,
      ),
    );
    const row = listed.subscribers[0];
    assert.equal(listed.subscribers.length, 1);
    assert.equal(row?.properties?.role?.label, "Marketing");
    assert.equal(row?.properties?.heard_from?.label, "Search engine");

    // A read-only account sees choices, and not what visitors typed.
    await ok(
      await send(role.form.slug, reader, { role: "other:Head of growth" }),
    );
    const masked = await ok<{ subscribers: Subscriber[] }>(
      await call(
        "GET",
        `/api/admin/audience/subscribers?source=${source}`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.subscribers[0]?.properties?.role?.label, hiddenInDemo);
    assert.equal(
      masked.subscribers[0]?.properties?.heard_from?.label,
      "Search engine",
    );

    // The export has a column for each.
    const csv = await (
      await call(
        "GET",
        `/api/admin/audience/subscribers/export?source=${source}`,
        admin.cookie,
      )
    ).text();
    const [header, line] = csv.trim().split(/\r?\n/);
    assert.ok(header?.endsWith(",heard_from,role"), String(header));
    assert.match(line ?? "", /Search engine/);

    // Results: what they said beside what was tracked.
    const scores = await ok<FormScores>(
      await call(
        "GET",
        `/api/admin/forms/${heard.form.id}/scores?days=7`,
        admin.cookie,
      ),
    );
    const choices = scores.scores.find((score) => score.type === "choices");
    assert.ok(choices?.type === "choices" && choices.tracked);
    const sources = (value: string) =>
      choices.tracked?.rows
        .find((item) => item.value === value)
        ?.sources.map((entry) => `${entry.source} ${entry.count}`);
    assert.deepEqual(sources("search"), ["search 1"]);
    assert.deepEqual(sources("friend"), ["direct 1"]);
    assert.equal(choices.tracked.direct, 1);
    assert.equal(choices.tracked.untracked, 0);

    // Answers from their account, sent while it had another address, show
    // beside them too, and go with them.
    const account = await signup("Reader");
    const earlier = crypto.randomUUID();
    visitors.push(earlier);
    await db.insert(schema.audienceProperties).values({
      visitorId: earlier,
      userId: account.id,
      email: address("reader-before"),
      properties: {
        company: {
          label: "Acme",
          value: "Acme",
          typed: true,
          formId: role.form.id,
          at: new Date().toISOString(),
        },
      },
    });
    const withAccount = await ok<{ subscribers: Subscriber[] }>(
      await call(
        "GET",
        `/api/admin/audience/subscribers?source=${source}`,
        admin.cookie,
      ),
    );
    assert.equal(
      withAccount.subscribers[0]?.properties?.company?.label,
      "Acme",
    );

    // Deleting the subscriber erases what they told us.
    assert.ok(row);
    await ok(
      await call(
        "DELETE",
        `/api/admin/audience/subscribers/${row.id}`,
        admin.cookie,
      ),
      204,
    );
    assert.equal(await recordOf(reader), undefined);
    assert.equal(await recordOf(`exp_vid=${earlier}`), undefined);
    assert.ok(await recordOf(friend));

    // The friend joins later through the newsletter overlay in the same
    // browser: their record takes that address.
    const list = await starter("newsletter");
    await ok(
      await send(list.form.slug, friend, {
        email: address("Friend"),
        consent: true,
      }),
    );
    assert.equal(
      (await recordOf(friend))?.email,
      address("Friend").toLowerCase(),
    );
  } finally {
    if (visitors.length)
      await db
        .delete(schema.audienceProperties)
        .where(inArray(schema.audienceProperties.visitorId, visitors));
    await db
      .delete(schema.subscribers)
      .where(ilike(schema.subscribers.email, `%-${suffix}@example.com`));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
