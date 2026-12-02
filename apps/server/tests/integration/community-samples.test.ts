/*
 * The community's sample spaces and posts (PRD 102, part A1 follow-up), on
 * a database of its own, since they go only into a community with no
 * spaces and only once, and the audit log that says so can't be cleaned
 * up: what keeps them out (spaces already there, spaces added or deleted
 * before), the spaces alone on a site with no admin, the site patch's dry
 * run and its line, the add by the first admin, that a member sees them,
 * that a second run adds nothing, and that the owner's own spaces and
 * choices are left alone.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { templateCommunity } from "@repo/contracts";
import {
  asc,
  count,
  createDatabase,
  type Database,
  eq,
  inArray,
  schema,
} from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../../src/modules/community/samples.js";
import { createCommunity } from "../../src/modules/community/service.js";
import {
  describeSitePatch,
  runSitePatch,
  sitePatchActor,
} from "../../src/modules/pages/template-patch.js";

/** A new database, migrated, or null when the test user can't make one. */
async function emptyDatabase(name: string) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const url = new URL(base);
  url.pathname = `/${name}`;
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    // Wait for the pool's connections to close before dropping (see
    // store-samples.test.ts); FORCE is only for one that never does.
    for (let tries = 0; tries < 100; tries++) {
      const { rows } = await server.pool.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1",
        [name],
      );
      if (!rows[0]?.open) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), drop };
}

