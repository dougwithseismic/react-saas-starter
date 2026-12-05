import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { communityTools } from "../../src/modules/agent-tools/community-tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { testIp } from "./client-ip.js";

/*
 * Polls in community posts (PRD 120), against a database: a member votes
 * once and changes it until the poll closes, the counts show once they've
 * voted, the author or a moderator closes it early, the space's
 * moderators see who chose what unless the poll is anonymous, the
 * read-only demo sees the counts and no one's name or words, and an
 * agent drafts a poll and reads the results through its tools.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("community polls: votes, results, closing and who sees what", {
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
  const stray = `s:stray-${suffix}`;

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
  async function signup(name: string, role?: string) {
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
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email: result.user.email as string,
      role: role ?? "user",
    };
  }
  const later = (ms: number) => new Date(Date.now() + ms).toISOString();
  const poll = (more: Json = {}) => ({
    question: "Which day suits the meetup?",
    answers: [{ label: "Tuesday" }, { label: "Thursday" }],
    multiple: false,
    closesAt: null,
    results: "voters",
    anonymous: false,
    ...more,
  });

  try {
    const admin = await signup("admin", "admin");
    const mod = await signup("mod");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const viewer = await signup("viewer", "viewer");

    const slug = `polls-${suffix}`;
    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: "Polls",
        slug,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);
    await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: mod.email,
        spaceId: space.id,
      }),
      201,
    );
    const postIn = (cookie: string, more: Json) =>
      call("POST", `/api/community/spaces/${slug}/posts`, cookie, {
        title: "",
        body: `Meetup ${suffix}`,
        link: null,
        question: false,
        ...more,
      });

    // A poll is checked as it's posted: two answers or more, each once,
    // and a closing time still to come.
    await refused(
      await postIn(ana.cookie, {
        poll: poll({ answers: [{ label: "Only one" }] }),
      }),
      400,
    );
    await refused(
      await postIn(ana.cookie, {
        poll: poll({ answers: [{ label: "Same" }, { label: "same" }] }),
      }),
      400,
    );
    await refused(
      await postIn(ana.cookie, { poll: poll({ closesAt: later(-60_000) }) }),
      400,
    );
    const made = await ok(await postIn(ana.cookie, { poll: poll() }), 201);
    const postId = made.id as string;
    const pollPath = `/api/community/posts/${postId}/poll`;
    const thread = (cookie: string) =>
      call("GET", `/api/community/posts/${postId}`, cookie).then((response) =>
        ok(response),
      );

    // The feed flags it; the thread carries it, the counts hidden until
    // this member votes.
    const feed = await ok(
      await call("GET", `/api/community/feed?space=${slug}`, bo.cookie),
    );
    assert.equal(
      feed.posts.find((each: Json) => each.id === postId)?.poll,
      true,
    );
    const before = (await thread(bo.cookie)).poll;
    assert.equal(before.canVote, true);
    assert.equal(before.voters, null);
    assert.equal(before.note, "Vote to see the results.");
    const [tuesday, thursday] = before.answers as Json[];
    assert.ok(tuesday && thursday);

    // A member votes once, sees the counts, and changes it.
    const voted = await ok(
      await call("PUT", pollPath, bo.cookie, { choices: [tuesday.id] }),
    );
    assert.deepEqual(voted.mine, [tuesday.id]);
    assert.equal(voted.voters, 1);
    assert.equal(voted.answers[0].votes, 1);
    await refused(
      await call("PUT", pollPath, bo.cookie, {
        choices: [tuesday.id, thursday.id],
      }),
      400,
    );
    await refused(
      await call("PUT", pollPath, bo.cookie, { choices: ["nope"] }),
      400,
    );
    const changed = await ok(
      await call("PUT", pollPath, bo.cookie, { choices: [thursday.id] }),
    );
    assert.deepEqual(changed.mine, [thursday.id]);
    assert.deepEqual(
      changed.answers.map((answer: Json) => answer.votes),
      [0, 1],
    );
    await ok(await call("PUT", pollPath, cy.cookie, { choices: [tuesday.id] }));
    // Signed out and the read-only demo can't vote.
    assert.equal(
      (await call("PUT", pollPath, undefined, { choices: [tuesday.id] }))
        .status,
      401,
    );
    assert.equal(
      (await call("PUT", pollPath, viewer.cookie, { choices: [tuesday.id] }))
        .status,
      403,
    );

    // Who chose what: the space's moderators, not the author.
    const modPoll = (await thread(mod.cookie)).poll;
    assert.equal(modPoll.canSeeVoters, true);
    assert.equal(modPoll.voters, 2, "moderators see the counts unvoted");
    assert.equal((await thread(ana.cookie)).poll.canSeeVoters, false);
    await refused(await call("GET", `${pollPath}/results`, ana.cookie), 403);
    const results = await ok(
      await call("GET", `${pollPath}/results`, mod.cookie),
    );
    assert.equal(results.voters, 2);
    assert.equal(results.via, null);
    assert.deepEqual(
      results.answers.map((answer: Json) =>
        answer.people.map((person: Json) => person.id),
      ),
      [[cy.id], [bo.id]],
    );
    // The demo sees the counts, never a name or the member's words.
    const demoPoll = (await thread(viewer.cookie)).poll;
    assert.equal(demoPoll.voters, 2);
    assert.equal(demoPoll.canVote, false);
    assert.equal(demoPoll.canSeeVoters, false);
    assert.notEqual(demoPoll.question, "Which day suits the meetup?");
    const demoResults = await ok(
      await call("GET", `${pollPath}/results`, viewer.cookie),
    );
    assert.equal(demoResults.voters, 2);
    assert.ok(demoResults.answers.every((answer: Json) => !answer.people));
    assert.ok(
      demoResults.answers.every(
        (answer: Json) => !["Tuesday", "Thursday"].includes(answer.label),
      ),
    );
    assert.notEqual(demoResults.poll.question, "Which day suits the meetup?");

    // Closing: the author or a moderator; then no more votes, and the
    // counts are everyone's to see.
    await refused(await call("POST", `${pollPath}/close`, bo.cookie), 403);
    const closed = await ok(
      await call("POST", `${pollPath}/close`, ana.cookie),
    );
    assert.equal(closed.closed, true);
    assert.equal(closed.canVote, false);
    assert.equal(closed.voters, 2, "a closed poll shows its counts");
    await refused(
      await call("PUT", pollPath, bo.cookie, { choices: [tuesday.id] }),
      409,
    );

    // An anonymous poll: moderators get the counts, not the names.
    const anonymous = await ok(
      await postIn(bo.cookie, { poll: poll({ anonymous: true }) }),
      201,
    );
    const anonymousPath = `/api/community/posts/${anonymous.id}/poll`;
    const anonymousThread = await ok(
      await call("GET", `/api/community/posts/${anonymous.id}`, cy.cookie),
    );
    await ok(
      await call("PUT", anonymousPath, cy.cookie, {
        choices: [anonymousThread.poll.answers[0].id],
      }),
    );
    const anonymousResults = await ok(
      await call("GET", `${anonymousPath}/results`, mod.cookie),
    );
    assert.equal(anonymousResults.answers[0].votes, 1);
    assert.ok(anonymousResults.answers.every((answer: Json) => !answer.people));
    const anonymousMod = await ok(
      await call("GET", `/api/community/posts/${anonymous.id}`, mod.cookie),
    );
    assert.equal(anonymousMod.poll.canSeeVoters, false);

    // Results only for the team: a member sees their vote, no counts.
    const teamOnly = await ok(
      await postIn(cy.cookie, {
        poll: poll({ results: "admins", closesAt: later(3_600_000) }),
      }),
      201,
    );
    const teamThread = await ok(
      await call("GET", `/api/community/posts/${teamOnly.id}`, bo.cookie),
    );
    const teamVote = await ok(
      await call("PUT", `/api/community/posts/${teamOnly.id}/poll`, bo.cookie, {
        choices: [teamThread.poll.answers[1].id],
      }),
    );
    assert.deepEqual(teamVote.mine, [teamThread.poll.answers[1].id]);
    assert.equal(teamVote.voters, null);
    assert.equal(teamVote.note, "Only the team sees the results.");
    // Taking it back: no choices.
    const takenBack = await ok(
      await call("PUT", `/api/community/posts/${teamOnly.id}/poll`, bo.cookie, {
        choices: [],
      }),
    );
    assert.deepEqual(takenBack.mine, []);

    // A post without a poll has none to vote in, nor does a reply.
    const plain = await ok(await postIn(bo.cookie, {}), 201);
    await refused(
      await call("PUT", `/api/community/posts/${plain.id}/poll`, bo.cookie, {
        choices: [],
      }),
      404,
    );

    // Agents: a draft with a poll, published as the admin's post with it,
    // and the results read through a tool.
    const community = createCommunity(db);
    const tools = new Map(
      communityTools({ community }).map((tool) => [tool.name, tool]),
    );
    const context = (user: typeof admin) => ({
      session: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      } as never,
      headers: new Headers(),
      auditAlso() {},
    });
    const drafted = (await tools.get("draft_community_post")?.handler(
      {
        space: slug,
        title: "",
        body: `Agent's meetup ${suffix}`,
        question: false,
        poll: poll({ closesAt: later(3_600_000) }),
      },
      context(admin),
    )) as { id: string };
    const overview = await ok(
      await call("GET", "/api/admin/community", admin.cookie),
    );
    const draft = overview.drafts.find((each: Json) => each.id === drafted.id);
    assert.equal(draft?.poll?.question, "Which day suits the meetup?");
    const published = await ok(
      await call(
        "POST",
        `/api/admin/community/drafts/${drafted.id}/publish`,
        admin.cookie,
      ),
      201,
    );
    const publishedThread = await ok(
      await call("GET", `/api/community/posts/${published.id}`, bo.cookie),
    );
    assert.equal(publishedThread.poll.question, "Which day suits the meetup?");
    const read = (await tools
      .get("community_poll_results")
      ?.handler({ post: postId }, context(admin))) as Json;
    assert.equal(read.voters, 2);
    assert.deepEqual(
      read.answers.map((answer: Json) => answer.votes),
      [1, 1],
    );
    // The demo's agent reads counts with no one's name.
    const demoRead = (await tools
      .get("community_poll_results")
      ?.handler({ post: postId }, context(viewer))) as Json;
    assert.equal(demoRead.voters, 2);
    assert.ok(demoRead.answers.every((answer: Json) => !answer.people));

    // A vote for an answer an edit took away, written after the edit
    // cleared that answer's votes, counts for no one.
    const [kept] = await db
      .select({ poll: schema.communityPosts.poll })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, postId));
    await db.insert(schema.pollVotes).values({
      pollId: (kept?.poll as Json | undefined)?.id,
      answerId: "taken-away",
      voter: stray,
      via: "web",
    });
    const afterStray = (await tools
      .get("community_poll_results")
      ?.handler({ post: postId }, context(admin))) as Json;
    assert.equal(afterStray.voters, 2);

    // A draft whose poll is past its closing time can't go out, and stays.
    const late = (await tools.get("draft_community_post")?.handler(
      {
        space: slug,
        title: "",
        body: `Agent's late poll ${suffix}`,
        question: false,
        poll: poll({ closesAt: later(3_600_000) }),
      },
      context(admin),
    )) as { id: string };
    const [lateRow] = await db
      .select({ poll: schema.communityDrafts.poll })
      .from(schema.communityDrafts)
      .where(eq(schema.communityDrafts.id, late.id));
    await db
      .update(schema.communityDrafts)
      .set({
        poll: { ...(lateRow?.poll as Json), closesAt: later(-60_000) },
      })
      .where(eq(schema.communityDrafts.id, late.id));
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/admin/community/drafts/${late.id}/publish`,
          admin.cookie,
        ),
        409,
      ),
      /past its closing time/,
    );
    const stillThere = await ok(
      await call("GET", "/api/admin/community", admin.cookie),
    );
    assert.ok(stillThere.drafts.some((each: Json) => each.id === late.id));
  } finally {
    await db.delete(schema.pollVotes).where(eq(schema.pollVotes.voter, stray));
    if (spaceIds.length) {
      await db
        .delete(schema.communityDrafts)
        .where(inArray(schema.communityDrafts.spaceId, spaceIds));
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    }
    // Their votes go with them.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
