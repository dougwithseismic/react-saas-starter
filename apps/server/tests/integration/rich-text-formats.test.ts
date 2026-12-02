import assert from "node:assert/strict";
import test from "node:test";
import { pageSchema, starterPageContent } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// PRD 97 part B: formatted short fields keep their format, a value sent
// without one is plain text, and Markdown with an unsafe link is refused
// with a 400 that says why, in answers, bios and pages.

test("formatted short fields keep their format, and unsafe links are refused", {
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
  const authorIds: string[] = [];
  const topicIds: string[] = [];
  const answerIds: string[] = [];
  const pageIds: string[] = [];

  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        cookie,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function refused(response: Response, pattern: RegExp) {
    const text = await response.text();
    assert.equal(response.status, 400, text);
    assert.match(text, pattern);
  }

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `rich-text-${suffix}@example.com`,
        name: "Rich",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const user = await signup.json();
    users.push(user.user.id);
    const cookie = signup.headers.get("set-cookie")?.split(";")[0] ?? "";
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, user.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, user.user.id));
    const unsafe = /can't go to a javascript: address/;

    // An author's bio: plain, formatted, and plain again.
    const bio = "Writes about **pricing** at [Acme](https://acme.test).";
    await refused(
      await call("POST", "/api/admin/authors", cookie, {
        name: "Ada",
        slug: `ada-${suffix}`,
        bio: "See [this](javascript:alert(1))",
        bioFormat: "markdown",
      }),
      unsafe,
    );
    const author = await ok(
      await call("POST", "/api/admin/authors", cookie, {
        name: "Ada",
        slug: `ada-${suffix}`,
        bio,
        bioFormat: "markdown",
      }),
      201,
    );
    authorIds.push(author.id);
    assert.equal(author.bio, bio);
    assert.equal(author.bioFormat, "markdown");
    // Sent without its format, a bio is plain text.
    const plain = await ok(
      await call("PATCH", `/api/admin/authors/${author.id}`, cookie, {
        bio: "Plain [words](javascript:alert(1)) as typed",
      }),
    );
    assert.equal(plain.bioFormat, undefined);
    assert.equal(plain.bio, "Plain [words](javascript:alert(1)) as typed");
    const renamed = await ok(
      await call("PATCH", `/api/admin/authors/${author.id}`, cookie, {
        name: "Ada L",
      }),
    );
    assert.equal(renamed.bioFormat, undefined, "a rename keeps it plain");

    // A topic's description.
    const topic = await ok(
      await call("POST", "/api/admin/topics", cookie, {
        name: `Rich ${suffix}`,
        slug: `rich-${suffix}`,
        description: "Everything about *billing*.",
        descriptionFormat: "markdown",
      }),
      201,
    );
    topicIds.push(topic.id);
    const listed = await ok(await call("GET", "/api/admin/topics", cookie));
    assert.equal(
      listed.topics.find((each: { id: string }) => each.id === topic.id)
        ?.descriptionFormat,
      "markdown",
    );

    // An answer's body.
    const answer = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `Is rich text ${suffix} safe?`,
        slug: `rich-text-${suffix}`,
      }),
      201,
    );
    answerIds.push(answer.id);
    await refused(
      await call("PATCH", `/api/admin/answers/${answer.id}`, cookie, {
        body: "Yes.\n\n[Click](javascript:alert(1))",
      }),
      unsafe,
    );
    await refused(
      await call("PATCH", `/api/admin/answers/${answer.id}`, cookie, {
        body: "Yes.\n\n[Click][x]\n\n[x]: jav&#x61;script:alert(1)",
      }),
      unsafe,
    );
    await ok(
      await call("PATCH", `/api/admin/answers/${answer.id}`, cookie, {
        body: "Yes.\n\n[Pricing](/pricing)",
      }),
    );

    // A page: a formatted Text and an Article.
    const page = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Rich",
        slug: `rich-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    const content = starterPageContent("Rich");
    const root = content.ROOT;
    assert.ok(root);
    const withText = (props: Record<string, unknown>, name = "Text") => ({
      ...content,
      ROOT: { ...root, nodes: [...root.nodes, "x"] },
      x: {
        ...root,
        type: { resolvedName: name },
        displayName: name,
        isCanvas: false,
        nodes: [],
        parent: "ROOT",
        props,
      },
    });
    await refused(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        content: withText({
          text: "**Read** [this](javascript:alert(1))",
          format: "markdown",
        }),
      }),
      unsafe,
    );
    await refused(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        content: withText(
          { markdown: "## Intro\n\n[this](javascript:alert(1))" },
          "Article",
        ),
      }),
      unsafe,
    );
    // A page saved before the check still opens, to be fixed: the check is
    // on saving, not on reading.
    const older = withText(
      { markdown: "## Intro\n\n[this](javascript:alert(1))" },
      "Article",
    );
    await db
      .update(schema.pages)
      .set({ content: older })
      .where(eq(schema.pages.id, page.id));
    const opened = await ok(
      await call("GET", `/api/admin/pages/${page.id}`, cookie),
    );
    assert.ok(pageSchema.safeParse(opened).success, "the editor reads it");
    // The same words in plain text show as typed: nothing to refuse.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        content: withText({ text: "**Read** [this](javascript:alert(1))" }),
      }),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        content: withText({
          text: "**Read** [this](/pricing)",
          format: "markdown",
        }),
      }),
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
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