test("the sample community: added once to a community with no spaces, by the first admin, and the owner's spaces left alone", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabase(`community_samples_${suffix}`);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.url);
  const { spaces, posts } = templateCommunity;
  const sampleSpaceIds = spaces.map((space) => space.id);
  const rollback = new Error("rollback");
  /** Runs `check` in a transaction it then undoes: audit entries can't be deleted. */
  async function undone(check: (tx: Database) => Promise<void>) {
    try {
      await db.transaction(async (tx) => {
        await check(tx as unknown as Database);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }
  const spaceRows = () =>
    db
      .select()
      .from(schema.communitySpaces)
      .orderBy(asc(schema.communitySpaces.position));
  const postRows = () =>
    db
      .select()
      .from(schema.communityPosts)
      .orderBy(asc(schema.communityPosts.createdAt));
  const added = async () =>
    db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "community.samples_added"));
  // The site patch with only its community step, on a site the template
  // is on (its install entry below).
  const patch = async (apply: boolean) => {
    const run = await runSitePatch(db, {
      apply,
      template: [],
      community: async (tx, options) =>
        describeCommunitySamples(
          await installCommunitySamples(tx, options),
          options.apply,
        ),
    });
    return {
      line: run.community,
      report: describeSitePatch(run.actions, {
        apply,
        community: run.community,
      }),
    };
  };
  const person = (name: string, role: string, minutesAgo: number) => ({
    id: `${name}_${suffix}`,
    name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
    email: `${name}-${suffix}@example.com`,
    role,
    emailVerified: true,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  });

  try {
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
    });

    // A space the owner made first, or a space they added or deleted
    // before: no samples.
    await undone(async (tx) => {
      await tx.insert(schema.communitySpaces).values({
        id: `own_${suffix}`,
        slug: "general",
        name: "General",
        type: "discussion",
        access: { signedIn: true },
      });
      assert.deepEqual(await installCommunitySamples(tx), {
        added: null,
        author: null,
        reason: "the community already has spaces",
      });
    });
    for (const action of ["community.space_created", "community.space_deleted"])
      await undone(async (tx) => {
        await tx.insert(schema.auditLog).values({
          id: crypto.randomUUID(),
          actorId: `admin_${suffix}`,
          actorEmail: "admin@example.test",
          action,
          targetType: "community_space",
          targetId: `own_${suffix}`,
        });
        const result = await installCommunitySamples(tx);
        assert.equal(
          describeCommunitySamples(result, true),
          "Community: no sample spaces added, because an admin has added or deleted spaces in Admin → Community before.",
          action,
        );
      });

    // No admin yet: the spaces would come without the posts. In a dry run
    // nothing is written.
    assert.equal(
      (await patch(false)).line,
      "Community: adds 3 sample spaces, without the welcome post and starter threads, because the site has no admin yet to post them. Admin → Community can change them.",
    );
    await undone(async (tx) => {
      const result = await installCommunitySamples(tx);
      assert.deepEqual(result, {
        added: { spaces: 3, posts: 0 },
        author: null,
        reason: null,
      });
      const [written] = await tx
        .select({ value: count() })
        .from(schema.communityPosts);
      assert.equal(written?.value, 0);
    });
    assert.equal((await spaceRows()).length, 0);

    // The first admin (not the newer one, nor a banned older one) posts
    // them.
    const banned = { ...person("gone", "admin", 30), banned: true };
    const first = person("owner", "admin", 20);
    const later = person("later", "admin", 10);
    const member = person("member", "user", 5);
    await db.insert(schema.user).values([banned, first, later, member]);
    const dry = await patch(false);
    assert.equal(
      dry.line,
      `Community: adds 3 sample spaces, a welcome post and 2 starter threads, posted by ${first.name}. Admin → Community can change them.`,
    );
    assert.ok(dry.report.includes(dry.line ?? "-"), dry.report);
    assert.equal((await spaceRows()).length, 0);
    assert.equal((await added()).length, 0);

    const applied = await patch(true);
    assert.equal(
      applied.line,
      `Community: added 3 sample spaces, a welcome post and 2 starter threads, posted by ${first.name}. Admin → Community can change them.`,
    );
    assert.ok(applied.report.includes(applied.line ?? "-"), applied.report);
    const stored = await spaceRows();
    assert.deepEqual(
      stored.map((row) => [row.id, row.slug, row.type, row.position]),
      spaces.map((space, position) => [
        space.id,
        space.slug,
        space.type,
        position,
      ]),
    );
    const written = await postRows();
    assert.deepEqual(
      written.map((row) => [row.id, row.spaceId, row.title, row.body]).sort(),
      posts
        .map((post) => [post.id, post.spaceId, post.title, post.body])
        .sort(),
    );
    for (const row of written) {
      assert.equal(row.authorId, first.id);
      assert.equal(row.parentId, null);
      assert.equal(!!row.pinnedAt, row.spaceId === sampleSpaceIds[0]);
    }
    const [entry, ...more] = await added();
    assert.equal(more.length, 0);
    assert.equal(entry?.actorId, sitePatchActor.actorId);
    assert.deepEqual(entry?.details, {
      spaces: 3,
      posts: 3,
      authorId: first.id,
    });

    // A member reads them: the three spaces open, and the welcome post
    // leads the feed, with nothing invented around it.
    const community = createCommunity(db);
    const scope = await community.scopeFor(member);
    const overview = await community.overview(scope);
    assert.deepEqual(
      overview.spaces.map((space) => [space.slug, space.open, space.canPost]),
      [
        ["announcements", true, false],
        ["introductions", true, true],
        ["questions", true, true],
      ],
    );
    const feed = await community.feed(scope, {});
    assert.deepEqual(
      feed.posts.map((post) => post.title),
      posts.map((post) => post.title),
    );
    assert.equal(feed.posts[0]?.author.name, first.name);
    for (const post of feed.posts) {
      assert.equal(post.replies, 0);
      assert.deepEqual(post.reactions, []);
    }

    // Again: nothing to add.
    assert.equal(
      (await patch(true)).line,
      "Community: no sample spaces added, because they were added before.",
    );
    assert.equal((await spaceRows()).length, 3);
    assert.equal((await postRows()).length, 3);
    assert.equal((await added()).length, 1);

    // The owner renames a sample space and adds their own: the next run
    // leaves both as they are.
    await db
      .update(schema.communitySpaces)
      .set({ name: "News" })
      .where(eq(schema.communitySpaces.id, sampleSpaceIds[0] ?? ""));
    await db.insert(schema.communitySpaces).values({
      id: `own_${suffix}`,
      slug: "wins",
      name: "Wins",
      type: "discussion",
      access: { paid: true },
      position: 3,
    });
    const before = await spaceRows();
    assert.equal(
      (await patch(true)).line,
      "Community: no sample spaces added, because they were added before.",
    );
    assert.deepEqual(await spaceRows(), before);

    // They take every space away: none comes back.
    await db.delete(schema.communityPosts);
    await db.delete(schema.communitySpaces);
    assert.equal(
      (await patch(true)).line,
      "Community: no sample spaces added, because they were added before.",
    );
    assert.equal((await spaceRows()).length, 0);
    assert.equal(
      (
        await db
          .select({ id: schema.communitySpaces.id })
          .from(schema.communitySpaces)
          .where(inArray(schema.communitySpaces.id, sampleSpaceIds))
      ).length,
      0,
    );
  } finally {
    await pool.end();
    await made.drop();
  }
});
