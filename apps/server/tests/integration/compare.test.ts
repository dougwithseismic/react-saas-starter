import assert from "node:assert/strict";
import test from "node:test";
import {
  comparePageSideDataSchema,
  siteParts,
  siteStylesStateSchema,
  versionSide,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Compare (PRD 110, part A), against a database: who may read a page's
// sides, and what each side draws.
test("compare: a page's draft, live copy and versions, for those who can edit pages", {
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
  // The site's header, as it was, to put back after (files run one at a
  // time, so no other test sees it changed).
  let headerBefore: typeof schema.pages.$inferSelect | undefined;
  const request = (path: string, cookie?: string) =>
    app.request(path, {
      headers: { origin: env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  async function signup(name: string, role?: "admin" | "viewer") {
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const content = (heading: string) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["heading"],
    },
    heading: {
      type: { resolvedName: "Heading" },
      props: { text: heading, level: 1 },
      nodes: [],
      parent: "ROOT",
    },
  });
  const heading = (data: { page: { content: unknown } }) =>
    (data.page.content as { heading: { props: { text: string } } }).heading
      .props.text;

  try {
    const admin = await signup("compare-admin", "admin");
    // The read-only demo account is a viewer.
    const demo = await signup("compare-demo", "viewer");
    const member = await signup("compare-member");

    // A published page with an edited draft and two saved versions, and
    // another page that has never been published.
    const pageId = crypto.randomUUID();
    const draftOnlyId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    pageIds.push(pageId, draftOnlyId, otherId);
    await db.insert(schema.pages).values([
      {
        id: pageId,
        slug: `compare-${suffix}`,
        title: "Pricing, edited",
        content: content("Simple pricing"),
        published: {
          title: "Pricing",
          description: "",
          content: content("Plans for teams"),
        },
        publishedAt: new Date(),
      },
      {
        id: draftOnlyId,
        slug: `compare-draft-${suffix}`,
        title: "Launch",
        content: content("Coming soon"),
      },
      {
        id: otherId,
        slug: `compare-other-${suffix}`,
        title: "Other",
        content: content("Other"),
      },
    ]);
    const versionIds = [1, 2, 3].map(() => crypto.randomUUID());
    const changes = { added: 0, changed: 0, removed: 0, moved: 0, fields: [] };
    await db.insert(schema.pageVersions).values([
      {
        id: versionIds[0] as string,
        pageId,
        number: 1,
        slug: `compare-${suffix}`,
        snapshot: {
          title: "Pricing",
          description: "",
          content: content("Plans for everyone"),
        },
        changes: { ...changes, first: true },
      },
      {
        id: versionIds[1] as string,
        pageId,
        number: 2,
        slug: `compare-${suffix}`,
        snapshot: {
          title: "Pricing",
          description: "",
          content: content("Plans for teams"),
        },
        changes,
      },
      // Another page's version.
      {
        id: versionIds[2] as string,
        pageId: otherId,
        number: 1,
        slug: `compare-other-${suffix}`,
        snapshot: { title: "Other", description: "", content: content("x") },
        changes: { ...changes, first: true },
      },
    ]);

    const path = (id: string, side: string) =>
      `/api/admin/compare/pages/${id}/${side}`;

    // Signed out is 401 and a member is 403, for every side; the demo
    // account and an admin read them.
    for (const side of ["draft", "live", versionSide(versionIds[0] ?? "")]) {
      assert.equal((await request(path(pageId, side))).status, 401, side);
      const refused = await request(path(pageId, side), member.cookie);
      assert.equal(refused.status, 403, side);
      assert.equal(
        ((await refused.json()) as { error: { message: string } }).error
          .message,
        "Only admins can open the admin panel",
      );
      assert.equal(
        (await request(path(pageId, side), demo.cookie)).status,
        200,
        side,
      );
      assert.equal(
        (await request(path(pageId, side), admin.cookie)).status,
        200,
        side,
      );
    }

    const styles = siteStylesStateSchema.parse(
      await (await request("/api/admin/site/styles", admin.cookie)).json(),
    );
    // A header whose draft and live copy differ, so each side shows its
    // own.
    [headerBefore] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, siteParts.header));
    const headerCopies = {
      title: "Header, edited",
      published: { title: "Header", description: "", content: content("") },
      publishedAt: new Date(),
    };
    if (headerBefore)
      await db
        .update(schema.pages)
        .set(headerCopies)
        .where(eq(schema.pages.id, headerBefore.id));
    else {
      const headerId = crypto.randomUUID();
      pageIds.push(headerId);
      await db.insert(schema.pages).values({
        id: headerId,
        slug: siteParts.header,
        content: content(""),
        ...headerCopies,
      });
    }

    // The draft: the page's draft, the header's draft, the draft styles.
    const draftResponse = await request(path(pageId, "draft"), admin.cookie);
    assert.equal(
      draftResponse.headers.get("cache-control"),
      "private, no-store",
    );
    const draft = comparePageSideDataSchema.parse(await draftResponse.json());
    assert.equal(draft.kind, "draft");
    assert.equal(draft.page.title, "Pricing, edited");
    assert.equal(heading(draft), "Simple pricing");
    assert.equal(draft.page.noindex, true);
    assert.deepEqual(draft.styles, styles.draft);
    assert.equal(draft.header?.title, "Header, edited");

    // Live: what visitors see, between the published header and footer, in
    // the published styles.
    const live = comparePageSideDataSchema.parse(
      await (await request(path(pageId, "live"), demo.cookie)).json(),
    );
    assert.equal(live.kind, "live");
    assert.equal(live.page.title, "Pricing");
    assert.equal(heading(live), "Plans for teams");
    assert.deepEqual(live.styles, styles.published);
    assert.equal(live.header?.title, "Header");

    // A saved version, with its number.
    const version = comparePageSideDataSchema.parse(
      await (
        await request(
          path(pageId, versionSide(versionIds[0] ?? "")),
          admin.cookie,
        )
      ).json(),
    );
    assert.equal(version.kind, "version");
    assert.deepEqual(version.version, { id: versionIds[0], number: 1 });
    assert.equal(heading(version), "Plans for everyone");
    assert.deepEqual(version.styles, styles.published);
    assert.equal(version.header?.title, "Header");

    // Nothing is live on a page that was never published; a version of
    // another page, a missing version and a missing page are 404.
    const unpublished = await request(path(draftOnlyId, "live"), admin.cookie);
    assert.equal(unpublished.status, 404);
    assert.match(
      ((await unpublished.json()) as { error: { message: string } }).error
        .message,
      /isn't published/,
    );
    assert.equal(
      (await request(path(draftOnlyId, "draft"), admin.cookie)).status,
      200,
    );
    assert.equal(
      (
        await request(
          path(pageId, versionSide(versionIds[2] ?? "")),
          admin.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (await request(path(pageId, versionSide("missing")), admin.cookie))
        .status,
      404,
    );
    assert.equal(
      (await request(path(`missing-${suffix}`, "draft"), admin.cookie)).status,
      404,
    );

    // A side that isn't one is refused before anything is read.
    for (const side of ["published", "v.", "v.a%20b", "../draft"]) {
      const response = await request(path(pageId, side), admin.cookie);
      assert.ok(
        response.status === 400 || response.status === 404,
        `${side}: ${response.status}`,
      );
      assert.notEqual(response.status, 200, side);
    }
    assert.equal(
      (await request(path(pageId, "published"), admin.cookie)).status,
      400,
    );
  } finally {
    if (headerBefore) {
      const { title, published, publishedAt } = headerBefore;
      await db
        .update(schema.pages)
        .set({ title, published, publishedAt })
        .where(eq(schema.pages.id, headerBefore.id));
    }
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
