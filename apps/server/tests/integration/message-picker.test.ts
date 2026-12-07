import assert from "node:assert/strict";
import test from "node:test";
import { directMessageLimits, nobodyText } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { bannedText } from "../../src/modules/community/service.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { testIp } from "./client-ip.js";

/*
 * The new-message picker (GET /api/community/messages/people), against a
 * database. A member types part of a name and is offered the members they
 * may message now, by the name that shows beside their posts, never an
 * email: people who've shown themselves to the community (a profile, or a
 * post members can read; only opening it isn't enough), not hidden,
 * banned, read-only or waiting to be let in, not blocked by the searcher,
 * and taking messages from them. Someone who blocked the searcher is
 * offered like anyone, so the picker tells nobody about a block. A
 * searcher who can't write to anyone is told why. Starting a conversation
 * with someone the picker leaves out is refused on the server too, and
 * people the picker can't offer never crowd out one it can.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Member = { cookie: string; id: string; name: string; email: string };

test("the new-message picker offers only members who may be messaged", {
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
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    realtime,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const conversations: string[] = [];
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
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as Json).error?.message as string;
  }
  async function signup(key: string, name: string): Promise<Member> {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${key}-${suffix}@example.com`,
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
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email: result.user.email as string,
    };
  }
  const nameOf = (key: string) =>
    `${key[0]?.toUpperCase()}${key.slice(1)} ${suffix}`;
  const visit = async (who: Member) =>
    ok(await call("POST", "/api/community/visit", who.cookie));
  /** Something other members can read: a post in the lounge. */
  async function post(who: Member) {
    const posted = await ok(
      await call(
        "POST",
        `/api/community/spaces/lounge-${suffix}/posts`,
        who.cookie,
        { body: `Hello from ${who.name}` },
      ),
      201,
    );
    assert.equal(posted.held, false);
    return posted.id as string;
  }
  /** A member who has only opened the community. */
  async function lurker(key: string, name = nameOf(key)) {
    const made = await signup(key, name);
    await visit(made);
    return made;
  }
  /** A member who has opened the community and posted in it. */
  async function poster(key: string, name = nameOf(key)) {
    const made = await lurker(key, name);
    await post(made);
    return made;
  }
  const profile = (
    who: Member,
    extra: Partial<typeof schema.memberProfiles.$inferInsert> = {},
  ) =>
    db.insert(schema.memberProfiles).values({
      userId: who.id,
      handle: `${who.id.slice(0, 12).toLowerCase()}-${suffix}`,
      ...extra,
    });
  const people = (who: { cookie: string }, q: string) =>
    call(
      "GET",
      `/api/community/messages/people?q=${encodeURIComponent(q)}`,
      who.cookie,
    );
  /** Whom the picker offers `who` for a name, by id. */
  async function offered(who: { cookie: string }, q: string) {
    const found = await ok(await people(who, q));
    assert.equal(found.cannotSend, null);
    return (found.people as Json[]).map((person) => person.id);
  }
  const start = (from: { cookie: string }, to: { id: string }) =>
    call("POST", "/api/community/messages", from.cookie, { userId: to.id });
  async function started(from: { cookie: string }, to: { id: string }) {
    const { id } = await ok(await start(from, to));
    if (!conversations.includes(id)) conversations.push(id);
    return id as string;
  }
  const setWho = async (who: { cookie: string }, whoCanMessage: string) =>
    ok(
      await call("PUT", "/api/community/messages/settings", who.cookie, {
        whoCanMessage,
      }),
    );

  const admin = await signup("admin", `Admin ${suffix}`);
  try {
    settingsBefore = await db.select().from(schema.communitySettings);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        join: { on: false, questions: [] },
        holdFirstPosts: false,
      }),
    );
    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: `Lounge ${suffix}`,
        slug: `lounge-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);

    const ana = await lurker("ana");
    const bo = await poster("bo");

    /* The search itself ------------------------------------------------------ */

    assert.equal(
      (await call("GET", `/api/community/messages/people?q=Bo`)).status,
      401,
    );
    assert.equal((await people(ana, "B")).status, 400, "two letters at least");
    assert.equal(
      (await people(ana, "x".repeat(directMessageLimits.searchMax + 1))).status,
      400,
    );
    assert.equal(
      (await call("GET", "/api/community/messages/people", ana.cookie)).status,
      400,
    );
    // Bo has no profile but has posted: he's found by the name beside it.
    const found = await ok(await people(ana, `Bo ${suffix}`));
    assert.deepEqual(found, {
      people: [{ id: bo.id, name: bo.name, image: null, path: null }],
      cannotSend: null,
    });
    // A word of the name finds him too, any case; never yourself.
    assert.ok((await offered(ana, suffix.toUpperCase())).includes(bo.id));
    assert.ok(!(await offered(ana, suffix)).includes(ana.id));
    // Emails are never searched or sent.
    assert.deepEqual(await offered(ana, `bo-${suffix}`), []);
    assert.deepEqual(await offered(ana, bo.email), []);
    assert.doesNotMatch(
      JSON.stringify(await ok(await people(ana, suffix))),
      /@example\.com/,
    );
    // What's typed is words, not a pattern.
    assert.deepEqual(await offered(ana, "%_"), []);
    assert.deepEqual(await offered(ana, `B_ ${suffix}`), []);

    /* Who's offered ---------------------------------------------------------- */

    // Never opened the community: not offered.
    await signup("eve", `Eve ${suffix}`);
    assert.deepEqual(await offered(ana, `Eve ${suffix}`), []);

    // Only opened it, with no profile and nothing posted: not offered (they
    // haven't shown themselves to anyone). Once they post, they are.
    const lu = await lurker("lu");
    assert.deepEqual(await offered(ana, `Lu ${suffix}`), []);
    const luPost = await post(lu);
    assert.deepEqual(await offered(ana, `Lu ${suffix}`), [lu.id]);
    // A post nobody can read any more doesn't count.
    await db
      .update(schema.communityPosts)
      .set({ deletedAt: new Date() })
      .where(eq(schema.communityPosts.id, luPost));
    assert.deepEqual(await offered(ana, `Lu ${suffix}`), []);

    // A hidden profile isn't offered, posts or not; a saved profile alone
    // is enough, and its own name is the one found.
    const cy = await poster("cy");
    const dee = await lurker("dee");
    await profile(cy, { visibility: "hidden" });
    await profile(dee, {
      displayName: `Delphine ${suffix}`,
      visibility: "members",
    });
    assert.deepEqual(await offered(ana, `Cy ${suffix}`), []);
    const delphine = await ok(await people(ana, `Delphine ${suffix}`));
    assert.deepEqual(
      delphine.people.map((person: Json) => [person.id, person.name]),
      [[dee.id, `Delphine ${suffix}`]],
    );
    assert.deepEqual(
      await offered(ana, `Dee ${suffix}`),
      [],
      "the account's name behind a profile's isn't searched",
    );

    // Taking messages from nobody: not offered, and refused.
    const fay = await poster("fay");
    await setWho(fay, "nobody");
    assert.deepEqual(await offered(ana, `Fay ${suffix}`), []);
    assert.match(await refused(await start(ana, fay), 403), /isn't taking/);

    // Only from people they've messaged: offered once they've written.
    const gus = await poster("gus");
    await setWho(gus, "messaged");
    assert.deepEqual(await offered(ana, `Gus ${suffix}`), []);
    assert.match(
      await refused(await start(ana, gus), 403),
      /only takes messages from people they've messaged/,
    );
    const gusAna = await started(gus, ana);
    assert.deepEqual(await offered(ana, `Gus ${suffix}`), []);
    await ok(
      await call("POST", `/api/community/messages/${gusAna}`, gus.cookie, {
        body: "Hello Ana",
      }),
    );
    assert.deepEqual(await offered(ana, `Gus ${suffix}`), [gus.id]);

    // Someone Ana blocked: not offered, and refused.
    const hal = await poster("hal");
    await ok(
      await call("POST", "/api/community/messages/blocks", ana.cookie, {
        userId: hal.id,
      }),
    );
    assert.deepEqual(await offered(ana, `Hal ${suffix}`), []);
    assert.match(await refused(await start(ana, hal), 403), /You blocked/);

    // Someone who blocked Ana: offered as anyone is, so nothing tells her.
    const ivy = await poster("ivy");
    await ok(
      await call("POST", "/api/community/messages/blocks", ivy.cookie, {
        userId: ana.id,
      }),
    );
    assert.deepEqual(await offered(ana, `Ivy ${suffix}`), [ivy.id]);
    await started(ana, ivy);

    // Banned from the community, or from the site: not offered, and refused.
    // A ban row on staff counts for nothing, here as everywhere.
    const jo = await poster("jo");
    const kit = await poster("kit");
    await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: jo.id,
        reason: "Spam",
      }),
      201,
    );
    await db
      .update(schema.user)
      .set({ banned: true })
      .where(eq(schema.user.id, kit.id));
    assert.deepEqual(await offered(ana, `Jo ${suffix}`), []);
    assert.deepEqual(await offered(ana, `Kit ${suffix}`), []);
    assert.equal(
      await refused(await start(ana, jo), 404),
      "There's no one to message there",
    );
    assert.equal(
      await refused(await start(ana, kit), 404),
      "There's no one to message there",
    );
    const ola = await poster("ola");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, ola.id));
    await db
      .insert(schema.communityBans)
      .values({ userId: ola.id, reason: "From before" });
    assert.deepEqual(await offered(ana, `Ola ${suffix}`), [ola.id]);
    await started(ana, ola);

    // The read-only demo account: never offered, and offered nobody.
    const viewer = await signup("viewer", `Viewer ${suffix}`);
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db.insert(schema.communityVisits).values({ userId: viewer.id });
    await profile(viewer);
    assert.deepEqual(await offered(ana, `Viewer ${suffix}`), []);
    assert.deepEqual(await ok(await people(viewer, `Bo ${suffix}`)), {
      people: [],
      cannotSend: "The demo can't send messages.",
    });

    // A searcher who can't write to anyone is told why, and offered nobody.
    assert.deepEqual(await ok(await people(fay, `Bo ${suffix}`)), {
      people: [],
      cannotSend: nobodyText,
    });
    const mu = await poster("mu");
    await ok(
      await call("POST", "/api/community/mutes", admin.cookie, {
        userId: mu.id,
        spaceId: null,
        days: 1,
      }),
      201,
    );
    const muted = await ok(await people(mu, `Bo ${suffix}`));
    assert.deepEqual(muted.people, []);
    assert.match(muted.cannotSend, /muted you in this community/);
    assert.equal(
      await refused(await people(jo, `Bo ${suffix}`), 403),
      bannedText,
    );

    // A handful at most, by name.
    const crowd: Member[] = [];
    for (let n = 1; n <= directMessageLimits.searchResults + 2; n += 1)
      crowd.push(await poster(`crowd${n}`, `Crowd${suffix} ${n}`));
    const many = await ok(await people(ana, `Crowd${suffix}`));
    assert.equal(many.people.length, directMessageLimits.searchResults);
    assert.deepEqual(
      many.people.map((person: Json) => person.name),
      [...crowd.map((each) => each.name)]
        .sort()
        .slice(0, directMessageLimits.searchResults),
    );

    // Picking someone starts the conversation, and it's the one there after.
    const anaBo = await started(ana, bo);
    assert.equal(
      (
        await ok(
          await call("GET", `/api/community/messages/${anaBo}`, ana.cookie),
        )
      ).other.id,
      bo.id,
    );
    assert.equal(await started(ana, bo), anaBo);

    /* Not let in yet --------------------------------------------------------- */

    // The community asks first: whoever had visited is let in, and someone
    // new waits. They aren't offered, can't be messaged and can't search.
    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        join: {
          on: true,
          questions: [
            {
              id: "why",
              label: "What brings you here?",
              kind: "text",
              options: [],
              required: false,
            },
          ],
        },
      }),
    );
    const lee = await lurker("lee");
    await profile(lee);
    assert.notEqual(
      (await ok(await call("GET", "/api/community", lee.cookie))).join,
      null,
    );
    assert.deepEqual(await offered(ana, `Lee ${suffix}`), []);
    assert.equal(
      await refused(await start(ana, lee), 404),
      "There's no one to message there",
    );
    assert.equal(
      await refused(await people(lee, `Ana ${suffix}`), 403),
      "Messages are for members of the community",
    );
    // Ana was let in when it was turned on: Bo is still offered.
    assert.deepEqual(await offered(ana, `Bo ${suffix}`), [bo.id]);

    // Applicants never crowd out someone who's in: 24 waiting, each with a
    // profile, whose names come first, and one let in after them.
    for (let n = 10; n <= 33; n += 1) {
      const applicant = await lurker(`tq${n}`, `Tq${suffix} Aa${n}`);
      await profile(applicant);
      await ok(
        await call("POST", "/api/community/join", applicant.cookie, {
          answers: [],
        }),
        201,
      );
    }
    const zed = await lurker("zed", `Tq${suffix} Zed`);
    await profile(zed);
    await ok(
      await call("POST", "/api/community/join", zed.cookie, { answers: [] }),
      201,
    );
    const [request] = await db
      .select({ id: schema.communityJoinRequests.id })
      .from(schema.communityJoinRequests)
      .where(eq(schema.communityJoinRequests.userId, zed.id));
    assert.ok(request);
    await ok(
      await call(
        "POST",
        `/api/community/join-requests/${request.id}/approve`,
        admin.cookie,
      ),
    );
    assert.deepEqual(await offered(ana, `Tq${suffix}`), [zed.id]);
    await started(ana, zed);
  } finally {
    await realtime.close();
    if (settingsBefore) {
      await db.delete(schema.communitySettings);
      if (settingsBefore.length)
        await db.insert(schema.communitySettings).values(settingsBefore);
    }
    if (conversations.length)
      await db
        .delete(schema.directConversations)
        .where(inArray(schema.directConversations.id, conversations));
    if (users.length)
      await db.execute(
        sql`delete from ${schema.realtimeEvents} where topics && array[${sql.join(
          users.map((id) => sql`${`user:${id}`}`),
          sql`, `,
        )}]::text[]`,
      );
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
