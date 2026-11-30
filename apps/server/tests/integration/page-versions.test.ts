import assert from "node:assert/strict";
import test from "node:test";
import { pageVersionLimits } from "@repo/contracts";
import { and, count, createDatabase, eq, gt, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { prunePageVersions } from "../../src/modules/pages/versions.js";

// Page versions (PRD 81, part A), against a database.
test("every publish keeps a version, a version restores into the draft, and old ones are pruned", {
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
  let headerBefore: typeof schema.pages.$inferSelect | undefined;
  // The header's newest version before the test: everything after is ours.
  let headerNewest = 0;
  const pruneJob = "page-versions.prune";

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
  const content = (hero: string, extra = false) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["hero", "plans", ...(extra ? ["faq"] : [])],
    },
    hero: {
      type: { resolvedName: "Heading" },
      props: { text: hero, level: 1 },
      nodes: [],
      parent: "ROOT",
    },
    plans: {
      type: { resolvedName: "Heading" },
      props: { text: "Plans", level: 2 },
      nodes: [],
      parent: "ROOT",
    },
    ...(extra
      ? {
          faq: {
            type: { resolvedName: "Heading" },
            props: { text: "Questions", level: 2 },
            nodes: [],
            parent: "ROOT",
          },
        }
      : {}),
  });
  async function versionsOf(pageId: string, cookie: string) {
    return ok(
      await call("GET", `/api/admin/pages/${pageId}/versions`, cookie),
    ) as Promise<{
      keep: number;
      versions: {
        id: string;
        number: number;
        title: string;
        slug: string;
        summary: string;
        live: boolean;
        publishedBy: { id: string; name: string } | null;
        changes: { fields: string[] };
      }[];
    }>;
  }

  try {
    const admin = await signup("versions-admin");
    const member = await signup("versions-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const slug = `versions-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Launch",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);

    // Only admins see or restore versions.
    assert.equal(
      (await call("GET", `/api/admin/pages/${page.id}/versions`)).status,
      401,
    );
    assert.equal(
      (await call("GET", `/api/admin/pages/${page.id}/versions`, member.cookie))
        .status,
      403,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/pages/${page.id}/versions/anything/restore`,
          member.cookie,
          {},
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/pages/missing-${suffix}/versions`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // A draft has no versions yet.
    const empty = await versionsOf(page.id, admin.cookie);
    assert.deepEqual(empty, { versions: [], keep: pageVersionLimits.keep });

    // The first publish is version 1.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: content("Launch day"),
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    let list = await versionsOf(page.id, admin.cookie);
    assert.equal(list.versions.length, 1);
    assert.equal(list.versions[0]?.number, 1);
    assert.equal(list.versions[0]?.summary, "First publish");
    assert.equal(list.versions[0]?.live, true);
    assert.equal(list.versions[0]?.slug, slug);
    assert.deepEqual(list.versions[0]?.publishedBy, {
      id: admin.id,
      name: "versions-admin",
    });
    assert.equal("content" in (list.versions[0] ?? {}), false);
    const first = list.versions[0]?.id ?? "";

    // Publishing a live page again with nothing changed adds nothing.
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    assert.equal((await versionsOf(page.id, admin.cookie)).versions.length, 1);

    // Version 2 says what changed since version 1.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        title: "Launch week",
        content: content("Launch week", true),
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    list = await versionsOf(page.id, admin.cookie);
    assert.deepEqual(
      list.versions.map((version) => [
        version.number,
        version.summary,
        version.live,
      ]),
      [
        [2, "Changed 1 block, added 1 block, title", true],
        [1, "First publish", false],
      ],
    );
    // One version's content, for its preview.
    const one = await ok(
      await call(
        "GET",
        `/api/admin/pages/${page.id}/versions/${first}`,
        admin.cookie,
      ),
    );
    assert.equal(one.title, "Launch");
    assert.deepEqual(one.content, content("Launch day"));
    assert.equal(one.headCode, "");
    assert.equal(one.inSiteSearch, true);
    assert.equal("live" in one, false);

    // A version of another page isn't this page's.
    const other = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Other",
        slug: `versions-other-${suffix}`,
      }),
      201,
    );
    pageIds.push(other.id);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/pages/${other.id}/versions/${first}`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // The page moves; a restore never moves it back.
    const moved = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        slug: `${slug}-moved`,
      }),
    );

    // A stale editor's restore is refused, as a stale save is.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/pages/${page.id}/versions/${first}/restore`,
          admin.cookie,
          { baseUpdatedAt: new Date(0).toISOString() },
        )
      ).status,
      409,
    );

    // Restoring copies version 1 into the draft, not to visitors.
    const restored = await ok(
      await call(
        "POST",
        `/api/admin/pages/${page.id}/versions/${first}/restore`,
        admin.cookie,
        { baseUpdatedAt: moved.updatedAt },
      ),
    );
    assert.equal(restored.title, "Launch");
    assert.deepEqual(restored.content, content("Launch day"));
    assert.equal(restored.slug, `${slug}-moved`);
    assert.equal(restored.hasUnpublishedChanges, true);
    const live = await ok(await call("GET", `/api/pages?path=/${slug}-moved`));
    assert.equal(
      live.page.title,
      "Launch week",
      "visitors still see version 2",
    );
    assert.equal(
      (await versionsOf(page.id, admin.cookie)).versions.length,
      2,
      "a restore isn't a publish",
    );
    const [audited] = await db
      .select({
        targetId: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "page.version_restored"),
        ),
      );
    assert.equal(audited?.targetId, page.id);
    assert.equal(audited?.details.versionId, first);

    // Publishing makes the restored version live, as version 3.
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const republished = await ok(
      await call("GET", `/api/pages?path=/${slug}-moved`),
    );
    assert.equal(republished.page.title, "Launch");
    assert.deepEqual(republished.page.content, content("Launch day"));
    list = await versionsOf(page.id, admin.cookie);
    assert.equal(list.versions[0]?.number, 3);
    assert.equal(
      list.versions[0]?.summary,
      "Changed 1 block, removed 1 block, title",
    );
    assert.equal(list.versions[0]?.slug, `${slug}-moved`);

    // Taken down and published again: a version, and nothing is live between.
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/unpublish`, admin.cookie),
    );
    list = await versionsOf(page.id, admin.cookie);
    assert.ok(list.versions.every((version) => !version.live));
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    list = await versionsOf(page.id, admin.cookie);
    assert.equal(list.versions[0]?.number, 4);
    assert.equal(list.versions[0]?.summary, "Published again, no changes");
    assert.equal(list.versions[0]?.live, true);

    // A page live from before history began keeps that copy as version 1.
    await db
      .update(schema.pages)
      .set({
        content: content("Old"),
        published: { title: "Other", description: "", content: content("Old") },
        publishedAt: new Date(Date.now() - 60_000),
        updatedAt: new Date(Date.now() - 120_000),
      })
      .where(eq(schema.pages.id, other.id));
    await ok(
      await call("PATCH", `/api/admin/pages/${other.id}`, admin.cookie, {
        description: "Now with a description",
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${other.id}/publish`, admin.cookie),
    );
    list = await versionsOf(other.id, admin.cookie);
    assert.deepEqual(
      list.versions.map((version) => [
        version.number,
        version.summary,
        version.publishedBy?.id ?? null,
      ]),
      [
        [2, "Changed description", admin.id],
        [1, "Live before history began", null],
      ],
    );

    // The header, footer and not-found page keep versions too.
    [headerBefore] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, "site-header"));
    let headerId = headerBefore?.id;
    if (!headerId) {
      headerId = crypto.randomUUID();
      await db.insert(schema.pages).values({
        id: headerId,
        slug: "site-header",
        title: "Header",
        content: content("Header"),
      });
      pageIds.push(headerId);
    }
    const headerVersions = (await versionsOf(headerId, admin.cookie)).versions;
    headerNewest = headerVersions[0]?.number ?? 0;
    await ok(
      await call("PATCH", `/api/admin/pages/${headerId}`, admin.cookie, {
        description: `Header ${suffix}`,
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${headerId}/publish`, admin.cookie),
    );
    list = await versionsOf(headerId, admin.cookie);
    assert.ok(list.versions.length > headerVersions.length);
    assert.equal(list.versions[0]?.slug, "site-header");
    assert.equal(list.versions[0]?.live, true);

    // The weekly prune keeps the newest 100 per page, once a week.
    await db.insert(schema.pageVersions).values(
      Array.from({ length: 105 }, (_, i) => ({
        id: crypto.randomUUID(),
        pageId: other.id,
        number: i + 3,
        slug: other.slug,
        snapshot: { title: "Other", description: "", content: content("x") },
        changes: { added: 0, changed: 1, removed: 0, moved: 0, fields: [] },
        publishedBy: admin.id,
      })),
    );
    await db.delete(schema.jobRuns).where(eq(schema.jobRuns.name, pruneJob));
    const pruned = await prunePageVersions(db);
    assert.ok(pruned !== null && pruned >= 7, `pruned ${pruned}`);
    const kept = await db
      .select({ number: schema.pageVersions.number })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, other.id))
      .orderBy(schema.pageVersions.number);
    assert.equal(kept.length, pageVersionLimits.keep);
    assert.equal(kept[0]?.number, 8);
    assert.equal(await prunePageVersions(db), null, "claimed for the week");
    // Pages under the limit lose nothing.
    assert.equal((await versionsOf(page.id, admin.cookie)).versions.length, 4);

    // Deleting a page deletes its versions.
    await ok(
      await call("DELETE", `/api/admin/pages/${page.id}`, admin.cookie),
      204,
    );
    const [left] = await db
      .select({ value: count() })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, page.id));
    assert.equal(left?.value, 0);
  } finally {
    await db.delete(schema.jobRuns).where(eq(schema.jobRuns.name, pruneJob));
    if (headerBefore) {
      // Its versions from this test (a baseline from its live copy too)
      // and the row as it was.
      await db
        .delete(schema.pageVersions)
        .where(
          and(
            eq(schema.pageVersions.pageId, headerBefore.id),
            gt(schema.pageVersions.number, headerNewest),
          ),
        );
      const { id, ...row } = headerBefore;
      await db.update(schema.pages).set(row).where(eq(schema.pages.id, id));
    }
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
