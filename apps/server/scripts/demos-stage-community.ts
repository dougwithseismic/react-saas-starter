/*
 * The community clip's activity (PRD 102), called by demos-stage.ts once
 * the community's sample spaces and posts are in, so the clip shows what
 * its captions promise:
 *
 * - a question in Questions with replies, reactions, a mention and the
 *   reply marked as its answer;
 * - a reply in Introductions that Jordan (the demo account) reported;
 * - a new member's first post, held for a moderator.
 *
 * Everyone in it is one of the demo organisation's sample people (PRD 85),
 * so the demo account reads their names in full. Posts and replies have
 * the fixed UUIDs below (the community's paths take only UUIDs, as the
 * template's sample posts do), the report a `sample_` id. Demo staging
 * only: the site patch and site:reset never add it.
 */
import { mentionMarkdown, templateCommunity } from "@repo/contracts";
import { type Database, eq, inArray, schema } from "@repo/db";

const minute = 60_000;

const people = {
  priya: { id: "sample_user_priya", name: "Priya Shah" },
  marcus: { id: "sample_user_marcus", name: "Marcus Reed" },
  lena: { id: "sample_user_lena", name: "Lena Fischer" },
  lucas: { id: "sample_user_lucas-silva", name: "Lucas Silva" },
  zara: { id: "sample_user_zara-ahmed", name: "Zara Ahmed" },
} as const;

const ids = {
  question: "26b7dbbc-d836-4336-9b07-59a31d999875",
  answer: "808cfd90-a43d-4f71-abc6-f52e8807c73f",
  thanks: "e84fd8fc-24aa-4814-b3ee-08fc7a668f76",
  followUp: "8ebaf7e3-9a16-4d58-bf5d-2a19dd7fd2cc",
  promo: "8310e3ef-2ab6-4f80-a709-94e176315c10",
  held: "cdce8ba5-1681-45e9-8965-72a30629c161",
  report: "sample_community_report_promo",
} as const;

/** The question thread's title: the community recipe opens it by name. */
const question = "Can a lesson open a week after someone enrols?";

function spaceOf(slug: string) {
  const space = templateCommunity.spaces.find((each) => each.slug === slug);
  if (!space) throw new Error(`The site template has no "${slug}" space`);
  return space.id;
}

export async function stageCommunityClip(
  db: Database,
  { adminId, demoId, now }: { adminId: string; demoId: string; now: Date },
) {
  const everyone = Object.values(people);
  const found = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(
      inArray(
        schema.user.id,
        everyone.map((person) => person.id),
      ),
    );
  const missing = everyone.filter(
    (person) => !found.some((row) => row.id === person.id),
  );
  if (missing.length)
    throw new Error(
      `The sample data has no ${missing.map((person) => person.name).join(", ")}: stage the sample data first.`,
    );
  const questions = spaceOf("questions");
  const introductions = spaceOf("introductions");
  const introThread = templateCommunity.posts.find(
    (post) => post.spaceId === introductions,
  )?.id;
  if (!introThread)
    throw new Error("The site template has no Introductions thread");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * minute);
  const post = ({
    at,
    ...row
  }: Omit<
    typeof schema.communityPosts.$inferInsert,
    "activityAt" | "createdAt" | "updatedAt"
  > & { at: Date }) => ({
    ...row,
    activityAt: at,
    createdAt: at,
    updatedAt: at,
  });

  await db.insert(schema.communityPosts).values([
    // A question, answered by a teammate, with the admin chiming in.
    post({
      id: ids.question,
      spaceId: questions,
      authorId: people.marcus.id,
      title: question,
      body: "I'd like the second module to wait until people have had a week with the first. Is that a setting, or do I open it by hand for each person?",
      question: true,
      at: ago(95),
    }),
    post({
      id: ids.answer,
      spaceId: questions,
      parentId: ids.question,
      authorId: people.priya.id,
      body: "It's a setting. Open the lesson in Admin → Courses and set it to open **7 days after enrolment**. A whole module can wait the same way, so you only set it once.",
      at: ago(80),
    }),
    post({
      id: ids.thanks,
      spaceId: questions,
      parentId: ids.question,
      authorId: adminId,
      body: `Thanks ${mentionMarkdown(people.priya)}. Until it opens, members see the date it opens on in the lesson list.`,
      at: ago(64),
    }),
    post({
      id: ids.followUp,
      spaceId: questions,
      parentId: ids.question,
      authorId: people.marcus.id,
      body: "That's exactly it. I set it on module two and it worked first time.",
      at: ago(41),
    }),
    // Selling in Introductions, which Jordan reported.
    post({
      id: ids.promo,
      spaceId: introductions,
      parentId: introThread,
      authorId: people.lucas.id,
      body: "Hi all! I translate course videos into Portuguese and Spanish, cheapest rates anywhere. Message me for a price list.",
      at: ago(30),
    }),
    // A new member's first post, waiting for a moderator.
    post({
      id: ids.held,
      spaceId: introductions,
      authorId: people.zara.id,
      title: "Hello from Lumen Forms",
      body: "Hi, I'm Zara. We make form templates for small studios, and I joined to learn how other people run their courses.",
      heldAt: ago(12),
      at: ago(12),
    }),
  ]);
  // The question is answered, and both threads move up with their replies.
  await db
    .update(schema.communityPosts)
    .set({ answerId: ids.answer, activityAt: ago(41) })
    .where(eq(schema.communityPosts.id, ids.question));
  await db
    .update(schema.communityPosts)
    .set({ activityAt: ago(30) })
    .where(eq(schema.communityPosts.id, introThread));
  await db.insert(schema.communityReactions).values(
    [
      [ids.answer, people.marcus.id, "like"],
      [ids.answer, people.lena.id, "like"],
      [ids.answer, adminId, "love"],
      [ids.question, people.lena.id, "idea"],
      [ids.followUp, people.priya.id, "party"],
    ].map(([postId = "", userId = "", reaction = ""]) => ({
      postId,
      userId,
      reaction,
      createdAt: ago(20),
    })),
  );
  await db.insert(schema.communityMentions).values({
    postId: ids.thanks,
    userId: people.priya.id,
    createdAt: ago(64),
  });
  await db.insert(schema.communityReports).values({
    id: ids.report,
    postId: ids.promo,
    reporterId: demoId,
    reason: "spam",
    note: "Selling translation in Introductions.",
    createdAt: ago(22),
  });
}
