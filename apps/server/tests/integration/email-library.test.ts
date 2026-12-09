/*
 * Email templates (PRD 145, part B), against a database: the six starting
 * templates and the saved ones are one list for the newsletter and
 * automations; an admin saves, renames and deletes a template, the demo
 * login reads and previews only, there are at most 200, and every write is
 * in the audit log. A post started from a template has its words; its
 * cards are looked up from the published posts, and one that's gone is a
 * warning before a send; on the site its blocks read as plain links.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailRendered,
  type EmailSavedTemplate,
  type EmailTemplateLibrary,
  emailTemplateLimits,
  newsletterPageSlugs,
  type PresendCheck,
  type SiteNewsletter,
} from "@repo/contracts";
import { count, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("templates for newsletters and automations: saved, previewed, started from", {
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
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        Object.values(newsletterPageSlugs) as string[],
      ),
    );

  async function account(name: string, role: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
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
    return { cookie, email, name, id: result.user.id as string };
  }
  const call = (cookie: string, method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }

  try {
    const admin = await account("library-admin", "admin");
    const viewer = await account("library-viewer", "viewer");

    // A published post a card can show, and the digest can list.
    const shown = await ok<{ id: string; slug: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/posts", {
        title: `Spring pricing notes ${suffix}`,
      }),
      201,
    );
    await db
      .update(schema.newsletterPosts)
      .set({ status: "published", publishedAt: new Date() })
      .where(eq(schema.newsletterPosts.id, shown.id));

    // The six starting templates, and nothing saved yet by anyone here.
    const library = await ok<EmailTemplateLibrary>(
      await call(viewer.cookie, "GET", "/admin/email/library"),
    );
    assert.deepEqual(
      library.starters.map((starter) => starter.key),
      ["announcement", "product-update", "digest", "offer", "event", "letter"],
    );
    const digest = library.starters.find((starter) => starter.key === "digest");
    assert.match(digest?.body ?? "", /::card\[/);
    const drawn = await ok<EmailRendered>(
      await call(viewer.cookie, "GET", "/admin/email/library/digest/preview"),
    );
    assert.ok(drawn.html.includes("Acme"));
    assert.ok(!drawn.html.includes("::card"));
    assert.equal(drawn.bytes, Buffer.byteLength(drawn.html));

    // An admin saves one; the demo login can't.
    const words = {
      name: `Monthly update ${suffix}`,
      subject: "What's new this month",
      preheader: "Three changes",
      body: `Hello.\n\n::button[See them](/changelog)\n\n::card[Notes]{post="${shown.slug}"}`,
    };
    assert.equal(
      (await call(viewer.cookie, "POST", "/admin/email/library", words)).status,
      403,
    );
    assert.equal(
      (
        await call(admin.cookie, "POST", "/admin/email/library", {
          ...words,
          name: " ",
        })
      ).status,
      400,
    );
    const saved = await ok<EmailSavedTemplate>(
      await call(admin.cookie, "POST", "/admin/email/library", words),
      201,
    );
    assert.equal(saved.name, words.name);
    assert.equal(saved.updatedBy, "library-admin");
    const listed = await ok<EmailTemplateLibrary>(
      await call(viewer.cookie, "GET", "/admin/email/library"),
    );
    assert.ok(listed.saved.some((each) => each.id === saved.id));

    // Its preview draws the button and the post's card.
    const savedDrawn = await ok<EmailRendered>(
      await call(
        viewer.cookie,
        "GET",
        `/admin/email/library/${saved.id}/preview`,
      ),
    );
    assert.ok(savedDrawn.html.includes("See them"));
    assert.ok(savedDrawn.html.includes(`Spring pricing notes ${suffix}`));

    // Renamed, by the admin only.
    const renamed = { ...words, name: `Monthly news ${suffix}` };
    assert.equal(
      (
        await call(
          viewer.cookie,
          "PUT",
          `/admin/email/library/${saved.id}`,
          renamed,
        )
      ).status,
      403,
    );
    const changed = await ok<EmailSavedTemplate>(
      await call(
        admin.cookie,
        "PUT",
        `/admin/email/library/${saved.id}`,
        renamed,
      ),
    );
    assert.equal(changed.name, renamed.name);

    // A post started from it has its words, cards and all.
    const started = await ok<{
      id: string;
      subject: string;
      preheader: string;
      body: string;
    }>(
      await call(admin.cookie, "POST", "/admin/newsletter/posts", {
        title: `From a template ${suffix}`,
        start: {
          subject: words.subject,
          preheader: words.preheader,
          body: `${words.body}\n\n::card[Gone]{post="not-a-post-${suffix}"}`,
        },
      }),
      201,
    );
    assert.equal(started.subject, words.subject);
    assert.equal(started.preheader, words.preheader);
    assert.match(started.body, /^Hello\./);

    // The check before a send says the missing card is left out, and only it.
    const check = await ok<PresendCheck>(
      await call(
        admin.cookie,
        "GET",
        `/admin/newsletter/posts/${started.id}/check`,
      ),
    );
    const missing = check.issues.filter((issue) => /card/.test(issue.message));
    assert.equal(missing.length, 1, JSON.stringify(check.issues));
    assert.match(missing[0]?.message ?? "", /Gone/);

    // On the site (as the admin sees it, live or not), the blocks read as
    // links. The newsletter's system pages go up first.
    await ok(await call(admin.cookie, "POST", "/admin/newsletter/pages"));
    const [{ slug } = { slug: "" }] = await db
      .update(schema.newsletterPosts)
      .set({ status: "published", publishedAt: new Date() })
      .where(eq(schema.newsletterPosts.id, started.id))
      .returning({ slug: schema.newsletterPosts.slug });
    const page = await ok<{ newsletter: SiteNewsletter }>(
      await app.request(`/api/pages?path=/newsletter/${slug}`, {
        headers: { cookie: admin.cookie },
      }),
    );
    assert.equal(page.newsletter.kind, "post");
    if (page.newsletter.kind === "post") {
      const body = page.newsletter.post.body;
      assert.ok(body.includes("[See them](/changelog)"), body);
      assert.ok(body.includes(`[Notes](/newsletter/${shown.slug})`), body);
      assert.ok(!body.includes("::"), body);
    }

    // Deleted, by the admin only; then it's gone everywhere.
    assert.equal(
      (await call(viewer.cookie, "DELETE", `/admin/email/library/${saved.id}`))
        .status,
      403,
    );
    assert.equal(
      (await call(admin.cookie, "DELETE", `/admin/email/library/${saved.id}`))
        .status,
      204,
    );
    for (const [method, path] of [
      ["DELETE", `/admin/email/library/${saved.id}`],
      ["PUT", `/admin/email/library/${saved.id}`],
      ["GET", `/admin/email/library/${saved.id}/preview`],
    ] as const)
      assert.equal(
        (
          await call(
            admin.cookie,
            method,
            path,
            method === "PUT" ? words : undefined,
          )
        ).status,
        404,
        `${method} ${path}`,
      );
    assert.equal(
      (
        await call(
          admin.cookie,
          "GET",
          "/admin/email/library/no%20such/preview",
        )
      ).status,
      400,
    );

    // Every write is in the audit log; reads and previews aren't writes.
    const logged = await db
      .select({
        action: schema.auditLog.action,
        target: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorEmail, [admin.email, viewer.email]));
    assert.deepEqual(
      logged
        .filter((row) => row.action.startsWith("email."))
        .map((row) => `${row.action}:${row.target ?? ""}`)
        .sort(),
      [
        `email.saved_template_created:${saved.id}`,
        `email.saved_template_deleted:${saved.id}`,
        `email.saved_template_updated:${saved.id}`,
      ],
    );

    // At most 200 are kept.
    const [kept] = await db
      .select({ n: count() })
      .from(schema.emailSavedTemplates);
    const room = Math.max(0, emailTemplateLimits.saved - (kept?.n ?? 0));
    await db.insert(schema.emailSavedTemplates).values(
      Array.from({ length: room }, (_, at) => ({
        id: `limit-${suffix}-${at}`,
        name: `Filler ${at}`,
        body: "Words.",
        createdBy: admin.id,
        updatedBy: admin.id,
      })),
    );
    const full = await call(
      admin.cookie,
      "POST",
      "/admin/email/library",
      words,
    );
    assert.equal(full.status, 409);
    assert.match(
      ((await full.json()) as { error: { message: string } }).error.message,
      /200 saved templates/,
    );
  } finally {
    await db
      .delete(schema.emailSavedTemplates)
      .where(inArray(schema.emailSavedTemplates.createdBy, users));
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (!pagesBefore.length)
      await db
        .delete(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(newsletterPageSlugs) as string[],
          ),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
