/*
 * The demo seed's community replies, on a database of their own: nothing
 * without the template's sample posts, the dry run's lines, a thread spread
 * after its post when any reply would come before it, replies by the
 * sample people on the introductions and questions posts that leave their
 * threads where they were (so no digest picks them up), nobody notified, a
 * closed post left alone, a member reading them with their `sample_` ids
 * (the community's Sample data badge, in search too), a real reply that
 * quotes and mentions sample people telling only real ones and counting
 * alone in the digest, the read-only demo reading them and quotes of them
 * in full, a second run adding nothing, and --remove.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  isSampleData,
  mentionMarkdown,
  templateCommunity,
} from "@repo/contracts";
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
    const reader = person(`reader_${suffix}`, "Robin Reader", "user");
    const viewer = person(`viewer_${suffix}`, "Jordan Ellis", "viewer");
    await db
      .insert(schema.user)
      .values([
        admin,
        member,
        reader,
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

    // Under a post newer than some of their times (an hour, a day or two
    // days old), the whole thread is spread after it, in its order.
    for (const age of [60 * minute, day, 2 * day]) {
      const at = new Date(added.getTime() + age);
      const spread = await planSampleCommunity(db, { now: at });
      assert.equal(spread.threads.length, 2);
      for (const thread of spread.threads) {
        const times = thread.replies.map((row) =>
          (row.createdAt as Date).getTime(),
        );
        assert.deepEqual(
          times,
          [...times].sort((a, b) => a - b),
          `${thread.title}, ${age / minute} minutes old`,
        );
        assert.equal(new Set(times).size, times.length);
        assert.ok(times.every((time) => time > added.getTime()));
        assert.ok(times.every((time) => time < at.getTime()));
      }
    }

    const plan = await planSampleCommunity(db, { now });
    assert.equal(
      describeSampleCommunity(plan),
      [
        "Community: 6 sample replies by the sample people on the template's sample posts, labelled Sample data; nobody is notified and no thread moves up",
        `  "${intro.title}": three introductions, by Priya Shah, Omar Haddad and Lena Fischer`,
        `  "${questions.title}": a question, its answer and a thank-you, by Marcus Reed and Priya Shah`,
        "  Already stored: 0 sample replies",
      ].join("\n"),
    );
    // Five days on, they're at their own times.
    assert.deepEqual(
      plan.threads.flatMap((thread) =>
        thread.replies.map(
          (row) => (now.getTime() - (row.createdAt as Date).getTime()) / minute,
        ),
      ),
      [4560, 2900, 2820, 1500, 1420, 1390],
    );
    const before = new Map<string, number | undefined>();
    for (const post of [intro, questions])
      before.set(post.id, (await postOf(post.id))?.activityAt.getTime());
    assert.deepEqual(await applySampleCommunity(db, plan), { replies: 6 });

    // No thread moved up, so no digest picks them up; nobody was told.
    const unmoved = async () => {
      for (const post of [intro, questions])
        assert.equal(
          (await postOf(post.id))?.activityAt.getTime(),
          before.get(post.id),
          post.title,
        );
    };
    await unmoved();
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
    const viewerScope = await community.scopeFor(viewer);
    const demo = communityView(privacyFor(viewer));
    const masked = demo.thread(await community.thread(viewerScope, intro.id));
    assert.deepEqual(
      masked.replies.map((reply) => [reply.author.name, reply.body]),
      intros.replies.map((reply) => [reply.author.name, reply.body]),
    );
    // A search marks their replies, for the Sample data badge.
    const found = communityView(privacyFor(member)).search(
      await community.search(memberScope, "Quillstack"),
    );
    assert.deepEqual(
      found.hits.map((hit) => [hit.replyId, hit.author, hit.sample]),
      [[plan.threads[0]?.replies[1]?.id, "Omar Haddad", true]],
    );

    // A real member answers too, quoting Priya and mentioning Marcus: the
    // post's author hears of it, the sample people don't (they can't sign
    // in, and their addresses aren't real).
    const readerScope = await community.scopeFor(reader);
    const twoDays = new Date(now.getTime() - 2 * day);
    assert.deepEqual(await community.digestFor(readerScope, twoDays), []);
    const priya = asked.replies[1];
    assert.ok(priya);
    const real = await community.reply(memberScope, questions.id, {
      body: `Same here, ${mentionMarkdown({ id: "sample_user_marcus", name: "Marcus Reed" })}: search found it for me too.`,
      quoteId: priya.id,
    });
    const told = await db
      .select({ userId: schema.communityNotifications.userId })
      .from(schema.communityNotifications);
    assert.deepEqual(
      told.map((row) => row.userId),
      [admin.id],
    );
    // The digest has the thread for the real reply, and counts it alone,
    // not the seed's three in the same two days.
    assert.deepEqual(
      (await community.digestFor(readerScope, twoDays)).map((row) => [
        row.id,
        row.replies,
      ]),
      [[questions.id, 1]],
    );
    // The demo reads a quote of one of the seed's replies whole, as the
    // reply; the real member's own words stay hidden.
    const quoted = demo.thread(
      await community.thread(viewerScope, questions.id),
    );
    assert.deepEqual(
      quoted.replies.map((reply) => reply.quote?.author),
      [undefined, undefined, "Priya Shah", "Priya Shah"],
    );
    assert.equal(quoted.replies[3]?.quote?.excerpt, priya.body);
    assert.equal(quoted.replies[3]?.body, "Hidden in the demo");
    assert.equal(quoted.replies[3]?.id, real.id);
    await db
      .delete(schema.communityPosts)
      .where(eq(schema.communityPosts.id, real.id));
    await db
      .update(schema.communityPosts)
      .set({ activityAt: new Date(before.get(questions.id) ?? 0) })
      .where(eq(schema.communityPosts.id, questions.id));

    // Again: nothing new, and the threads stay where they were.
    const again = await planSampleCommunity(db, {
      now: new Date(now.getTime() + day),
    });
    assert.equal(again.existing, 6);
    assert.deepEqual(await applySampleCommunity(db, again), { replies: 0 });
    await unmoved();

    // --remove takes them away, and the threads are as they were.
    assert.deepEqual(await removeSampleCommunity(db), { replies: 6 });
    await unmoved();
    assert.equal(
      (await community.thread(memberScope, intro.id)).replies.length,
      0,
    );
    assert.deepEqual(await removeSampleCommunity(db), { replies: 0 });
  } finally {
    await pool.end();
    await made.drop();
  }
});
