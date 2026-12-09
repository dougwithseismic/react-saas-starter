/*
 * The sample chat space, on a database of its own, since it's added only
 * once and the audit log that says so can't be cleaned up: what keeps it
 * out (no sample spaces, no admin, a chat space already there, its address
 * taken, a space deleted before), the site patch's dry run and its line,
 * the add by the first admin (the Lounge after the sample spaces, a pinned
 * welcome message and its thread), that a member reads the chat and the
 * thread, that the read-only demo reads their words but not their author,
 * and that a second run adds nothing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { templateChat, templateCommunity } from "@repo/contracts";
import { asc, createDatabase, type Database, eq, schema } from "@repo/db";
import { privacyFor } from "../../src/lib/demo-privacy.js";
import {
  describeCommunityChatSample,
  installCommunityChatSample,
} from "../../src/modules/community/chat-sample.js";
import { communityView } from "../../src/modules/community/privacy.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../../src/modules/community/samples.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { runSitePatch } from "../../src/modules/pages/template-patch.js";
import { emptyDatabases } from "./databases.js";

test("the sample chat: a Lounge with a welcome message and its thread, added once by the first admin", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`chat_sample_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  const { space, message, thread } = templateChat;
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
  // The site patch's community step as site-patch.ts runs it: the spaces,
  // then the chat beside them.
  const patch = async (apply: boolean) =>
    (
      await runSitePatch(db, {
        apply,
        template: [],
        community: async (tx, options) => {
          const spaces = await installCommunitySamples(tx, options);
          return [
            describeCommunitySamples(spaces, options.apply),
            describeCommunityChatSample(
              await installCommunityChatSample(tx, {
                ...options,
                withSampleSpaces: !options.apply && !!spaces.added,
              }),
              options.apply,
            ),
          ].join("\n");
        },
      })
    ).community?.split("\n")[1];
  const ownSpace = (slug: string, type: string) => ({
    id: `own_${slug}_${suffix}`,
    slug,
    name: `Own ${slug}`,
    type,
    access: { signedIn: true },
  });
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

    // Nothing to sit beside yet, and no admin to write in it.
    assert.equal(
      (await installCommunityChatSample(db, { apply: false })).reason,
      "the sample spaces it goes beside aren't there",
    );
    assert.equal(
      await patch(false),
      "Chat: no sample chat space added, because the site has no admin yet to post in it.",
    );

    const first = person("owner", "admin", 20);
    const later = person("later", "admin", 10);
    const member = person("member", "user", 5);
    const viewer = person("viewer", "viewer", 4);
    await db.insert(schema.user).values([first, later, member, viewer]);

    // A chat of the owner's own, a space at its address, or a space an
    // admin deleted before: the owner's choices stay.
    const blocks: [string, (tx: Database) => Promise<unknown>][] = [
      [
        "the community already has a chat space",
        (tx) =>
          tx.insert(schema.communitySpaces).values(ownSpace("talk", "chat")),
      ],
      [
        "another space already has the address lounge",
        (tx) =>
          tx
            .insert(schema.communitySpaces)
            .values(ownSpace("lounge", "discussion")),
      ],
      [
        "an admin has deleted a space in Admin → Community before",
        (tx) =>
          tx.insert(schema.auditLog).values({
            id: crypto.randomUUID(),
            actorId: first.id,
            actorEmail: first.email,
            action: "community.space_deleted",
          }),
      ],
    ];
    for (const [reason, change] of blocks)
      await undone(async (tx) => {
        await installCommunitySamples(tx);
        await change(tx);
        assert.equal(
          describeCommunityChatSample(
            await installCommunityChatSample(tx),
            true,
          ),
          `Chat: no sample chat space added, because ${reason}.`,
          reason,
        );
      });
    // A space the owner added doesn't keep it out.
    await undone(async (tx) => {
      await installCommunitySamples(tx);
      await tx
        .insert(schema.communitySpaces)
        .values(ownSpace("general", "discussion"));
      await tx.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorId: first.id,
        actorEmail: first.email,
        action: "community.space_created",
      });
      assert.equal((await installCommunityChatSample(tx)).reason, null);
    });

    // The dry run counts the spaces it would add, and writes nothing.
    const line = `a sample chat space, ${space.name}, with a welcome message and a thread of ${thread.length} replies under it, posted by ${first.name}. Admin → Community can change it.`;
    assert.equal(await patch(false), `Chat: adds ${line}`);
    assert.equal((await db.select().from(schema.communitySpaces)).length, 0);

    // The add: the Lounge after the sample spaces, by the first admin.
    assert.equal(await patch(true), `Chat: added ${line}`);
    const spaces = await db
      .select()
      .from(schema.communitySpaces)
      .orderBy(asc(schema.communitySpaces.position));
    assert.deepEqual(
      spaces.map((row) => [row.id, row.type]),
      [
        ...templateCommunity.spaces.map((each) => [each.id, each.type]),
        [space.id, "chat"],
      ],
    );
    const posts = await db
      .select()
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.spaceId, space.id))
      .orderBy(asc(schema.communityPosts.createdAt));
    const [welcome, ...replies] = posts;
    assert.ok(welcome);
    assert.equal(welcome.id, message.id);
    assert.equal(welcome.title, "", "a chat message has no title");
    assert.equal(welcome.body, message.body);
    assert.ok(welcome.pinnedAt);
    assert.deepEqual(
      replies.map((row) => [row.id, row.parentId, row.body]),
      thread.map((reply) => [reply.id, message.id, reply.body]),
    );
    for (const row of posts) assert.equal(row.authorId, first.id);
    // Its thread's last reply moved it on.
    assert.equal(
      welcome.activityAt.getTime(),
      replies.at(-1)?.createdAt.getTime(),
    );
    const [entry, ...more] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "community.chat_sample_added"));
    assert.equal(more.length, 0);
    assert.deepEqual(entry?.details, {
      space: space.id,
      message: message.id,
      replies: thread.length,
      authorId: first.id,
    });

    // A member reads the chat, the message's thread count and its thread.
    const community = createCommunity(db);
    const memberScope = await community.scopeFor(member);
    const chat = await community.chat(memberScope, space.slug, {});
    assert.deepEqual(
      chat.messages.map((each) => [each.id, each.replies, each.author.name]),
      [[message.id, thread.length, first.name]],
    );
    assert.deepEqual(
      chat.pinned.map((each) => each.id),
      [message.id],
    );
    assert.equal(chat.note, null, "a member can write in it");
    const opened = await community.thread(memberScope, message.id);
    assert.deepEqual(
      opened.replies.map((reply) => reply.body),
      thread.map((reply) => reply.body),
    );

    // The read-only demo reads their words, but not who wrote them.
    const view = communityView(privacyFor(viewer));
    const viewerScope = await community.scopeFor(viewer);
    const masked = view.chat(await community.chat(viewerScope, space.slug, {}));
    assert.equal(masked.messages[0]?.body, message.body);
    assert.notEqual(masked.messages[0]?.author.name, first.name);
    const maskedThread = view.thread(
      await community.thread(viewerScope, message.id),
    );
    assert.deepEqual(
      maskedThread.replies.map((reply) => reply.body),
      thread.map((reply) => reply.body),
    );
    assert.ok(
      maskedThread.replies.every((reply) => reply.author.name !== first.name),
    );

    // Again: nothing to add.
    assert.equal(
      await patch(true),
      "Chat: no sample chat space added, because it was added before.",
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.communityPosts)
          .where(eq(schema.communityPosts.spaceId, space.id))
      ).length,
      1 + thread.length,
    );

    // The owner edits the welcome message: it's theirs now, so the demo
    // reads it hidden (in the chat, its thread, a search and the history,
    // where only the template's version reads whole), while the replies
    // still the template's read whole.
    const ownerScope = await community.scopeFor(first);
    const edited = "Our launch date moves to March; keep it to yourselves.";
    await community.edit(ownerScope, message.id, { body: edited });
    const chatNow = view.chat(
      await community.chat(viewerScope, space.slug, {}),
    );
    assert.equal(chatNow.messages[0]?.body, "Hidden in the demo");
    assert.equal(chatNow.pinned[0]?.body, "Hidden in the demo");
    const threadNow = view.thread(
      await community.thread(viewerScope, message.id),
    );
    assert.equal(
      "body" in threadNow.post ? threadNow.post.body : "",
      "Hidden in the demo",
    );
    assert.notEqual(threadNow.post.excerpt, edited);
    assert.deepEqual(
      threadNow.replies.map((reply) => reply.body),
      thread.map((reply) => reply.body),
    );
    const history = view.history(
      await community.history(ownerScope, message.id),
      message.id,
    );
    assert.deepEqual(
      [
        ...history.versions.map((version) => version.body),
        history.current.body,
      ],
      [message.body, "Hidden in the demo"],
    );
    assert.deepEqual(
      view.search(await community.search(viewerScope, "launch March")).hits,
      [],
    );
    // A reply still matches, under its thread's title hidden.
    const hits = view.search(
      await community.search(viewerScope, "thread beside chat"),
    ).hits;
    assert.ok(hits.length > 0);
    for (const hit of hits) {
      assert.equal(hit.postId, message.id);
      assert.ok(hit.replyId);
      assert.equal(hit.title, "Hidden in the demo");
    }
  } finally {
    await pool.end();
    await made.drop();
  }
});
