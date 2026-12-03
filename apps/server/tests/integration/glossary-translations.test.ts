/*
 * Translated glossary terms (PRD 96 part B) against a real database: admins
 * start, edit, publish and remove a term's translation (audited; signed out,
 * members and viewers refused); a name is unique within its language; a
 * translation goes live only beside its published original and once it
 * reads differently; visitors read the index and terms under the language's
 * prefix with hreflang alternates, linking within the language; translated
 * answers link the translated terms; the sitemap and llms files list them;
 * an agent drafts through get_glossary_term_text and
 * save_glossary_term_translation, never publishing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type AuditEntry = { action: string };
type Linked = { slug: string; name: string; language?: string };

test("glossary terms are translated, reviewed and published per language", {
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
  // Letters only, so the names read as words to the linker.
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) =>
    String.fromCharCode(97 + (n % 26)),
  ).join("");
  const users: string[] = [];
  const answerIds: string[] = [];
  const saveTool = "save_glossary_term_translation";
  const settings = await db.select().from(schema.siteSettings);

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
        email: `glossary-tr-${name}-${suffix}@example.com`,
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

    // Two published terms; the churn term picks the margin term as related.
    async function term(name: string, slug: string, fields: object) {
      const created = await ok(
        await call("POST", "/api/admin/glossary", cookie, { name, slug }),
        201,
      );
      await ok(
        await call(
          "PATCH",
          `/api/admin/glossary/${created.id}`,
          cookie,
          fields,
        ),
      );
      return created as { id: string; name: string; updatedAt: string };
    }
    const marginSlug = `quokka-margin-${suffix}`;
    const churnSlug = `quokka-churn-${suffix}`;
    const margin = await term(`Quokka margin ${suffix}`, marginSlug, {
      aliases: [`QKM${suffix.toUpperCase()}`],
      shortDefinition: `The share of each sale a quokka keeps after paying for what it sold ${suffix}.`,
      body: "## How to work it out\n\nTake the cost away from the [price](/pricing).",
    });
    const churn = await term(`Quokka churn ${suffix}`, churnSlug, {
      shortDefinition: `How fast quokkas leave each month ${suffix}.`,
      body: `## In short\n\nChurn eats the quokka margin ${suffix}.`,
      relatedTermIds: [margin.id],
    });
    for (const id of [margin.id, churn.id])
      await ok(await call("POST", `/api/admin/glossary/${id}/publish`, cookie));
    const translations = `/api/admin/glossary/${margin.id}/translations`;

    // Admin only, on the server: signed out and members refused, viewers
    // read but never write.
    const routes = [
      ["GET", translations],
      ["POST", translations, { language: "fr" }],
      ["GET", `${translations}/fr`],
      ["PATCH", `${translations}/fr`, { name: "x" }],
      ["POST", `${translations}/fr/publish`],
      ["POST", `${translations}/fr/unpublish`],
      ["DELETE", `${translations}/fr`],
    ] as const;
    for (const [method, path, body] of routes) {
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
    assert.equal(draft.name, margin.name);
    assert.equal(draft.path, `/fr/glossary/${marginSlug}`);
    assert.deepEqual(draft.outdated, []);
    assert.equal(
      (await call("POST", translations, cookie, { language: "fr" })).status,
      409,
    );
    // Still the original's words: nothing to publish yet.
    const untranslated = await call(
      "POST",
      `${translations}/fr/publish`,
      cookie,
    );
    assert.equal(untranslated.status, 400);
    assert.match(
      (await untranslated.json()).error.message,
      /reads exactly like the original/,
    );
    const frenchName = `Marge quokka ${suffix}`;
    const edited = await ok(
      await call("PATCH", `${translations}/fr`, cookie, {
        name: frenchName,
        aliases: [`MQ${suffix.toUpperCase()}`],
        shortDefinition: `La part de chaque vente qu'un quokka garde ${suffix}.`,
        body: "## Comment la calculer\n\nOtez le coût du [prix](/pricing).",
        baseUpdatedAt: draft.updatedAt,
      }),
    );
    // An editor holding an older version is refused.
    const stale = await call("PATCH", `${translations}/fr`, cookie, {
      name: "Ancienne",
      baseUpdatedAt: draft.updatedAt,
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, "CONFLICT");

    // A name is unique within its language: another term's French
    // translation can't take it.
    const churnTranslations = `/api/admin/glossary/${churn.id}/translations`;
    const churnDraft = await ok(
      await call("POST", churnTranslations, cookie, { language: "fr" }),
      201,
    );
    const taken = await call("PATCH", `${churnTranslations}/fr`, cookie, {
      name: frenchName.toUpperCase(),
    });
    assert.equal(taken.status, 409);
    assert.equal((await taken.json()).error.code, "NAME_TAKEN");
    const aliasTaken = await call("PATCH", `${churnTranslations}/fr`, cookie, {
      aliases: [`mq${suffix}`],
    });
    assert.equal(aliasTaken.status, 409);
    assert.equal((await aliasTaken.json()).error.code, "NAME_TAKEN");

    // A translation goes live beside its original, not before.
    const hidden = await term(
      `Quokka draft ${suffix}`,
      `quokka-draft-${suffix}`,
      {
        shortDefinition: `A term nobody has published yet ${suffix}.`,
      },
    );
    const hiddenTranslations = `/api/admin/glossary/${hidden.id}/translations`;
    const hiddenDraft = await ok(
      await call("POST", hiddenTranslations, cookie, { language: "fr" }),
      201,
    );
    await ok(
      await call("PATCH", `${hiddenTranslations}/fr`, cookie, {
        name: `Brouillon quokka ${suffix}`,
        baseUpdatedAt: hiddenDraft.updatedAt,
      }),
    );
    assert.equal(
      (await call("POST", `${hiddenTranslations}/fr/publish`, cookie)).status,
      409,
    );

    // Not public until published.
    const frIndex = "/api/glossary?language=fr";
    const frMargin = `/api/glossary/${marginSlug}?language=fr`;
    assert.equal((await call("GET", frMargin)).status, 404);
    const published = await ok(
      await call("POST", `${translations}/fr/publish`, cookie, {
        baseUpdatedAt: edited.updatedAt,
      }),
    );
    assert.equal(published.status, "published");
    assert.equal(published.hasUnpublishedChanges, false);

    // The term under the prefix, in French, with the original's alternates.
    const french = await ok(await call("GET", frMargin));
    assert.equal(french.language, "fr");
    assert.equal(french.term.slug, marginSlug);
    assert.equal(french.term.name, frenchName);
    assert.deepEqual(french.term.aliases, [`MQ${suffix.toUpperCase()}`]);
    assert.match(french.term.body, /Comment la calculer/);
    assert.deepEqual(french.alternates, [
      { language: "en", path: `/glossary/${marginSlug}`, isDefault: true },
      { language: "fr", path: `/fr/glossary/${marginSlug}`, isDefault: false },
    ]);
    const english = await ok(await call("GET", `/api/glossary/${marginSlug}`));
    assert.equal(english.term.name, margin.name);
    assert.deepEqual(english.alternates, french.alternates);
    // Offered but not translated, not offered, or a term with no French
    // translation published: a 404.
    for (const path of [
      `/api/glossary/${marginSlug}?language=de`,
      `/api/glossary/${marginSlug}?language=es`,
      `/api/glossary/${churnSlug}?language=fr`,
      "/api/glossary?language=es",
    ])
      assert.equal((await call("GET", path)).status, 404, path);

    // The French index lists only terms translated into French, in French.
    const frenchIndex = await ok(await call("GET", frIndex));
    assert.equal(frenchIndex.language, "fr");
    const ours = (frenchIndex.terms as Linked[]).filter((item) =>
      item.slug.endsWith(suffix),
    );
    assert.deepEqual(
      ours.map((item) => [item.slug, item.name]),
      [[marginSlug, frenchName]],
    );
    assert.ok(
      frenchIndex.alternates.some(
        (item: { language: string; path: string }) =>
          item.language === "fr" && item.path === "/fr/glossary",
      ),
    );
    // A search finds a French alias.
    const searched = await ok(
      await call("GET", `${frIndex}&q=${encodeURIComponent(`mq${suffix}`)}`),
    );
    assert.equal(searched.terms[0]?.slug, marginSlug);

    // The churn term in French: its explanation links the margin term's
    // French page, and its related term is in French too.
    const churnEdited = await ok(
      await call("PATCH", `${churnTranslations}/fr`, cookie, {
        name: `Attrition quokka ${suffix}`,
        shortDefinition: `La vitesse à laquelle les quokkas partent ${suffix}.`,
        body: `## En bref\n\nL'attrition mange la marge quokka ${suffix}.`,
        baseUpdatedAt: churnDraft.updatedAt,
      }),
    );
    await ok(
      await call("POST", `${churnTranslations}/fr/publish`, cookie, {
        baseUpdatedAt: churnEdited.updatedAt,
      }),
    );
    const frenchChurn = await ok(
      await call("GET", `/api/glossary/${churnSlug}?language=fr`),
    );
    assert.deepEqual(
      (frenchChurn.terms as Linked[]).map((item) => [
        item.slug,
        item.name,
        item.language,
      ]),
      [[marginSlug, frenchName, "fr"]],
    );
    assert.equal(frenchChurn.related[0]?.slug, marginSlug);
    assert.equal(frenchChurn.related[0]?.name, frenchName);
    // A–Z within the language: "Attrition" before "Marge".
    assert.equal(frenchChurn.next?.slug, marginSlug);
    // The English page still links the English term (and the template's
    // Churn rate, when another test installed it).
    const englishChurn = await ok(
      await call("GET", `/api/glossary/${churnSlug}`),
    );
    assert.deepEqual(
      (englishChurn.terms as Linked[])
        .filter((item) => item.slug.endsWith(suffix))
        .map((item) => [item.slug, item.language]),
      [[marginSlug, undefined]],
    );
    // The linker's list per language.
    const frLinks = await ok(
      await call("GET", "/api/glossary-links?language=fr"),
    );
    const frOurs = (frLinks.terms as Linked[]).filter((item) =>
      item.slug.endsWith(suffix),
    );
    assert.deepEqual(frOurs.map((item) => item.language).sort(), ["fr", "fr"]);
    // A language the site doesn't offer has no terms; a code that isn't a
    // language at all is a 404.
    const esLinks = await ok(
      await call("GET", "/api/glossary-links?language=es"),
    );
    assert.equal(
      (esLinks.terms as Linked[]).some((item) => item.slug.endsWith(suffix)),
      false,
    );
    assert.equal(
      (await call("GET", "/api/glossary-links?language=zz")).status,
      404,
    );

    // A translated answer links the terms translated into its language.
    const answer = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `What eats a quokka's margin ${suffix}?`,
        slug: `quokka-answer-${suffix}`,
      }),
      201,
    );
    answerIds.push(answer.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${answer.id}`, cookie, {
        shortAnswer: "Mostly the cost of the grass it sells.",
        body: `## In short\n\nWatch your quokka margin ${suffix} each month.`,
      }),
    );
    await ok(
      await call("POST", `/api/admin/answers/${answer.id}/publish`, cookie),
    );
    const answerTranslations = `/api/admin/answers/${answer.id}/translations`;
    const answerDraft = await ok(
      await call("POST", answerTranslations, cookie, { language: "fr" }),
      201,
    );
    const answerEdited = await ok(
      await call("PATCH", `${answerTranslations}/fr`, cookie, {
        question: `Qu'est-ce qui mange la marge d'un quokka ${suffix} ?`,
        shortAnswer: "Surtout le coût de l'herbe qu'il vend.",
        body: `## En bref\n\nSurveillez votre marge quokka ${suffix} chaque mois.`,
        baseUpdatedAt: answerDraft.updatedAt,
      }),
    );
    await ok(
      await call("POST", `${answerTranslations}/fr/publish`, cookie, {
        baseUpdatedAt: answerEdited.updatedAt,
      }),
    );
    const frenchAnswer = await ok(
      await call("GET", `/api/answers/quokka-answer-${suffix}?language=fr`),
    );
    assert.deepEqual(
      (frenchAnswer.terms as Linked[]).map((item) => [
        item.slug,
        item.name,
        item.language,
      ]),
      [[marginSlug, frenchName, "fr"]],
    );
    const englishAnswer = await ok(
      await call("GET", `/api/answers/quokka-answer-${suffix}`),
    );
    assert.deepEqual(
      (englishAnswer.terms as Linked[]).map((item) => [
        item.slug,
        item.language,
      ]),
      [[marginSlug, undefined]],
    );
    // The French term page lists the answer, in French, once it's related.
    await ok(
      await call("PATCH", `/api/admin/glossary/${margin.id}`, cookie, {
        relatedAnswerIds: [answer.id],
      }),
    );
    const withAnswer = await ok(await call("GET", frMargin));
    assert.deepEqual(
      withAnswer.answers.map(
        (item: { slug: string; question: string }) => item.question,
      ),
      [`Qu'est-ce qui mange la marge d'un quokka ${suffix} ?`],
    );

    // The sitemap lists each language's index and terms, naming the others.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    for (const loc of [
      `<loc>http://localhost:4300/fr/glossary/${marginSlug}</loc>`,
      `<loc>http://localhost:4300/fr/glossary/${churnSlug}</loc>`,
      "<loc>http://localhost:4300/fr/glossary</loc>",
      `<xhtml:link rel="alternate" hreflang="fr" href="http://localhost:4300/fr/glossary/${marginSlug}"/>`,
      `<xhtml:link rel="alternate" hreflang="x-default" href="http://localhost:4300/glossary/${marginSlug}"/>`,
    ])
      assert.ok(sitemap.includes(loc), loc);
    assert.equal(
      sitemap.includes(`/fr/glossary/quokka-draft-${suffix}`),
      false,
      "a draft's translation stays out",
    );
    const llms = await (await call("GET", "/llms-full.txt")).text();
    assert.ok(llms.includes(frenchName), "the llms file has the translation");

    // The original changing flags the translation as behind it.
    const original = await ok(
      await call("GET", `/api/admin/glossary/${margin.id}`, cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/glossary/${margin.id}`, cookie, {
        shortDefinition: `What a quokka keeps from each sale after its costs ${suffix}.`,
        baseUpdatedAt: original.updatedAt,
      }),
    );
    const listed = await ok(await call("GET", translations, cookie));
    assert.deepEqual(listed.languages, ["fr", "de"]);
    const flagged = listed.translations.find(
      (item: { language: string }) => item.language === "fr",
    );
    assert.deepEqual(flagged.outdated, ["shortDefinition"]);
    const current = await ok(await call("GET", `${translations}/fr`, cookie));
    assert.equal(current.original.shortDefinition.includes("costs"), true);
    const marked = await ok(
      await call("PATCH", `${translations}/fr`, cookie, {
        upToDate: true,
        baseUpdatedAt: current.updatedAt,
      }),
    );
    assert.deepEqual(marked.outdated, []);

    // An agent translates the churn term into German. Off until an admin
    // turns it on; viewers never get the writer.
    const read = await run("get_glossary_term_text", {
      path: `http://localhost:4300/fr/glossary/${churnSlug}`,
      language: "de",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const text = read.body.result;
    assert.equal(text.term.id, churn.id);
    assert.equal(text.translation, null);
    assert.equal(text.baseUpdatedAt, null);
    assert.deepEqual(
      text.fields.map((field: { key: string }) => field.key),
      ["name", "aliases", "shortDefinition", "body"],
    );
    const save = (input: object, baseUpdatedAt: string | null, as = cookie) =>
      run(
        saveTool,
        { termId: churn.id, language: "de", ...input, baseUpdatedAt },
        as,
      );
    assert.equal(
      (await save({ name: `Quokka-Abwanderung ${suffix}` }, null)).status,
      404,
    );
    await ok(
      await call("PATCH", `/api/admin/agent-tools/${saveTool}`, cookie, {
        mode: "on",
      }),
    );
    assert.equal(
      (
        await save(
          { name: `Quokka-Abwanderung ${suffix}` },
          null,
          viewer.cookie,
        )
      ).status,
      403,
    );
    // A link the original doesn't have is refused.
    const relinked = await save(
      { body: "## Kurz\n\nSiehe [Preise](/de/pricing)." },
      null,
    );
    assert.equal(relinked.status, 400);
    assert.match(relinked.body.error.message, /\/de\/pricing/);
    const written = await save(
      {
        name: `Quokka-Abwanderung ${suffix}`,
        shortDefinition: `Wie schnell Quokkas jeden Monat gehen ${suffix}.`,
      },
      null,
    );
    assert.equal(written.status, 200, JSON.stringify(written.body));
    assert.equal(written.body.result.translation.status, "draft");
    assert.equal(written.body.result.translation.draftedByAgent, true);
    assert.match(written.body.result.message, /Nothing is published/);
    assert.equal(
      (await call("GET", `/api/glossary/${churnSlug}?language=de`)).status,
      404,
    );
    // A save from an older read is a conflict.
    const conflict = await save({ body: "Kurz." }, null);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, "CONFLICT");
    // An agent's draft is published only from the version a person saw.
    const germanTranslations = `${churnTranslations}/de`;
    const unseen = await call("POST", `${germanTranslations}/publish`, cookie);
    assert.equal(unseen.status, 409);
    const reviewed = await ok(await call("GET", germanTranslations, cookie));
    assert.equal(reviewed.draftedByAgent, true);
    await ok(
      await call("POST", `${germanTranslations}/publish`, cookie, {
        baseUpdatedAt: reviewed.updatedAt,
      }),
    );
    const german = await ok(
      await call("GET", `/api/glossary/${churnSlug}?language=de`),
    );
    assert.equal(german.term.name, `Quokka-Abwanderung ${suffix}`);
    // The margin term has no German translation: not related in German.
    assert.equal(
      german.related.some((item: Linked) => item.slug === marginSlug),
      false,
    );

    // Unpublished: a 404 again, and the French churn page stops linking it.
    await ok(await call("POST", `${translations}/fr/unpublish`, cookie));
    assert.equal((await call("GET", frMargin)).status, 404);
    const unlinked = await ok(
      await call("GET", `/api/glossary/${churnSlug}?language=fr`),
    );
    assert.deepEqual(unlinked.terms, []);
    // Deleted: its names are free for another term in French.
    assert.equal(
      (await call("DELETE", `${translations}/fr`, cookie)).status,
      204,
    );
    const renamed = await ok(
      await call("GET", `${churnTranslations}/fr`, cookie),
    );
    await ok(
      await call("PATCH", `${churnTranslations}/fr`, cookie, {
        aliases: [`MQ${suffix.toUpperCase()}`],
        baseUpdatedAt: renamed.updatedAt,
      }),
    );

    // Every write is in the log.
    const audit = await ok(
      await call(
        "GET",
        `/api/admin/audit?targetId=${margin.id}&pageSize=50`,
        cookie,
      ),
    );
    const actions = (audit.entries as AuditEntry[]).map(
      (entry) => entry.action,
    );
    for (const action of [
      "glossary.translation_created",
      "glossary.translation_updated",
      "glossary.translation_published",
      "glossary.translation_unpublished",
      "glossary.translation_deleted",
    ])
      assert.ok(actions.includes(action), action);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, saveTool));
    await db.delete(schema.siteSettings);
    if (settings.length) await db.insert(schema.siteSettings).values(settings);
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    await db
      .delete(schema.glossaryTerms)
      .where(like(schema.glossaryTerms.slug, `%${suffix}%`));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
