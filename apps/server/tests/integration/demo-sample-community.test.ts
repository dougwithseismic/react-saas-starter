/*
 * The demo seed's community replies, on a database of their own: nothing
 * without the template's sample posts, the dry run's lines, replies by the
 * sample people on the introductions and questions posts that move their
 * threads up, nobody notified, a closed post left alone, a member reading
 * them with their `sample_` ids (the community's Sample data badge), the
 * read-only demo reading them in full, a second run adding nothing, and
 * --remove putting the threads back as they were.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { isSampleData, templateCommunity } from "@repo/contracts";
import { count, createDatabase, type Database, eq, schema } from "@repo/db";
import { privacyFor } from "../../src/lib/demo-privacy.js";
import { communityView } from "../../src/modules/community/privacy.js";
import { installCommunitySamples } from "../../src/modules/community/samples.js";
import { createCommunity } from "../../src/modules/community/service.js";
import {
  applySampleCommunity,
  describeSampleCommunity,
  planSampleCommunity,
  removeSampleCommunity,
} from "../../src/modules/demo/sample-community.js";
import { emptyDatabases } from "./databases.js";

const minute = 60_000;
const day = 24 * 60 * minute;

test("the demo seed's community replies: by the sample people, on the template's posts, once, and removed again", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`sample_community_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  const [, intro, questions] = templateCommunity.posts;
  assert.ok(intro && questions);
  const rollback = new Error("rollback");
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
  const postOf = async (id: string) =>
    (
      await db
        .select()
        .from(schema.communityPosts)
        .where(eq(schema.communityPosts.id, id))
    )[0];
  const total = async (
    table:
      | typeof schema.communityNotifications
      | typeof schema.communityReports,
  ) => Number((await db.select({ value: count() }).from(table))[0]?.value ?? 0);

  try {
    // No sample posts yet: nothing to reply to.
    const now = new Date();
    const empty = await planSampleCommunity(db, { now });
    assert.equal(empty.threads.length, 0);
    assert.equal(
      describeSampleCommunity(empty),
      [
        "Community: no sample replies, because none of the template's sample posts is there to reply to. Add the sample spaces with the site patch first.",
        `  Left out: "${intro.title}" isn't there`,
        `  Left out: "${questions.title}" isn't there`,
        "  Already stored: 0 sample replies",
      ].join("\n"),
    );
    assert.deepEqual(await applySampleCommunity(db, empty), { replies: 0 });

    // The site's admin and the template's posts, five days ago; a member,
    // the demo login and the sample people the affiliate seed writes.
    const added = new Date(now.getTime() - 5 * day);
    const person = (id: string, name: string, role: string) => ({
      id,
      name,
      email: `${id.replaceAll("_", "-")}-${suffix}@example.com`,
      role,
      emailVerified: true,
    });
    const admin = person(`admin_${suffix}`, "Avery Chen", "admin");
    const member = person(`member_${suffix}`, "Sam Member", "user");
    const viewer = person(`viewer_${suffix}`, "Jordan Ellis", "viewer");
    await db
      .insert(schema.user)
      .values([
        admin,
        member,
        viewer,
        person("sample_user_priya", "Priya Shah", "user"),
        person("sample_user_marcus", "Marcus Reed", "user"),
        person("sample_user_lena", "Lena Fischer", "user"),
        person("sample_user_omar-haddad", "Omar Haddad", "user"),
      ]);
    await installCommunitySamples(db, { at: added });

    // A post that's closed gets none.
    await undone(async (tx) => {
      await tx
        .update(schema.communityPosts)
        .set({ closedAt: now })
        .where(eq(schema.communityPosts.id, questions.id));
      const closed = await planSampleCommunity(tx, { now });
      assert.deepEqual(
        closed.threads.map((thread) => thread.postId),
        [intro.id],
      );
      assert.deepEqual(closed.skipped, [
        { title: questions.title, reason: "is closed to new replies" },
      ]);
    });

    // Under a post newer than their times, they're spread after it, in order.
    const soon = await planSampleCommunity(db, {
      now: new Date(added.getTime() + 60 * minute),
    });
    for (const thread of soon.threads) {
      const times = thread.replies.map((row) =>
        (row.createdAt as Date).getTime(),
      );
      assert.deepEqual(
        times,
        [...times].sort((a, b) => a - b),
      );
      assert.ok(times.every((time) => time > added.getTime()));
      assert.ok(times.every((time) => time < added.getTime() + 60 * minute));
    }

    const plan = await planSampleCommunity(db, { now });
    assert.equal(
      describeSampleCommunity(plan),
      [
        "Community: 6 sample replies by the sample people on the template's sample posts, labelled Sample data; nobody is notified",
        `  "${intro.title}": three introductions, by Priya Shah, Omar Haddad and Lena Fischer`,
        `  "${questions.title}": a question, its answer and a thank-you, by Marcus Reed and Priya Shah`,
        "  Already stored: 0 sample replies",
      ].join("\n"),
    );
    assert.deepEqual(await applySampleCommunity(db, plan), { replies: 6 });

    // Each thread moved up to its newest reply; nobody was told.
    for (const thread of plan.threads) {
      const newest = Math.max(
        ...thread.replies.map((row) => (row.createdAt as Date).getTime()),
      );
      assert.equal((await postOf(thread.postId))?.activityAt.getTime(), newest);
    }
    assert.equal(await total(schema.communityNotifications), 0);
    assert.equal(await total(schema.communityReports), 0);

    // A member reads them, each by a sample person (the community's Sample
    // data badge goes by the `sample_` id), none held.
    const community = createCommunity(db);
    const memberScope = await community.scopeFor(member);
    const intros = await community.thread(memberScope, intro.id);
    assert.deepEqual(
      intros.replies.map((reply) => reply.author.name),
      ["Priya Shah", "Omar Haddad", "Lena Fischer"],
    );
    assert.ok(intros.replies.every((reply) => isSampleData(reply.author.id)));
    assert.ok(intros.replies.every((reply) => !reply.removed));
    const asked = await community.thread(memberScope, questions.id);
    assert.equal(asked.replies.length, 3);
    assert.equal(asked.replies[2]?.quote?.author, "Priya Shah");
    // And the read-only demo reads them whole, names and all.
    const masked = communityView(privacyFor(viewer)).thread(
      await community.thread(await community.scopeFor(viewer), intro.id),
    );
    assert.deepEqual(
      masked.replies.map((reply) => [reply.author.name, reply.body]),
      intros.replies.map((reply) => [reply.author.name, reply.body]),
    );

    // Again: nothing new, and the threads stay where they were.
    const again = await planSampleCommunity(db, {
      now: new Date(now.getTime() + day),
    });
    assert.equal(again.existing, 6);
    assert.deepEqual(await applySampleCommunity(db, again), { replies: 0 });
    for (const thread of plan.threads) {
      const newest = Math.max(
        ...thread.replies.map((row) => (row.createdAt as Date).getTime()),
      );
      assert.equal((await postOf(thread.postId))?.activityAt.getTime(), newest);
    }

    // --remove takes them away and puts the threads back.
    assert.deepEqual(await removeSampleCommunity(db), { replies: 6 });
    for (const post of [intro, questions]) {
      const row = await postOf(post.id);
      assert.equal(row?.activityAt.getTime(), row?.createdAt.getTime());
    }
    assert.deepEqual(await removeSampleCommunity(db), { replies: 0 });
  } finally {
    await pool.end();
    await made.drop();
  }
});
