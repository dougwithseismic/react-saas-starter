/*
 * Sample replies for the demo tour, part of the demo sample data (see
 * sample-data.ts): the demo organisation's sample people (PRD 85) answer
 * the site template's sample posts, so the community's threads don't all
 * say "No replies yet". Three introductions under "Introduce yourself", and
 * a question, its answer and a thank-you quoting it under "How to ask a
 * question that gets answered".
 *
 * Only on those posts, as the site patch added them, and only while
 * they're up: one that isn't there, or is hidden, deleted, held or closed,
 * gets none. Each reply moves its thread up, as a real reply does. Nobody
 * is notified or emailed, nothing is reported or held, and the sample
 * people can't sign in; the community shows each of them with a Sample
 * data badge. The template itself never gets made-up people: only this
 * seed writes them.
 *
 * A reply's address needs a UUID, so the replies have the fixed UUIDs
 * below (as demos-stage-community.ts does); their authors' `sample_` ids
 * are what label them. A second run inserts nothing, and --remove deletes
 * them and puts each thread's activity back to its last reply left.
 */
import { templateCommunity } from "@repo/contracts";
import { type Database, eq, inArray, schema, sql } from "@repo/db";

const minuteMs = 60 * 1000;

type ReplyRow = typeof schema.communityPosts.$inferInsert;

/** The demo organisation's sample people who reply (sample-affiliate.ts). */
const people = {
  priya: { id: "sample_user_priya", name: "Priya Shah" },
  marcus: { id: "sample_user_marcus", name: "Marcus Reed" },
  lena: { id: "sample_user_lena", name: "Lena Fischer" },
  omar: { id: "sample_user_omar-haddad", name: "Omar Haddad" },
} as const;

type Reply = {
  id: string;
  by: keyof typeof people;
  body: string;
  /** How long before the run it was written, when its post is older. */
  minutesAgo: number;
  /** The reply it quotes, in the same thread. */
  quote?: string;
};

function templatePost(space: string) {
  const spaceId = templateCommunity.spaces.find(
    (each) => each.slug === space,
  )?.id;
  const post = templateCommunity.posts.find((each) => each.spaceId === spaceId);
  if (!post) throw new Error(`The site template has no ${space} post`);
  return post;
}

const answer = "4f6d2a8e-3b17-4c95-8e02-7a1c5b9d3e64";

const threads: Array<{
  post: ReturnType<typeof templatePost>;
  /** What the replies are, for the dry run's line. */
  what: string;
  replies: Reply[];
}> = [
  {
    post: templatePost("introductions"),
    what: "three introductions",
    replies: [
      {
        id: "9a3e7c15-2d48-4b6f-a1e9-5c0b8d72f4a3",
        by: "priya",
        body: "Hi everyone, I'm Priya from Northwind Studio. We're a small design studio moving our client training into a course here. This month I'd like help deciding what goes in the first module and what can wait.",
        minutesAgo: 4560,
      },
      {
        id: "2e8b4f60-7a1d-4c39-9f52-b6d0e3a1c785",
        by: "omar",
        body: "Hello, Omar here. I run Quillstack, a two-person team writing help docs for software companies. I'm starting a paid newsletter, and I'd love to hear how others picked their first price.",
        minutesAgo: 2900,
      },
      {
        id: "d5c1a9e7-6f32-4b08-8a4d-1e9f7b3c2d60",
        by: "lena",
        body: "Hi, I'm Lena, also at Northwind Studio. Priya, I put together the outline for our last client workshop, so I'm happy to share what made the first cut and what we dropped.",
        minutesAgo: 2820,
      },
    ],
  },
  {
    post: templatePost("questions"),
    what: "a question, its answer and a thank-you",
    replies: [
      {
        id: "7b2f9d41-8c56-4e1a-b3d7-0f6a2e9c5b18",
        by: "marcus",
        body: "Does search look inside replies too, or only at the posts? I'd like to check before I ask about lesson emails.",
        minutesAgo: 1500,
      },
      {
        id: answer,
        by: "priya",
        body: "Replies too. It searches posts and their replies, and a match in a reply takes you straight to it in its thread.",
        minutesAgo: 1420,
      },
      {
        id: "b8e04c3d-5a29-4f71-9d6e-2c8b1a7f0e53",
        by: "marcus",
        body: "That's what I needed, thanks. Searching first from now on.",
        minutesAgo: 1390,
        quote: answer,
      },
    ],
  },
];

const replyIds = threads.flatMap((thread) =>
  thread.replies.map((reply) => reply.id),
);

export type SampleCommunityThread = {
  postId: string;
  title: string;
  what: string;
  /** The replies' authors, in order, each once. */
  people: string[];
  replies: ReplyRow[];
};

export type SampleCommunityPlan = {
  threads: SampleCommunityThread[];
  /** Template posts it leaves alone, and why. */
  skipped: Array<{ title: string; reason: string }>;
  /** Sample replies already stored. */
  existing: number;
};

/**
 * Reads the template's sample posts and builds the replies it would write
 * on the ones that are up. A reply goes at its time before `now`, or,
 * under a post newer than that, spread evenly between the post and `now`.
 */
