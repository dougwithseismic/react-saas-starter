import assert from "node:assert/strict";
import test from "node:test";
import { communityPushOffText } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { generateVAPIDKeys } from "web-push";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  createCommunityPush,
  type PushSender,
  pushKeysFrom,
} from "../../src/modules/community/push.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { testIp } from "./client-ip.js";

/*
 * Web push (PRD 102, part D), against a database. Without VAPID keys push
 * says it isn't set up, refuses subscribing with that, and its tick does
 * nothing. With keys: only a signed-in member subscribes (never read-only),
 * only to a known push service over https; an endpoint moves to whoever
 * subscribes with it last; a member keeps 10 browsers. The tick pushes the
 * bell's new notifications once, one push or a count, from spaces the
 * member can still read, and drops an endpoint the service says is gone.
 * No real push service is called: the tick is given its own sender.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const authSecret = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
const browserKey = () => generateVAPIDKeys().publicKey;
const endpoint = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;

test("community push: setup, subscriptions and the tick", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  } as const;
  const vapid = generateVAPIDKeys();
  const env = readEnvironment({
    ...base,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:owner@example.com",
  });
  const offEnv = readEnvironment(base);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const offApp = createApp(db, auth, offEnv);
  const community = createCommunity(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const s = schema.communityPushSubscriptions;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    on = app,
  ) {
    return on.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
    };
  }
  const subscription = (id: string) => ({
    endpoint: endpoint(`${id}-${suffix}`),
    keys: { p256dh: browserKey(), auth: authSecret() },
  });
  const devicesOf = (userId: string) =>
    db.select().from(s).where(eq(s.userId, userId));

  try {
    const admin = await signup("admin");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const viewer = await signup("viewer");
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

    /* Not set up ---------------------------------------------------------- */

    assert.deepEqual(
      await ok(
        await call("GET", "/api/community/push", ana.cookie, undefined, offApp),
      ),
      { enabled: false, publicKey: null },
    );
    const refused = await call(
      "POST",
      "/api/community/push/subscriptions",
      ana.cookie,
      subscription("off"),
      offApp,
    );
    assert.equal(refused.status, 409);
    assert.match(JSON.stringify(await refused.json()), /aren't set up/);
    assert.ok(communityPushOffText.includes("bell"));
    assert.equal((await devicesOf(ana.id)).length, 0);
    const offPush = createCommunityPush(db, {
      community,
      keys: pushKeysFrom(offEnv),
    });
    assert.deepEqual(offPush.key(), { enabled: false, publicKey: null });
    assert.deepEqual(await offPush.tick(), { sent: 0, failed: 0, removed: 0 });

    /* Subscribing --------------------------------------------------------- */

    assert.deepEqual(await ok(await call("GET", "/api/community/push")), {
      enabled: true,
      publicKey: vapid.publicKey,
    });
    const phone = subscription("phone");
    assert.equal(
      (
        await call(
          "POST",
          "/api/community/push/subscriptions",
          undefined,
          phone,
        )
      ).status,
      401,
    );
    for (const address of [
      `http://fcm.googleapis.com/fcm/send/x-${suffix}`,
      `https://fcm.googleapis.com:8443/fcm/send/x-${suffix}`,
      `https://user:pass@fcm.googleapis.com/fcm/send/x-${suffix}`,
      `https://localhost/push/x-${suffix}`,
      `https://fcm.googleapis.com.evil.example/x-${suffix}`,
      `https://169.254.169.254/latest/x-${suffix}`,
    ])
      assert.equal(
        (
          await call("POST", "/api/community/push/subscriptions", ana.cookie, {
            ...phone,
            endpoint: address,
          })
        ).status,
        400,
        address,
      );
    assert.equal(
      (
        await call("POST", "/api/community/push/subscriptions", ana.cookie, {
          ...phone,
          keys: { p256dh: "short", auth: authSecret() },
        })
      ).status,
      400,
    );
    // The read-only demo login can't turn anything on.
    assert.equal(
      (
        await call(
          "POST",
          "/api/community/push/subscriptions",
          viewer.cookie,
          subscription("viewer"),
        )
      ).status,
      403,
    );
    for (const address of [
      phone.endpoint,
      `https://updates.push.services.mozilla.com/wpush/v2/a-${suffix}`,
      `https://web.push.apple.com/b-${suffix}`,
      `https://wns2-db5p.notify.windows.com/w/?token=c-${suffix}`,
    ])
      await ok(
        await call("POST", "/api/community/push/subscriptions", ana.cookie, {
          ...phone,
          endpoint: address,
          // What the browser's toJSON adds is ignored.
          expirationTime: null,
        }),
      );
    assert.equal((await devicesOf(ana.id)).length, 4);
    // Bo signs in on Ana's phone: it's his now.
    await ok(
      await call("POST", "/api/community/push/subscriptions", bo.cookie, phone),
    );
    assert.equal((await devicesOf(ana.id)).length, 3);
    assert.equal((await devicesOf(bo.id)).length, 1);
    // Nobody turns off someone else's browser.
    await ok(
      await call("DELETE", "/api/community/push/subscriptions", ana.cookie, {
        endpoint: phone.endpoint,
      }),
    );
    assert.equal((await devicesOf(bo.id)).length, 1);
    await ok(
      await call("DELETE", "/api/community/push/subscriptions", bo.cookie, {
        endpoint: phone.endpoint,
      }),
    );
    assert.equal((await devicesOf(bo.id)).length, 0);
    // A member keeps their ten newest browsers.
    for (let index = 0; index < 11; index++)
      await ok(
        await call(
          "POST",
          "/api/community/push/subscriptions",
          cy.cookie,
          subscription(`cy-${index}`),
        ),
      );
    const cyDevices = await devicesOf(cy.id);
    assert.equal(cyDevices.length, 10);
    assert.ok(!cyDevices.some((row) => row.endpoint.includes("cy-0-")));
    await db.delete(s).where(eq(s.userId, cy.id));

    /* The tick ------------------------------------------------------------ */

    await db.delete(s).where(eq(s.userId, ana.id));
    const made = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: `Lounge ${suffix}`,
        slug: `lounge-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(made.id);
    const postId = (
      await ok(
        await call(
          "POST",
          `/api/community/spaces/lounge-${suffix}/posts`,
          ana.cookie,
          { title: `Launch week ${suffix}`, body: "How did yours go?" },
        ),
        201,
      )
    ).id as string;
    const reply = async (who: { cookie: string }) =>
      ok(
        await call(
          "POST",
          `/api/community/posts/${postId}/replies`,
          who.cookie,
          { body: "Here's how mine went." },
        ),
        201,
      );

    const sent: { endpoint: string; payload: Json }[] = [];
    const goneEndpoint = endpoint(`gone-${suffix}`);
    const sender: PushSender = async (target, payload) => {
      if (target.endpoint === goneEndpoint)
        return { ok: false, gone: true, error: "410" };
      sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
      return { ok: true };
    };
    const push = createCommunityPush(db, {
      community,
      keys: pushKeysFrom(env),
      sender,
    });
    const onlyOurs = () =>
      sent.filter((item) => item.endpoint.includes(suffix));

    // Bo replies before Ana turns anything on: nothing to send to.
    await reply(bo);
    assert.deepEqual(await push.tick(), { sent: 0, failed: 0, removed: 0 });
    const laptop = subscription("laptop");
    await ok(
      await call(
        "POST",
        "/api/community/push/subscriptions",
        ana.cookie,
        laptop,
      ),
    );
    await ok(
      await call("POST", "/api/community/push/subscriptions", ana.cookie, {
        ...subscription("old"),
        endpoint: goneEndpoint,
      }),
    );
    // Bo's reply is still new (in the last hour) and unread: it goes now.
    let run = await push.tick();
    assert.equal(run.removed, 1);
    assert.equal(onlyOurs().length, 1);
    const [first] = onlyOurs();
    assert.equal(first?.endpoint, laptop.endpoint);
    assert.equal(first?.payload.title, `${bo.name} replied to you`);
    assert.equal(first?.payload.body, `Launch week ${suffix}`);
    assert.match(first?.payload.url, new RegExp(`/lounge-${suffix}/${postId}`));
    assert.deepEqual(
      (await devicesOf(ana.id)).map((row) => row.endpoint),
      [laptop.endpoint],
    );
    // Once only.
    run = await push.tick();
    assert.equal(onlyOurs().length, 1);

    // Two at once are one push that counts them.
    await reply(cy);
    await call("POST", "/api/community/notifications/read", ana.cookie, {});
    await reply(admin);
    sent.length = 0;
    await db
      .update(schema.communityNotifications)
      .set({ readAt: null })
      .where(
        and(
          eq(schema.communityNotifications.userId, ana.id),
          inArray(schema.communityNotifications.actorId, [cy.id, admin.id]),
        ),
      );
    await push.tick();
    assert.equal(onlyOurs().length, 1);
    assert.equal(onlyOurs()[0]?.payload.title, "2 new notifications");

    // Older than an hour, or read already: not pushed.
    const later = await reply(bo);
    void later;
    await db
      .update(schema.communityNotifications)
      .set({ createdAt: new Date(Date.now() - 2 * 60 * 60_000) })
      .where(
        and(
          eq(schema.communityNotifications.userId, ana.id),
          eq(schema.communityNotifications.actorId, bo.id),
        ),
      );
    sent.length = 0;
    await push.tick();
    assert.equal(onlyOurs().length, 0);

    // A space Ana can no longer read: marked, never sent.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await db
      .delete(schema.communityNotifications)
      .where(eq(schema.communityNotifications.userId, ana.id));
    await reply(cy).catch(() => undefined);
    await db
      .update(schema.communitySpaces)
      .set({ access: { plans: ["no-such-plan"] } })
      .where(eq(schema.communitySpaces.id, made.id));
    sent.length = 0;
    await push.tick();
    assert.equal(onlyOurs().length, 0);
    const [left] = await db
      .select({ pushedAt: schema.communityNotifications.pushedAt })
      .from(schema.communityNotifications)
      .where(eq(schema.communityNotifications.userId, ana.id));
    assert.ok(!left || left.pushedAt);

    // A banned member, or one made read-only, gets nothing.
    await db
      .update(schema.communitySpaces)
      .set({ access: { signedIn: true } })
      .where(eq(schema.communitySpaces.id, made.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, ana.id));
    await db
      .delete(schema.communityNotifications)
      .where(eq(schema.communityNotifications.userId, ana.id));
    await reply(admin);
    sent.length = 0;
    await push.tick();
    assert.equal(onlyOurs().length, 0);
  } finally {
    if (users.length) await db.delete(s).where(inArray(s.userId, users));
    if (spaceIds.length)
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
