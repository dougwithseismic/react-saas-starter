import assert from "node:assert/strict";
import test from "node:test";
import {
  type CommentPeople,
  commentLimits,
  mentionOf,
  type PageCommentList,
  type PageCommentThread,
  type PagePresence,
  type PagesPresence,
  readOnlyMessage,
} from "@repo/contracts";
import { and, count, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createPageComments } from "../../src/modules/pages/comments.js";
import { testEmailEnv } from "../fixtures/email.js";

// Comments, mentions and presence in the page editor (PRD 83, part A).
test("admins comment, mention and see each other on a page; viewers only read", {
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
  // Email is set up for the comments only; the stub below sends it.
  const mailEnv = {
    ...env,
    ...testEmailEnv,
  };
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const mail: TransactionalEmail[] = [];
  const comments = createPageComments(db, mailEnv, {
    sendEmail: async (message) => {
      mail.push(message);
    },
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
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
    comments,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];

  async function account(name: string, role?: "admin" | "viewer") {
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
      email: `${name}-${suffix}@example.com`.toLowerCase(),
    };
  }
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (status === 204 ? null : response.json()) as Promise<T>;
  }
  const anchor = {
    nodeId: "hero",
    x: 0.25,
    y: 0.5,
    pageX: 360,
    pageY: 120,
    breakpoint: "desktop",
  };

  try {
    const ada = await account("Ada", "admin");
    const grace = await account("Grace", "admin");
    const lin = await account("Lin", "admin");
    const banned = await account("Banned", "admin");
    await db
      .update(schema.user)
      .set({ banned: true })
      .where(eq(schema.user.id, banned.id));
    const vera = await account("Vera", "viewer");
    const member = await account("Mo");

    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", ada.cookie, {
        title: "Launch",
        slug: `comments-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    const base = `/api/admin/pages/${page.id}`;
    const list = async (cookie: string) =>
      (await ok<PageCommentList>(await call("GET", `${base}/comments`, cookie)))
        .threads;

    /* Who may see it -------------------------------------------------- */

    assert.equal((await call("GET", `${base}/comments`)).status, 401);
    assert.equal(
      (await call("GET", `${base}/comments`, member.cookie)).status,
      403,
    );
    assert.deepEqual(await list(vera.cookie), []);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/pages/missing-${suffix}/comments`,
          ada.cookie,
        )
      ).status,
      404,
    );
    // Only admins who aren't banned can be mentioned.
    const people = await ok<CommentPeople>(
      await call("GET", "/api/admin/page-comment-people", vera.cookie),
    );
    const ids = people.people.map((person) => person.id);
    assert.ok(ids.includes(ada.id) && ids.includes(grace.id));
    assert.ok(!ids.includes(banned.id), "a banned admin can be mentioned");
    assert.ok(!ids.includes(vera.id), "a viewer can be mentioned");

    /* A thread, and who its mentions email ------------------------------ */

    const body = [
      `${mentionOf(grace.id)} can you check the headline?`,
      `cc ${mentionOf(banned.id)} ${mentionOf(vera.id)} ${mentionOf(member.id)} ${mentionOf(ada.id)}`,
      "See https://example.com/brief.",
    ].join("\n");
    const thread = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, ada.cookie, { body, anchor }),
      201,
    );
    assert.equal(thread.pageId, page.id);
    assert.deepEqual(thread.anchor, anchor);
    assert.equal(thread.comments.length, 1);
    assert.equal(thread.comments[0]?.body, body);
    assert.equal(thread.comments[0]?.author?.id, ada.id);
    assert.deepEqual(
      thread.comments[0]?.mentions.find((entry) => entry.id === grace.id),
      { id: grace.id, name: "Grace", mentionable: true },
    );
    // Someone who can't be mentioned reads as plain text.
    assert.deepEqual(
      thread.comments[0]?.mentions
        .filter((entry) => !entry.mentionable)
        .map((entry) => entry.id)
        .sort(),
      [banned.id, vera.id, member.id].sort(),
    );
    assert.equal(thread.unread, false, "the author's own comment is unread");
    assert.equal(thread.resolvedAt, null);
    await comments.flush();
    // Grace only: not the author, the banned admin, the viewer or the member.
    assert.deepEqual(
      mail.map((message) => message.email),
      [grace.email],
    );
    const [notice] = mail;
    assert.equal(notice?.kind, "notice");
    assert.equal(
      notice?.url,
      `${env.APP_ORIGIN}/admin/pages/${page.id}/edit?comment=${thread.id}`,
    );
    assert.equal(notice?.subject, "Ada mentioned you on Launch");
    assert.match(notice?.body ?? "", /@Grace can you check the headline\?/);
    assert.ok(!notice?.body?.includes("<@"), "the email shows raw mentions");
    mail.length = 0;

    // Bad input is refused.
    assert.equal(
      (
        await call("POST", `${base}/comments`, ada.cookie, {
          body: "   ",
          anchor,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", `${base}/comments`, ada.cookie, {
          body: "x".repeat(2001),
          anchor,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", `${base}/comments`, ada.cookie, {
          body: "Off the page",
          anchor: { ...anchor, x: 2 },
        })
      ).status,
      400,
    );

    /* Unread, replies and reads --------------------------------------- */

    let forGrace = await list(grace.cookie);
    assert.equal(forGrace[0]?.unread, true);
    const firstAt = thread.comments[0]?.createdAt ?? "";
    await ok(
      await call("POST", `${base}/comments/read`, grace.cookie, {
        threads: [
          { id: thread.id, seen: firstAt },
          { id: "not-a-thread", seen: firstAt },
        ],
      }),
      204,
    );
    forGrace = await list(grace.cookie);
    assert.equal(forGrace[0]?.unread, false);

    const replied = await ok<PageCommentThread>(
      await call(
        "POST",
        `${base}/comments/${thread.id}/replies`,
        grace.cookie,
        { body: `Done, ${mentionOf(ada.id)}. ${mentionOf(grace.id)} noted.` },
      ),
      201,
    );
    assert.equal(replied.comments.length, 2);
    assert.equal(replied.comments[1]?.author?.id, grace.id);
    await comments.flush();
    assert.deepEqual(
      mail.map((message) => message.email),
      [ada.email],
    );
    assert.equal(mail[0]?.subject, "Grace mentioned you on Launch");
    mail.length = 0;
    const forAda = await list(ada.cookie);
    assert.equal(forAda[0]?.unread, true);
    assert.equal(
      (await list(grace.cookie))[0]?.unread,
      false,
      "a reply marks the thread read for its author",
    );

    /* Editing and deleting your own ----------------------------------- */

    const firstId = thread.comments[0]?.id ?? "";
    const replyId = replied.comments[1]?.id ?? "";
    const edited = await ok<PageCommentThread>(
      await call(
        "PATCH",
        `${base}/comments/${thread.id}/comments/${firstId}`,
        ada.cookie,
        {
          body: `${mentionOf(grace.id)} and ${mentionOf(lin.id)}, the headline?`,
        },
      ),
    );
    assert.ok(edited.comments[0]?.editedAt);
    await comments.flush();
    // Grace was already mentioned; Lin is new.
    assert.deepEqual(
      mail.map((message) => message.email),
      [lin.email],
    );
    mail.length = 0;
    // The same text again changes nothing and emails nobody.
    await ok(
      await call(
        "PATCH",
        `${base}/comments/${thread.id}/comments/${firstId}`,
        ada.cookie,
        {
          body: `${mentionOf(grace.id)} and ${mentionOf(lin.id)}, the headline?`,
        },
      ),
    );
    await comments.flush();
    assert.equal(mail.length, 0);
    for (const method of ["PATCH", "DELETE"]) {
      const refused = await call(
        method,
        `${base}/comments/${thread.id}/comments/${replyId}`,
        ada.cookie,
        method === "PATCH" ? { body: "Not mine" } : undefined,
      );
      assert.equal(refused.status, 403, `${method} on someone else's comment`);
    }
    assert.equal(
      (
        await call(
          "PATCH",
          `${base}/comments/${thread.id}/comments/missing`,
          ada.cookie,
          { body: "Nothing" },
        )
      ).status,
      404,
    );

    /* Resolving and reopening ----------------------------------------- */

    const resolved = await ok<PageCommentThread>(
      await call("POST", `${base}/comments/${thread.id}/resolve`, grace.cookie),
    );
    assert.ok(resolved.resolvedAt);
    assert.equal(resolved.resolvedBy?.id, grace.id);
    const reopened = await ok<PageCommentThread>(
      await call("POST", `${base}/comments/${thread.id}/reopen`, grace.cookie),
    );
    assert.equal(reopened.resolvedAt, null);
    assert.equal(reopened.resolvedBy, null);

    /* Viewers read but never write ------------------------------------- */

    const forVera = await list(vera.cookie);
    assert.equal(forVera.length, 1);
    // Viewers can't mark threads read, so none is ever unread for them.
    assert.equal(forVera[0]?.unread, false, "unread for a viewer");
    for (const [method, path, payload] of [
      ["POST", `${base}/comments`, { body: "Hi", anchor }],
      [
        "POST",
        `${base}/comments/read`,
        { threads: [{ id: thread.id, seen: firstAt }] },
      ],
      ["POST", `${base}/comments/${thread.id}/replies`, { body: "Hi" }],
      [
        "PATCH",
        `${base}/comments/${thread.id}/comments/${firstId}`,
        { body: "Hi" },
      ],
      [
        "DELETE",
        `${base}/comments/${thread.id}/comments/${firstId}`,
        undefined,
      ],
      ["POST", `${base}/comments/${thread.id}/resolve`, undefined],
      ["POST", `${base}/comments/${thread.id}/reopen`, undefined],
      ["POST", `${base}/presence`, { tab: "vera-tab-1", editing: false }],
      ["DELETE", `${base}/presence/vera-tab-1`, undefined],
    ] as const) {
      const refused = await call(method, path, vera.cookie, payload);
      assert.equal(refused.status, 403, `${method} ${path} as a viewer`);
      const answer = await refused.json();
      assert.equal(answer.error.message, readOnlyMessage);
    }
    // And members can't even look.
    assert.equal(
      (
        await call("POST", `${base}/comments`, member.cookie, {
          body: "Hi",
          anchor,
        })
      ).status,
      403,
    );

    /* Deleting -------------------------------------------------------- */

    const withoutReply = await ok<{ thread: PageCommentThread | null }>(
      await call(
        "DELETE",
        `${base}/comments/${thread.id}/comments/${replyId}`,
        grace.cookie,
      ),
    );
    assert.equal(withoutReply.thread?.comments.length, 1);
    const gone = await ok<{ thread: PageCommentThread | null }>(
      await call(
        "DELETE",
        `${base}/comments/${thread.id}/comments/${firstId}`,
        ada.cookie,
      ),
    );
    assert.equal(gone.thread, null, "the first comment takes its thread");
    assert.deepEqual(await list(ada.cookie), []);

    /* Every write is audited on the page; beats and reads aren't -------- */

    const audited = await db
      .select({
        action: schema.auditLog.action,
        actorId: schema.auditLog.actorId,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorId, [ada.id, grace.id]));
    const actions = (actorId: string) =>
      audited
        .filter((entry) => entry.actorId === actorId)
        .map((entry) => entry.action)
        .sort();
    assert.deepEqual(
      actions(ada.id).filter((action) => action.startsWith("page.comment")),
      [
        "page.comment_added",
        "page.comment_deleted",
        "page.comment_edited",
        "page.comment_edited",
      ],
    );
    assert.deepEqual(
      actions(grace.id).filter((action) => action.startsWith("page.comment")),
      [
        "page.comment_deleted",
        "page.comment_reopened",
        "page.comment_replied",
        "page.comment_resolved",
      ],
    );
    assert.ok(
      audited
        .filter((entry) => entry.action.startsWith("page.comment"))
        .every((entry) => entry.targetId === page.id),
    );

    /* Reads go up to what the reader was shown ------------------------ */

    const read = async (cookie: string, id: string, seen: string) =>
      ok(
        await call("POST", `${base}/comments/read`, cookie, {
          threads: [{ id, seen }],
        }),
        204,
      );
    const unreadFor = async (cookie: string, id: string) =>
      (await list(cookie)).find((entry) => entry.id === id)?.unread;
    const price = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, ada.cookie, {
        body: "Is the price right?",
        anchor,
      }),
      201,
    );
    const priceAt = price.comments[0]?.createdAt ?? "";
    // Lin replies after Grace's list loaded; Grace was shown the first
    // comment only, so Lin's reply stays unread for her.
    const linReply = await ok<PageCommentThread>(
      await call("POST", `${base}/comments/${price.id}/replies`, lin.cookie, {
        body: "Looks right to me",
      }),
      201,
    );
    await read(grace.cookie, price.id, priceAt);
    assert.equal(
      await unreadFor(grace.cookie, price.id),
      true,
      "a reply Grace wasn't shown was marked read",
    );
    await read(grace.cookie, price.id, linReply.comments[1]?.createdAt ?? "");
    assert.equal(await unreadFor(grace.cookie, price.id), false);
    // An older read doesn't move it back.
    await read(grace.cookie, price.id, priceAt);
    assert.equal(await unreadFor(grace.cookie, price.id), false);
    // A time from the future counts as now: what comes next is unread.
    await read(grace.cookie, price.id, "2100-01-01T00:00:00.000Z");
    await ok(
      await call("POST", `${base}/comments/${price.id}/replies`, lin.cookie, {
        body: "One more thing",
      }),
      201,
    );
    assert.equal(await unreadFor(grace.cookie, price.id), true);
    assert.equal(
      await unreadFor(vera.cookie, price.id),
      false,
      "unread for a viewer",
    );
    // A read that isn't a time is refused.
    assert.equal(
      (
        await call("POST", `${base}/comments/read`, grace.cookie, {
          threads: [{ id: price.id, seen: "yesterday" }],
        })
      ).status,
      400,
    );

    /* Who may delete a whole thread ------------------------------------ */

    const firstOf = (entry: PageCommentThread) => entry.comments[0]?.id ?? "";
    const deleteFirst = (cookie: string, entry: PageCommentThread) =>
      call(
        "DELETE",
        `${base}/comments/${entry.id}/comments/${firstOf(entry)}`,
        cookie,
      );
    // Someone else's open thread isn't Grace's to delete, nor Lin's reply.
    assert.equal((await deleteFirst(grace.cookie, price)).status, 403);
    assert.equal(
      (
        await call(
          "DELETE",
          `${base}/comments/${price.id}/comments/${linReply.comments[1]?.id}`,
          grace.cookie,
        )
      ).status,
      403,
    );
    // Once it's resolved, any admin can.
    await ok(
      await call("POST", `${base}/comments/${price.id}/resolve`, grace.cookie),
    );
    assert.equal(
      (await ok<{ thread: null }>(await deleteFirst(grace.cookie, price)))
        .thread,
      null,
    );
    // As can a thread whose author is no longer an admin...
    const byLin = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, lin.cookie, {
        body: "Swap the hero image?",
        anchor,
      }),
      201,
    );
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, lin.id));
    await ok(await deleteFirst(grace.cookie, byLin));
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, lin.id));
    // ...or whose author's account is gone.
    const leaver = await account("Leaver", "admin");
    const byLeaver = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, leaver.cookie, {
        body: "Before I go",
        anchor,
      }),
      201,
    );
    await db.delete(schema.user).where(eq(schema.user.id, leaver.id));
    const orphan = (await list(grace.cookie)).find(
      (entry) => entry.id === byLeaver.id,
    );
    assert.equal(orphan?.comments[0]?.author, null);
    await ok(await deleteFirst(grace.cookie, byLeaver));
    assert.deepEqual(await list(grace.cookie), []);

    /* Only open threads count toward the cap --------------------------- */

    const full = Array.from(
      { length: commentLimits.threadsPerPage },
      (_, index) => ({
        id: `cap-${suffix}-${index}`,
        pageId: page.id,
        nodeId: null,
        x: 0.5,
        y: 0.5,
        pageX: 10,
        pageY: 10,
        breakpoint: "desktop",
      }),
    );
    await db.insert(schema.pageCommentThreads).values(full);
    const capped = await call("POST", `${base}/comments`, ada.cookie, {
      body: "One too many",
      anchor,
    });
    assert.equal(capped.status, 409);
    assert.match(
      (await capped.json()).error.message,
      /500 open comments\. Resolve some first\./,
    );
    // Resolving one makes room.
    await db
      .update(schema.pageCommentThreads)
      .set({ resolvedAt: new Date() })
      .where(eq(schema.pageCommentThreads.id, `cap-${suffix}-0`));
    await ok(
      await call("POST", `${base}/comments`, ada.cookie, {
        body: "Room again",
        anchor,
      }),
      201,
    );
    await db
      .delete(schema.pageCommentThreads)
      .where(eq(schema.pageCommentThreads.pageId, page.id));

    /* Presence -------------------------------------------------------- */

    const beat = async (cookie: string, tab: string, editing: boolean) =>
      ok<PagePresence>(
        await call("POST", `${base}/presence`, cookie, { tab, editing }),
      );
    // Nobody else is here yet; the caller isn't listed.
    let seen = await beat(ada.cookie, "ada-tab-0001", true);
    assert.deepEqual(seen.people, []);
    assert.ok(seen.updatedAt);
    // Two of Ada's tabs count once, as editing.
    await beat(ada.cookie, "ada-tab-0002", false);
    seen = await beat(grace.cookie, "grace-tab-01", false);
    assert.deepEqual(
      seen.people.map((person) => [person.id, person.name, person.status]),
      [[ada.id, "Ada", "editing"]],
    );
    // Viewers see who's here without beating, by their initials (PRD 114).
    const viewed = await ok<PagePresence>(
      await call("GET", `${base}/presence`, vera.cookie),
    );
    assert.deepEqual(
      viewed.people.map((person) => [person.name, person.status]),
      [
        ["A.", "editing"],
        ["G.", "viewing"],
      ],
    );
    // Admin → Pages shows the page as open.
    const pages = await ok<PagesPresence>(
      await call("GET", "/api/admin/page-presence", vera.cookie),
    );
    assert.equal(
      pages.pages.find((entry) => entry.pageId === page.id)?.people.length,
      2,
    );
    // A minute without editing reads as viewing; without a beat, gone.
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
    await db
      .update(schema.pagePresence)
      .set({ editingAt: ago(61) })
      .where(eq(schema.pagePresence.userId, ada.id));
    seen = await beat(grace.cookie, "grace-tab-01", false);
    assert.deepEqual(
      seen.people.map((person) => [person.name, person.status]),
      [["Ada", "viewing"]],
    );
    await db
      .update(schema.pagePresence)
      .set({ seenAt: ago(61) })
      .where(eq(schema.pagePresence.userId, ada.id));
    seen = await beat(grace.cookie, "grace-tab-01", false);
    assert.deepEqual(seen.people, [], "a stale tab still shows");
    // Leaving takes a tab away at once, and no step-up or audit is needed.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: null })
      .where(eq(schema.session.userId, grace.id));
    await ok(
      await call("DELETE", `${base}/presence/grace-tab-01`, grace.cookie),
      204,
    );
    await beat(grace.cookie, "grace-tab-02", true);
    await ok(
      await call("POST", `${base}/comments/read`, grace.cookie, {
        threads: [{ id: thread.id, seen: firstAt }],
      }),
      204,
    );
    // A comment is a change, so it still asks for the passkey.
    const stepUp = await call("POST", `${base}/comments`, grace.cookie, {
      body: "Needs a passkey",
      anchor,
    });
    assert.equal(stepUp.status, 403);
    // (Grace has no passkey yet, so she's asked to add one.)
    assert.match((await stepUp.json()).error.code, /^PASSKEY_/);
    const afterVera = await ok<PagePresence>(
      await call("GET", `${base}/presence`, vera.cookie),
    );
    assert.deepEqual(
      afterVera.people.map((person) => [person.name, person.status]),
      [["G.", "editing"]],
    );
    const [{ n: requests } = { n: 0 }] = await db
      .select({ n: count() })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, grace.id),
          eq(schema.auditLog.action, "admin.request"),
        ),
      );
    assert.equal(requests, 0, "a beat or read was audited");

    // A beat sent before a goodbye but landing after it doesn't bring the
    // tab back, even with others beating (and sweeping) in between.
    await ok(
      await call("DELETE", `${base}/presence/grace-tab-02`, grace.cookie),
      204,
    );
    await beat(ada.cookie, "ada-tab-0003", false);
    const late = await beat(grace.cookie, "grace-tab-02", true);
    assert.deepEqual(
      late.people.map((person) => person.name),
      ["Ada"],
      "the late beat still answers who's here",
    );
    // So does a goodbye that overtook the tab's first beat.
    await ok(
      await call("DELETE", `${base}/presence/grace-tab-03`, grace.cookie),
      204,
    );
    await beat(grace.cookie, "grace-tab-03", true);
    const afterGoodbye = await ok<PagePresence>(
      await call("GET", `${base}/presence`, vera.cookie),
    );
    assert.deepEqual(
      afterGoodbye.people.map((person) => person.name),
      ["A."],
      "a goodbye left a ghost",
    );
    // A goodbye for a page that's gone is fine.
    await ok(
      await call(
        "DELETE",
        `/api/admin/pages/missing-${suffix}/presence/grace-tab-04`,
        grace.cookie,
      ),
      204,
    );

    /* Deleting the page deletes its comments, reads and presence -------- */

    const kept = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, ada.cookie, {
        body: "Before the page goes",
        anchor: { ...anchor, nodeId: null, breakpoint: "phone" },
      }),
      201,
    );
    assert.equal(kept.anchor.nodeId, null);
    await ok(
      await call("POST", `${base}/comments/${kept.id}/replies`, lin.cookie, {
        body: "Agreed",
      }),
      201,
    );
    await ok(await call("DELETE", base, ada.cookie), 204);
    const left = await db.execute<{ n: number }>(sql`
      select
        (select count(*) from page_comment_threads where page_id = ${page.id})
        + (select count(*) from page_comments where thread_id = ${kept.id})
        + (select count(*) from page_comment_reads where thread_id = ${kept.id})
        + (select count(*) from page_presence where page_id = ${page.id})
        as n
    `);
    assert.equal(Number(left.rows[0]?.n), 0, "comments outlived their page");
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("mention emails are skipped, with the reason logged, when email isn't set up", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const sent: TransactionalEmail[] = [];
  const logged: { fields: Record<string, unknown>; message: string }[] = [];
  const comments = createPageComments(db, env, {
    sendEmail: async (message) => {
      sent.push(message);
    },
    logger: {
      info: ((fields: Record<string, unknown>, message: string) => {
        logged.push({ fields, message });
      }) as never,
      warn: (() => {}) as never,
    },
  });
  const userIds = [`u_a_${suffix}`, `u_b_${suffix}`];
  const pageId = `page_mail_${suffix}`;
  try {
    await db.insert(schema.user).values(
      userIds.map((id, index) => ({
        id,
        name: index ? "Bea" : "Al",
        email: `${id}@example.com`,
        emailVerified: true,
        role: "admin",
      })),
    );
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `mail-${suffix}`,
      title: "Pricing",
      content: {},
    });
    await comments.create({ id: userIds[0] ?? "", name: "Al" }, pageId, {
      body: `${mentionOf(userIds[1] ?? "")} have a look`,
      anchor: {
        nodeId: null,
        x: 0,
        y: 0,
        pageX: 10,
        pageY: 10,
        breakpoint: "tablet",
      },
    });
    await comments.flush();
    assert.equal(sent.length, 0);
    assert.equal(logged[0]?.message, "Mention emails skipped");
    assert.match(
      String(logged[0]?.fields.reason),
      /RESEND_API_KEY and EMAIL_FROM/,
    );
  } finally {
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await pool.end();
  }
});
