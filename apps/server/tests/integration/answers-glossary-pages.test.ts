import assert from "node:assert/strict";
import test from "node:test";
import {
  answerPageSlugs,
  glossaryPageSlugs,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * Answers & Glossary system pages in the Framer page designer (PRD 159,
 * part A), against a database:
 * - Until `answers/answer` / `glossary/term` is published, `/api/pages`
 *   returns 404 for `/answers/<slug>` and `/glossary/<slug>`.
 * - Once published, `/api/pages` returns the designed page filled with the
 *   published answer / term, glossary auto-link `terms`, paywall sealing on
 *   locked answers (never leaking body or sources), and published
 *   translations at `/<lang>/answers/<slug>` and `/<lang>/glossary/<slug>`.
 * - Draft answers and terms are never returned to visitors.
 * - Editor preview endpoints (`/api/admin/answers/page-preview` and
 *   `/api/admin/glossary/page-preview`) enforce the drafts rule (#356/#359):
 *   admins see published + drafts, content editors see published only (never
 *   drafts even when requested by slug), demo viewers get masked items and
 *   sample (`shown: null`), and members / signed-out users are refused.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("answers and glossary system pages: serving, paywall sealing, and drafts rule", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const answerIds: string[] = [];
  const termIds: string[] = [];
  const pageIds: string[] = [];
  const pagesBefore = await db
    .select()
    .from(schema.pages)
    .where(
      inArray(schema.pages.slug, [
        answerPageSlugs.answer,
        glossaryPageSlugs.term,
      ]),
    );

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
  async function signup(name: string, role?: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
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
    return { cookie, id: result.user.id as string };
  }

  try {
    const admin = await signup("ag-admin", "admin");
    const editor = await signup("ag-editor", "content-editor");
    const viewer = await signup("ag-viewer", "viewer");
    const member = await signup("ag-member");

    // Seed one published term, one draft term, one published answer
    // (mentioning the published term for glossary auto-linking!), one draft
    // answer, and one locked published answer.
    const liveTerm = await ok(
      await call("POST", "/api/admin/glossary", admin.cookie, {
        name: `Retention Metric ${suffix}`,
        slug: `retention-metric-${suffix}`,
      }),
      201,
    );
    termIds.push(liveTerm.id);
    await ok(
      await call("PATCH", `/api/admin/glossary/${liveTerm.id}`, admin.cookie, {
        aliases: [`RM${suffix}`],
        shortDefinition:
          "The percentage of recurring customers who stay subscribed over a given billing period.",
        body: "## Why it matters\n\nHigher retention compounds subscription growth.",
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/glossary/${liveTerm.id}/publish`,
        admin.cookie,
        {},
      ),
    );

    const draftTerm = await ok(
      await call("POST", "/api/admin/glossary", admin.cookie, {
        name: `Secret Term ${suffix}`,
        slug: `secret-term-${suffix}`,
      }),
      201,
    );
    termIds.push(draftTerm.id);

    const liveAnswer = await ok(
      await call("POST", "/api/admin/answers", admin.cookie, {
        question: `How do you measure Retention Metric ${suffix}?`,
        slug: `measure-retention-${suffix}`,
      }),
      201,
    );
    answerIds.push(liveAnswer.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${liveAnswer.id}`, admin.cookie, {
        shortAnswer:
          "Track cohort retention by dividing retained paying customers at the end of the month by the cohort size at the start of the month.",
        body: `## Tracking Retention Metric ${suffix}\n\nMeasure Retention Metric ${suffix} monthly across cohorts so churn spikes surface early.`,
        sources: [{ title: "Metrics Guide", url: "https://example.com/guide" }],
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/answers/${liveAnswer.id}/publish`,
        admin.cookie,
        {},
      ),
    );

    const draftAnswer = await ok(
      await call("POST", "/api/admin/answers", admin.cookie, {
        question: `Unpublished secret question ${suffix}?`,
        slug: `secret-answer-${suffix}`,
      }),
      201,
    );
    answerIds.push(draftAnswer.id);

    const lockedAnswer = await ok(
      await call("POST", "/api/admin/answers", admin.cookie, {
        question: `Members-only playbook ${suffix}?`,
        slug: `locked-answer-${suffix}`,
      }),
      201,
    );
    answerIds.push(lockedAnswer.id);
    await ok(
      await call(
        "PATCH",
        `/api/admin/answers/${lockedAnswer.id}`,
        admin.cookie,
        {
          shortAnswer:
            "This short answer is always public so search engines and assistants can quote the direct summary before the paywall.",
          body: "## Secret explanation\n\nThis secret body must stay sealed on the server.",
          sources: [
            { title: "Private Source", url: "https://example.com/private" },
          ],
        },
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/answers/${lockedAnswer.id}/publish`,
        admin.cookie,
        {},
      ),
    );
    await ok(
      await call(
        "PUT",
        `/api/admin/answers/${lockedAnswer.id}/access`,
        admin.cookie,
        { access: { rule: { paid: true }, paywall: null } },
      ),
    );

    // Ensure system pages are unpublished first (remove if pre-existing).
    await db
      .delete(schema.pages)
      .where(
        inArray(schema.pages.slug, [
          answerPageSlugs.answer,
          glossaryPageSlugs.term,
        ]),
      );

    // Before system pages are published: /api/pages returns 404 (so web falls
    // back cleanly to AnswerView / TermView).
    assert.equal(
      (await call("GET", `/api/pages?path=/answers/${liveAnswer.slug}`)).status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/pages?path=/glossary/${liveTerm.slug}`)).status,
      404,
    );

    // Insert and publish the template's Answer and Glossary term system pages.
    for (const slug of [answerPageSlugs.answer, glossaryPageSlugs.term]) {
      const tpl = siteTemplate.find((item) => item.slug === slug);
      assert.ok(tpl, `missing template page ${slug}`);
      const content = templateContent(tpl);
      const id = crypto.randomUUID();
      const now = new Date();
      await db.insert(schema.pages).values({
        id,
        slug: tpl.slug,
        title: tpl.title,
        description: tpl.description,
        content,
        published: {
          title: tpl.title,
          description: tpl.description,
          content,
        },
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      pageIds.push(id);
    }

    // Published answer renders through /api/pages with answer data + glossary terms!
    const liveAnswerPage = await ok(
      await call("GET", `/api/pages?path=/answers/${liveAnswer.slug}`),
    );
    assert.equal(liveAnswerPage.page.slug, answerPageSlugs.answer);
    assert.equal(liveAnswerPage.path, `/answers/${liveAnswer.slug}`);
    assert.equal(liveAnswerPage.answer.answer.question, liveAnswer.question);
    assert.equal(liveAnswerPage.answer.answer.sources.length, 1);
    assert.ok(
      liveAnswerPage.terms?.some(
        (term: { slug: string }) => term.slug === liveTerm.slug,
      ),
      "answer page includes mentioned glossary terms for auto-linking",
    );

    // Draft answer stays 404 on public /api/pages.
    assert.equal(
      (await call("GET", `/api/pages?path=/answers/${draftAnswer.slug}`))
        .status,
      404,
    );

    // Locked answer stays sealed on /api/pages (body empty, sources empty, Vary: Cookie).
    const lockedRes = await call(
      "GET",
      `/api/pages?path=/answers/${lockedAnswer.slug}`,
    );
    assert.equal(lockedRes.status, 200);
    assert.match(lockedRes.headers.get("vary") ?? "", /Cookie/i);
    const lockedBody = (await lockedRes.json()) as Json;
    assert.equal(lockedBody.paywalled, true);
    assert.equal(lockedBody.answer.answer.body, "");
    assert.deepEqual(lockedBody.answer.answer.sources, []);
    assert.ok(lockedBody.answer.sealed);

    // Published glossary term renders through /api/pages with term data.
    const liveTermPage = await ok(
      await call("GET", `/api/pages?path=/glossary/${liveTerm.slug}`),
    );
    assert.equal(liveTermPage.page.slug, glossaryPageSlugs.term);
    assert.equal(liveTermPage.path, `/glossary/${liveTerm.slug}`);
    assert.equal(liveTermPage.term.term.name, liveTerm.name);
    assert.deepEqual(liveTermPage.term.term.aliases, [`RM${suffix}`]);

    // Draft glossary term stays 404 on public /api/pages.
    assert.equal(
      (await call("GET", `/api/pages?path=/glossary/${draftTerm.slug}`)).status,
      404,
    );

    // --- Editor preview endpoints & drafts rule (#356/#359) ---
    // Signed out → 401; plain member → 403.
    assert.equal(
      (await call("GET", "/api/admin/answers/page-preview")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/glossary/page-preview")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/answers/page-preview", member.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/glossary/page-preview", member.cookie))
        .status,
      403,
    );

    // Admin sees published + draft answers and can preview a draft (marked preview: true).
    const adminAnswerPreview = await ok(
      await call(
        "GET",
        `/api/admin/answers/page-preview?answer=${draftAnswer.slug}`,
        admin.cookie,
      ),
    );
    assert.ok(
      adminAnswerPreview.items.some(
        (item: { slug: string }) => item.slug === draftAnswer.slug,
      ),
    );
    assert.equal(adminAnswerPreview.shown.answer.slug, draftAnswer.slug);
    assert.equal(adminAnswerPreview.shown.preview, true);

    // Content editor sees published answers ONLY — requesting a draft by slug never returns it!
    const editorAnswerPreview = await ok(
      await call(
        "GET",
        `/api/admin/answers/page-preview?answer=${draftAnswer.slug}`,
        editor.cookie,
      ),
    );
    assert.equal(
      editorAnswerPreview.items.some(
        (item: { status: string }) => item.status !== "published",
      ),
      false,
    );
    assert.notEqual(editorAnswerPreview.shown?.answer.slug, draftAnswer.slug);

    // Demo viewer gets masked items and shown: null (never real content or drafts).
    const viewerAnswerPreview = await ok(
      await call(
        "GET",
        `/api/admin/answers/page-preview?answer=${liveAnswer.slug}`,
        viewer.cookie,
      ),
    );
    assert.equal(viewerAnswerPreview.shown, null);
    assert.equal(
      viewerAnswerPreview.items.some((item: { question: string }) =>
        item.question.includes(suffix),
      ),
      false,
    );

    // Admin sees published + draft glossary terms and can preview a draft.
    const adminTermPreview = await ok(
      await call(
        "GET",
        `/api/admin/glossary/page-preview?term=${draftTerm.slug}`,
        admin.cookie,
      ),
    );
    assert.ok(
      adminTermPreview.items.some(
        (item: { slug: string }) => item.slug === draftTerm.slug,
      ),
    );
    assert.equal(adminTermPreview.shown.term.slug, draftTerm.slug);
    assert.equal(adminTermPreview.shown.preview, true);

    // Content editor sees published glossary terms ONLY.
    const editorTermPreview = await ok(
      await call(
        "GET",
        `/api/admin/glossary/page-preview?term=${draftTerm.slug}`,
        editor.cookie,
      ),
    );
    assert.equal(
      editorTermPreview.items.some(
        (item: { status: string }) => item.status !== "published",
      ),
      false,
    );
    assert.notEqual(editorTermPreview.shown?.term.slug, draftTerm.slug);

    // Demo viewer gets masked glossary items and shown: null.
    const viewerTermPreview = await ok(
      await call(
        "GET",
        `/api/admin/glossary/page-preview?term=${liveTerm.slug}`,
        viewer.cookie,
      ),
    );
    assert.equal(viewerTermPreview.shown, null);
    assert.equal(
      viewerTermPreview.items.some((item: { name: string }) =>
        item.name.includes(suffix),
      ),
      false,
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (pagesBefore.length)
      await db.insert(schema.pages).values(pagesBefore).onConflictDoNothing();
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    if (termIds.length)
      await db
        .delete(schema.glossaryTerms)
        .where(inArray(schema.glossaryTerms.id, termIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
