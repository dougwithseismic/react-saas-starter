/*
 * Glossary import and export (PRD 96, part B) against a real database:
 * only admins import (viewers may export); a preview writes nothing; an
 * import adds, updates, leaves alone and skips with reasons (a name another
 * term has, a repeat in the file, an unsafe link, an archived item, an old
 * address); the same file again changes nothing; "Publish new terms" puts
 * live only what's ready; the limits answer 400 and 413; the export
 * defuses formulas and imports back unchanged; and the audit log keeps
 * counts, never a row.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { glossaryImportLimits, parseCsv, toCsv } from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type Row = {
  line: number;
  name: string;
  slug: string;
  action: string;
  reason?: string;
  changes?: string[];
};
type Result = {
  applied: boolean;
  total: number;
  counts: Record<string, number>;
  rows: Row[];
  moreRows: number;
};

test("admins import the glossary from a file and export it as CSV", {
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
  const upper = suffix.toUpperCase();
  const users: string[] = [];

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
  async function signUp(name: string, role: "admin" | "viewer" | "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `glossary-import-${name}-${suffix}@example.com`,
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
  const termAt = async (slug: string) =>
    (
      await db
        .select()
        .from(schema.glossaryTerms)
        .where(eq(schema.glossaryTerms.slug, slug))
    )[0];

  try {
    const admin = await signUp("admin", "admin");
    const viewer = await signUp("viewer", "viewer");
    const member = await signUp("member", "user");
    const cookie = admin.cookie;
    const preview = (body: unknown, as = cookie) =>
      call("POST", "/api/admin/glossary/import/preview", as, body);
    const apply = (body: unknown, as = cookie) =>
      call("POST", "/api/admin/glossary/import", as, body);

    // Only admins import: signed out is a 401, a customer and a viewer 403.
    const tiny = { source: "csv", text: `Name\nTiny ${suffix}` };
    for (const path of [
      "/api/admin/glossary/import/preview",
      "/api/admin/glossary/import",
    ]) {
      assert.equal((await call("POST", path, undefined, tiny)).status, 401);
      assert.equal((await call("POST", path, member.cookie, tiny)).status, 403);
      assert.equal((await call("POST", path, viewer.cookie, tiny)).status, 403);
    }
    // The export is a read: viewers may, customers and strangers may not.
    assert.equal(
      (await call("GET", "/api/admin/glossary/export.csv")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/glossary/export.csv", member.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/glossary/export.csv", viewer.cookie))
        .status,
      200,
    );
    assert.equal(await termAt(`tiny-${suffix}`), undefined);

    // What's there already: a live term to update, one to leave alone, one
    // that owns an alias, and an old address.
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
      return created.id as string;
    }
    const quokka = await term(`Quokka margin ${suffix}`, `quokka-${suffix}`, {
      shortDefinition: "What a quokka keeps of each sale.",
      body: "## Old\n\nThe old explanation.",
    });
    await ok(
      await call("POST", `/api/admin/glossary/${quokka}/publish`, cookie),
    );
    await term(`Bilby cost ${suffix}`, `bilby-${suffix}`, {
      shortDefinition: "What a bilby costs.",
    });
    const wallaby = await term(`Wallaby rate ${suffix}`, `wallaby-${suffix}`, {
      aliases: [`WR${upper}`],
    });
    await db.insert(schema.glossaryRedirects).values({
      fromPath: `/glossary/old-${suffix}`,
      termId: wallaby,
    });

    const header = [
      "Name",
      "Slug",
      "Archived",
      "Draft",
      "Short Definition",
      "Explanation",
      "Aliases",
      "Category",
    ];
    const webflowFile = toCsv([
      header,
      // 2: new, ready to publish, with rich text and a topic.
      [
        `Numbat index ${suffix}`,
        `numbat-${suffix}`,
        "false",
        "false",
        "<p>How many numbats a hectare holds.</p>",
        `<h2>Counting</h2><p>Walk the <strong>transect</strong>.</p><script>steal()</script>`,
        `NI${upper}`,
        `Topic ${suffix}`,
      ],
      // 3: new, no short definition yet.
      [
        `Dingo ratio ${suffix}`,
        `dingo-${suffix}`,
        "false",
        "false",
        "",
        "",
        "",
        "",
      ],
      // 4: the live term, by its address, with a new short definition.
      [
        `Quokka margin ${suffix}`,
        `quokka-${suffix}`,
        "false",
        "false",
        "What a quokka keeps of each sale, after costs.",
        "",
        "",
        "",
      ],
      // 5: the same as it is.
      [
        `Bilby cost ${suffix}`,
        `bilby-${suffix}`,
        "false",
        "false",
        "What a bilby costs.",
        "",
        "",
        "",
      ],
      // 6: an alias another term has.
      [
        `Echidna spend ${suffix}`,
        `echidna-${suffix}`,
        "false",
        "false",
        "Spend.",
        "",
        `WR${upper}`,
        "",
      ],
      // 7: a repeat of line 2's name.
      [
        `Numbat index ${suffix}`,
        `numbat-two-${suffix}`,
        "false",
        "false",
        "",
        "",
        "",
        "",
      ],
      // 8: a link to a script.
      [
        `Possum yield ${suffix}`,
        `possum-${suffix}`,
        "false",
        "false",
        "Yield.",
        "[Read more](javascript:alert(1))",
        "",
        "",
      ],
      // 9: archived in Webflow.
      [
        `Platypus fee ${suffix}`,
        `platypus-${suffix}`,
        "true",
        "false",
        "Fee.",
        "",
        "",
        "",
      ],
      // 10: an old address that redirects elsewhere.
      [
        `Koala churn ${suffix}`,
        `old-${suffix}`,
        "false",
        "false",
        "Churn.",
        "",
        "",
        "",
      ],
      // 11: a draft in Webflow.
      [
        `Wombat burn ${suffix}`,
        `wombat-${suffix}`,
        "false",
        "true",
        "How fast a wombat spends.",
        "",
        "",
        "",
      ],
    ]);
    const body = {
      source: "webflow",
      fileName: "glossary.csv",
      text: webflowFile,
      publish: true,
    };

    // The preview: every row's fate, and nothing written.
    const checked = (await ok(await preview(body))) as Result;
    assert.equal(checked.applied, false);
    assert.equal(checked.total, 10);
    assert.deepEqual(checked.counts, {
      create: 3,
      update: 1,
      unchanged: 1,
      skip: 5,
      published: 1,
    });
    const line = (result: Result, n: number) => {
      const row = result.rows.find((item) => item.line === n);
      assert.ok(row, `line ${n}`);
      return row;
    };
    assert.equal(line(checked, 2).action, "create");
    assert.equal(line(checked, 2).reason, undefined);
    assert.equal(line(checked, 3).action, "create");
    assert.match(line(checked, 3).reason ?? "", /^Added as a draft/);
    assert.deepEqual(line(checked, 4), {
      line: 4,
      name: `Quokka margin ${suffix}`,
      slug: `quokka-${suffix}`,
      action: "update",
      changes: ["short definition"],
    });
    assert.equal(line(checked, 5).action, "unchanged");
    assert.equal(
      line(checked, 6).reason,
      `"WR${upper}" already belongs to "Wallaby rate ${suffix}". Each name and alias links to one term, so remove it from one of them.`,
    );
    assert.equal(
      line(checked, 7).reason,
      `"Numbat index ${suffix}" is also on line 2: each name and alias belongs to one term.`,
    );
    assert.match(line(checked, 8).reason ?? "", /javascript: address/);
    assert.equal(
      line(checked, 9).reason,
      "Archived in Webflow, so it was left out.",
    );
    assert.equal(
      line(checked, 10).reason,
      `/glossary/old-${suffix} is an old address that redirects to another term. Pick another slug.`,
    );
    assert.equal(line(checked, 11).action, "create");
    assert.equal(
      line(checked, 11).reason,
      "A draft in Webflow, so it stays a draft.",
    );
    assert.equal(await termAt(`numbat-${suffix}`), undefined);
    assert.equal(
      (await termAt(`quokka-${suffix}`))?.shortDefinition,
      "What a quokka keeps of each sale.",
    );

    // The import does what the preview said.
    const done = (await ok(await apply(body))) as Result;
    assert.equal(done.applied, true);
    assert.deepEqual(done.counts, checked.counts);
    const numbat = await termAt(`numbat-${suffix}`);
    assert.equal(numbat?.status, "published");
    assert.ok(numbat?.publishedAt);
    assert.equal(numbat?.shortDefinition, "How many numbats a hectare holds.");
    assert.equal(
      numbat?.body,
      "## Counting\n\nWalk the **transect**.",
      "rich text as Markdown, the script gone",
    );
    assert.deepEqual(numbat?.aliases, [`NI${upper}`]);
    const names = await db
      .select({ key: schema.glossaryNames.key })
      .from(schema.glossaryNames)
      .where(eq(schema.glossaryNames.termId, numbat?.id ?? ""));
    assert.deepEqual(
      names.map((row) => row.key).sort(),
      [`ni${suffix}`, `numbat index ${suffix}`].sort(),
    );
    const filed = await db
      .select({ slug: schema.topics.slug })
      .from(schema.glossaryTermTopics)
      .innerJoin(
        schema.topics,
        eq(schema.glossaryTermTopics.topicId, schema.topics.id),
      )
      .where(eq(schema.glossaryTermTopics.termId, numbat?.id ?? ""));
    assert.deepEqual(filed, [{ slug: `topic-${suffix}` }]);
    assert.equal((await termAt(`dingo-${suffix}`))?.status, "draft");
    assert.equal((await termAt(`wombat-${suffix}`))?.status, "draft");
    const quokkaNow = await termAt(`quokka-${suffix}`);
    assert.equal(
      quokkaNow?.shortDefinition,
      "What a quokka keeps of each sale, after costs.",
    );
    assert.equal(quokkaNow?.status, "published", "keeps its status");
    assert.equal(quokkaNow?.body, "## Old\n\nThe old explanation.");
    assert.equal(await termAt(`echidna-${suffix}`), undefined);
    assert.equal(await termAt(`possum-${suffix}`), undefined);
    assert.equal(await termAt(`platypus-${suffix}`), undefined);
    assert.equal(await termAt(`old-${suffix}`), undefined);
    // Visitors see the new live term at once.
    assert.equal(
      (await call("GET", `/api/glossary/numbat-${suffix}`)).status,
      200,
    );
    assert.equal(
      (await call("GET", `/api/glossary/dingo-${suffix}`)).status,
      404,
    );

    // The same file again changes nothing.
    const again = (await ok(await apply(body))) as Result;
    assert.deepEqual(again.counts, {
      create: 0,
      update: 0,
      unchanged: 5,
      skip: 5,
      published: 0,
    });

    // Without "Publish new terms", a new term is a draft even when ready.
    // A name starting with = imports as it is, and exports defused.
    const plain = {
      source: "csv",
      text: `Name,Slug,Short definition\n=Quoll ${suffix},quoll-${suffix},What a quoll is.\n`,
    };
    const drafted = (await ok(await apply(plain))) as Result;
    assert.deepEqual(drafted.counts, {
      create: 1,
      update: 0,
      unchanged: 0,
      skip: 0,
      published: 0,
    });
    const quoll = await termAt(`quoll-${suffix}`);
    assert.equal(quoll?.status, "draft");
    assert.equal(quoll?.name, `=Quoll ${suffix}`);

    // The limits: an unreadable file and too many rows are 400s; too large
    // a file is a 413, from the parser and from the body limit.
    const unreadable = await preview({ source: "csv", text: "Heading\nx" });
    assert.equal(unreadable.status, 400);
    const many = Array.from(
      { length: glossaryImportLimits.rows + 1 },
      (_, i) => `Many ${i} ${suffix}`,
    ).join("\n");
    const tooMany = await preview({ source: "csv", text: `Name\n${many}` });
    assert.equal(tooMany.status, 400, await tooMany.clone().text());
    assert.match((await tooMany.json()).error.message, /more than 2,000 terms/);
    const big = `Name\n${"a".repeat(glossaryImportLimits.bytes)}`;
    const tooLarge = await apply({ source: "csv", text: big });
    assert.equal(tooLarge.status, 413);
    assert.match((await tooLarge.json()).error.message, /over 2 MB/);
    const huge = await apply({
      source: "csv",
      text: `Name\n${"a".repeat(glossaryImportLimits.bytes * 2)}`,
    });
    assert.equal(huge.status, 413);

    // The export: every term in the import's columns, formulas defused,
    // and the import's own terms read back unchanged.
    const exported = await call(
      "GET",
      "/api/admin/glossary/export.csv",
      viewer.cookie,
    );
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      exported.headers.get("content-disposition") ?? "",
      /^attachment; filename="glossary-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const csv = await exported.text();
    const lines = csv.split("\r\n");
    assert.equal(
      lines[0],
      "Name,Slug,Aliases,Short definition,Body,Topics,Status",
    );
    assert.ok(csv.includes(`'=Quoll ${suffix},quoll-${suffix},`));
    const numbatLine = lines.find((row) => row.includes(`numbat-${suffix}`));
    assert.ok(numbatLine);
    assert.ok(numbatLine.endsWith(`,Topic ${suffix},published`));
    // Just this run's terms (others may be at work on the glossary).
    const all = parseCsv(csv);
    const mine = toCsv([
      all.header,
      ...all.rows
        .filter((row) => row.cells[1]?.endsWith(suffix))
        .map((row) => row.cells),
    ]);
    const roundTrip = (await ok(
      await preview({ source: "csv", text: mine }),
    )) as Result;
    assert.equal(roundTrip.total, 7);
    assert.deepEqual(
      roundTrip.rows.filter((row) => row.action !== "unchanged"),
      [],
    );

    // The log keeps counts, never the file's words.
    const audit = await ok(
      await call(
        "GET",
        `/api/admin/audit?action=glossary.imported&actorId=${admin.id}&pageSize=50`,
        cookie,
      ),
    );
    const entries = audit.entries as {
      action: string;
      details: Record<string, unknown> | null;
    }[];
    assert.equal(entries.length, 3, "one for each import that went through");
    assert.deepEqual(entries.at(-1)?.details, {
      source: "webflow",
      publish: true,
      rows: 10,
      create: 3,
      update: 1,
      unchanged: 1,
      skip: 5,
      published: 1,
    });
    for (const entry of entries)
      assert.ok(
        !JSON.stringify(entry.details).includes(suffix),
        "no row's contents in the log",
      );
  } finally {
    await db
      .delete(schema.glossaryTerms)
      .where(like(schema.glossaryTerms.slug, `%${suffix}%`));
    await db
      .delete(schema.glossaryRedirects)
      .where(like(schema.glossaryRedirects.fromPath, `%${suffix}%`));
    await db
      .delete(schema.topics)
      .where(like(schema.topics.slug, `%${suffix}%`));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
