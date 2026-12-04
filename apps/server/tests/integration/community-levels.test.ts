import assert from "node:assert/strict";
import test from "node:test";
import { defaultCommunityLevels, reactionKeys } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * Belonging (PRD 102, part C), against a database: points counted from
 * reactions by others (capped per giver a day, never your own), answers
 * marked by someone else, finished courses, ended events and an admin's
 * corrections; levels that open a space and a course; new values applying
 * to what was already earned; the directory's filters and who it lists;
 * the leaderboard's windows and turning it off; reaction-ring flags;
 * admin-only routes, each write audited; and the read-only demo masked.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const day = 24 * 60 * 60_000;

test("community levels: points, unlocks, the directory and the leaderboard", {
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
  const spaceIds: string[] = [];
  const courseIds: string[] = [];
  const [settingsBefore] = await db
    .select({ levels: schema.communitySettings.levels })
    .from(schema.communitySettings)
    .where(eq(schema.communitySettings.id, "community"));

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
      name: result.user.name as string,
      email: result.user.email as string,
    };
  }
  const audited = (action: string, actorId: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.actorId, actorId),
        ),
      );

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

    /* Admin only ---------------------------------------------------------- */

    const adminPaths = [
      "/api/admin/community/levels",
      "/api/admin/community/points",
      `/api/admin/community/points/${bo.id}`,
      "/api/admin/community/point-flags",
    ];
    for (const path of adminPaths) {
      assert.equal((await call("GET", path, ana.cookie)).status, 403, path);
      assert.equal((await call("GET", path)).status, 401, path);
    }
    assert.equal(
      (
        await call(
          "PUT",
          "/api/admin/community/levels",
          ana.cookie,
          defaultCommunityLevels,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", `/api/admin/community/points/${bo.id}`, ana.cookie, {
          points: 50,
          reason: "Mine",
        })
      ).status,
      403,
    );
    // Thresholds have to climb, from 0.
    for (const thresholds of [
      [0, 5, 5, 65, 155, 515, 2015, 8015, 33015],
      [1, 5, 20, 65, 155, 515, 2015, 8015, 33015],
    ])
      assert.equal(
        (
          await call("PUT", "/api/admin/community/levels", admin.cookie, {
            ...defaultCommunityLevels,
            thresholds,
          })
        ).status,
        400,
      );
    const saved = await ok(
      await call(
        "PUT",
        "/api/admin/community/levels",
        admin.cookie,
        defaultCommunityLevels,
      ),
    );
    assert.deepEqual(saved, defaultCommunityLevels);
    assert.equal(
      (await audited("community.levels_updated", admin.id)).length,
      1,
    );

    /* Spaces, a course and posts ----------------------------------------- */

    const space = async (slug: string, access: Json) => {
      const made = await ok(
        await call("POST", "/api/admin/community/spaces", admin.cookie, {
          name: `${slug} ${suffix}`,
          slug: `${slug}-${suffix}`,
          type: "discussion",
          access,
        }),
        201,
      );
      spaceIds.push(made.id);
      return { id: made.id as string, slug: `${slug}-${suffix}` };
    };
    const open = await space("lounge", { signedIn: true });
    const inner = await space("inner", { level: 2 });
    const post = async (
      who: { cookie: string },
      slug: string,
      title: string,
      question = false,
    ) =>
      (
        await ok(
          await call(
            "POST",
            `/api/community/spaces/${slug}/posts`,
            who.cookie,
            {
              title,
              body: `${title}, in more words.`,
              question,
            },
          ),
          201,
        )
      ).id as string;
    const reply = async (who: { cookie: string }, postId: string) =>
      (
        await ok(
          await call(
            "POST",
            `/api/community/posts/${postId}/replies`,
            who.cookie,
            { body: "Here's how I did it." },
          ),
          201,
        )
      ).id as string;
    const react = async (who: { cookie: string }, postId: string) => {
      for (const reaction of reactionKeys)
        await ok(
          await call(
            "PUT",
            `/api/community/posts/${postId}/reactions/${reaction}`,
            who.cookie,
          ),
        );
    };

    const anaPosts = [
      await post(ana, open.slug, "Pricing a first course"),
      await post(ana, open.slug, "My launch checklist"),
    ];
    const boPosts = [
      await post(bo, open.slug, "Where do you find students?"),
      await post(bo, open.slug, "Cohorts or self-paced?"),
    ];
    // Ten reactions each way: five kinds on two posts.
    for (const id of anaPosts) await react(bo, id);
    for (const id of boPosts) await react(ana, id);
    // Her own reactions don't count.
    await react(ana, anaPosts[0] as string);
    // All on one UTC day, so the cap of five a day applies to each giver.
    await db.execute(sql`
      update community_reactions
      set created_at = date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '1 second'
      where user_id = any(${sql.param([ana.id, bo.id])}::text[])`);

    const levelsOf = async (who: { cookie: string }, window = "month") =>
      ok(
        await call("GET", `/api/community/levels?window=${window}`, who.cookie),
      );
    let anaView = await levelsOf(ana);
    assert.equal(anaView.me.breakdown.reaction, 5, "capped at 5 from bo");
    assert.equal(anaView.me.points, 5);
    assert.equal(anaView.me.level, 2);
    assert.equal((await levelsOf(bo)).me.points, 5);

    // An answer marked by whoever asked counts; your own doesn't.
    const question = await post(
      bo,
      open.slug,
      "How long should lessons be?",
      true,
    );
    const answer = await reply(ana, question);
    await ok(
      await call("PUT", `/api/community/posts/${question}/answer`, bo.cookie, {
        replyId: answer,
      }),
    );
    const own = await post(cy, open.slug, "Answering myself", true);
    const ownAnswer = await reply(cy, own);
    await ok(
      await call("PUT", `/api/community/posts/${own}/answer`, cy.cookie, {
        replyId: ownAnswer,
      }),
    );
    assert.equal(
      (await levelsOf(cy)).me.points,
      0,
      "a self-answer earns nothing",
    );
    anaView = await levelsOf(ana);
    assert.equal(anaView.me.breakdown.answer, 5);
    assert.equal(anaView.me.points, 10);

    // A finished course, once.
    const courseId = crypto.randomUUID();
    courseIds.push(courseId);
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `circle-${suffix}`,
      title: `Circle ${suffix}`,
      status: "published",
      access: { free: false, email: false, plans: [], feature: null, level: 3 },
    });
    await db.insert(schema.courseEnrolments).values({
      id: crypto.randomUUID(),
      courseId,
      userId: ana.id,
      source: "admin",
      completedAt: new Date(),
      firstCompletedAt: new Date(Date.now() - 40 * day),
    });
    // An event said "going" to, once it's over; not one ahead or cancelled.
    const event = async (ends: number, more: Json = {}) => {
      const id = crypto.randomUUID();
      await db.insert(schema.communityEvents).values({
        id,
        spaceId: open.id,
        title: `Meetup ${suffix}`,
        startsAt: new Date(Date.now() + ends - 60 * 60_000),
        endsAt: new Date(Date.now() + ends),
        timeZone: "Europe/London",
        place: "online",
        publishedAt: new Date(Date.now() - 2 * day),
        ...more,
      });
      await db
        .insert(schema.communityEventRsvps)
        .values({ eventId: id, userId: ana.id, status: "going" });
    };
    await event(-day);
    await event(day);
    await event(-day, { cancelledAt: new Date() });

    anaView = await levelsOf(ana, "all");
    assert.deepEqual(anaView.me.breakdown, {
      reaction: 5,
      answer: 5,
      course: 10,
      event: 3,
      adjustment: 0,
    });
    assert.equal(anaView.me.points, 23);
    assert.equal(anaView.me.level, 3);
    assert.deepEqual(anaView.me.next, { level: 4, name: "Level 4", at: 65 });

    /* Corrections -------------------------------------------------------- */

    for (const body of [
      { points: 0, reason: "Nothing" },
      { points: -2, reason: " " },
    ])
      assert.equal(
        (
          await call(
            "POST",
            `/api/admin/community/points/${bo.id}`,
            admin.cookie,
            body,
          )
        ).status,
        400,
      );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/community/points/${crypto.randomUUID()}`,
          admin.cookie,
          { points: 1, reason: "Nobody" },
        )
      ).status,
      404,
    );
    const corrected = await ok(
      await call("POST", `/api/admin/community/points/${bo.id}`, admin.cookie, {
        points: -2,
        reason: "Traded reactions",
      }),
    );
    assert.equal(corrected.points, 3);
    assert.equal(corrected.level, 1);
    assert.equal(corrected.breakdown.adjustment, -2);
    assert.equal(corrected.adjustments[0].reason, "Traded reactions");
    assert.equal(corrected.adjustments[0].by, admin.name);
    const [adjusted] = await audited("community.points_adjusted", admin.id);
    assert.equal(adjusted?.targetId, bo.id);
    const found = await ok(
      await call(
        "GET",
        `/api/admin/community/points?q=${encodeURIComponent(ana.email)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      found.people.map((each: Json) => [each.id, each.points, each.level]),
      [[ana.id, 23, 3]],
    );

    /* Levels open a space and a course ----------------------------------- */

    const card = async (who: { cookie: string }, id: string) =>
      (
        (await ok(await call("GET", "/api/community", who.cookie)))
          .spaces as Json[]
      ).find((each) => each.id === id) as Json;
    assert.equal((await card(ana, inner.id)).open, true);
    const locked = await card(bo, inner.id);
    assert.equal(locked.open, false);
    assert.match(locked.lock, /level 2/);
    assert.equal(
      (
        await call(
          "POST",
          `/api/community/spaces/${inner.slug}/posts`,
          bo.cookie,
          { title: "Let me in", body: "Please." },
        )
      ).status,
      403,
    );
    const innerPost = await post(ana, inner.slug, "Only for level two");
    const progress = async (who: { cookie: string }) =>
      ok(
        await call("GET", `/api/courses/circle-${suffix}/progress`, who.cookie),
      );
    assert.equal((await progress(ana)).state, "open");
    assert.notEqual((await progress(bo)).state, "open");
    // The levels page says what each level opens.
    assert.ok(
      anaView.levels[1].unlocks.some(
        (each: Json) =>
          each.kind === "space" && each.name === `inner ${suffix}`,
      ),
    );
    assert.ok(
      anaView.levels[2].unlocks.some(
        (each: Json) =>
          each.kind === "course" && each.name === `Circle ${suffix}`,
      ),
    );

    // New values apply to what's already earned.
    await ok(
      await call("PUT", "/api/admin/community/levels", admin.cookie, {
        ...defaultCommunityLevels,
        points: { ...defaultCommunityLevels.points, reaction: 2 },
        reactionCap: 10,
      }),
    );
    anaView = await levelsOf(ana, "all");
    assert.equal(anaView.me.breakdown.reaction, 20, "ten from bo, at 2 each");
    await ok(
      await call(
        "PUT",
        "/api/admin/community/levels",
        admin.cookie,
        defaultCommunityLevels,
      ),
    );

    /* The leaderboard ----------------------------------------------------- */

    const ours = (view: Json) =>
      (view.leaderboard.rows as Json[]).filter((row) => users.includes(row.id));
    const all = await levelsOf(ana, "all");
    assert.deepEqual(
      ours(all).map((row) => [row.id, row.points, row.level]),
      [
        [ana.id, 23, 3],
        [bo.id, 3, 1],
      ],
    );
    assert.equal(all.leaderboard.me.listed, true);
    // Thirty days leave out the course finished 40 days ago.
    const month = await levelsOf(ana, "month");
    assert.equal(ours(month)[0]?.points, 13);
    assert.equal(month.leaderboard.window, "month");
    // Cy has nothing in the window: not listed, no rank.
    const cyBoard = (await levelsOf(cy, "week")).leaderboard.me;
    assert.deepEqual(cyBoard, { rank: null, points: 0, listed: false });
    // Turned off, the page keeps the levels.
    await ok(
      await call("PUT", "/api/admin/community/levels", admin.cookie, {
        ...defaultCommunityLevels,
        leaderboard: false,
      }),
    );
    const hidden = await levelsOf(ana);
    assert.equal(hidden.leaderboard, null);
    assert.equal(hidden.levels.length, 9);
    await ok(
      await call(
        "PUT",
        "/api/admin/community/levels",
        admin.cookie,
        defaultCommunityLevels,
      ),
    );
    assert.equal((await call("GET", "/api/community/levels")).status, 401);

    /* The directory ------------------------------------------------------ */

    const profile = async (who: { cookie: string }, change: Json) =>
      ok(
        await call("PUT", "/api/members/profile", who.cookie, {
          displayName: "",
          bio: "",
          location: "",
          links: [],
          visibility: "members",
          ...change,
        }),
      );
    await profile(ana, {
      handle: `ana-${suffix}`,
      bio: "I teach watercolour.",
      location: "Lisbon",
    });
    await profile(bo, { handle: `bo-${suffix}`, visibility: "hidden" });
    await profile(cy, {
      handle: `cy-${suffix}`,
      location: "Porto",
      visibility: "public",
    });
    const directory = async (who: { cookie: string }, query = "") =>
      ok(await call("GET", `/api/community/directory${query}`, who.cookie));
    const listed = (view: Json) =>
      (view.members as Json[]).filter((each) => users.includes(each.id));
    const everyone = listed(await directory(bo));
    assert.deepEqual(
      everyone.map((each) => each.id),
      [ana.id, cy.id],
      "most points first; a hidden profile isn't listed",
    );
    const anaCard = everyone[0] as Json;
    assert.equal(anaCard.level, 3);
    assert.equal(anaCard.location, "Lisbon");
    assert.equal(anaCard.path, `/members/ana-${suffix}`);
    // Her posts in spaces bo can read, never the level-two space's.
    const titles = (anaCard.posts as Json[]).map((each) => each.title);
    assert.ok(titles.includes("My launch checklist"), titles.join());
    assert.ok(!titles.includes("Only for level two"));
    const ownCard = listed(await directory(ana)).find(
      (each) => each.id === ana.id,
    );
    assert.ok(
      ownCard?.posts.some((each: Json) => each.href.endsWith(innerPost)),
      "she reads her own level-two post",
    );
    assert.deepEqual(
      listed(await directory(bo, "?location=lisb")).map((each) => each.id),
      [ana.id],
    );
    assert.deepEqual(
      listed(await directory(bo, "?level=3")).map((each) => each.id),
      [ana.id],
    );
    assert.deepEqual(
      listed(await directory(bo, `?q=cy-${suffix}`)).map((each) => each.id),
      [cy.id],
    );
    assert.deepEqual(
      listed(await directory(bo, "?q=watercolour&joined=week")).map(
        (each) => each.id,
      ),
      [ana.id],
    );
    assert.equal((await call("GET", "/api/community/directory")).status, 401);
    assert.equal(
      (await call("GET", "/api/community/directory?level=12", bo.cookie))
        .status,
      400,
    );

    /* Reaction rings ----------------------------------------------------- */

    const flags = async () =>
      (
        (
          await ok(
            await call("GET", "/api/admin/community/point-flags", admin.cookie),
          )
        ).flags as Json[]
      ).filter((each) => users.includes(each.a.id));
    const [ring] = await flags();
    assert.ok(ring, "ten each way in a week is flagged");
    assert.deepEqual(new Set([ring.a.id, ring.b.id]), new Set([ana.id, bo.id]));
    assert.equal(ring.aToB, 10);
    assert.equal(ring.bToA, 10);
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/community/point-flags/dismiss",
          ana.cookie,
          {
            a: ana.id,
            b: bo.id,
          },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/community/point-flags/dismiss",
          admin.cookie,
          { a: ana.id, b: ana.id },
        )
      ).status,
      404,
    );
    await ok(
      await call(
        "POST",
        "/api/admin/community/point-flags/dismiss",
        admin.cookie,
        { a: bo.id, b: ana.id },
      ),
    );
    assert.deepEqual(await flags(), [], "dismissed for a week");
    const [dismissed] = await audited(
      "community.point_flag_dismissed",
      admin.id,
    );
    assert.equal(dismissed?.targetId, bo.id);

    /* The read-only demo ------------------------------------------------- */

    const demoCard = listed(await directory(viewer)).find(
      (each) => each.id === ana.id,
    );
    assert.ok(demoCard);
    assert.notEqual(demoCard.name, ana.name);
    assert.notEqual(demoCard.location, "Lisbon");
    assert.equal(demoCard.path, null);
    assert.deepEqual(
      listed(await directory(viewer, `?q=ana-${suffix}`)),
      [],
      "its searches find only the demo's people",
    );
    const demoBoard = await levelsOf(viewer, "all");
    for (const row of ours(demoBoard))
      assert.ok(![ana.name, bo.name].includes(row.name), row.name);
    const demoPoints = await ok(
      await call("GET", `/api/admin/community/points/${bo.id}`, viewer.cookie),
    );
    assert.notEqual(demoPoints.person.email, bo.email);
    assert.notEqual(demoPoints.adjustments[0].reason, "Traded reactions");
    assert.equal(
      (
        await call(
          "PUT",
          "/api/admin/community/levels",
          viewer.cookie,
          defaultCommunityLevels,
        )
      ).status,
      403,
    );

    /* Banned: off the directory and the board ---------------------------- */

    await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: ana.id,
      }),
      201,
    );
    assert.deepEqual(
      listed(await directory(bo)).map((each) => each.id),
      [cy.id],
    );
    assert.ok(
      !ours(await levelsOf(bo, "all")).some((row) => row.id === ana.id),
    );
    assert.equal(
      (await call("GET", "/api/community/directory", ana.cookie)).status,
      403,
    );
  } finally {
    if (settingsBefore)
      await db
        .update(schema.communitySettings)
        .set({ levels: settingsBefore.levels })
        .where(eq(schema.communitySettings.id, "community"));
    else
      await db
        .delete(schema.communitySettings)
        .where(eq(schema.communitySettings.id, "community"));
    if (spaceIds.length)
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (courseIds.length)
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
