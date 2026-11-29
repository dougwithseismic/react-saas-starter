/*
 * Agents draft answers and articles (PRD 59) against a real database. The
 * write tools are off until an admin turns them on, wait for approval in
 * Approval mode, refuse made-up links and stale reads, and never publish.
 * A redraft of a live answer waits beside it as a revision; "Drafted by an
 * agent" stays until a person edits or publishes. Viewers never see the
 * write tools.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("agents draft answers and articles that people review", {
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
  const answerIds: string[] = [];
  const tools = ["draft_answer", "draft_article"];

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
    return response.json();
  }
  async function signUp(name: string, role: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const signedUp = await response.json();
    users.push(signedUp.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    return { id: signedUp.user.id as string, cookie };
  }

  try {
    const admin = await signUp("admin", "admin");
    const viewer = await signUp("viewer", "viewer");
    const cookie = admin.cookie;
    const run = async (name: string, input: unknown, as = cookie) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, as, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const setMode = (name: string, mode: string) =>
      call("PATCH", `/api/admin/agent-tools/${name}`, cookie, { mode }).then(
        (reply) => ok(reply),
      );
    const getAnswer = (id: string) =>
      call("GET", `/api/admin/answers/${id}`, cookie).then((reply) =>
        ok(reply),
      );
    const listed = async (as: string) =>
      (
        (await ok(await call("GET", "/api/agent/tools", as))) as {
          tools: { name: string }[];
        }
      ).tools.map((tool) => tool.name);

    // A published answer to link to and redraft.
    const slug = `agent-drafts-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `Do agents ${suffix} draft?`,
        slug,
      }),
      201,
    );
    answerIds.push(created.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${created.id}`, cookie, {
        shortAnswer: "Yes. Agents draft and people publish.",
        body: "## How\n\nCarefully.",
      }),
    );
    const live = await ok(
      await call("POST", `/api/admin/answers/${created.id}/publish`, cookie),
    );

    // Reading tools are on; the writers are off until an admin turns them on.
    const library = await run("list_answers", { q: suffix });
    assert.equal(library.status, 200, JSON.stringify(library.body));
    assert.equal(library.body.result.answers[0].id, created.id);
    assert.match(library.body.result.instructions, /draft_answer/);
    const read = await run("get_answer", { path: `/answers/${slug}` });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.equal(read.body.result.updatedAt, live.updatedAt);
    const newDraft = {
      question: `How do agents ${suffix} cite sources?`,
      shortAnswer: `They list them. See [the other answer](/answers/${slug}) and [Stripe](https://stripe.com/docs).`,
      body: "## Sources\n\nListed below.",
      topics: [`Agents ${suffix}`],
      sources: [{ title: "Stripe docs", url: "https://stripe.com/docs" }],
    };
    assert.equal((await run("draft_answer", newDraft)).status, 404);
    for (const name of tools) await setMode(name, "on");

    // Viewers see the readers but never the writers.
    const forViewer = await listed(viewer.cookie);
    assert.ok(forViewer.includes("list_answers"));
    assert.equal(forViewer.includes("draft_answer"), false);
    assert.equal(forViewer.includes("draft_article"), false);
    assert.equal(
      (await run("draft_answer", newDraft, viewer.cookie)).status,
      403,
    );
    const forAdmin = await listed(cookie);
    assert.ok(forAdmin.includes("draft_answer"));

    // Made-up links are refused; nothing is saved.
    const madeUp = await run("draft_answer", {
      ...newDraft,
      body: "See [the guide](/guides/not-a-page) and https://unlisted.example.",
    });
    assert.equal(madeUp.status, 400);
    assert.match(madeUp.body.error.message, /\/guides\/not-a-page/);
    assert.match(madeUp.body.error.message, /unlisted\.example/);

    // A new draft answer: a draft, marked, never public.
    const drafted = await run("draft_answer", newDraft);
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const draftId = drafted.body.result.answer.id as string;
    answerIds.push(draftId);
    assert.equal(drafted.body.result.answer.status, "draft");
    assert.match(drafted.body.result.message, /Nothing is published/);
    const fresh = await getAnswer(draftId);
    assert.equal(fresh.status, "draft");
    assert.ok(fresh.agentDraftedAt);
    assert.deepEqual(fresh.sources, newDraft.sources);
    assert.equal(fresh.topicIds.length, 1);
    assert.equal((await call("GET", `/api/answers/${fresh.slug}`)).status, 404);

    // The agent-drafts filter finds it, with the counts.
    const agentView = await ok(
      await call("GET", `/api/admin/answers?show=agent&q=${suffix}`, cookie),
    );
    assert.deepEqual(
      agentView.answers.map((answer: { id: string }) => answer.id),
      [draftId],
    );
    assert.equal(agentView.answers[0].draftedByAgent, true);
    assert.ok(agentView.counts.agent >= 1);

    // Redrafting a draft needs the updatedAt it read; a stale one is a 409.
    const noBase = await run("draft_answer", {
      ...newDraft,
      answerId: draftId,
    });
    assert.equal(noBase.status, 400);
    const redraft = {
      ...newDraft,
      answerId: draftId,
      updatedAt: fresh.updatedAt,
      body: "## Sources\n\nListed below, checked again.",
    };
    const redrafted = await run("draft_answer", redraft);
    assert.equal(redrafted.status, 200, JSON.stringify(redrafted.body));
    assert.match(redrafted.body.result.message, /still a draft/);
    const stale = await run("draft_answer", redraft);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "CONFLICT");

    // A person's edit clears the marker, and refuses a stale base too.
    const afterAgent = await getAnswer(draftId);
    assert.equal(
      (
        await call("PATCH", `/api/admin/answers/${draftId}`, cookie, {
          body: "Mine now.",
          baseUpdatedAt: fresh.updatedAt,
        })
      ).status,
      409,
    );
    const edited = await ok(
      await call("PATCH", `/api/admin/answers/${draftId}`, cookie, {
        body: "Mine now.",
        baseUpdatedAt: afterAgent.updatedAt,
      }),
    );
    assert.equal(edited.agentDraftedAt, null);
    // An agent redraft marks it again; publishing clears it.
    const remarked = await run("draft_answer", {
      ...redraft,
      updatedAt: edited.updatedAt,
    });
    assert.equal(remarked.status, 200, JSON.stringify(remarked.body));
    assert.ok((await getAnswer(draftId)).agentDraftedAt);
    // Publishing from a screen that predates the agent's redraft is refused.
    const unseen = await call(
      "POST",
      `/api/admin/answers/${draftId}/publish`,
      cookie,
      { baseUpdatedAt: edited.updatedAt },
    );
    assert.equal(unseen.status, 409);
    const published = await ok(
      await call("POST", `/api/admin/answers/${draftId}/publish`, cookie, {
        baseUpdatedAt: (await getAnswer(draftId)).updatedAt,
      }),
    );
    assert.equal(published.agentDraftedAt, null);

    // Redrafting a live answer leaves it alone: a revision waits beside it.
    const revised = await run("draft_answer", {
      answerId: created.id,
      updatedAt: live.updatedAt,
      question: live.question,
      shortAnswer: "Yes. Agents draft, cite sources and people publish.",
      body: "## How\n\nCarefully, with sources.",
      note: "Adds sources.",
    });
    assert.equal(revised.status, 200, JSON.stringify(revised.body));
    assert.match(
      revised.body.result.message,
      /live answer, which hasn't changed/,
    );
    const withRevision = await getAnswer(created.id);
    assert.equal(withRevision.updatedAt, live.updatedAt);
    assert.equal(withRevision.shortAnswer, live.shortAnswer);
    assert.equal(withRevision.revision.note, "Adds sources.");
    // A second revision doesn't silently replace the waiting one.
    const second = await run("draft_answer", {
      answerId: created.id,
      updatedAt: live.updatedAt,
      question: live.question,
      shortAnswer: "A competing revision.",
      body: "",
    });
    assert.equal(second.status, 409);
    assert.equal((await getAnswer(created.id)).revision.note, "Adds sources.");
    const visitors = await ok(await call("GET", `/api/answers/${slug}`));
    assert.equal(visitors.answer.shortAnswer, live.shortAnswer);
    const listedLive = await ok(
      await call("GET", `/api/admin/answers?show=agent&q=${suffix}`, cookie),
    );
    assert.ok(
      listedLive.answers.some(
        (answer: { id: string; revisionWaiting: boolean }) =>
          answer.id === created.id && answer.revisionWaiting,
      ),
    );

    // Discarding drops it; publishing a fresh one puts it live.
    const discarded = await ok(
      await call("DELETE", `/api/admin/answers/${created.id}/revision`, cookie),
    );
    assert.equal(discarded.revision, null);
    assert.equal(discarded.shortAnswer, live.shortAnswer);
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/answers/${created.id}/revision`,
          cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await run("draft_answer", {
          answerId: created.id,
          updatedAt: live.updatedAt,
          question: live.question,
          shortAnswer: "Yes. Agents draft and people publish, with sources.",
          body: "## How\n\nWith sources.",
        })
      ).status,
      200,
    );
    const putLive = await ok(
      await call(
        "POST",
        `/api/admin/answers/${created.id}/revision/publish`,
        cookie,
      ),
    );
    assert.equal(
      putLive.shortAnswer,
      "Yes. Agents draft and people publish, with sources.",
    );
    assert.equal(putLive.revision, null);
    assert.equal(putLive.agentDraftedAt, null);
    assert.equal(putLive.status, "published");

    // A revision read before a person's edit can't be published over it.
    await run("draft_answer", {
      answerId: created.id,
      updatedAt: putLive.updatedAt,
      question: live.question,
      shortAnswer: "An older read.",
      body: "",
    });
    await ok(
      await call("PATCH", `/api/admin/answers/${created.id}`, cookie, {
        body: "## How\n\nA person's newer edit.",
      }),
    );
    const overwrite = await call(
      "POST",
      `/api/admin/answers/${created.id}/revision/publish`,
      cookie,
    );
    assert.equal(overwrite.status, 409);
    assert.equal((await overwrite.json()).error.code, "CONFLICT");
    assert.equal(
      (await getAnswer(created.id)).body,
      "## How\n\nA person's newer edit.",
    );

    // Unpublishing outdates a waiting revision: it can't bring the answer back.
    const takenDown = await ok(
      await call("POST", `/api/admin/answers/${created.id}/unpublish`, cookie),
    );
    assert.equal(takenDown.status, "draft");
    const revived = await call(
      "POST",
      `/api/admin/answers/${created.id}/revision/publish`,
      cookie,
    );
    assert.equal(revived.status, 409);
    assert.equal((await getAnswer(created.id)).status, "draft");
    await ok(
      await call("POST", `/api/admin/answers/${created.id}/publish`, cookie),
    );

    // A new draft can't take an old address that still redirects.
    const oldPath = `/answers/old-${suffix}`;
    await db.insert(schema.answerRedirects).values({
      fromPath: oldPath,
      answerId: created.id,
      createdAt: new Date(),
    });
    const onRedirect = await run("draft_answer", {
      question: "Does the old address still work?",
      slug: `old-${suffix}`,
      shortAnswer: "It should.",
      body: "",
    });
    assert.equal(onRedirect.status, 409);
    assert.equal(
      (
        await db
          .select()
          .from(schema.answerRedirects)
          .where(eq(schema.answerRedirects.fromPath, oldPath))
      ).length,
      1,
    );
    await db
      .delete(schema.answerRedirects)
      .where(eq(schema.answerRedirects.fromPath, oldPath));

    // Viewers can't publish or discard revisions.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/answers/${created.id}/revision`,
          viewer.cookie,
        )
      ).status,
      403,
    );

    // An answer not edited for over 180 days shows as stale.
    await db
      .update(schema.answers)
      .set({
        updatedAt: new Date(Date.now() - 200 * 86_400_000),
        publishedAt: new Date(Date.now() - 200 * 86_400_000),
      })
      .where(eq(schema.answers.id, draftId));
    const staleView = await ok(
      await call("GET", `/api/admin/answers?show=stale&q=${suffix}`, cookie),
    );
    assert.deepEqual(
      staleView.answers.map((answer: { id: string }) => answer.id),
      [draftId],
    );
    assert.ok(staleView.answers[0].staleDays >= 199);

    // draft_article: an unpublished, marked page; the address must be free.
    const articleSlug = `guides/agents-${suffix}`;
    const article = await run("draft_article", {
      title: "How agents draft",
      slug: articleSlug,
      preset: "guide",
      lead: "A short guide.",
      markdown: `## Steps\n\nRead [the answer](/answers/${slug}).`,
      sources: [{ title: "Stripe docs", url: "https://stripe.com/docs" }],
    });
    assert.equal(article.status, 200, JSON.stringify(article.body));
    const pageId = article.body.result.page.id as string;
    assert.equal(article.body.result.page.status, "draft");
    const page = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );
    assert.equal(page.status, "draft");
    assert.equal(page.draftedByAgent, true);
    assert.match(JSON.stringify(page.content), /## Sources/);
    assert.equal(
      (
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/${articleSlug}`)}`,
        )
      ).status,
      404,
    );
    const taken = await run("draft_article", {
      title: "Again",
      slug: articleSlug,
      markdown: "Same address.",
    });
    assert.equal(taken.status, 409);
    const badLink = await run("draft_article", {
      title: "Bad",
      slug: `guides/bad-${suffix}`,
      markdown: "[nope](https://unlisted.example)",
    });
    assert.equal(badLink.status, 400);
    // A person's edit clears the page's marker.
    const pageEdited = await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
        title: "How agents draft answers",
      }),
    );
    assert.equal(pageEdited.draftedByAgent, false);

    // Approval mode: nothing is written until an admin approves.
    await setMode("draft_answer", "approval");
    const queued = await run("draft_answer", {
      ...newDraft,
      question: `Queued ${suffix}?`,
      slug: `queued-${suffix}`,
    });
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    const [notYet] = await db
      .select({ id: schema.answers.id })
      .from(schema.answers)
      .where(eq(schema.answers.slug, `queued-${suffix}`));
    assert.equal(notYet, undefined);
    const approved = await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/approve`,
        cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    const [queuedRow] = await db
      .select({
        id: schema.answers.id,
        status: schema.answers.status,
        agentDraftedAt: schema.answers.agentDraftedAt,
      })
      .from(schema.answers)
      .where(eq(schema.answers.slug, `queued-${suffix}`));
    assert.ok(queuedRow);
    answerIds.push(queuedRow.id);
    assert.equal(queuedRow.status, "draft");
    assert.ok(queuedRow.agentDraftedAt);

    // Publishing and discarding revisions are in the audit log.
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "answer.revision_published",
            "answer.revision_discarded",
          ]),
        ),
      );
    assert.deepEqual(
      new Set(audited.map((row) => row.action)),
      new Set(["answer.revision_published", "answer.revision_discarded"]),
    );
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, tools));
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    await db
      .delete(schema.topics)
      .where(like(schema.topics.slug, `%${suffix}%`));
    await db.delete(schema.pages).where(like(schema.pages.slug, `%${suffix}%`));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
