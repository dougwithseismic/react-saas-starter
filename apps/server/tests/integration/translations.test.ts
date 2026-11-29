/*
 * Localised site pages (PRD 54) against a real database: the site's
 * languages, a page's translations (admin only, each change audited), an
 * agent translating through get_page_text and save_page_translation, the
 * public `/<lang>/…` page with its alternates, and the sitemap.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("admins add languages, translate a page and publish it at its own address", {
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
  const pageIds: string[] = [];
  const before = await db.select().from(schema.siteSettings);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }

  try {
    const admin = await signup("l10n-admin");
    const member = await signup("l10n-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const slug = `pricing-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Pricing",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        description: "Plans for teams",
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const translations = `/api/admin/pages/${page.id}/translations`;

    // Admin only, on the server.
    for (const [method, path, body] of [
      ["GET", "/api/admin/site/languages"],
      [
        "PUT",
        "/api/admin/site/languages",
        { defaultLanguage: "en", languages: ["fr"] },
      ],
      ["GET", translations],
      ["POST", translations, { language: "fr" }],
      ["PATCH", `${translations}/fr`, { title: "x" }],
      ["POST", `${translations}/fr/publish`],
      ["DELETE", `${translations}/fr`],
    ] as const) {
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
    }

    // Languages: none to start with; a page's address can't be taken.
    await db.delete(schema.siteSettings);
    assert.deepEqual(
      await ok(await call("GET", "/api/admin/site/languages", admin.cookie)),
      { defaultLanguage: "en", languages: [], updatedAt: null },
    );
    const clash = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Danish",
        slug: "da",
      }),
      201,
    );
    pageIds.push(clash.id);
    const refused = await call(
      "PUT",
      "/api/admin/site/languages",
      admin.cookie,
      {
        defaultLanguage: "en",
        languages: ["da"],
      },
    );
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error.message, /\/da/);
    // Nor can an old address that answers 301: the redirect would hide the
    // language's pages.
    const moved = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Old Italian page",
        slug: `it/old-${suffix}`,
      }),
      201,
    );
    pageIds.push(moved.id);
    await ok(
      await call("POST", `/api/admin/pages/${moved.id}/publish`, admin.cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${moved.id}`, admin.cookie, {
        slug: `moved-${suffix}`,
      }),
    );
    const hidden = await call(
      "PUT",
      "/api/admin/site/languages",
      admin.cookie,
      {
        defaultLanguage: "en",
        languages: ["it"],
      },
    );
    assert.equal(hidden.status, 409);
    assert.match(
      (await hidden.json()).error.message,
      new RegExp(`/it/old-${suffix} redirects`),
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/site/languages", admin.cookie, {
          defaultLanguage: "en",
          languages: ["fr", "fr"],
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", "/api/admin/site/languages", admin.cookie, {
        defaultLanguage: "en",
        languages: ["fr", "de"],
      }),
    );
    assert.deepEqual(saved.languages, ["fr", "de"]);
    // The site settings answer doesn't carry the languages.
    const settings = await ok(
      await call("GET", "/api/admin/site/settings", admin.cookie),
    );
    assert.equal(settings.languages, undefined);
    // And a page can't take a language's address.
    assert.equal(
      (
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: "French",
          slug: "fr",
        })
      ).status,
      409,
    );

    // A translation starts as a copy of the page's draft.
    assert.equal(
      (await call("POST", translations, admin.cookie, { language: "es" }))
        .status,
      400,
    );
    assert.equal(
      (await call("POST", translations, admin.cookie, { language: "en" }))
        .status,
      400,
    );
    const draft = await ok(
      await call("POST", translations, admin.cookie, { language: "fr" }),
      201,
    );
    assert.equal(draft.title, "Pricing");
    assert.equal(draft.description, "Plans for teams");
    assert.equal(draft.status, "draft");
    assert.equal(
      (await call("POST", translations, admin.cookie, { language: "fr" }))
        .status,
      409,
    );
    const edited = await ok(
      await call("PATCH", `${translations}/fr`, admin.cookie, {
        title: "Tarifs",
        description: "Des formules pour les équipes",
      }),
    );
    assert.equal(edited.title, "Tarifs");
    assert.equal(
      (await call("PATCH", `${translations}/fr`, admin.cookie, {})).status,
      400,
    );

    // A draft has no public address.
    const publicPath = `/api/pages?path=${encodeURIComponent(`/fr/${slug}`)}`;
    assert.equal((await call("GET", publicPath)).status, 404);
    const published = await ok(
      await call("POST", `${translations}/fr/publish`, admin.cookie),
    );
    assert.equal(published.status, "published");
    assert.equal(published.hasUnpublishedChanges, false);
    const list = await ok(await call("GET", translations, admin.cookie));
    assert.deepEqual(
      list.translations.map((item: { language: string }) => item.language),
      ["fr"],
    );

    const french = await ok(await call("GET", publicPath));
    assert.equal(french.language, "fr");
    assert.equal(french.path, `/fr/${slug}`);
    assert.equal(french.page.title, "Tarifs");
    assert.equal(french.page.slug, slug);
    assert.deepEqual(french.experiments, []);
    assert.deepEqual(french.alternates, [
      { language: "en", path: `/${slug}`, isDefault: true },
      { language: "fr", path: `/fr/${slug}`, isDefault: false },
    ]);
    const english = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(`/${slug}`)}`),
    );
    // The default language is the page's `<html lang>`; the site page
    // remembers no language for checkout from it (see languages.spec.ts).
    assert.equal(english.language, "en");
    assert.equal(english.page.title, "Pricing");
    assert.deepEqual(english.alternates, french.alternates);
    // German is offered but this page isn't in it.
    assert.equal(
      (
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/de/${slug}`)}`,
        )
      ).status,
      404,
    );

    // The sitemap lists both languages, each naming the other.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.match(sitemap, /xmlns:xhtml=/);
    assert.ok(
      sitemap.includes(`<loc>http://localhost:4300/fr/${slug}</loc>`),
      sitemap,
    );
    assert.ok(
      sitemap.includes(
        `<xhtml:link rel="alternate" hreflang="fr" href="http://localhost:4300/fr/${slug}"/>`,
      ),
    );
    assert.ok(
      sitemap.includes(
        `<xhtml:link rel="alternate" hreflang="x-default" href="http://localhost:4300/${slug}"/>`,
      ),
    );

    // An agent translates (PRD 54): it reads the words with get_page_text
    // and saves the draft with save_page_translation. No model is called.
    const tool = async (name: string, input: unknown) => {
      const response = await call(
        "POST",
        `/api/agent/tools/${name}`,
        admin.cookie,
        { input },
      );
      return { status: response.status, body: await response.json() };
    };
    const linked = structuredClone(page.content);
    linked.intro.props.text =
      "See [our plans](/pricing) or https://example.com/help.";
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: linked,
      }),
    );
    const read = await tool("get_page_text", {
      path: `/de/${slug}`,
      language: "de",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const text = read.body.result;
    assert.equal(text.page.id, page.id);
    assert.equal(text.page.path, `/${slug}`);
    assert.deepEqual(text.language, { code: "de", name: "German" });
    assert.deepEqual(
      text.siteLanguages.map((language: { code: string }) => language.code),
      ["fr", "de"],
    );
    assert.equal(text.translation, null);
    assert.equal(text.baseUpdatedAt, null);
    assert.match(text.instructions, /Markdown link/);
    assert.deepEqual(
      text.fields.map((field: { key: string }) => field.key),
      ["@title", "@description", "heading:text", "intro:text", "cta:label"],
    );
    assert.deepEqual(text.fields[3], {
      key: "intro:text",
      label: "Text",
      text: "See [our plans](/pricing) or https://example.com/help.",
      translated: null,
    });
    type Field = { key: string; text: string };
    const save = (fields: Field[], baseUpdatedAt: string | null) =>
      tool("save_page_translation", {
        pageId: page.id,
        language: "de",
        fields,
        baseUpdatedAt,
      });
    // Off until an admin turns it on, like every tool that writes.
    assert.equal(
      (await save([{ key: "cta:label", text: "Los" }], null)).status,
      404,
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/save_page_translation",
        admin.cookie,
        { mode: "on" },
      ),
    );
    // Keys that aren't text on the page, and changed link addresses, are
    // refused by name.
    const unknown = await save([{ key: "cta:href", text: "/evil" }], null);
    assert.equal(unknown.status, 400);
    assert.match(unknown.body.error.message, /cta:href/);
    const relinked = await save(
      [
        {
          key: "intro:text",
          text: "Siehe [unsere Preise](/de/pricing) oder https://example.com/help.",
        },
      ],
      null,
    );
    assert.equal(relinked.status, 400);
    assert.match(relinked.body.error.message, /intro:text/);
    const written = await save(
      [
        { key: "@title", text: "Preise" },
        {
          key: "intro:text",
          text: "Siehe [unsere Preise](/pricing) oder https://example.com/help.",
        },
        { key: "cta:label", text: "Loslegen" },
      ],
      null,
    );
    assert.equal(written.status, 200, JSON.stringify(written.body));
    // The draft only: nothing is published.
    assert.equal(written.body.result.translation.status, "draft");
    assert.equal(
      (
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/de/${slug}`)}`,
        )
      ).status,
      404,
    );
    const stored = await ok(
      await call("GET", `${translations}/de`, admin.cookie),
    );
    assert.equal(stored.title, "Preise");
    assert.equal(stored.content.cta.props.label, "Loslegen");
    assert.equal(stored.content.cta.props.href, "/sign-up");
    // A save from an older read is a conflict.
    const stale = await save([{ key: "cta:label", text: "Los" }], null);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "CONFLICT");
    const again = (
      await tool("get_page_text", { pageId: page.id, language: "de" })
    ).body.result;
    assert.equal(again.baseUpdatedAt, stored.updatedAt);
    const field = (key: string) =>
      again.fields.find((entry: Field) => entry.key === key);
    assert.equal(field("cta:label").translated, "Loslegen");
    assert.equal(field("cta:label").text, "Get started");
    assert.equal(field("heading:text").translated, null);
    // A person editing meanwhile wins over the agent.
    await ok(
      await call("PATCH", `${translations}/de`, admin.cookie, {
        title: "Preise und Pläne",
      }),
    );
    assert.equal(
      (await save([{ key: "cta:label", text: "Los" }], again.baseUpdatedAt))
        .status,
      409,
    );
    // In Approval mode a save waits for an admin as a proposal.
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/save_page_translation",
        admin.cookie,
        { mode: "approval" },
      ),
    );
    const latest = (
      await tool("get_page_text", { pageId: page.id, language: "de" })
    ).body.result;
    const queued = await save(
      [{ key: "cta:label", text: "Jetzt starten" }],
      latest.baseUpdatedAt,
    );
    assert.equal(queued.status, 200);
    assert.equal(queued.body.result.status, "pending");
    assert.equal(
      (await ok(await call("GET", `${translations}/de`, admin.cookie))).content
        .cta.props.label,
      "Loslegen",
    );

    // Unpublishing takes the address down; deleting removes the translation.
    await ok(await call("POST", `${translations}/fr/unpublish`, admin.cookie));
    assert.equal((await call("GET", publicPath)).status, 404);
    await ok(await call("DELETE", `${translations}/fr`, admin.cookie), 204);
    assert.equal(
      (await call("GET", `${translations}/fr`, admin.cookie)).status,
      404,
    );

    // Every change is in the audit log, against the page.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "site.languages_updated",
            "page.translation_created",
            "page.translation_updated",
            "page.translation_published",
            "page.translation_unpublished",
            "page.translation_deleted",
          ]),
        ),
      );
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "site.languages_updated",
      "page.translation_created",
      "page.translation_updated",
      "page.translation_published",
      "page.translation_unpublished",
      "page.translation_deleted",
    ])
      assert.ok(actions.has(action), action);
    assert.ok(
      audited
        .filter((row) => row.action.startsWith("page."))
        .every((row) => row.targetId === page.id),
    );
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "save_page_translation"));
    await db.delete(schema.siteSettings);
    if (before.length) await db.insert(schema.siteSettings).values(before);
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length) {
      // The audit log is append-only; its rows stay.
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
