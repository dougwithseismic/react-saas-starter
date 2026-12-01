import assert from "node:assert/strict";
import test from "node:test";
import { type AuditEntry, templateAnswers } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { sampleStoreCleanup } from "./sample-store.js";

test("answers are written by admins and read by everyone once published", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const answerIds: string[] = [];
  const authorIds: string[] = [];
  const topicIds: string[] = [];
  const pageSlugs: string[] = [];
  // The template adds the sample store to an empty one (PRD 98).
  const removeSamples = await sampleStoreCleanup(db);
  // What the template's install added, so the suite leaves what was there.
  const seed = templateAnswers;
  const seededBefore = {
    answers: [] as string[],
    authors: [] as string[],
    topics: [] as string[],
  };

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
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  async function signup(name: string) {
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
    return { cookie, id: result.user.id as string };
  }

  try {
    const admin = await signup("answers-admin");
    const member = await signup("answers-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Signed out, and signed in without the role, nothing admin opens.
    for (const path of [
      "/api/admin/answers",
      "/api/admin/authors",
      "/api/admin/topics",
    ]) {
      assert.equal((await call("GET", path)).status, 401, path);
      assert.equal((await call("GET", path, member.cookie)).status, 403, path);
    }
    assert.equal(
      (
        await call("POST", "/api/admin/answers", member.cookie, {
          question: "Nope?",
          slug: `nope-${suffix}`,
        })
      ).status,
      403,
    );

    // An author and a topic to file the answer under.
    const author = await ok(
      await call("POST", "/api/admin/authors", admin.cookie, {
        name: "Ada Test",
        slug: `ada-${suffix}`,
        role: "Engineer",
        links: [{ label: "Site", href: "https://ada.example" }],
      }),
      201,
    );
    authorIds.push(author.id);
    const topic = await ok(
      await call("POST", "/api/admin/topics", admin.cookie, {
        name: `Zebras ${suffix}`,
        slug: `zebras-${suffix}`,
      }),
      201,
    );
    topicIds.push(topic.id);
    assert.equal(
      (
        await call("POST", "/api/admin/topics", admin.cookie, {
          name: "Again",
          slug: `zebras-${suffix}`,
        })
      ).status,
      409,
    );

    // A new answer is a draft, and drafts are invisible to visitors.
    const slug = `do-zebras-test-${suffix}`;
    const draft = await ok(
      await call("POST", "/api/admin/answers", admin.cookie, {
        question: `Do zebras ${suffix} run tests?`,
        slug,
      }),
      201,
    );
    answerIds.push(draft.id);
    assert.equal(draft.status, "draft");
    assert.equal((await call("GET", `/api/answers/${slug}`)).status, 404);
    const before = await ok(await call("GET", `/api/answers?q=${suffix}`));
    assert.equal(before.answers.length, 0);

    // Publishing needs a short answer.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/answers/${draft.id}/publish`,
          admin.cookie,
        )
      ).status,
      400,
    );
    const saved = await ok(
      await call("PATCH", `/api/admin/answers/${draft.id}`, admin.cookie, {
        shortAnswer: "Yes. Every zebra runs its tests before it ships.",
        body: "## Why zebras test\n\nStripes hide bugs.\n\n### Even on Fridays\n\nYes.",
        authorId: author.id,
        topicIds: [topic.id],
      }),
    );
    assert.deepEqual(saved.topicIds, [topic.id]);
    assert.equal(
      (
        await call("PATCH", `/api/admin/answers/${draft.id}`, admin.cookie, {
          topicIds: ["no-such-topic"],
        })
      ).status,
      400,
    );
    const live = await ok(
      await call(
        "POST",
        `/api/admin/answers/${draft.id}/publish`,
        admin.cookie,
      ),
    );
    assert.equal(live.status, "published");
    assert.ok(live.publishedAt);
    // Going live counts as a change, so dates never predate publishing.
    assert.ok(live.updatedAt >= live.publishedAt);
    // A live answer can't lose what publishing required.
    assert.equal(
      (
        await call("PATCH", `/api/admin/answers/${draft.id}`, admin.cookie, {
          shortAnswer: "  ",
        })
      ).status,
      400,
    );

    // Visitors read it, with a cache header, its author and the default
    // next step.
    const response = await call("GET", `/api/answers/${slug}`);
    assert.equal(response.headers.get("cache-control"), "public, max-age=60");
    const page = await ok(response);
    assert.equal(page.answer.author.slug, `ada-${suffix}`);
    assert.equal(page.answer.nextStep.href, "/pricing");
    assert.deepEqual(
      page.answer.topics.map((t: { slug: string }) => t.slug),
      [`zebras-${suffix}`],
    );

    // Crawlers find it in the sitemap, with its topic and author.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    for (const path of [
      `/answers/${slug}`,
      `/topics/zebras-${suffix}`,
      `/authors/ada-${suffix}`,
    ])
      assert.match(
        sitemap,
        new RegExp(`<loc>http://localhost:4300${path}</loc>`),
      );

    // The whole library lists it, newest first.
    const library = await ok(await call("GET", "/api/answers"));
    assert.ok(library.answers.some((a: { slug: string }) => a.slug === slug));
    assert.ok(library.total >= 1);

    // Search finds it by any word, and topic and author pages list it.
    const found = await ok(
      await call(
        "GET",
        `/api/answers?q=${encodeURIComponent(`stripes ${suffix}`)}`,
      ),
    );
    assert.deepEqual(
      found.answers.map((a: { slug: string }) => a.slug),
      [slug],
    );
    const topicPage = await ok(
      await call("GET", `/api/topics/zebras-${suffix}`),
    );
    assert.equal(topicPage.topic.count, 1);
    assert.ok(topicPage.total >= 1);
    const authorPage = await ok(
      await call("GET", `/api/authors/ada-${suffix}`),
    );
    assert.equal(authorPage.answers.length, 1);
    const people = await ok(
      await call("GET", "/api/admin/authors", admin.cookie),
    );
    assert.equal(
      people.authors.find((a: { id: string }) => a.id === author.id)?.answers,
      1,
    );

    // The admin list filters by status and search, and counts both kinds.
    const list = await ok(
      await call(
        "GET",
        `/api/admin/answers?q=${suffix}&status=published`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      list.answers.map((a: { id: string }) => a.id),
      [draft.id],
    );
    assert.ok(list.counts.published >= 1);

    // Two answers can't share an address.
    assert.equal(
      (
        await call("POST", "/api/admin/answers", admin.cookie, {
          question: "Same address?",
          slug,
        })
      ).status,
      409,
    );

    // Every admin write is in the audit log.
    const audit = await ok(
      await call(
        "GET",
        `/api/admin/audit?targetId=${draft.id}&pageSize=50`,
        admin.cookie,
      ),
    );
    const actions = (audit.entries as AuditEntry[]).map((e) => e.action);
    for (const action of [
      "answer.created",
      "answer.updated",
      "answer.published",
    ])
      assert.ok(actions.includes(action), action);

    // A renamed live answer, topic or author keeps its old address (PRD 41).
    const movedTo = async (path: string) =>
      (
        await ok(
          await call(
            "GET",
            `/api/pages/moved?path=${encodeURIComponent(path)}`,
          ),
        )
      ).to;
    const rename = (kind: string, id: string, newSlug: string) =>
      call("PATCH", `/api/admin/${kind}/${id}`, admin.cookie, {
        slug: newSlug,
      }).then((response) => ok(response));
    await rename("answers", draft.id, `${slug}-moved`);
    assert.equal(await movedTo(`/answers/${slug}`), `/answers/${slug}-moved`);
    const served = await app.request(`/answers/${slug}?ref=mail`, {
      headers: { "X-Render-Request": "1" },
    });
    assert.equal(served.status, 301);
    assert.equal(
      served.headers.get("Location"),
      `/answers/${slug}-moved?ref=mail`,
    );
    // Moving back gives the address back: no redirect loop.
    await rename("answers", draft.id, slug);
    assert.equal(await movedTo(`/answers/${slug}`), null);
    assert.equal(await movedTo(`/answers/${slug}-moved`), `/answers/${slug}`);
    await rename("topics", topic.id, `zebras-${suffix}-2`);
    assert.equal(
      await movedTo(`/topics/zebras-${suffix}`),
      `/topics/zebras-${suffix}-2`,
    );
    await rename("topics", topic.id, `zebras-${suffix}`);
    await rename("authors", author.id, `ada-${suffix}-2`);
    assert.equal(
      await movedTo(`/authors/ada-${suffix}`),
      `/authors/ada-${suffix}-2`,
    );
    await rename("authors", author.id, `ada-${suffix}`);
    assert.equal(await movedTo(`/authors/ada-${suffix}`), null);

    // Unpublished, the address is a 404 again and the topic page goes too.
    await ok(
      await call(
        "POST",
        `/api/admin/answers/${draft.id}/unpublish`,
        admin.cookie,
      ),
    );
    assert.equal((await call("GET", `/api/answers/${slug}`)).status, 404);
    assert.equal(
      (await call("GET", `/api/topics/zebras-${suffix}`)).status,
      404,
    );
    assert.equal((await call("GET", `/api/authors/ada-${suffix}`)).status, 404);

    // Deleting a topic takes it off its answers.
    await ok(
      await call("DELETE", `/api/admin/topics/${topic.id}`, admin.cookie),
      204,
    );
    const after = await ok(
      await call("GET", `/api/admin/answers/${draft.id}`, admin.cookie),
    );
    assert.deepEqual(after.topicIds, []);

    // The site template installs the library with its pages, once.
    const slugsIn = async (
      table:
        | typeof schema.answers
        | typeof schema.authors
        | typeof schema.topics,
      slugs: string[],
    ) =>
      (
        await db
          .select({ slug: table.slug })
          .from(table)
          .where(inArray(table.slug, slugs))
      ).map((row) => row.slug);
    seededBefore.answers = await slugsIn(
      schema.answers,
      seed.answers.map((a) => a.slug),
    );
    seededBefore.authors = await slugsIn(
      schema.authors,
      seed.authors.map((a) => a.slug),
    );
    seededBefore.topics = await slugsIn(
      schema.topics,
      seed.topics.map((t) => t.slug),
    );
    const installed = await ok(
      await call("POST", "/api/admin/pages/template", admin.cookie),
    );
    pageSlugs.push(...installed.created);
    const seeded = await db
      .select({ slug: schema.answers.slug, status: schema.answers.status })
      .from(schema.answers)
      .where(
        inArray(
          schema.answers.slug,
          templateAnswers.answers.map((a) => a.slug),
        ),
      );
    assert.equal(seeded.length, templateAnswers.answers.length);
    assert.ok(seeded.every((row) => row.status === "published"));
    const first = templateAnswers.answers[0];
    assert.ok(first);
    const seededPage = await ok(
      await call("GET", `/api/answers/${first.slug}`),
    );
    assert.equal(seededPage.answer.author.slug, first.author);

    // The feed lists published answers with absolute links.
    const feed = await call("GET", "/answers/rss.xml");
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get("content-type") ?? "", /rss\+xml/);
    assert.match(
      await feed.text(),
      new RegExp(`<link>http://localhost:4300/answers/${first.slug}</link>`),
    );

    await ok(
      await call("DELETE", `/api/admin/answers/${draft.id}`, admin.cookie),
      204,
    );
    assert.equal(
      (await call("GET", `/api/admin/answers/${draft.id}`, admin.cookie))
        .status,
      404,
    );
  } finally {
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    if (authorIds.length)
      await db
        .delete(schema.authors)
        .where(inArray(schema.authors.id, authorIds));
    if (topicIds.length)
      await db.delete(schema.topics).where(inArray(schema.topics.id, topicIds));
    if (pageSlugs.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, pageSlugs));
    const added = (all: string[], before: string[]) =>
      all.filter((slug) => !before.includes(slug));
    const newAnswers = added(
      seed.answers.map((a) => a.slug),
      seededBefore.answers,
    );
    const newAuthors = added(
      seed.authors.map((a) => a.slug),
      seededBefore.authors,
    );
    const newTopics = added(
      seed.topics.map((t) => t.slug),
      seededBefore.topics,
    );
    if (newAnswers.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.slug, newAnswers));
    if (newAuthors.length)
      await db
        .delete(schema.authors)
        .where(inArray(schema.authors.slug, newAuthors));
    if (newTopics.length)
      await db
        .delete(schema.topics)
        .where(inArray(schema.topics.slug, newTopics));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await removeSamples();
    await pool.end();
  }
});