export async function planSampleCommunity(
  db: Database,
  { now }: { now: Date },
): Promise<SampleCommunityPlan> {
  const [posts, stored] = await Promise.all([
    db
      .select()
      .from(schema.communityPosts)
      .where(
        inArray(
          schema.communityPosts.id,
          threads.map((thread) => thread.post.id),
        ),
      ),
    db
      .select({ id: schema.communityPosts.id })
      .from(schema.communityPosts)
      .where(inArray(schema.communityPosts.id, replyIds)),
  ]);
  const plan: SampleCommunityPlan = {
    threads: [],
    skipped: [],
    existing: stored.length,
  };
  for (const thread of threads) {
    const post = posts.find((row) => row.id === thread.post.id);
    const reason = !post
      ? "isn't there"
      : post.parentId
        ? "isn't a post"
        : post.deletedAt || post.hiddenAt
          ? "was removed"
          : post.heldAt
            ? "is waiting for a moderator"
            : post.closedAt
              ? "is closed to new replies"
              : null;
    if (!post || reason) {
      plan.skipped.push({ title: thread.post.title, reason: reason ?? "" });
      continue;
    }
    const since = now.getTime() - post.createdAt.getTime();
    const replies = thread.replies.map((reply, index): ReplyRow => {
      const planned = now.getTime() - reply.minutesAgo * minuteMs;
      const at = new Date(
        planned > post.createdAt.getTime()
          ? planned
          : post.createdAt.getTime() +
              Math.floor((since * (index + 1)) / (thread.replies.length + 1)),
      );
      return {
        id: reply.id,
        spaceId: post.spaceId,
        parentId: post.id,
        quoteId: reply.quote ?? null,
        authorId: people[reply.by].id,
        body: reply.body,
        activityAt: at,
        createdAt: at,
        updatedAt: at,
      };
    });
    plan.threads.push({
      postId: post.id,
      title: post.title,
      what: thread.what,
      people: [
        ...new Set(thread.replies.map((reply) => people[reply.by].name)),
      ],
      replies,
    });
  }
  return plan;
}

export type SampleCommunityResult = { replies: number };

/**
 * Writes the replies, skipping any already stored, and moves each thread
 * that got one up to its newest, as a reply does. The sample people must
 * be there first: applySampleData writes them before this.
 */
export async function applySampleCommunity(
  db: Database,
  plan: SampleCommunityPlan,
): Promise<SampleCommunityResult> {
  let replies = 0;
  if (!plan.threads.length) return { replies };
  await db.transaction(async (tx) => {
    for (const thread of plan.threads) {
      const inserted = await tx
        .insert(schema.communityPosts)
        .values(thread.replies)
        .onConflictDoNothing({ target: schema.communityPosts.id })
        .returning({ createdAt: schema.communityPosts.createdAt });
      if (!inserted.length) continue;
      replies += inserted.length;
      const newest = new Date(
        Math.max(...inserted.map((row) => row.createdAt.getTime())),
      );
      await tx
        .update(schema.communityPosts)
        .set({
          activityAt: sql`greatest(${schema.communityPosts.activityAt}, ${newest.toISOString()}::timestamptz)`,
        })
        .where(eq(schema.communityPosts.id, thread.postId));
    }
  });
  return { replies };
}

/**
 * Deletes the sample replies (their reactions go with them), then puts
 * each thread's activity back to its newest reply left, or the post's own
 * time.
 */
export async function removeSampleCommunity(
  db: Pick<Database, "delete" | "update">,
): Promise<SampleCommunityResult> {
  const removed = await db
    .delete(schema.communityPosts)
    .where(inArray(schema.communityPosts.id, replyIds))
    .returning({ parentId: schema.communityPosts.parentId });
  const parents = [
    ...new Set(removed.flatMap((row) => (row.parentId ? [row.parentId] : []))),
  ];
  if (parents.length)
    await db
      .update(schema.communityPosts)
      .set({
        activityAt: sql`coalesce((select max(reply.created_at) from ${schema.communityPosts} reply where reply.parent_id = ${schema.communityPosts.id}), ${schema.communityPosts.createdAt})`,
      })
      .where(inArray(schema.communityPosts.id, parents));
  return { replies: removed.length };
}

/** What a run would write, for the dry run's output. */
export function describeSampleCommunity(plan: SampleCommunityPlan) {
  const count = plan.threads.reduce(
    (sum, thread) => sum + thread.replies.length,
    0,
  );
  const names = (list: string[]) =>
    list.length > 1
      ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`
      : (list[0] ?? "");
  const lines = [
    count
      ? `Community: ${count} sample replies by the sample people on the template's sample posts, labelled Sample data; nobody is notified`
      : "Community: no sample replies, because none of the template's sample posts is there to reply to. Add the sample spaces with the site patch first.",
    ...plan.threads.map(
      (thread) =>
        `  "${thread.title}": ${thread.what}, by ${names(thread.people)}`,
    ),
    ...plan.skipped.map((post) => `  Left out: "${post.title}" ${post.reason}`),
    `  Already stored: ${plan.existing} sample replies`,
  ];
  return lines.join("\n");
}
