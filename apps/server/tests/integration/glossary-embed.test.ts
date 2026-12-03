/*
 * Term of the day and the embed card (PRD 96, part B) against a real
 * database: the day's term is the same all day and walks a topic's terms;
 * the embed is a published term's card as HTML with no script, every value
 * escaped, that any site may frame, while every other address keeps
 * X-Frame-Options SAMEORIGIN; drafts and unknown terms are a 404 page; and
 * one address can't ask for it without limit.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dayNumber, termOfTheDay } from "@repo/contracts";
import { createDatabase, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  embedPolicy,
  glossaryEmbedRoutes,
} from "../../src/modules/glossary/embed.js";
import { createGlossary } from "../../src/modules/glossary/service.js";
import { testIp } from "./client-ip.js";

test("term of the day and the embed card", {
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
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) =>
    String.fromCharCode(97 + (n % 26)),
  ).join("");
  const get = (path: string, address = testIp()) =>
    app.request(path, { headers: { [CLIENT_IP_HEADER]: address } });

  try {
    // Three published terms in a topic of their own, a draft in it and in
    // a second topic, and a published term whose name is markup.
    const topic = { id: `topic_${suffix}`, slug: `embed-${suffix}` };
    const draftsOnly = { id: `topic_d_${suffix}`, slug: `drafts-${suffix}` };
    await db.insert(schema.topics).values([
      { ...topic, name: `Embed ${suffix}` },
      { ...draftsOnly, name: `Drafts ${suffix}` },
    ]);
    const published = new Date("2026-11-01T00:00:00Z");
    const term = (
      key: string,
      name: string,
      status: "published" | "draft" = "published",
    ) => ({
      id: `term_${key}_${suffix}`,
      slug: `${key}-${suffix}`,
      name,
      aliases: [`${key.toUpperCase()} ${suffix}`],
      shortDefinition: `${name} explained in one plain sentence for the embed card.`,
      status,
      publishedAt: status === "published" ? published : null,
    });
    const live = [
      term("quokka-rate", `Quokka rate ${suffix}`),
      term("wombat-ratio", `Wombat ratio ${suffix}`),
      term("numbat-index", `Numbat index ${suffix}`),
    ];
    const draft = term("bilby-share", `Bilby share ${suffix}`, "draft");
    const markup = term(
      "markup",
      `<script>alert("x")</script> & "quotes" ${suffix}`,
    );
    await db.insert(schema.glossaryTerms).values([...live, draft, markup]);
    await db.insert(schema.glossaryTermTopics).values([
      ...live.map((item, position) => ({
        termId: item.id,
        topicId: topic.id,
        position,
      })),
      { termId: draft.id, topicId: topic.id, position: 0 },
      { termId: draft.id, topicId: draftsOnly.id, position: 0 },
    ]);
    const forTopic = (day: string) =>
      termOfTheDay(
        live.map((item) => ({
          id: item.id,
          slug: item.slug,
          topics: [{ slug: topic.slug }],
        })),
        dayNumber(day),
      )?.slug;

    /* Term of the day -------------------------------------------------- */

    // On a fixed clock and time zone: the same term all day, the next one
    // tomorrow, and every term of the topic in three days.
    let clock = new Date("2026-12-03T09:00:00Z");
    let zone = "UTC";
    const glossary = createGlossary(db);
    const fixed = glossaryEmbedRoutes(glossary, {
      origin: env.APP_ORIGIN,
      site: async () => ({ name: "Quokka Co", timeZone: zone, language: "en" }),
      now: () => clock,
      limit: { limit: 3, windowMs: 60_000 },
    });
    const today = async (query = `?topic=${topic.slug}`) => {
      const response = await fixed.request(`/glossary-today${query}`);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(
        response.headers.get("cache-control"),
        "public, max-age=300",
      );
      return response.json();
    };
    const morning = await today();
    assert.equal(morning.date, "2026-12-03");
    assert.equal(morning.term.slug, forTopic("2026-12-03"));
    assert.deepEqual(Object.keys(morning.term).sort(), [
      "aliases",
      "name",
      "shortDefinition",
      "slug",
      "topics",
    ]);
    assert.deepEqual(morning.term.topics, [
      { slug: topic.slug, name: `Embed ${suffix}` },
    ]);
    clock = new Date("2026-12-03T23:59:00Z");
    assert.equal((await today()).term.slug, morning.term.slug, "all day");
    const week = new Set<string>();
    for (const day of ["2026-12-04", "2026-12-05", "2026-12-06"]) {
      clock = new Date(`${day}T12:00:00Z`);
      const next = await today();
      assert.equal(next.date, day);
      assert.equal(next.term.slug, forTopic(day));
      week.add(next.term.slug);
    }
    assert.equal(week.size, 3, "every term of the topic before a repeat");
    // The site's time zone decides the date: late on the 3rd in UTC is
    // already the 4th in Kiritimati (UTC+14).
    clock = new Date("2026-12-03T23:00:00Z");
    zone = "Pacific/Kiritimati";
    const ahead = await today();
    assert.equal(ahead.date, "2026-12-04");
    assert.equal(ahead.term.slug, forTopic("2026-12-04"));
    zone = "UTC";
    // A topic with only a draft, or none at all, has no term.
    assert.equal((await today(`?topic=${draftsOnly.slug}`)).term, null);
    assert.equal((await today(`?topic=nowhere-${suffix}`)).term, null);
    // Never a draft, with or without a topic.
    for (const day of ["2026-12-03", "2026-12-04", "2026-12-05"]) {
      clock = new Date(`${day}T12:00:00Z`);
      assert.notEqual((await today("")).term?.slug, draft.slug);
    }

    // Through the app: public, kept five minutes, today's date.
    const viaApp = await get(`/api/glossary-today?topic=${topic.slug}`);
    assert.equal(viaApp.status, 200);
    assert.equal(viaApp.headers.get("cache-control"), "public, max-age=300");
    const body = await viaApp.json();
    assert.match(body.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(live.some((item) => item.slug === body.term.slug));
    // A term's own page is still at /api/glossary/<slug>.
    assert.equal((await get(`/api/glossary/${live[0]?.slug}`)).status, 200);

    /* The embed card --------------------------------------------------- */

    const [first] = live;
    assert.ok(first);
    const card = await get(`/api/embed/glossary/${first.slug}`);
    assert.equal(card.status, 200);
    const page = await card.text();
    assert.equal(card.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(card.headers.get("cache-control"), "public, max-age=300");
    assert.equal(card.headers.get("content-security-policy"), embedPolicy);
    assert.match(embedPolicy, /frame-ancestors \*/);
    assert.equal(card.headers.get("x-frame-options"), null, "may be framed");
    assert.equal(
      card.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    assert.equal(
      card.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin",
    );
    assert.equal(card.headers.get("x-robots-tag"), "noindex");
    const href = `${env.APP_ORIGIN}/glossary/${first.slug}`;
    assert.ok(page.includes(`<h1>${first.name}</h1>`));
    assert.ok(page.includes(first.shortDefinition));
    assert.ok(
      page.includes(
        `<a class="more" href="${href}" target="_blank" rel="noopener">Read the full definition on `,
      ),
    );
    assert.ok(page.includes(`<link rel="canonical" href="${href}">`));
    assert.doesNotMatch(page, /<script|<form|<iframe/i, "no script");
    // Dark, on request.
    const dark = await (
      await get(`/api/embed/glossary/${first.slug}?theme=dark`)
    ).text();
    assert.match(dark, /<body class="dark">/);

    // Every value is escaped.
    const escaped = await (
      await get(`/api/embed/glossary/${markup.slug}`)
    ).text();
    assert.doesNotMatch(escaped, /<script/i);
    assert.ok(
      escaped.includes(
        `<h1>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;quotes&quot; ${suffix}</h1>`,
      ),
    );

    // A draft, an unknown term, or an address that can't be a term is a
    // small 404 page with no script.
    for (const slug of [draft.slug, `missing-${suffix}`, "Not--a-slug"]) {
      const missing = await get(`/api/embed/glossary/${slug}`);
      assert.equal(missing.status, 404, slug);
      assert.equal(
        missing.headers.get("content-type"),
        "text/html; charset=utf-8",
      );
      const text = await missing.text();
      assert.match(text, /This definition isn't available/);
      assert.doesNotMatch(text, /<script/i);
      assert.ok(!text.includes(draft.name), "a draft never shows");
    }

    /* Framing: only the embed ------------------------------------------ */

    for (const path of [
      "/api/glossary",
      "/api/glossary-today",
      `/api/glossary/${first.slug}`,
      "/api/health",
      "/api/pages?path=/",
      // Near misses: not exactly a term's embed address.
      `/api/embed/glossary/${first.slug}/more`,
      "/api/embed/glossary/Not--a-slug",
      "/api/embed",
    ]) {
      const response = await get(path);
      assert.equal(
        response.headers.get("x-frame-options"),
        "SAMEORIGIN",
        `${path} keeps SAMEORIGIN`,
      );
      assert.notEqual(
        response.headers.get("cross-origin-resource-policy"),
        "cross-origin",
        path,
      );
    }

    /* The limit -------------------------------------------------------- */

    // Three a minute from one address in this app; the fourth is a 429 with
    // when to try again, and another address isn't held up.
    const address = testIp();
    const embed = (from: string) =>
      fixed.request(`/embed/glossary/${first.slug}`, {
        headers: { [CLIENT_IP_HEADER]: from },
      });
    for (let i = 0; i < 3; i++)
      assert.equal((await embed(address)).status, 200, `request ${i + 1}`);
    const limited = await embed(address);
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.equal((await embed(testIp())).status, 200);
    // The day's term isn't limited.
    assert.equal((await fixed.request("/glossary-today")).status, 200);
  } finally {
    await db
      .delete(schema.glossaryTerms)
      .where(like(schema.glossaryTerms.slug, `%${suffix}%`));
    await db
      .delete(schema.topics)
      .where(like(schema.topics.slug, `%${suffix}%`));
    await pool.end();
  }
});
