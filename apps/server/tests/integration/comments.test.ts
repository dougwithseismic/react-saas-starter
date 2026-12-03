import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Session } from "../../src/lib/context.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { startingTools } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createComments } from "../../src/modules/comments/service.js";
import { createCommunityMail } from "../../src/modules/community/mail.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/newsletter/transport.js";
import { testIp } from "./client-ip.js";

/*
 * Comments on lessons and posts (PRD 101, part B), against a database:
 * who reads and who writes (a lesson's access, a confirmed email, a
 * read-only account, comments off, posts for paid plans), held first
 * comments, blocked words and new accounts' links, one level of replies,
 * hearts, reports and Admin → Comments (approve, hide, delete, dismiss,
 * pin, mute), the 15-minute edit, deleting with replies, the rate limit, a
 * honeypot, the demo's masking, reply and comment emails, and the agent
 * tools. Email goes to a fake transport: nothing leaves the machine.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;

test("comments on lessons and posts: access, holds, replies, moderation and email", {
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
  const courseIds: string[] = [];
  const postIds: string[] = [];
  const authorIds: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.commentSettings)
    .where(eq(schema.commentSettings.id, "comments"));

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
  async function signup(name: string, { verified = true } = {}) {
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
    if (verified)
      await db
        .update(schema.user)
        .set({ emailVerified: true })
        .where(eq(schema.user.id, result.user.id));
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email: result.user.email as string,
      role: "user",
    };
  }
  const setRole = (id: string, role: string) =>
    db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
  const settings = async (cookie: string, body: Json) =>
    ok(await call("PUT", "/api/admin/comments/settings", cookie, body));
  const list = async (kind: string, id: string, cookie?: string) =>
    ok(await call("GET", `/api/comments/on/${kind}/${id}`, cookie));
  const write = (
    kind: string,
    id: string,
    cookie: string,
    body: string,
    parentId: string | null = null,
  ) =>
    call("POST", `/api/comments/on/${kind}/${id}`, cookie, { body, parentId });
  const flat = (found: Json) =>
    found.comments.flatMap((each: Json) => [each, ...each.replies]);
  const auditRows = (targetId: string, action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, targetId),
          eq(schema.auditLog.action, action),
        ),
      );

  try {
    const admin = await signup("admin");
    await setRole(admin.id, "admin");
    admin.role = "admin";
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const teacher = await signup("teacher");
    const alice = await signup("alice");
    const bob = await signup("bob");
    const newbie = await signup("newbie", { verified: false });
    const viewer = await signup("viewer");
    await setRole(viewer.id, "viewer");

    // Start from the defaults: first comments held, links from accounts
    // younger than a week held, five comments in ten minutes.
    await ok(
      await call("PUT", "/api/admin/comments/settings", admin.cookie, {
        enabled: true,
        posts: "members",
        holdFirst: true,
        blockedWords: [],
        linkHoldDays: 7,
        rateCount: 5,
        rateMinutes: 10,
      }),
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/comments/settings", alice.cookie, {
          enabled: false,
        })
      ).status,
      403,
    );

    // The teacher, as an author with their account.
    const authorId = `author-${suffix}`;
    await db.insert(schema.authors).values({
      id: authorId,
      slug: `teacher-${suffix}`,
      name: "Teacher",
      userId: teacher.id,
    });
    authorIds.push(authorId);

    // A free course (any signed-in account) with a lesson and a preview.
    const course = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Comments course",
        slug: `comments-${suffix}`,
      }),
      201,
    );
    courseIds.push(course.id);
    const add = async (title: string, preview = false, extra = {}) =>
      (
        await ok(
          await call(
            "POST",
            `/api/admin/courses/${course.id}/lessons`,
            admin.cookie,
            {
              moduleId: course.modules[0].id,
              title,
              preview,
              minutes: 5,
              ...extra,
            },
          ),
          201,
        )
      ).lesson as { id: string; pageId: string; slug: string };
    const lesson = await add("Ask anything");
    const peek = await add("Peek", true);
    // One whose timing opens it in ten days.
    const later = await add("Later", false, {
      release: {
        after: "date",
        at: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      },
    });
    for (const each of [lesson, peek, later])
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${each.pageId}/publish`,
          admin.cookie,
        ),
      );
    const saved = await ok(
      await call("PUT", `/api/admin/courses/${course.id}`, admin.cookie, {
        status: "published",
        teachers: [authorId],
        access: { free: true, email: false, plans: [], feature: null },
      }),
    );
    assert.equal(saved.comments, true);

    // A published web post by the teacher.
    const postId = crypto.randomUUID();
    await db.insert(schema.newsletterPosts).values({
      id: postId,
      slug: `comments-post-${suffix}`,
      title: "Comments post",
      status: "published",
      delivery: "web",
      publishedAt: new Date(),
      createdBy: admin.id,
    });
    postIds.push(postId);
    await db
      .insert(schema.newsletterPostAuthors)
      .values({ postId, authorId, position: 0 });

    /* Who reads, who writes ---------------------------------------------- */

    // Signed out: a preview's comments read, a lesson's don't; a post's do.
    const peekOut = await list("lesson", peek.id);
    assert.equal(peekOut.viewer.canWrite, false);
    assert.equal(peekOut.viewer.why, "Sign in to comment.");
    assert.equal(
      (await call("GET", `/api/comments/on/lesson/${lesson.id}`)).status,
      403,
    );
    assert.equal((await list("post", postId)).viewer.signedIn, false);
    assert.equal(
      (await call("GET", `/api/comments/on/post/${crypto.randomUUID()}`))
        .status,
      404,
    );
    assert.equal((await write("lesson", lesson.id, "", "Hi")).status, 401);
    // A lesson that hasn't opened keeps its thread sealed, but not for staff.
    assert.match(
      await refused(
        await call("GET", `/api/comments/on/lesson/${later.id}`, alice.cookie),
        403,
      ),
      /open with the lesson/,
    );
    assert.equal(
      (await write("lesson", later.id, alice.cookie, "Early?")).status,
      403,
    );
    assert.equal(
      (await list("lesson", later.id, admin.cookie)).viewer.canWrite,
      true,
    );
    // An unconfirmed email reads but can't write.
    const unconfirmed = await list("lesson", lesson.id, newbie.cookie);
    assert.match(unconfirmed.viewer.why, /Confirm your email/);
    assert.match(
      await refused(await write("lesson", lesson.id, newbie.cookie, "Hi"), 403),
      /Confirm your email/,
    );
    // A read-only account reads (masked) but never writes.
    assert.match(
      (await list("post", postId, viewer.cookie)).viewer.why,
      /read comments but not write/,
    );
    assert.equal(
      (await write("post", postId, viewer.cookie, "Hi")).status,
      403,
    );
    // Headings and images aren't comments; code is.
    assert.equal(
      (await write("lesson", lesson.id, alice.cookie, "# Big")).status,
      400,
    );
    assert.equal(
      (await write("lesson", lesson.id, alice.cookie, "")).status,
      400,
    );

    /* A first comment waits ------------------------------------------------ */

    const first = await ok(
      await write(
        "lesson",
        lesson.id,
        alice.cookie,
        "How do I **start**?\n\n```\nnpm run dev\n```",
      ),
      201,
    );
    assert.equal(first.held, true);
    assert.equal(flat(await list("lesson", lesson.id, bob.cookie)).length, 0);
    const mine = flat(await list("lesson", lesson.id, alice.cookie));
    assert.equal(mine.length, 1);
    assert.equal(mine[0].held, true);
    assert.equal(mine[0].mine, true);
    assert.ok(mine[0].editableUntil);
    const queue = await ok(
      await call("GET", "/api/admin/comments", admin.cookie),
    );
    const queued = queue.items.find((each: Json) => each.id === first.id);
    assert.equal(queued?.state, "held");
    assert.equal(queued?.heldWhy, "first");
    assert.equal(queued?.target.kind, "lesson");
    assert.ok(queue.waiting.held >= 1);
    assert.ok(
      (await ok(await call("GET", "/api/admin/overview", admin.cookie)))
        .waitingComments >= 1,
    );
    assert.equal(
      (await call("GET", "/api/admin/comments", alice.cookie)).status,
      403,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/comments/${first.id}/approve`,
        admin.cookie,
      ),
    );
    assert.equal((await auditRows(first.id, "comment.approved")).length, 1);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/comments/${first.id}/approve`,
          admin.cookie,
        )
      ).status,
      409,
    );
    assert.equal(flat(await list("lesson", lesson.id, bob.cookie)).length, 1);
    // Her next one goes up at once.
    const second = await ok(
      await write("lesson", lesson.id, alice.cookie, "Found it, thanks."),
      201,
    );
    assert.equal(second.held, false);

    // A new account's link waits, ahead of its first comment's reason.
    const linked = await ok(
      await write(
        "lesson",
        lesson.id,
        bob.cookie,
        "See https://example.com/answer",
      ),
      201,
    );
    assert.equal(linked.held, true);
    const [linkRow] = await db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, linked.id));
    assert.equal(linkRow?.heldWhy, "link");
    await ok(
      await call(
        "POST",
        `/api/admin/comments/${linked.id}/approve`,
        admin.cookie,
      ),
    );

    // The teacher never waits, and is marked.
    const answer = await ok(
      await write(
        "lesson",
        lesson.id,
        teacher.cookie,
        "Start with the first module.",
        first.id,
      ),
      201,
    );
    assert.equal(answer.held, false);

    /* Replies, hearts and the mark ---------------------------------------- */

    // A reply to a reply joins the thread.
    const nested = await ok(
      await write("lesson", lesson.id, bob.cookie, "Me too.", answer.id),
      201,
    );
    const [nestedRow] = await db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, nested.id));
    assert.equal(nestedRow?.parentId, first.id);
    const thread = await list("lesson", lesson.id, bob.cookie);
    const top = thread.comments.find((each: Json) => each.id === first.id);
    assert.deepEqual(
      top.replies.map((each: Json) => each.id),
      [answer.id, nested.id],
    );
    assert.equal(top.replies[0].author.mark, "teacher");
    assert.equal(top.author.mark, null);
    assert.equal(thread.count, 5);

    const hearted = await ok(
      await call("POST", `/api/comments/${first.id}/heart`, bob.cookie),
    );
    assert.deepEqual(hearted, { hearts: 1, hearted: true });
    await ok(await call("POST", `/api/comments/${first.id}/heart`, bob.cookie));
    await refused(
      await call("POST", `/api/comments/${first.id}/heart`, alice.cookie),
      400,
    );
    assert.equal(
      (
        await ok(
          await call("DELETE", `/api/comments/${first.id}/heart`, bob.cookie),
        )
      ).hearts,
      0,
    );
    await ok(await call("POST", `/api/comments/${first.id}/heart`, bob.cookie));

    /* Reports, hide, dismiss --------------------------------------------- */

    const reported = await ok(
      await call("POST", `/api/comments/${second.id}/report`, bob.cookie, {
        reason: "spam",
        note: "Looks off",
      }),
      201,
    );
    assert.equal(reported.already, false);
    assert.equal(
      (
        await ok(
          await call("POST", `/api/comments/${second.id}/report`, bob.cookie, {
            reason: "spam",
            note: "",
          }),
          201,
        )
      ).already,
      true,
    );
    assert.equal(
      (
        await call("POST", `/api/comments/${second.id}/report`, alice.cookie, {
          reason: "spam",
          note: "",
        })
      ).status,
      400,
    );
    const reportQueue = await ok(
      await call("GET", "/api/admin/comments?state=reported", admin.cookie),
    );
    const reportedItem = reportQueue.items.find(
      (each: Json) => each.id === second.id,
    );
    assert.deepEqual(reportedItem?.reports, {
      count: 1,
      reasons: ["spam"],
      notes: ["Looks off"],
    });
    const hidden = await ok(
      await call("POST", `/api/admin/comments/${second.id}/hide`, admin.cookie),
    );
    assert.equal(hidden.state, "hidden");
    assert.equal(hidden.reports, null);
    assert.equal(
      flat(await list("lesson", lesson.id, bob.cookie)).some(
        (each: Json) => each.id === second.id,
      ),
      false,
    );
    const ownHidden = flat(await list("lesson", lesson.id, alice.cookie)).find(
      (each: Json) => each.id === second.id,
    );
    assert.equal(ownHidden?.hidden, true);
    await ok(
      await call(
        "DELETE",
        `/api/admin/comments/${second.id}/hide`,
        admin.cookie,
      ),
    );
    await ok(
      await call("POST", `/api/comments/${second.id}/report`, bob.cookie, {
        reason: "other",
        note: "",
      }),
      201,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/comments/${second.id}/dismiss`,
        admin.cookie,
      ),
    );
    assert.equal(
      (await auditRows(second.id, "comment.reports_dismissed")).length,
      1,
    );

    /* Editing and deleting ------------------------------------------------ */

    const edited = await ok(
      await call("PATCH", `/api/comments/${second.id}`, alice.cookie, {
        body: "Found it, thank you.",
      }),
    );
    assert.equal(edited.held, false);
    assert.equal(
      flat(await list("lesson", lesson.id, bob.cookie)).find(
        (each: Json) => each.id === second.id,
      )?.edited,
      true,
    );
    assert.equal(
      (
        await call("PATCH", `/api/comments/${second.id}`, bob.cookie, {
          body: "Not mine",
        })
      ).status,
      404,
    );
    // A blocked word added after it went up sends it back.
    await settings(admin.cookie, { blockedWords: ["Darn", " darn "] });
    assert.deepEqual(
      (
        await ok(
          await call("GET", "/api/admin/comments/settings", admin.cookie),
        )
      ).blockedWords,
      ["Darn", "darn"],
    );
    const reheld = await ok(
      await call("PATCH", `/api/comments/${second.id}`, alice.cookie, {
        body: "Found it, darn.",
      }),
    );
    assert.equal(reheld.held, true);
    await ok(
      await call(
        "POST",
        `/api/admin/comments/${second.id}/approve`,
        admin.cookie,
      ),
    );
    await settings(admin.cookie, { blockedWords: [] });
    // After 15 minutes it stays as it is.
    await db
      .update(schema.comments)
      .set({ createdAt: new Date(Date.now() - 20 * minute) })
      .where(eq(schema.comments.id, second.id));
    assert.equal(
      (
        await call("PATCH", `/api/comments/${second.id}`, alice.cookie, {
          body: "Too late",
        })
      ).status,
      409,
    );
    // Deleting a comment with replies leaves its place.
    await ok(await call("DELETE", `/api/comments/${first.id}`, alice.cookie));
    const tomb = (await list("lesson", lesson.id, bob.cookie)).comments.find(
      (each: Json) => each.id === first.id,
    );
    assert.equal(tomb?.deleted, true);
    assert.equal(tomb?.body, "");
    assert.equal(tomb?.author.name, "Deleted");
    assert.equal(tomb?.replies.length, 2);
    assert.equal(
      (await write("lesson", lesson.id, bob.cookie, "Late reply", first.id))
        .status,
      404,
    );

    /* Pins ---------------------------------------------------------------- */

    assert.equal(
      (await call("POST", `/api/admin/comments/${answer.id}/pin`, admin.cookie))
        .status,
      400,
    );
    await ok(
      await call("POST", `/api/admin/comments/${linked.id}/pin`, admin.cookie),
    );
    await ok(
      await call("POST", `/api/admin/comments/${second.id}/pin`, admin.cookie),
    );
    const pinned = await list("lesson", lesson.id, bob.cookie);
    assert.equal(pinned.comments[0].id, second.id);
    assert.equal(pinned.comments[0].pinned, true);
    assert.equal(pinned.comments.filter((each: Json) => each.pinned).length, 1);

    /* Mutes, the rate limit and the honeypot ------------------------------ */

    await ok(
      await call("POST", `/api/admin/comments/mutes/${bob.id}`, admin.cookie, {
        days: 1,
        reason: "Cool off",
      }),
    );
    assert.match(
      await refused(await write("post", postId, bob.cookie, "Hello"), 403),
      /can't comment until/,
    );
    // A muted member can't heart either.
    assert.match(
      await refused(
        await call("POST", `/api/comments/${second.id}/heart`, bob.cookie),
        403,
      ),
      /can't comment until/,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/comments/mutes/${admin.id}`,
          admin.cookie,
          { days: null },
        )
      ).status,
      400,
    );
    await ok(
      await call("DELETE", `/api/admin/comments/mutes/${bob.id}`, admin.cookie),
    );
    assert.equal((await auditRows(bob.id, "comment.member_muted")).length, 1);
    const onPost = await ok(
      await write("post", postId, bob.cookie, "Great post"),
      201,
    );
    assert.equal(onPost.held, false);

    await settings(admin.cookie, { rateCount: 1, rateMinutes: 10 });
    assert.equal(
      (await write("post", postId, bob.cookie, "Again")).status,
      429,
    );
    await settings(admin.cookie, { rateCount: 5 });

    const trap = await ok(
      await call("POST", `/api/comments/on/post/${postId}`, alice.cookie, {
        body: "Buy now",
        parentId: null,
        website: "https://spam.example",
      }),
      201,
    );
    const [trapped] = await db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, trap.id));
    assert.equal(trapped, undefined);

    /* Settings: posts for paid plans, comments off ------------------------ */

    await settings(admin.cookie, { posts: "paid" });
    assert.match(
      (await list("post", postId, alice.cookie)).viewer.why,
      /paid plan/,
    );
    assert.equal(
      (await list("post", postId, admin.cookie)).viewer.canWrite,
      true,
    );
    await settings(admin.cookie, { posts: "members" });
    await ok(
      await call("PUT", `/api/admin/courses/${course.id}`, admin.cookie, {
        comments: false,
      }),
    );
    const off = await list("lesson", lesson.id, alice.cookie);
    assert.equal(off.open, false);
    assert.equal(off.viewer.why, "Comments are off here.");
    await ok(
      await call("PUT", `/api/admin/courses/${course.id}`, admin.cookie, {
        comments: true,
      }),
    );

    /* The demo's masking -------------------------------------------------- */

    const masked = flat(await list("post", postId, viewer.cookie)).find(
      (each: Json) => each.id === onPost.id,
    );
    assert.notEqual(masked?.author.name, bob.name);
    assert.equal(masked?.author.image, null);
    assert.equal(masked?.body, "Hidden in the demo");
    const adminMasked = (
      await ok(await call("GET", "/api/admin/comments?view=all", viewer.cookie))
    ).items.find((each: Json) => each.id === onPost.id);
    assert.notEqual(adminMasked?.author.email, bob.email);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/comments/${onPost.id}/hide`,
          viewer.cookie,
        )
      ).status,
      403,
    );

    /* Email: replies, and comments on what someone teaches ---------------- */

    const transport = fakeTransport();
    const comments = createComments(db);
    const mail = createCommunityMail(db, {
      community: createCommunity(db),
      transport: () => transport,
      block: async () => null,
      origin: env.APP_ORIGIN,
      siteName: "Starter",
      secret: env.BETTER_AUTH_SECRET,
      comments,
    });
    // Older comments in this run were looked at; start from fresh ones.
    await db
      .update(schema.comments)
      .set({ emailedAt: new Date() })
      .where(inArray(schema.comments.authorId, users));
    const asked = await ok(
      await write("lesson", lesson.id, alice.cookie, "One more question?"),
      201,
    );
    const replied = await ok(
      await write("lesson", lesson.id, bob.cookie, "Good question", asked.id),
      201,
    );
    await mail.tick();
    const to = (email: string) =>
      transport.sent().filter((message) => message.to === email);
    assert.equal(
      to(teacher.email).filter((each) => /commented on/.test(each.subject))
        .length,
      2,
    );
    const reply = to(alice.email).find((each) =>
      /replied to your comment/.test(each.subject),
    );
    assert.ok(reply);
    assert.ok(reply.text.includes(`#comment-${replied.id}`));
    assert.ok(reply.headers?.["List-Unsubscribe"]);
    assert.equal(to(bob.email).length, 0);
    // Each once.
    await mail.tick();
    assert.equal(
      to(teacher.email).filter((each) => /commented on/.test(each.subject))
        .length,
      2,
    );
    // Turned off in members' home: nothing more.
    await ok(
      await call("PUT", "/api/comments/email-settings", teacher.cookie, {
        commentEmails: false,
      }),
    );
    const teacherSettings = await ok(
      await call("GET", "/api/comments/email-settings", teacher.cookie),
    );
    assert.equal(teacherSettings.commentEmails, false);
    assert.equal(teacherSettings.writes, true);
    assert.equal(
      (
        await call("PUT", "/api/comments/email-settings", viewer.cookie, {
          replyEmails: false,
        })
      ).status,
      403,
    );
    await ok(
      await write("lesson", lesson.id, alice.cookie, "And another?"),
      201,
    );
    await mail.tick();
    assert.equal(
      to(teacher.email).filter((each) => /commented on/.test(each.subject))
        .length,
      2,
    );

    /* Agent tools --------------------------------------------------------- */

    const tools = startingTools({
      memberComments: createComments(db),
    } as unknown as AgentToolServices);
    const tool = (name: string) => {
      const found = tools.find((each) => each.name === name);
      assert.ok(found, name);
      return found;
    };
    const as = (person: {
      id: string;
      name: string;
      email: string;
      role: string;
    }) =>
      ({
        session: { user: person } as unknown as Session,
        headers: new Headers(),
        auditAlso: (entry: unknown) => audited.push(entry),
      }) as never;
    const audited: unknown[] = [];
    await ok(
      await call("POST", `/api/comments/${asked.id}/report`, bob.cookie, {
        reason: "other",
        note: "",
      }),
      201,
    );
    const agentQueue = (await tool("comment_moderation_queue").handler(
      {},
      as(admin),
    )) as Json;
    assert.ok(agentQueue.items.some((each: Json) => each.id === asked.id));
    const moderated = (await tool("moderate_comment").handler(
      { comment: asked.id, action: "dismiss" },
      as(admin),
    )) as Json;
    assert.equal(moderated.state, "published");
    // Beside the tool call's own entry, as Admin → Comments records it.
    assert.deepEqual(audited, [
      {
        action: "comment.reports_dismissed",
        targetType: "comment",
        targetId: asked.id,
      },
    ]);
    const listed = (await tool("list_comments").handler(
      { kind: "lesson", target: lesson.id },
      as(admin),
    )) as Json;
    assert.ok(listed.items.length >= 5);
    const feedback = (await tool("summarise_feedback").handler(
      { kind: "lesson", id: lesson.id, days: 30 },
      as(admin),
    )) as Json;
    assert.equal(feedback.target.title, "Ask anything");
    assert.ok(feedback.comments.some((each: Json) => each.asks));
    assert.ok(feedback.comments.some((each: Json) => each.fromTeacher));
  } finally {
    if (courseIds.length) {
      const lessons = await db
        .select({ pageId: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, courseIds));
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
      if (lessons.length)
        await db.delete(schema.pages).where(
          inArray(
            schema.pages.id,
            lessons.map((each) => each.pageId),
          ),
        );
    }
    if (postIds.length)
      await db
        .delete(schema.newsletterPosts)
        .where(inArray(schema.newsletterPosts.id, postIds));
    if (authorIds.length)
      await db
        .delete(schema.authors)
        .where(inArray(schema.authors.id, authorIds));
    await db
      .delete(schema.commentSettings)
      .where(eq(schema.commentSettings.id, "comments"));
    if (settingsBefore)
      await db.insert(schema.commentSettings).values(settingsBefore);
    if (users.length) {
      await db
        .delete(schema.communityMutes)
        .where(inArray(schema.communityMutes.userId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
