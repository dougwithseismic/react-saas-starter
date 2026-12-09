/*
 * The sample polls (PRD 120, part B), on a database of their own, since
 * each is added only once and the audit log that says so can't be cleaned
 * up. The community's: what keeps it out (no sample space, polls already
 * there, no admin), the site patch's dry run and its line, the post by the
 * first admin in Announcements, a member voting, the read-only demo
 * reading its words but not its author (in the thread and the agents'
 * week), and a second run adding nothing.
 * The newsletter's: what keeps it off the first issue (not there, not
 * published, a poll already, edited since), the dry run, the add, a member
 * voting on the page, and a second run adding nothing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type CommunityWeek,
  readPoll,
  templateCommunity,
  templateNewsletterIssue,
  templatePolls,
} from "@repo/contracts";
import { createDatabase, type Database, eq, schema, sql } from "@repo/db";
import { privacyFor } from "../../src/lib/demo-privacy.js";
import { communityTools } from "../../src/modules/agent-tools/community-tools.js";
import { communityView } from "../../src/modules/community/privacy.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../../src/modules/community/samples.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { createNewsletterPolls } from "../../src/modules/newsletter/polls.js";
import {
  describeNewsletterSamples,
  installNewsletterSamples,
} from "../../src/modules/newsletter/samples.js";
import { runSitePatch } from "../../src/modules/pages/template-patch.js";
import {
  describeCommunityPollSample,
  describeNewsletterPollSample,
  installCommunityPollSample,
  installNewsletterPollSample,
} from "../../src/modules/polls/samples.js";
import { createPolls } from "../../src/modules/polls/service.js";
import { emptyDatabases } from "./databases.js";

test("the sample polls: a community post and the first issue's, each added once", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`poll_samples_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  const sample = templatePolls.community;
  const issuePoll = templatePolls.newsletter;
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
  // The site patch's community and newsletter steps as site-patch.ts runs
  // them: the spaces, then the poll; the first issue, then its poll.
  const patch = async (apply: boolean) => {
    const done = await runSitePatch(db, {
      apply,
      template: [],
      community: async (tx, options) => {
        const spaces = await installCommunitySamples(tx, options);
        return [
          describeCommunitySamples(spaces, options.apply),
          describeCommunityPollSample(
            await installCommunityPollSample(tx, {
              ...options,
              withSampleSpaces: !options.apply && !!spaces.added,
            }),
            options.apply,
          ),
        ].join("\n");
      },
      newsletter: async (tx, options) => {
        const issue = await installNewsletterSamples(tx, options);
        return [
          describeNewsletterSamples(issue, options.apply),
          describeNewsletterPollSample(
            await installNewsletterPollSample(tx, {
              ...options,
              withIssue:
                !options.apply &&
                !!issue.added?.includes(templateNewsletterIssue.title),
            }),
            options.apply,
          ),
        ].join("\n");
      },
    });
    return {
      community: done.community?.split("\n")[1],
      newsletter: done.newsletter?.split("\n")[1],
    };
  };
  const audited = (action: string) =>
    db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action));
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

    // Nothing to put them in or on yet.
    assert.equal(
      (await installCommunityPollSample(db, { apply: false })).reason,
      "the sample Announcements space it goes in isn't there",
    );
    assert.equal(
      (await installNewsletterPollSample(db, { apply: false })).reason,
      "the first issue isn't there",
    );
    // No admin to post the community's.
    await undone(async (tx) => {
      await installCommunitySamples(tx);
      assert.equal(
        describeCommunityPollSample(await installCommunityPollSample(tx), true),
        "Polls: no sample poll posted in the community, because the site has no admin yet to post it.",
      );
    });

    const first = person("owner", "admin", 20);
    const later = person("later", "admin", 10);
    const member = person("member", "user", 5);
    const viewer = person("viewer", "viewer", 4);
    await db.insert(schema.user).values([first, later, member, viewer]);

    // A community that has a poll of its own already.
    await undone(async (tx) => {
      await installCommunitySamples(tx);
      await tx.insert(schema.communityPosts).values({
        id: crypto.randomUUID(),
        spaceId: templateCommunity.spaces[2]?.id ?? "",
        authorId: member.id,
        title: "Ours",
        body: "Which day?",
        poll: { ...sample.poll, id: "own_poll" },
      });
      assert.equal(
        (await installCommunityPollSample(tx)).reason,
        "the community already has polls",
      );
    });
    // A first issue that isn't as the template added it.
    const issueId = issuePoll.postId;
    const issueChanges: [string, Record<string, unknown>][] = [
      [
        "the first issue isn't published",
        { status: "draft", updatedAt: sql`created_at` },
      ],
      [
        "the first issue already has a poll",
        {
          poll: { ...issuePoll.poll, id: "own_poll" },
          updatedAt: sql`created_at`,
        },
      ],
      [
        "the first issue has been edited since it was added",
        { updatedAt: sql`created_at + interval '1 minute'` },
      ],
    ];
    for (const [reason, change] of issueChanges)
      await undone(async (tx) => {
        await installNewsletterSamples(tx);
        await tx
          .update(schema.newsletterPosts)
          .set(change)
          .where(eq(schema.newsletterPosts.id, issueId));
        assert.equal(
          describeNewsletterPollSample(
            await installNewsletterPollSample(tx),
            true,
          ),
          `Polls: no poll added to the newsletter's first issue, because ${reason}.`,
          reason,
        );
      });

    // The dry run counts the spaces and the issue it would add, and writes
    // nothing.
    assert.deepEqual(await patch(false), {
      community: `Polls: posts a sample poll in Announcements, "${sample.poll.question}", by ${first.name}. Nobody has voted yet.`,
      newsletter: `Polls: adds a poll to the end of the newsletter's first issue, "${issuePoll.poll.question}".`,
    });
    assert.equal((await db.select().from(schema.communityPosts)).length, 0);

    // The add: the post by the first admin, the poll on the issue.
    assert.deepEqual(await patch(true), {
      community: `Polls: posted a sample poll in Announcements, "${sample.poll.question}", by ${first.name}. Nobody has voted yet.`,
      newsletter: `Polls: added a poll to the end of the newsletter's first issue, "${issuePoll.poll.question}".`,
    });
    const [row] = await db
      .select()
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, sample.id));
    assert.ok(row);
    assert.equal(row.spaceId, sample.spaceId);
    assert.equal(row.authorId, first.id);
    assert.equal(row.title, sample.title);
    assert.deepEqual(readPoll(row.poll), sample.poll);
    const [issue] = await db
      .select()
      .from(schema.newsletterPosts)
      .where(eq(schema.newsletterPosts.id, issueId));
    assert.deepEqual(readPoll(issue?.poll), issuePoll.poll);
    const [posted, ...morePosted] = await audited(
      "community.poll_sample_added",
    );
    assert.equal(morePosted.length, 0);
    assert.deepEqual(posted?.details, {
      post: sample.id,
      poll: sample.poll.id,
      authorId: first.id,
    });
    const [onIssue, ...moreOnIssue] = await audited(
      "newsletter.poll_sample_added",
    );
    assert.equal(moreOnIssue.length, 0);
    assert.deepEqual(onIssue?.details, {
      post: issueId,
      poll: issuePoll.poll.id,
    });

    // A member votes in the community's, and nobody else has.
    const community = createCommunity(db);
    const memberScope = await community.scopeFor(member);
    const before = await community.thread(memberScope, sample.id);
    assert.equal(before.poll?.voters, null, "counts after voting");
    assert.equal(before.poll?.canVote, true);
    const choice = sample.poll.answers[2]?.id ?? "";
    const voted = await community.votePoll(memberScope, sample.id, [choice]);
    assert.equal(voted.voters, 1);
    assert.deepEqual(voted.mine, [choice]);

    // The read-only demo reads its words, but not who wrote it.
    const masked = communityView(privacyFor(viewer)).thread(
      await community.thread(await community.scopeFor(viewer), sample.id),
    );
    assert.equal(masked.post.title, sample.title);
    assert.equal(masked.poll?.question, sample.poll.question);
    assert.deepEqual(
      masked.poll?.answers.map((answer) => answer.label),
      sample.poll.answers.map((answer) => answer.label),
    );
    assert.notEqual(masked.post.author.name, first.name);
    // Nor in the agents' week, where the new post is one of the top ones.
    const digest = communityTools({ community }).find(
      (tool) => tool.name === "community_digest",
    );
    assert.ok(digest);
    const week = (await digest.handler({}, {
      session: { user: viewer },
      headers: new Headers(),
      auditAlso() {},
    } as never)) as CommunityWeek;
    const top = week.top.find((post) => post.id === sample.id);
    assert.equal(top?.title, sample.title);
    assert.ok(top && top.author !== first.name, "the admin's name masked");

    // A member votes on the issue's page.
    const issuePolls = createNewsletterPolls(db, {
      polls: createPolls(db),
      voteFrom: (() => {
        throw new Error("No email votes here");
      }) as never,
    });
    const onPage = await issuePolls.vote(issueId, { id: member.id }, [
      issuePoll.poll.answers[0]?.id ?? "",
    ]);
    assert.equal(onPage.voters, 1);

    // Again: nothing to add.
    assert.deepEqual(await patch(true), {
      community:
        "Polls: no sample poll posted in the community, because it was added before.",
      newsletter:
        "Polls: no poll added to the newsletter's first issue, because it was added before.",
    });
  } finally {
    await pool.end();
    await made.drop();
  }
});
