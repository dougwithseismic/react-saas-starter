import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, isNull, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createProfiles } from "../../src/modules/members/profiles.js";
import { testIp } from "./client-ip.js";

/*
 * Who sees a members-only page (PRD 101, with PRD 124's approval), against
 * a database. Without approval, any signed-in account does. Where the
 * community approves new members first, only those let in do: someone
 * still waiting, or who hasn't asked, doesn't. The member always sees
 * their own, and admins and moderators see every one. Signed out, nobody
 * does, nor anyone banned from the community, with approval or without. A
 * public page stays open to all. The cards beside what people wrote follow
 * the same rule.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("members-only pages follow the community's approval", {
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
  // Only the cards are read here: no photo, so no media is asked for.
  const profiles = createProfiles(db, {
    media: { dailyImagePaths: async () => new Map() } as unknown as Parameters<
      typeof createProfiles
    >[1]["media"],
  });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  let settingsBefore: (typeof schema.communitySettings.$inferSelect)[] | null =
    null;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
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
      email: result.user.email as string,
    };
  }
  const handle = (name: string) => `${name}-${suffix}`;
  const profile = async (
    who: { cookie: string },
    name: string,
    visibility: "members" | "public",
  ) =>
    ok(
      await call("PUT", "/api/members/profile", who.cookie, {
        handle: handle(name),
        displayName: name,
        bio: "",
        location: "",
        links: [],
        visibility,
      }),
    );
  /** The page's status for this viewer: 200 shown, 404 not. */
  const sees = async (at: string, who?: { cookie: string }) =>
    (await call("GET", `/api/members/profiles/${handle(at)}`, who?.cookie))
      .status;
  const saveJoin = async (on: boolean) =>
    ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        join: { on, questions: [] },
      }),
    );
  const ask = async (who: { cookie: string }) =>
    ok(
      await call("POST", "/api/community/join", who.cookie, { answers: [] }),
      201,
    );
  /** Whether the owner's card beside a post links to her page, for this viewer. */
  const cardLinks = async (
    viewer: { id: string; member?: boolean },
    ownerId: string,
  ) =>
    (await profiles.cards([ownerId], { role: "user", ...viewer })).get(ownerId)
      ?.path != null;
  const ban = async (who: { id: string }) =>
    ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: who.id,
      }),
      201,
    );
  const requestOf = async (userId: string) => {
    const r = schema.communityJoinRequests;
    const [row] = await db
      .select({ id: r.id })
      .from(r)
      .where(and(eq(r.userId, userId), isNull(r.spaceId)));
    assert.ok(row, "a request was made");
    return row.id;
  };

  const admin = await signup("admin");
  try {
    settingsBefore = await db.select().from(schema.communitySettings);
    const owner = await signup("owner");
    const early = await signup("early");
    const waiting = await signup("waiting");
    const approved = await signup("approved");
    const mod = await signup("mod");
    const banned = await signup("banned");
    const bannedLater = await signup("later");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await saveJoin(false);
    await profile(owner, "owner", "members");
    await profile(early, "early", "public");
    await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: mod.email,
        spaceId: null,
      }),
      201,
    );

    /* Without approval ---------------------------------------------------- */

    assert.equal(await sees("owner"), 404, "signed out: no");
    assert.equal(await sees("owner", waiting), 200, "any signed-in account");
    assert.equal(await sees("owner", owner), 200);
    assert.equal(await cardLinks(waiting, owner.id), true);
    await ban(banned);
    assert.equal(await sees("owner", banned), 404, "banned: no");
    assert.equal(await cardLinks(banned, owner.id), false, "nor its card");

    // Early takes part before approval is turned on, so it lets her in.
    await ok(await call("POST", "/api/community/visit", early.cookie));
    await saveJoin(true);

    /* With approval ------------------------------------------------------- */

    assert.equal(await sees("owner"), 404, "signed out: no");
    assert.equal(
      await sees("owner", waiting),
      404,
      "not let in, not asked: no",
    );
    assert.equal((await ask(waiting)).status, "pending");
    assert.equal(await sees("owner", waiting), 404, "waiting: no");
    assert.equal(
      await sees("owner", early),
      200,
      "let in when it was turned on",
    );
    await ask(approved);
    assert.equal(await sees("owner", approved), 404);
    await ok(
      await call(
        "POST",
        `/api/community/join-requests/${await requestOf(approved.id)}/approve`,
        admin.cookie,
      ),
    );
    assert.equal(await sees("owner", approved), 200, "let in: yes");
    assert.equal(await cardLinks(approved, owner.id), true);
    assert.equal(await cardLinks(waiting, owner.id), false);
    // Let in, then banned: no longer.
    await ask(bannedLater);
    await ok(
      await call(
        "POST",
        `/api/community/join-requests/${await requestOf(bannedLater.id)}/approve`,
        admin.cookie,
      ),
    );
    assert.equal(await sees("owner", bannedLater), 200);
    await ban(bannedLater);
    assert.equal(await sees("owner", bannedLater), 404, "banned after: no");
    assert.equal(await cardLinks(bannedLater, owner.id), false);
    assert.equal(await sees("owner", banned), 404);
    // The community's own pages say whether the viewer is in, so the cards
    // take their word for it.
    assert.equal(
      await cardLinks({ id: waiting.id, member: true }, owner.id),
      true,
    );
    assert.equal(
      await cardLinks({ id: approved.id, member: false }, owner.id),
      false,
    );
    assert.equal(await sees("owner", owner), 200, "the member's own: yes");
    assert.equal(await sees("owner", admin), 200, "admins: yes");
    assert.equal(await sees("owner", mod), 200, "the community's moderators");
    // A public page isn't the community's to hold back.
    assert.equal(await sees("early", waiting), 200);
    assert.equal(await sees("early"), 200);

    /* Turned off again ---------------------------------------------------- */

    await saveJoin(false);
    assert.equal(await sees("owner", waiting), 200);
    assert.equal(await sees("owner"), 404);
    assert.equal(await sees("owner", bannedLater), 404, "still banned");
  } finally {
    await db
      .delete(schema.communityModerators)
      .where(inArray(schema.communityModerators.userId, users));
    if (settingsBefore) {
      await db.delete(schema.communitySettings);
      if (settingsBefore.length)
        await db.insert(schema.communitySettings).values(settingsBefore);
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
