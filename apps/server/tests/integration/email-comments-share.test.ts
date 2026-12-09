/*
 * Comments and share links on emails (PRD 146, part C), on the page
 * machinery: admins comment on an email, reply and resolve; the demo login
 * reads the team by their initials and their words hidden; an email's
 * threads and a page's never mix; a share link's token is sent once, opens
 * the email drawn as it would arrive, never cached or indexed, until it's
 * revoked; and an email's link never opens a page, nor a page's an email.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  emailKey,
  type PageCommentList,
  type PageCommentThread,
  type PagePreviewLinkCreated,
  type PagePreviewLinkList,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Kinds no other test of this part writes, so their threads are ours.
const key = emailKey("account", "confirmSubscription");
const otherKey = emailKey("account", "download");
const keys = [key, otherKey];

const anchor = {
  nodeId: "n3",
  x: 0.25,
  y: 0.5,
  pageX: 300,
  pageY: 120,
  breakpoint: "desktop",
};

test("comments and share links on emails, apart from pages'", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    APP_NAME: "Acme",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const clean = async () => {
    await db
      .delete(schema.pageCommentThreads)
      .where(inArray(schema.pageCommentThreads.email, keys));
    await db
      .delete(schema.pagePreviewLinks)
      .where(inArray(schema.pagePreviewLinks.email, keys));
  };

  async function account(name: string, role: "admin" | "viewer") {
    const email = `${name.toLowerCase().replaceAll(" ", "-")}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, email, id: result.user.id as string };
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
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }

  try {
    await clean();
    const ada = await account("Ada Lovelace", "admin");
    const grace = await account("Grace Hopper", "admin");
    const vera = await account("Vera", "viewer");
    const base = `/api/admin/emails/${key}`;
    const threads = async (cookie: string, where = base) =>
      (
        await ok<PageCommentList>(
          await call("GET", `${where}/comments`, cookie),
        )
      ).threads;

    /* Admins comment, reply and resolve -------------------------------- */

    assert.deepEqual(await threads(ada.cookie), []);
    const thread = await ok<PageCommentThread>(
      await call("POST", `${base}/comments`, ada.cookie, {
        body: "The button reads oddly",
        anchor,
      }),
      201,
    );
    assert.equal(thread.comments.length, 1);
    assert.equal(thread.comments[0]?.author?.name, "Ada Lovelace");
    assert.equal(thread.anchor.nodeId, "n3");
    assert.equal(thread.pageId, key, "an email's thread names its key");
    const replied = await ok<PageCommentThread>(
      await call(
        "POST",
        `${base}/comments/${thread.id}/replies`,
        grace.cookie,
        {
          body: "Changed it to Confirm",
        },
      ),
      201,
    );
    assert.deepEqual(
      replied.comments.map((comment) => comment.body),
      ["The button reads oddly", "Changed it to Confirm"],
    );
    const resolved = await ok<PageCommentThread>(
      await call("POST", `${base}/comments/${thread.id}/resolve`, ada.cookie),
    );
    assert.ok(resolved.resolvedAt);
    assert.equal(resolved.resolvedBy?.id, ada.id);
    const listed = await threads(grace.cookie);
    assert.deepEqual(
      listed.map((each) => [each.id, Boolean(each.resolvedAt)]),
      [[thread.id, true]],
    );
    // Another email's threads are its own.
    assert.deepEqual(
      await threads(ada.cookie, `/api/admin/emails/${otherKey}`),
      [],
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/emails/${otherKey}/comments/${thread.id}/replies`,
          ada.cookie,
          { body: "Wrong email" },
        )
      ).status,
      404,
    );
    // An email that isn't there has no comments.
    assert.equal(
      (
        await call(
          "GET",
          "/api/admin/emails/account:nothing/comments",
          ada.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/emails/post:missing-${suffix}/comments`,
          ada.cookie,
          { body: "Hello", anchor },
        )
      ).status,
      404,
    );

    /* The demo login reads initials and hidden words, and writes nothing */

    const forVera = await threads(vera.cookie);
    assert.equal(forVera.length, 1);
    const [first, reply] = forVera[0]?.comments ?? [];
    assert.equal(first?.author?.name, "A. L.");
    assert.equal(first?.author?.image ?? null, null);
    assert.equal(first?.body, hiddenInDemo);
    assert.equal(reply?.author?.name, "G. H.");
    assert.equal(reply?.body, hiddenInDemo);
    assert.equal(forVera[0]?.resolvedBy?.name, "A. L.");
    for (const [method, path, payload] of [
      ["POST", `${base}/comments`, { body: "Hi", anchor }],
      ["POST", `${base}/comments/${thread.id}/replies`, { body: "Hi" }],
      ["POST", `${base}/comments/${thread.id}/reopen`, undefined],
      ["POST", `${base}/preview-links`, {}],
    ] as const)
      assert.equal(
        (await call(method, path, vera.cookie, payload)).status,
        403,
        `${method} ${path} as a viewer`,
      );

    /* An email's threads and a page's never mix ------------------------ */

    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", ada.cookie, {
        title: "Launch",
        slug: `email-comments-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    const pageBase = `/api/admin/pages/${page.id}`;
    const pageThread = await ok<PageCommentThread>(
      await call("POST", `${pageBase}/comments`, ada.cookie, {
        body: "On the page",
        anchor: { ...anchor, nodeId: "hero" },
      }),
      201,
    );
    assert.deepEqual(
      (await threads(ada.cookie, pageBase)).map((each) => each.id),
      [pageThread.id],
    );
    assert.deepEqual(
      (await threads(ada.cookie)).map((each) => each.id),
      [thread.id],
    );
    // Nor is one's thread reached through the other's routes.
    assert.equal(
      (
        await call(
          "POST",
          `${base}/comments/${pageThread.id}/resolve`,
          ada.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `${pageBase}/comments/${thread.id}/reopen`,
          ada.cookie,
        )
      ).status,
      404,
    );
    const [row] = await db
      .select({
        pageId: schema.pageCommentThreads.pageId,
        email: schema.pageCommentThreads.email,
      })
      .from(schema.pageCommentThreads)
      .where(eq(schema.pageCommentThreads.id, thread.id));
    assert.deepEqual(row, { pageId: null, email: key });

    /* A share link opens the email, until it's revoked ----------------- */

    const made = await ok<PagePreviewLinkCreated>(
      await call("POST", `${base}/preview-links`, ada.cookie, {}),
      201,
    );
    assert.ok(made.token.length >= 32);
    assert.equal(made.path, `/preview/email/${made.token}`);
    assert.equal(made.link.createdBy?.id, ada.id);
    const links = await ok<PagePreviewLinkList>(
      await call("GET", `${base}/preview-links`, grace.cookie),
    );
    assert.deepEqual(
      links.links.map((link) => link.id),
      [made.link.id],
    );
    assert.ok(!JSON.stringify(links).includes(made.token), "sent only once");
    // The demo login sees the links, the maker by their initials.
    const veraLinks = await ok<PagePreviewLinkList>(
      await call("GET", `${base}/preview-links`, vera.cookie),
    );
    assert.equal(veraLinks.links[0]?.createdBy?.name, "A. L.");
    const [stored] = await db
      .select({
        pageId: schema.pagePreviewLinks.pageId,
        email: schema.pagePreviewLinks.email,
        tokenHash: schema.pagePreviewLinks.tokenHash,
      })
      .from(schema.pagePreviewLinks)
      .where(eq(schema.pagePreviewLinks.id, made.link.id));
    assert.equal(stored?.pageId, null);
    assert.equal(stored?.email, key);
    assert.notEqual(stored?.tokenHash, made.token, "only its hash is kept");

    const opened = await call("GET", `/api${made.path}`);
    assert.equal(opened.status, 200, await opened.clone().text());
    assert.equal(opened.headers.get("cache-control"), "private, no-store");
    assert.match(opened.headers.get("x-robots-tag") ?? "", /noindex/);
    const shown = (await opened.json()) as {
      name: string;
      subject: string;
      html: string;
      expiresAt: string;
    };
    assert.equal(shown.name, "Confirm subscription");
    assert.ok(shown.subject.length > 0);
    assert.match(shown.html, /<html/i);
    assert.ok(new Date(shown.expiresAt).getTime() > Date.now());

    // A page's link and an email's never open each other.
    const pageLink = await ok<PagePreviewLinkCreated>(
      await call("POST", `${pageBase}/preview-links`, ada.cookie, {}),
      201,
    );
    assert.equal(
      (await call("GET", `/api/preview/${made.token}`)).status,
      404,
      "an email's token on the page route",
    );
    assert.equal(
      (await call("GET", `/api/preview/email/${pageLink.token}`)).status,
      404,
      "a page's token on the email route",
    );
    assert.equal(
      (await call("GET", `/api/preview/${pageLink.token}`)).status,
      200,
    );
    // Nor does a page's link list an email's, or the other way round.
    const pageLinks = await ok<PagePreviewLinkList>(
      await call("GET", `${pageBase}/preview-links`, ada.cookie),
    );
    assert.deepEqual(
      pageLinks.links.map((link) => link.id),
      [pageLink.link.id],
    );
    // Revoked through another email, nothing happens.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/emails/${otherKey}/preview-links/${made.link.id}`,
          ada.cookie,
        )
      ).status,
      404,
    );
    assert.equal((await call("GET", `/api${made.path}`)).status, 200);

    const revoked = await call(
      "DELETE",
      `${base}/preview-links/${made.link.id}`,
      ada.cookie,
    );
    assert.equal(revoked.status, 204);
    const closed = await call("GET", `/api${made.path}`);
    assert.equal(closed.status, 410);
    assert.equal(closed.headers.get("cache-control"), "private, no-store");
    assert.equal(
      (await call("GET", `/api/preview/email/${"b".repeat(43)}`)).status,
      404,
    );
    assert.deepEqual(
      (
        await ok<PagePreviewLinkList>(
          await call("GET", `${base}/preview-links`, ada.cookie),
        )
      ).links,
      [],
    );

    /* Every write is in the audit log, by the email's key -------------- */

    const logged = await db
      .select({
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        target: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          inArray(schema.auditLog.actorEmail, [ada.email, grace.email]),
          eq(schema.auditLog.targetType, "email"),
        ),
      );
    assert.deepEqual(logged.map((entry) => entry.action).sort(), [
      "email.comment_added",
      "email.comment_replied",
      "email.comment_resolved",
      "email.preview_link_created",
      "email.preview_link_revoked",
    ]);
    assert.ok(logged.every((entry) => entry.target === key));
    assert.ok(
      !JSON.stringify(logged).includes(made.token),
      "the token is never recorded",
    );
  } finally {
    await clean();
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
