/*
 * Translated posts and recommendations (PRD 100, part C2) against a real
 * database: a post's translation (admin only, audited), an agent drafting
 * it through get_post_text and save_post_translation, publishing, the
 * post at /<language>/newsletter/<slug> with its paid part still behind
 * the lock, the archive and sitemap in the language; and recommendations
 * (https only, at most a dozen, in order) with clicks counted for people,
 * not link scanners.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  newsletterPageSlugs,
  recommendationLimits,
  type SiteNewsletter,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("translated posts and recommendations", {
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
  const postIds: string[] = [];
  const settingsBefore = await db.select().from(schema.siteSettings);
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        Object.values(newsletterPageSlugs) as string[],
      ),
    );
  const recommendationsBefore = await db
    .select({ id: schema.newsletterRecommendations.id })
    .from(schema.newsletterRecommendations);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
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
    return response.json();
  }
  const page = async (path: string, cookie?: string) =>
    call("GET", `/api/pages?path=${encodeURIComponent(path)}`, cookie);

  try {
    const admin = await signup("reach-admin");
    const member = await signup("reach-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    await ok(
      await call("PUT", "/api/admin/site/languages", admin.cookie, {
        defaultLanguage: "en",
        languages: ["fr", "de"],
      }),
    );
    await ok(await call("POST", "/api/admin/newsletter/pages", admin.cookie));

    // A web post with a paywall break: signed-in members read below it.
    const created = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `Annual plans ${suffix}`,
      }),
      201,
    );
    postIds.push(created.id);
    const slug = created.slug as string;
    const edited = await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        {
          baseUpdatedAt: created.updatedAt,
          delivery: "web",
          subtitle: "What a third of new customers chose",
          body: "We put an annual plan on the page. See [the plans](/pricing).",
          paidBody: `Members-only numbers ${suffix}: 34% chose annual.`,
          access: { rule: { signedIn: true }, paywall: null },
        },
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/newsletter/posts/${created.id}/publish`,
        admin.cookie,
      ),
    );
    const translations = `/api/admin/newsletter/posts/${created.id}/translations`;

    // Admin only, on the server.
    for (const [method, path, body] of [
      ["GET", translations],
      ["GET", `${translations}/fr`],
      ["PUT", `${translations}/fr`, { fields: { title: "x" } }],
      ["POST", `${translations}/fr/publish`, {}],
      ["DELETE", `${translations}/fr`],
      ["GET", "/api/admin/newsletter/recommendations"],
      [
        "POST",
        "/api/admin/newsletter/recommendations",
        { name: "x", url: "https://example.com" },
      ],
    ] as const) {
      assert.equal(
        (await call(method, path, undefined, body)).status,
        401,
        `${method} ${path} signed out`,
      );
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path} as a member`,
      );
    }

    const listed = await ok(await call("GET", translations, admin.cookie));
    assert.equal(listed.defaultLanguage, "en");
    assert.deepEqual(listed.languages, ["fr", "de"]);
    assert.deepEqual(listed.translations, []);
    // A language the site doesn't have is refused.
    assert.equal(
      (await call("GET", `${translations}/es`, admin.cookie)).status,
      400,
    );
    // Not translated yet: no page in French.
    assert.equal((await page(`/fr/newsletter/${slug}`)).status, 404);

    // An agent drafts the French copy. No model is called.
    const tool = async (name: string, input: unknown) => {
      const response = await call(
        "POST",
        `/api/agent/tools/${name}`,
        admin.cookie,
        { input },
      );
      return { status: response.status, body: await response.json() };
    };
    const read = await tool("get_post_text", {
      postId: created.id,
      language: "fr",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const text = read.body.result;
    const keys = text.fields.map((field: { key: string }) => field.key);
    for (const key of ["title", "subtitle", "body", "paidBody"])
      assert.ok(keys.includes(key), key);
    assert.equal(text.status, "draft");
    assert.equal(text.translated, 0);
    assert.match(text.editor, /panel=translations&language=fr/);
    type Field = { key: string; text: string };
    const save = (fields: Field[], baseUpdatedAt?: string) =>
      tool("save_post_translation", {
        postId: created.id,
        language: "fr",
        fields,
        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      });
    // Off until an admin turns it on, like every tool that writes.
    assert.equal((await save([{ key: "title", text: "x" }])).status, 404);
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/save_post_translation",
        admin.cookie,
        { mode: "on" },
      ),
    );
    // A link the post doesn't have is refused.
    const linked = await save([
      { key: "body", text: "Voir [ici](https://elsewhere.example.net/)." },
    ]);
    assert.equal(linked.status, 400, JSON.stringify(linked.body));
    const saved = await save(
      [
        { key: "title", text: `Les forfaits annuels ${suffix}` },
        { key: "subtitle", text: "Ce qu'un tiers des clients a choisi" },
        {
          key: "body",
          text: "Nous avons ajouté un forfait annuel. Voir [les forfaits](/pricing).",
        },
        { key: "paidBody", text: `Chiffres réservés ${suffix} : 34 %.` },
      ],
      text.baseUpdatedAt,
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.result.translation.status, "draft");
    assert.equal(saved.body.result.translation.translated, 4);

    // A person publishes an agent's draft from the editor, having seen it.
    const draft = await ok(
      await call("GET", `${translations}/fr`, admin.cookie),
    );
    assert.equal(draft.draftedByAgent, true);
    assert.equal(
      (await call("POST", `${translations}/fr/publish`, admin.cookie, {}))
        .status,
      409,
    );
    // A save from an older copy is refused.
    assert.equal(
      (
        await call("PUT", `${translations}/fr`, admin.cookie, {
          fields: { subtitle: "Plus ancien" },
          baseUpdatedAt: text.baseUpdatedAt,
        })
      ).status,
      409,
    );
    // The person tidies the subtitle, then publishes what they saw.
    const tidied = await ok(
      await call("PUT", `${translations}/fr`, admin.cookie, {
        fields: { subtitle: "Ce qu'un tiers des nouveaux clients a choisi" },
        baseUpdatedAt: draft.baseUpdatedAt,
      }),
    );
    assert.equal(tidied.draftedByAgent, false);
    const published = await ok(
      await call("POST", `${translations}/fr/publish`, admin.cookie, {
        baseUpdatedAt: tidied.baseUpdatedAt,
      }),
    );
    assert.equal(published.status, "published");
    assert.equal(published.path, `/fr/newsletter/${slug}`);

    // The post in French: a visitor reads the free part, never the paid
    // part, in either language.
    const anonymous = await page(`/fr/newsletter/${slug}`);
    assert.equal(anonymous.status, 200);
    const anonymousText = await anonymous.text();
    assert.ok(!anonymousText.includes(`Chiffres réservés ${suffix}`));
    assert.ok(!anonymousText.includes(`Members-only numbers ${suffix}`));
    const french = JSON.parse(anonymousText) as {
      language: string;
      paywalled?: boolean;
      newsletter: SiteNewsletter;
      alternates?: { language: string; path: string }[];
    };
    assert.equal(french.language, "fr");
    assert.equal(french.paywalled, true);
    assert.ok(french.newsletter.kind === "post");
    assert.equal(
      french.newsletter.post.title,
      `Les forfaits annuels ${suffix}`,
    );
    assert.equal(french.newsletter.post.paidBody, null);
    assert.ok(french.newsletter.post.sealed);
    assert.deepEqual(
      french.alternates?.map((each) => [each.language, each.path]),
      [
        ["en", `/newsletter/${slug}`],
        ["fr", `/fr/newsletter/${slug}`],
      ],
    );
    // A member passes the lock and reads the French paid part.
    const memberPage = (await (
      await page(`/fr/newsletter/${slug}`, member.cookie)
    ).json()) as { newsletter: SiteNewsletter };
    assert.ok(memberPage.newsletter.kind === "post");
    assert.equal(
      memberPage.newsletter.post.paidBody,
      `Chiffres réservés ${suffix} : 34 %.`,
    );
    // The default page names the French copy; German isn't published.
    const english = (await (await page(`/newsletter/${slug}`)).json()) as {
      alternates?: { language: string }[];
    };
    assert.deepEqual(
      english.alternates?.map((each) => each.language),
      ["en", "fr"],
    );
    assert.equal((await page(`/de/newsletter/${slug}`)).status, 404);

    // The archive in French: the card in French at its French address.
    const archive = await ok(
      await call("GET", `/api/newsletter/archive/fr?q=${suffix}`),
    );
    const card = archive.posts.find(
      (each: { slug: string }) => each.slug === slug,
    );
    assert.equal(card?.title, `Les forfaits annuels ${suffix}`);
    assert.equal(card?.path, `/fr/newsletter/${slug}`);
    assert.equal((await call("GET", "/api/newsletter/archive/es")).status, 404);
    const archivePage = (await (await page("/fr/newsletter")).json()) as {
      language: string;
      newsletter: SiteNewsletter;
      alternates?: { language: string; path: string }[];
    };
    assert.equal(archivePage.language, "fr");
    // The archive is in every site language, so each links to the others.
    const archiveIn = [
      ["en", "/newsletter"],
      ["fr", "/fr/newsletter"],
      ["de", "/de/newsletter"],
    ];
    assert.deepEqual(
      archivePage.alternates?.map((each) => [each.language, each.path]),
      archiveIn,
    );
    const englishArchive = (await (await page("/newsletter")).json()) as {
      alternates?: { language: string; path: string }[];
    };
    assert.deepEqual(
      englishArchive.alternates?.map((each) => [each.language, each.path]),
      archiveIn,
    );

    // The sitemap lists the French copy beside the original.
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(
      sitemap.includes(
        `<loc>http://localhost:4300/fr/newsletter/${slug}</loc>`,
      ),
      sitemap,
    );
    assert.ok(!sitemap.includes(`Chiffres réservés ${suffix}`));

    // The original changes: the French body is marked as behind it.
    await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        {
          baseUpdatedAt: (
            await ok(
              await call(
                "GET",
                `/api/admin/newsletter/posts/${created.id}`,
                admin.cookie,
              ),
            )
          ).updatedAt,
          body: `${edited.body} And it stuck.`,
        },
      ),
    );
    const behind = await ok(await call("GET", translations, admin.cookie));
    assert.deepEqual(behind.translations[0].outdated, ["body"]);

    // Unpublished, the French address goes; deleted, the translation goes.
    await ok(
      await call("POST", `${translations}/fr/unpublish`, admin.cookie, {}),
    );
    assert.equal((await page(`/fr/newsletter/${slug}`)).status, 404);
    await ok(await call("DELETE", `${translations}/fr`, admin.cookie));
    assert.deepEqual(
      (await ok(await call("GET", translations, admin.cookie))).translations,
      [],
    );

    // Two first saves at once: one wins, the other is saved after it or
    // refused as a change since, never an error.
    const together = await Promise.all(
      ["Jahrespläne", "Jahrespläne!"].map((title) =>
        call("PUT", `${translations}/de`, admin.cookie, {
          fields: { title },
          baseUpdatedAt: created.updatedAt,
        }),
      ),
    );
    for (const response of together)
      assert.ok([200, 409].includes(response.status), String(response.status));
    assert.ok(together.some((response) => response.status === 200));
    await ok(await call("DELETE", `${translations}/de`, admin.cookie));

    // Recommendations: https only.
    const recommendations = "/api/admin/newsletter/recommendations";
    assert.equal(
      (
        await call("POST", recommendations, admin.cookie, {
          name: "Plain",
          url: "http://plain.example.com",
        })
      ).status,
      400,
    );
    const first = await ok(
      await call("POST", recommendations, admin.cookie, {
        name: `Margin Notes ${suffix}`,
        url: "https://www.margin.example.com/subscribe",
        description: "One teardown a week.",
      }),
      201,
    );
    const second = await ok(
      await call("POST", recommendations, admin.cookie, {
        name: `Small Batch ${suffix}`,
        url: "https://smallbatch.example.org",
      }),
      201,
    );
    // Readers see no address and no counts: a link through this site.
    const shown = await ok(
      await call("GET", "/api/newsletter/recommendations"),
    );
    const reader = shown.recommendations.find(
      (each: { id: string }) => each.id === first.id,
    );
    assert.deepEqual(reader, {
      id: first.id,
      name: `Margin Notes ${suffix}`,
      description: "One teardown a week.",
      image: "",
      host: "margin.example.com",
      href: `/api/newsletter/recommendations/${first.id}/go`,
    });

    // Reordering takes every one, once.
    const ids = (
      await ok(await call("GET", recommendations, admin.cookie))
    ).recommendations.map((each: { id: string }) => each.id) as string[];
    assert.equal(
      (
        await call("POST", `${recommendations}/order`, admin.cookie, {
          ids: ids.slice(1),
        })
      ).status,
      409,
    );
    const reordered = await ok(
      await call("POST", `${recommendations}/order`, admin.cookie, {
        ids: [...ids].reverse(),
      }),
    );
    assert.deepEqual(
      reordered.recommendations.map((each: { id: string }) => each.id),
      [...ids].reverse(),
    );

    // A reader's click counts; a link scanner's, a prefetch and no browser
    // at all don't. Each goes on to the newsletter.
    const go = (headers: Record<string, string>) =>
      call(
        "GET",
        `/api/newsletter/recommendations/${first.id}/go`,
        undefined,
        undefined,
        headers,
      );
    const clicked = await go({ "user-agent": browser });
    assert.equal(clicked.status, 302);
    assert.equal(
      clicked.headers.get("location"),
      "https://www.margin.example.com/subscribe",
    );
    const uncounted: Record<string, string>[] = [
      { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
      { "user-agent": "" },
      { "user-agent": browser, "sec-purpose": "prefetch" },
    ];
    for (const headers of uncounted)
      assert.equal((await go(headers)).status, 302);
    const counted = (
      await ok(await call("GET", recommendations, admin.cookie))
    ).recommendations.find((each: { id: string }) => each.id === first.id);
    assert.equal(counted.clicks, 1);
    assert.equal(
      (
        await call(
          "GET",
          "/api/newsletter/recommendations/nope/go",
          undefined,
          undefined,
          { "user-agent": browser },
        )
      ).status,
      404,
    );

    // Changed, then removed.
    const changed = await ok(
      await call("PUT", `${recommendations}/${second.id}`, admin.cookie, {
        name: `Small Batch Letter ${suffix}`,
        url: "https://smallbatch.example.org",
      }),
    );
    assert.equal(changed.name, `Small Batch Letter ${suffix}`);
    await ok(
      await call("DELETE", `${recommendations}/${second.id}`, admin.cookie),
    );
    assert.equal(
      (await call("DELETE", `${recommendations}/${second.id}`, admin.cookie))
        .status,
      404,
    );

    // A dozen at most.
    const have = (await ok(await call("GET", recommendations, admin.cookie)))
      .recommendations.length as number;
    for (let n = have; n < recommendationLimits.count; n++)
      await ok(
        await call("POST", recommendations, admin.cookie, {
          name: `Filler ${n} ${suffix}`,
          url: `https://filler-${n}.example.com`,
        }),
        201,
      );
    assert.equal(
      (
        await call("POST", recommendations, admin.cookie, {
          name: `One too many ${suffix}`,
          url: "https://many.example.com",
        })
      ).status,
      400,
    );

    // Every change is in the audit log.
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          like(schema.auditLog.action, "newsletter.%"),
        ),
      );
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "newsletter.translation_saved",
      "newsletter.translation_published",
      "newsletter.translation_unpublished",
      "newsletter.translation_deleted",
      "newsletter.recommendation_created",
      "newsletter.recommendations_reordered",
      "newsletter.recommendation_updated",
      "newsletter.recommendation_deleted",
    ])
      assert.ok(actions.has(action), action);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "save_post_translation"));
    const kept = recommendationsBefore.map((row) => row.id);
    const added = await db
      .select({ id: schema.newsletterRecommendations.id })
      .from(schema.newsletterRecommendations);
    const extra = added.map((row) => row.id).filter((id) => !kept.includes(id));
    if (extra.length)
      await db
        .delete(schema.newsletterRecommendations)
        .where(inArray(schema.newsletterRecommendations.id, extra));
    if (postIds.length)
      await db
        .delete(schema.newsletterPosts)
        .where(inArray(schema.newsletterPosts.id, postIds));
    if (!pagesBefore.length)
      await db
        .delete(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(newsletterPageSlugs) as string[],
          ),
        );
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
