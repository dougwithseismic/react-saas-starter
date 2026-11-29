/*
 * Translated answers (PRD 60) against a real database: admins start, edit,
 * publish and remove an answer's translation (each change audited, viewers
 * refused); an agent translates through get_answer_text and
 * save_answer_translation, which only write the draft, refuse changed links
 * and stale reads; the published translation is served under its
 * language's prefix with hreflang alternates and listed in the sitemap; a
 * translation behind its original is flagged.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("answers are translated, reviewed and published under a language prefix", {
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
  const before = await db.select().from(schema.siteSettings);
  const saveTool = "save_answer_translation";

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
  async function signUp(name: string, role: "admin" | "viewer" | "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-tr-${name}-${suffix}@example.com`,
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
    const member = await signUp("member", "user");
    const cookie = admin.cookie;
    const run = async (name: string, input: unknown, as = cookie) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, as, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };

    // The site offers French and German beside English.
    await db.delete(schema.siteSettings);
    await ok(
      await call("PUT", "/api/admin/site/languages", cookie, {
        defaultLanguage: "en",
        languages: ["fr", "de"],
      }),
    );

    const slug = `translated-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `Do answers ${suffix} translate?`,
        slug,
      }),
      201,
    );
    answerIds.push(created.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${created.id}`, cookie, {
        shortAnswer: "Yes. Each language has its own copy beside the original.",
        body: "## How\n\nSee [pricing](/pricing) and https://example.com/docs.",
      }),
    );
    const translations = `/api/admin/answers/${created.id}/translations`;

    // Admin only, on the server: signed out and members refused, viewers
    // can't write.
    const writes = [
      ["GET", translations],
      ["POST", translations, { language: "fr" }],
      ["GET", `${translations}/fr`],
      ["PATCH", `${translations}/fr`, { question: "x" }],
      ["POST", `${translations}/fr/publish`],
      ["POST", `${translations}/fr/unpublish`],
      ["DELETE", `${translations}/fr`],
    ] as const;
    for (const [method, path, body] of writes) {
      assert.equal(
        (await call(method, path, undefined, body)).status,
        401,
        `${method} ${path}`,
      );
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
      // Viewers read the admin but never write.
      if (method !== "GET")
        assert.equal(
          (await call(method, path, viewer.cookie, body)).status,
          403,
          `viewer ${method} ${path}`,
        );
    }

    // A translation starts as a copy of the original, in an offered language.
    assert.equal(
      (await call("POST", translations, cookie, { language: "es" })).status,
      400,
    );
    const draft = await ok(
      await call("POST", translations, cookie, { language: "fr" }),
      201,
    );
    assert.equal(draft.status, "draft");
    assert.equal(draft.question, created.question);
    assert.deepEqual(draft.outdated, []);
    assert.equal(draft.path, `/fr/answers/${slug}`);
    assert.equal(
      (await call("POST", translations, cookie, { language: "fr" })).status,
      409,
    );
    const edited = await ok(
      await call("PATCH", `${translations}/fr`, cookie, {
        question: `Les réponses ${suffix} se traduisent-elles ?`,
        shortAnswer: "Oui. Chaque langue a sa copie à côté de l'originale.",
        baseUpdatedAt: draft.updatedAt,
      }),
    );
    // An editor holding an older version is refused.
    const stalePatch = await call("PATCH", `${translations}/fr`, cookie, {
      question: "Ancienne ?",
      baseUpdatedAt: draft.updatedAt,
    });
    assert.equal(stalePatch.status, 409);
    assert.equal((await stalePatch.json()).error.code, "CONFLICT");

    // Not live until both the original and the translation are published.
    const frPublic = `/api/answers/${slug}?language=fr`;
    assert.equal((await call("GET", frPublic)).status, 404);
    const early = await call("POST", `${translations}/fr/publish`, cookie);
    assert.equal(early.status, 409);
    await ok(
      await call("POST", `/api/admin/answers/${created.id}/publish`, cookie),
    );
    const published = await ok(
      await call("POST", `${translations}/fr/publish`, cookie, {
        baseUpdatedAt: edited.updatedAt,
      }),
    );
    assert.equal(published.status, "published");
    assert.equal(published.hasUnpublishedChanges, false);

    // Served under the prefix, with the original's alternates.
    const french = await ok(await call("GET", frPublic));
    assert.equal(french.language, "fr");
    assert.equal(french.path, `/fr/answers/${slug}`);
    assert.equal(french.answer.question, edited.question);
    assert.equal(french.answer.slug, slug);
    assert.deepEqual(french.alternates, [
      { language: "en", path: `/answers/${slug}`, isDefault: true },
      { language: "fr", path: `/fr/answers/${slug}`, isDefault: false },
    ]);
    const english = await ok(await call("GET", `/api/answers/${slug}`));
    assert.equal(english.answer.question, created.question);
    assert.deepEqual(english.alternates, french.alternates);
    // Offered, but not translated: a 404. Not offered at all: a 404.
    assert.equal(
      (await call("GET", `/api/answers/${slug}?language=de`)).status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/answers/${slug}?language=es`)).status,
      404,
    );

    // The sitemap lists the translation, each language naming the other.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(
      sitemap.includes(`<loc>http://localhost:4300/fr/answers/${slug}</loc>`),
      sitemap,
    );
    assert.ok(
      sitemap.includes(
        `<xhtml:link rel="alternate" hreflang="fr" href="http://localhost:4300/fr/answers/${slug}"/>`,
      ),
    );
    assert.ok(
      sitemap.includes(
        `<xhtml:link rel="alternate" hreflang="x-default" href="http://localhost:4300/answers/${slug}"/>`,
      ),
    );

    // The original changing flags the translation as behind it.
    await ok(
      await call("PATCH", `/api/admin/answers/${created.id}`, cookie, {
        shortAnswer: "Yes. Every language keeps its own copy of the answer.",
      }),
    );
    const listed = await ok(await call("GET", translations, cookie));
    assert.deepEqual(listed.languages, ["fr", "de"]);
    const flagged = listed.translations.find(
      (item: { language: string }) => item.language === "fr",
    );
    assert.deepEqual(flagged.outdated, ["shortAnswer"]);
    const current = await ok(await call("GET", `${translations}/fr`, cookie));
    const marked = await ok(
      await call("PATCH", `${translations}/fr`, cookie, {
        upToDate: true,
        baseUpdatedAt: current.updatedAt,
      }),
    );
    assert.deepEqual(marked.outdated, []);

    // An agent translates into German. Viewers never see the writer.
    const agentTools = async (as: string) =>
      (
        (await ok(await call("GET", "/api/agent/tools", as))) as {
          tools: { name: string }[];
        }
      ).tools.map((tool) => tool.name);
    const read = await run("get_answer_text", {
      path: `/answers/${slug}`,
      language: "de",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const text = read.body.result;
    assert.equal(text.answer.id, created.id);
    assert.equal(text.translation, null);
    assert.equal(text.baseUpdatedAt, null);
    assert.deepEqual(
      text.fields.map((field: { key: string }) => field.key),
      ["question", "shortAnswer", "body"],
    );
    const save = (
      fields: { key: string; text: string }[],
      baseUpdatedAt: string | null,
      as = cookie,
    ) =>
      run(
        saveTool,
        { answerId: created.id, language: "de", fields, baseUpdatedAt },
        as,
      );
    // Off until an admin turns it on, like every tool that writes.
    assert.equal(
      (
        await save(
          [{ key: "question", text: "Werden Antworten übersetzt?" }],
          null,
        )
      ).status,
      404,
    );
    await ok(
      await call("PATCH", `/api/admin/agent-tools/${saveTool}`, cookie, {
        mode: "on",
      }),
    );
    assert.equal((await agentTools(viewer.cookie)).includes(saveTool), false);
    assert.ok((await agentTools(viewer.cookie)).includes("list_answers"));
    assert.equal(
      (
        await save(
          [{ key: "question", text: "Werden Antworten übersetzt?" }],
          null,
          viewer.cookie,
        )
      ).status,
      403,
    );
    // A changed link address is refused by field.
    const relinked = await save(
      [
        {
          key: "body",
          text: "## Wie\n\nSiehe [Preise](/de/pricing) und https://example.com/docs.",
        },
      ],
      null,
    );
    assert.equal(relinked.status, 400);
    assert.match(relinked.body.error.message, /\/de\/pricing/);
    const written = await save(
      [
        { key: "question", text: `Werden Antworten ${suffix} übersetzt?` },
        {
          key: "body",
          text: "## Wie\n\nSiehe [Preise](/pricing) und https://example.com/docs.",
        },
      ],
      null,
    );
    assert.equal(written.status, 200, JSON.stringify(written.body));
    // Draft only: nothing is published.
    assert.equal(written.body.result.translation.status, "draft");
    assert.equal(written.body.result.translation.draftedByAgent, true);
    assert.equal(
      (await call("GET", `/api/answers/${slug}?language=de`)).status,
      404,
    );
    // A save from an older read is a conflict.
    const stale = await save([{ key: "shortAnswer", text: "Ja." }], null);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "CONFLICT");
    const again = (
      await run("get_answer_text", { answerId: created.id, language: "de" })
    ).body.result;
    assert.equal(again.translation.status, "draft");
    assert.equal(
      again.fields.find((field: { key: string }) => field.key === "question")
        .translated,
      `Werden Antworten ${suffix} übersetzt?`,
    );
    // A person editing meanwhile wins over the agent.
    const german = await ok(await call("GET", `${translations}/de`, cookie));
    await ok(
      await call("PATCH", `${translations}/de`, cookie, {
        shortAnswer: "Ja. Jede Sprache hat ihre eigene Kopie.",
        baseUpdatedAt: german.updatedAt,
      }),
    );
    assert.equal(
      (await save([{ key: "shortAnswer", text: "Ja." }], again.baseUpdatedAt))
        .status,
      409,
    );

    const deVersion = async () =>
      (await run("get_answer_text", { answerId: created.id, language: "de" }))
        .body.result.baseUpdatedAt as string;
    const dePublic = `/api/answers/${slug}?language=de`;
    const deLoc = `<loc>http://localhost:4300/de/answers/${slug}</loc>`;
    const sitemapText = async () => (await call("GET", "/sitemap.xml")).text();

    // A reference link counts once per use: one definition can't become a
    // link and an image.
    const doubled = await save(
      [
        {
          key: "body",
          text: "## Wie\n\nSiehe ![Preise][p] [Preise][p] und https://example.com/docs.\n\n[p]: /pricing",
        },
      ],
      await deVersion(),
    );
    assert.equal(doubled.status, 400, JSON.stringify(doubled.body));
    assert.match(doubled.body.error.message, /\/pricing/);
    // In-page anchors follow the translated headings: the original's id
    // and an id the translation doesn't have are refused.
    const anchors = await save(
      [{ key: "shortAnswer", text: "Ja. [Hier](#how) und [dort](#nirgends)." }],
      await deVersion(),
    );
    assert.equal(anchors.status, 400, JSON.stringify(anchors.body));
    assert.match(anchors.body.error.message, /#how.*#nirgends/);
    const referenced = await save(
      [
        { key: "shortAnswer", text: "Ja. Siehe [unten](#wie)." },
        {
          key: "body",
          text: "## Wie\n\nSiehe [Preise][P] und https://example.com/docs.\n\n[p]: /pricing",
        },
      ],
      await deVersion(),
    );
    assert.equal(referenced.status, 200, JSON.stringify(referenced.body));

    // An agent's draft is published only from the version a person saw.
    const unseen = await call("POST", `${translations}/de/publish`, cookie);
    assert.equal(unseen.status, 409);
    assert.equal((await unseen.json()).error.code, "CONFLICT");
    const reviewed = await ok(await call("GET", `${translations}/de`, cookie));
    const deLive = await ok(
      await call("POST", `${translations}/de/publish`, cookie, {
        baseUpdatedAt: reviewed.updatedAt,
      }),
    );
    assert.equal(deLive.draftedByAgent, false);
    assert.equal(
      (await ok(await call("GET", dePublic))).answer.shortAnswer,
      "Ja. Siehe [unten](#wie).",
    );

    // Edits saved after publishing stay out of the public answer, the
    // sitemap and the llms files until published.
    await ok(
      await call("PATCH", `${translations}/de`, cookie, {
        question: `Entwurf ${suffix}?`,
        baseUpdatedAt: deLive.updatedAt,
      }),
    );
    assert.equal(
      (await ok(await call("GET", dePublic))).answer.question,
      `Werden Antworten ${suffix} übersetzt?`,
    );
    assert.ok((await sitemapText()).includes(deLoc));
    const llms = await (await call("GET", "/llms-full.txt")).text();
    assert.ok(llms.includes(`Werden Antworten ${suffix} übersetzt?`));
    assert.equal(llms.includes(`Entwurf ${suffix}`), false);

    // Approval mode: the save waits until an admin approves it.
    await ok(
      await call("PATCH", `/api/admin/agent-tools/${saveTool}`, cookie, {
        mode: "approval",
      }),
    );
    const queued = await save(
      [{ key: "shortAnswer", text: "Ja, freigegeben." }],
      await deVersion(),
    );
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    assert.equal(
      (await ok(await call("GET", `${translations}/de`, cookie))).shortAnswer,
      "Ja. Siehe [unten](#wie).",
    );
    const approved = await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/approve`,
        cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    const afterApproval = await ok(
      await call("GET", `${translations}/de`, cookie),
    );
    assert.equal(afterApproval.shortAnswer, "Ja, freigegeben.");
    assert.equal(afterApproval.draftedByAgent, true);
    assert.equal(afterApproval.status, "published");

    // Unpublishing the original takes its translations down with it.
    await ok(
      await call("POST", `/api/admin/answers/${created.id}/unpublish`, cookie),
    );
    assert.equal((await call("GET", dePublic)).status, 404);
    assert.equal((await call("GET", frPublic)).status, 404);
    assert.equal((await sitemapText()).includes(deLoc), false);
    await ok(
      await call("POST", `/api/admin/answers/${created.id}/publish`, cookie),
    );
    assert.equal((await call("GET", dePublic)).status, 200);

    // Turning German off drops it from the answer, its alternates and the
    // sitemap; the translation itself is kept.
    await ok(
      await call("PUT", "/api/admin/site/languages", cookie, {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    assert.equal((await call("GET", dePublic)).status, 404);
    assert.deepEqual(
      (await ok(await call("GET", `/api/answers/${slug}`))).alternates,
      [
        { language: "en", path: `/answers/${slug}`, isDefault: true },
        { language: "fr", path: `/fr/answers/${slug}`, isDefault: false },
      ],
    );
    const withoutGerman = await sitemapText();
    assert.equal(withoutGerman.includes(deLoc), false);
    assert.equal(withoutGerman.includes(`hreflang="de"`), false);
    assert.equal((await call("GET", `${translations}/de`, cookie)).status, 200);

    // Unpublishing takes the address down; deleting removes the translation.
    await ok(await call("POST", `${translations}/fr/unpublish`, cookie));
    assert.equal((await call("GET", frPublic)).status, 404);
    await ok(await call("DELETE", `${translations}/fr`, cookie), 204);
    assert.equal((await call("GET", `${translations}/fr`, cookie)).status, 404);
    // A translation that still reads exactly like the original can't go live.
    const copy = await ok(
      await call("POST", translations, cookie, { language: "fr" }),
      201,
    );
    const untranslated = await call(
      "POST",
      `${translations}/fr/publish`,
      cookie,
      {
        baseUpdatedAt: copy.updatedAt,
      },
    );
    assert.equal(untranslated.status, 400);
    assert.match(
      (await untranslated.json()).error.message,
      /reads exactly like the original/,
    );

    // Every admin change is in the audit log, against the answer.
    const actions = [
      "answer.translation_created",
      "answer.translation_updated",
      "answer.translation_published",
      "answer.translation_unpublished",
      "answer.translation_deleted",
    ];
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, actions),
        ),
      );
    const seen = new Set(audited.map((row) => row.action));
    for (const action of actions) assert.ok(seen.has(action), action);
    assert.ok(audited.every((row) => row.targetId === created.id));
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, saveTool));
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
