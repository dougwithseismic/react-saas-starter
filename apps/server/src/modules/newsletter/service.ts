/*
 * The newsletter (PRD 100, part A): posts written in the rich text editor,
 * published to /newsletter and sent to the audience's confirmed
 * subscribers. Admins edit posts from Admin → Newsletter; visitors read
 * published ones through the pages API (a post's address shows the
 * newsletter's system page with it) and the RSS feed. Sending lives in
 * sending.ts; this file is the posts, what readers see, and the settings.
 */
import {
  type AdminPost,
  type AdminPostList,
  type AdminPostRow,
  type Archive,
  type ArchiveQuery,
  type AudienceCount,
  type DnsCheck,
  defaultPostAccess,
  dnsBlock,
  dnsCheckSchema,
  type EmailCardData,
  type EmailDesign,
  type EmailTree,
  type Episode,
  emailSocialNetworks,
  emailTreeBeforePaywall,
  emailTreeLeaves,
  emailTreeMarkdownParts,
  episodeAudioPath,
  episodeSchema,
  everyoneSegment,
  hasPaidPart,
  isPodcastAudio,
  type LockCheck,
  type NewsletterPreferences,
  type NewsletterSettings,
  newsletterLimits,
  newsletterPageSlugList,
  newsletterPageSlugs,
  newsletterSettingsSchema,
  type PodcastAudioMime,
  type Poll,
  type PostAccess,
  type PostAuthor,
  type PostCard,
  type PostCover,
  type PostDelivery,
  type PostKind,
  type PostListQuery,
  type PostPagePreview,
  type PostStatus,
  type PostUpdate,
  type PublicPost,
  paidEpisode,
  plainEmailMarkdown,
  podcastAudio,
  postAccessSchema,
  postCoverSchema,
  type postCreateSchema,
  postIssues,
  postOnSite,
  postPath,
  postStatuses,
  readingMinutes,
  readPoll,
  type Segment,
  type SendSummary,
  type SiteNewsletter,
  type SitePaywall,
  type SubjectTest,
  scheduleLeadMs,
  segmentSchema,
  sendsEmail,
  settlePoll,
  shortTextPlain,
  showsOnWeb,
  slugFrom,
  subjectTestSchema,
  warmupCap,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { segmentsFound } from "../automations/segment-match.js";
import { emailCardsFor } from "../email/cards.js";
import { createPolls, type Polls } from "../polls/service.js";
import { recipientsOf } from "./recipients.js";

const {
  newsletterPosts: posts,
  newsletterPostAuthors: postAuthors,
  newsletterPostTopics: postTopics,
  newsletterSends: sends,
  newsletterDeliveries: deliveries,
  newsletterSuppressions: suppressions,
  newsletterSettings: settingsTable,
  eventMessageDeliveries,
  authors,
  topics,
  subscribers,
  pages,
  mediaAssets,
} = schema;
// A search term matched anywhere in a column, with LIKE wildcards escaped.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export type PostRow = typeof posts.$inferSelect;
export type SendRow = typeof sends.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

export const settingsId = "newsletter";
const iso = (value: Date | null) => value?.toISOString() ?? null;
const notFound = () =>
  new HTTPException(404, { message: "That post doesn't exist" });
const pgCode = (error: unknown) =>
  (error as { cause?: { code?: string; constraint?: string } })?.cause ??
  (error as { code?: string; constraint?: string } | undefined);
const slugTaken = (error: unknown) => {
  const found = pgCode(error);
  return (
    found?.code === "23505" &&
    found.constraint === "newsletter_posts_slug_unique"
  );
};
/** A scheduled post's send that waits because the post failed its check. */
export const scheduleCheckFailed = "It was due to send, but it isn't ready:";
export const unreadableDesign =
  "Its design couldn't be read: open it, check it and save it again.";
export const refused = (message: string, code = "INVALID") =>
  new HTTPException(400, { message, cause: { code } });

/**
 * A campaign's or a post's design (PRD 146) as saved, or null for one
 * that's written.
 */
export const designOf = (found: {
  design: Record<string, unknown> | null;
}): EmailTree | null => (found.design ? (found.design as EmailTree) : null);

/** The post as it went out, which a send renders from. */

export type SendContent = {
  slug: string;
  subject: string;
  preheader: string;
  title: string;
  subtitle: string;
  cover: PostCover | null;
  body: string;
  paidBody: string;
  access: PostAccess | null;
  authors: string[];
  /** The post on the web; null for an email-only post. */
  webPath: string | null;
  /** A subject line test's second subject (part B). */
  subjectB?: string;
  /** Its podcast episode (PRD 122): the email links to the player. */
  episode?: { duration: number; paid: boolean } | null;
  /** Its poll as it went out (PRD 120): each answer's link votes for it. */
  poll?: Poll | null;
  /** A campaign (PRD 145, part C): drawn without the post's headline. */
  campaign?: boolean;
  /**
   * Its cards as they were when it was queued (PRD 145, part B), so every
   * copy of one send shows the same; looked up when drawn if missing.
   */
  cards?: Record<string, EmailCardData>;
  /** A campaign or post built on the canvas (PRD 146): drawn in place of the body. */
  design?: EmailTree | null;
};

/**
 * A send's delivery counts, for a select over deliveries. "Sent" is every
 * delivery the provider took, whatever came back; "delivered" counts a
 * complaint too, since a complaint can only follow a delivery. Queued
 * includes those a subject line test holds back.
 */
export const deliveryCounts = {
  sent: sql<number>`count(*) filter (where ${deliveries.status} in ('sent','delivered','bounced','complained'))::int`,
  queued: sql<number>`count(*) filter (where ${deliveries.status} in ('queued','retry','sending','held'))::int`,
  failed: sql<number>`count(*) filter (where ${deliveries.status} = 'failed')::int`,
  delivered: sql<number>`count(*) filter (where ${deliveries.deliveredAt} is not null or ${deliveries.status} in ('delivered','complained'))::int`,
  bounced: sql<number>`count(*) filter (where ${deliveries.status} = 'bounced')::int`,
  complaints: sql<number>`count(*) filter (where ${deliveries.complainedAt} is not null)::int`,
};

/** The audit log's actor for a send nobody clicked: a schedule, a pause. */
export const newsletterActor = {
  actorId: "newsletter",
  actorEmail: "Newsletter",
} as const;

export type NewsletterServiceDeps = {
  now?: () => Date;
  /** Why sending is refused now, or null: the provider, settings and DNS. */
  sendBlock?: () => Promise<string | null>;
  /** Votes and counts for a post's poll (PRD 120). */
  polls?: Polls;
  /**
   * The email brand (PRD 145, part A), for a designed post's social links
   * on the web; without it, a social block shows none.
   */
  emailDesign?: () => Promise<Pick<EmailDesign, "footer">>;
};

/** A read of the parts shared by the admin and public sides. */
async function authorsOf(
  db: Db,
  ids: string[],
  { bios = false }: { bios?: boolean } = {},
) {
  const byPost = new Map<string, (PostAuthor & { id: string })[]>();
  if (!ids.length) return byPost;
  const rows = await db
    .select({
      postId: postAuthors.postId,
      id: authors.id,
      slug: authors.slug,
      name: authors.name,
      role: authors.role,
      photoUrl: authors.photoUrl,
      // Only a post's page shows the bio, as plain words (PRD 156, part B).
      ...(bios ? { bio: authors.bio, bioFormat: authors.bioFormat } : {}),
    })
    .from(postAuthors)
    .innerJoin(authors, eq(authors.id, postAuthors.authorId))
    .where(inArray(postAuthors.postId, ids))
    .orderBy(asc(postAuthors.position));
  for (const { postId, bio, bioFormat, ...author } of rows) {
    const list = byPost.get(postId) ?? [];
    list.push(
      bio === undefined
        ? author
        : { ...author, bio: shortTextPlain(bio, bioFormat) },
    );
    byPost.set(postId, list);
  }
  return byPost;
}

async function topicsOf(db: Db, ids: string[]) {
  const byPost = new Map<
    string,
    { id: string; slug: string; name: string }[]
  >();
  if (!ids.length) return byPost;
  const rows = await db
    .select({
      postId: postTopics.postId,
      id: topics.id,
      slug: topics.slug,
      name: topics.name,
    })
    .from(postTopics)
    .innerJoin(topics, eq(topics.id, postTopics.topicId))
    .where(inArray(postTopics.postId, ids))
    .orderBy(asc(postTopics.position));
  for (const { postId, ...topic } of rows) {
    const list = byPost.get(postId) ?? [];
    list.push(topic);
    byPost.set(postId, list);
  }
  return byPost;
}

const accessOf = (row: PostRow): PostAccess | null => {
  const parsed = postAccessSchema.safeParse(row.access);
  return parsed.success ? parsed.data : null;
};
const coverOf = (row: Pick<PostRow, "cover">): PostCover | null => {
  const parsed = postCoverSchema.safeParse(row.cover);
  return parsed.success ? parsed.data : null;
};
/** A campaign's: everyone in the segment of people, whatever their topics. */
const campaignSegment = (segmentId: string | null): Segment => ({
  ...everyoneSegment,
  segmentId,
});

export const segmentOf = (value: unknown): Segment => {
  const parsed = segmentSchema.safeParse(value);
  return parsed.success ? parsed.data : everyoneSegment;
};
const subjectTestOf = (value: unknown): SubjectTest | null => {
  const parsed = subjectTestSchema.nullable().safeParse(value);
  return parsed.success ? parsed.data : null;
};
/** A post's podcast episode (PRD 122), or null when it isn't one. */
export const episodeOf = (row: Pick<PostRow, "episode">): Episode | null => {
  const parsed = episodeSchema.safeParse(row.episode);
  return parsed.success ? parsed.data : null;
};
const episodeCard = (row: PostRow) => {
  const episode = episodeOf(row);
  return episode ? { episodeSeconds: episode.duration } : {};
};
/** Audio files' types and sizes, by id (PRD 122): an episode's enclosure. */
export async function audioFiles(db: Db, ids: string[]) {
  const found = new Map<string, { mime: PodcastAudioMime; bytes: number }>();
  const unique = [...new Set(ids)];
  if (!unique.length) return found;
  const rows = await db
    .select({
      id: mediaAssets.id,
      kind: mediaAssets.kind,
      mime: mediaAssets.mime,
      bytes: mediaAssets.bytes,
    })
    .from(mediaAssets)
    .where(inArray(mediaAssets.id, unique));
  for (const row of rows)
    if (row.kind === "audio" && isPodcastAudio(row.mime))
      found.set(row.id, { mime: row.mime, bytes: row.bytes });
  return found;
}

/** Send summaries by send id. */
export async function summariesOf(
  db: Db,
  rows: SendRow[],
): Promise<Map<string, SendSummary>> {
  const out = new Map<string, SendSummary>();
  if (!rows.length) return out;
  const counts = await db
    .select({
      sendId: deliveries.sendId,
      sent: deliveryCounts.sent,
      queued: deliveryCounts.queued,
      failed: deliveryCounts.failed,
    })
    .from(deliveries)
    .where(
      inArray(
        deliveries.sendId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(deliveries.sendId);
  const byId = new Map(counts.map((row) => [row.sendId, row]));
  for (const row of rows) {
    const found = byId.get(row.id);
    out.set(row.id, {
      id: row.id,
      status: row.status as SendSummary["status"],
      recipients: row.recipients,
      sent: found?.sent ?? 0,
      queued: found?.queued ?? 0,
      failed: found?.failed ?? 0,
      createdAt: row.createdAt.toISOString(),
      startedAt: iso(row.startedAt),
      finishedAt: iso(row.finishedAt),
      pausedReason: row.pausedReason,
    });
  }
  return out;
}

/** Each post's broadcast: the one not cancelled, else the newest. */
export async function broadcastsOf(db: Db, postIds: string[]) {
  const byPost = new Map<string, SendRow>();
  if (!postIds.length) return byPost;
  const rows = await db
    .select()
    .from(sends)
    .where(and(inArray(sends.postId, postIds), eq(sends.kind, "broadcast")))
    .orderBy(asc(sends.createdAt));
  for (const row of rows) {
    if (!row.postId) continue;
    const current = byPost.get(row.postId);
    if (
      !current ||
      current.status === "cancelled" ||
      row.status !== "cancelled"
    )
      byPost.set(row.postId, row);
  }
  return byPost;
}

/**
 * Each send's recipients who opened (privacy opens included), clicked and
 * unsubscribed from it.
 */
export async function engagementOf(db: Db, rows: SendRow[]) {
  const counts = rows.length
    ? await db
        .select({
          sendId: deliveries.sendId,
          opens: sql<number>`count(*) filter (where ${deliveries.openedAt} is not null)::int`,
          clicks: sql<number>`count(*) filter (where ${deliveries.clickedAt} is not null)::int`,
          unsubscribes: sql<number>`count(*) filter (where ${deliveries.unsubscribedAt} is not null)::int`,
        })
        .from(deliveries)
        .where(
          inArray(
            deliveries.sendId,
            rows.map((row) => row.id),
          ),
        )
        .groupBy(deliveries.sendId)
    : [];
  return new Map(counts.map((row) => [row.sendId, row]));
}

/** The newsletter's saved settings, or the defaults. */
export async function readSettings(db: Db) {
  const [row] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.id, settingsId));
  const parsed = newsletterSettingsSchema.safeParse(row?.settings ?? {});
  const dns = dnsCheckSchema.safeParse(row?.dns);
  const accountDns = dnsCheckSchema.safeParse(row?.accountDns);
  return {
    settings: parsed.success ? parsed.data : newsletterSettingsSchema.parse({}),
    dns: dns.success ? dns.data : null,
    accountDns: accountDns.success ? accountDns.data : null,
    warmupStartedAt: row?.warmupStartedAt ?? null,
    referralsOn: row?.referralsOn ?? false,
    paused:
      row?.pausedAt && row.pausedReason
        ? { at: row.pausedAt, reason: row.pausedReason }
        : null,
  };
}

/**
 * Emails the newsletter's sender sent since midnight UTC: broadcasts' and
 * welcome emails' deliveries (test sends store none), and messages to an
 * event's attendees (PRD 147, part C2), which go from the same sender on
 * the same stream. The warm-up caps them together.
 */
export async function sentTodayFromSender(db: Db, at: Date) {
  const start = new Date(at);
  start.setUTCHours(0, 0, 0, 0);
  const [[newsletter], [events]] = await Promise.all([
    db
      .select({ value: count() })
      .from(deliveries)
      .where(gte(deliveries.sentAt, start)),
    db
      .select({ value: count() })
      .from(eventMessageDeliveries)
      .where(gte(eventMessageDeliveries.sentAt, start)),
  ]);
  return (newsletter?.value ?? 0) + (events?.value ?? 0);
}

/** Today's cap left under the warm-up, or null for none. */
export async function warmupLeftToday(
  db: Db,
  saved: Awaited<ReturnType<typeof readSettings>>,
  at: Date,
) {
  if (!saved.settings.warmup) return null;
  const started = saved.warmupStartedAt;
  const day = started
    ? Math.floor((at.getTime() - started.getTime()) / (24 * 60 * 60 * 1000))
    : 0;
  const cap = warmupCap(day);
  if (cap === null) return null;
  return Math.max(0, cap - (await sentTodayFromSender(db, at)));
}

/** The warm-up's first day, set by the first email its sender sends. */
export async function startWarmup(db: Db, at: Date) {
  await db
    .insert(settingsTable)
    .values({ id: settingsId, warmupStartedAt: at, updatedAt: at })
    .onConflictDoUpdate({
      target: settingsTable.id,
      set: {
        warmupStartedAt: sql`coalesce(${settingsTable.warmupStartedAt}, excluded.warmup_started_at)`,
      },
    });
}

/**
 * The postal address every email's footer shows. Newsletter → Sending and
 * Emails → Design (PRD 145, part A) both edit this one value.
 */
export async function savePostalAddress(
  db: Db,
  postalAddress: string,
  actorId: string,
) {
  const { settings } = await readSettings(db);
  if (settings.postalAddress === postalAddress) return;
  const next = newsletterSettingsSchema.parse({ ...settings, postalAddress });
  const values = { settings: next, updatedBy: actorId, updatedAt: new Date() };
  await db
    .insert(settingsTable)
    .values({ id: settingsId, ...values })
    .onConflictDoUpdate({ target: settingsTable.id, set: values });
}

export function createNewsletterPosts(
  db: Database,
  {
    now = () => new Date(),
    sendBlock = async () => null,
    polls: givenPolls,
    emailDesign,
  }: NewsletterServiceDeps,
) {
  const polls = givenPolls ?? createPolls(db, { now });
  async function row(id: string, tx: Db = db) {
    const [found] = await tx.select().from(posts).where(eq(posts.id, id));
    if (!found) throw notFound();
    return found;
  }

  async function adminPost(found: PostRow, tx: Db = db): Promise<AdminPost> {
    const [byAuthor, byTopic, broadcasts] = await Promise.all([
      authorsOf(tx, [found.id]),
      topicsOf(tx, [found.id]),
      broadcastsOf(tx, [found.id]),
    ]);
    const broadcast = broadcasts.get(found.id);
    const summary = broadcast
      ? ((await summariesOf(tx, [broadcast])).get(broadcast.id) ?? null)
      : null;
    return {
      id: found.id,
      kind: found.kind as PostKind,
      title: found.title,
      slug: found.slug,
      subtitle: found.subtitle,
      cover: coverOf(found),
      body: found.body,
      paidBody: found.paidBody,
      access: accessOf(found),
      authorIds: (byAuthor.get(found.id) ?? []).map((author) => author.id),
      topicIds: (byTopic.get(found.id) ?? []).map((topic) => topic.id),
      delivery: found.delivery as PostDelivery,
      subject: found.subject,
      subjectB: found.subjectB,
      subjectTest: subjectTestOf(found.subjectTest),
      preheader: found.preheader,
      seoTitle: found.seoTitle,
      seoDescription: found.seoDescription,
      segment: segmentOf(found.segment),
      status: found.status as PostStatus,
      scheduledAt: iso(found.scheduledAt),
      publishedAt: iso(found.publishedAt),
      createdAt: found.createdAt.toISOString(),
      updatedAt: found.updatedAt.toISOString(),
      comments: found.comments,
      episode: episodeOf(found),
      poll: readPoll(found.poll),
      design: designOf(found),
      agentDrafted: !!found.agentDraftedAt,
      scheduleRequest: found.scheduleRequestedAt
        ? { at: found.scheduleRequestedAt.toISOString() }
        : null,
      send: summary,
    };
  }

  /** Replaces a post's authors or topics, in the order given. */
  async function setLinks(
    tx: Tx,
    postId: string,
    input: { authorIds?: string[]; topicIds?: string[] },
  ) {
    if (input.authorIds) {
      const ids = [...new Set(input.authorIds)];
      await tx.delete(postAuthors).where(eq(postAuthors.postId, postId));
      if (ids.length) {
        const known = await tx
          .select({ id: authors.id })
          .from(authors)
          .where(inArray(authors.id, ids));
        if (known.length !== ids.length)
          throw refused(
            "One of its authors was deleted. Reload and try again.",
          );
        await tx
          .insert(postAuthors)
          .values(
            ids.map((authorId, position) => ({ postId, authorId, position })),
          );
      }
    }
    if (input.topicIds) {
      const ids = [...new Set(input.topicIds)];
      await tx.delete(postTopics).where(eq(postTopics.postId, postId));
      if (ids.length) {
        const known = await tx
          .select({ id: topics.id })
          .from(topics)
          .where(inArray(topics.id, ids));
        if (known.length !== ids.length)
          throw refused("One of its topics was deleted. Reload and try again.");
        await tx
          .insert(postTopics)
          .values(
            ids.map((topicId, position) => ({ postId, topicId, position })),
          );
      }
    }
  }

  /** What stops a post going out as it is (the pre-send check), or null. */
  function issueOf(found: PostRow) {
    return postIssues({
      title: found.title,
      body: found.body,
      paidBody: found.paidBody,
      access: accessOf(found),
      subject: found.subject,
      subjectB: found.subjectB,
      subjectTest:
        sendsEmail(found.delivery as PostDelivery) && !found.publishedAt
          ? subjectTestOf(found.subjectTest)
          : null,
      episode: episodeOf(found),
      campaign:
        found.kind === "campaign"
          ? { segmentId: segmentOf(found.segment).segmentId }
          : undefined,
      design: designOf(found),
    });
  }

  /**
   * A due post's check, for the scheduler: one that can't even be checked
   * (a saved design that can't be read) is held, saying so, rather than
   * stopping every post queued behind it.
   */
  function dueIssue(found: PostRow) {
    try {
      return issueOf(found);
    } catch {
      return unreadableDesign;
    }
  }

  /** The post's content as a send keeps it. */
  async function contentOf(found: PostRow, tx: Db = db): Promise<SendContent> {
    const names = (await authorsOf(tx, [found.id])).get(found.id) ?? [];
    const episode = episodeOf(found);
    return {
      slug: found.slug,
      subject: found.subject.trim() || found.title,
      preheader: found.preheader,
      title: found.title,
      subtitle: found.subtitle,
      cover: coverOf(found),
      body: found.body,
      paidBody: hasPaidPart(found) ? found.paidBody : "",
      access: hasPaidPart(found) ? accessOf(found) : null,
      authors: names.map((author) => author.name),
      webPath: showsOnWeb(found.delivery as PostDelivery)
        ? postPath(found.slug)
        : null,
      episode: episode
        ? { duration: episode.duration, paid: paidEpisode(found) }
        : null,
      ...(found.subjectTest && found.subjectB.trim()
        ? { subjectB: found.subjectB.trim() }
        : {}),
      poll: readPoll(found.poll),
      ...(found.kind === "campaign" && { campaign: true }),
      ...(designOf(found) && { design: designOf(found) }),
      cards: await emailCardsFor(
        [found.body, hasPaidPart(found) ? found.paidBody : ""],
        designOf(found),
      ),
    };
  }

  /**
   * A designed post on the web (PRD 146, part C): its design, what its
   * cards show (one that's gone is left out) and, when it has a social
   * block, the email brand's social links.
   */
  async function designedOnWeb(design: EmailTree) {
    const social = emailTreeLeaves(design).some(
      (block) => block.name === "EmailSocial",
    );
    const [cards, brand] = await Promise.all([
      emailCardsFor([], design),
      social && emailDesign ? emailDesign().catch(() => null) : null,
    ]);
    return {
      design,
      cards: cards ?? {},
      ...(social && {
        socials: (brand?.footer.socials ?? []).map((each) => ({
          label: emailSocialNetworks[each.network],
          url: each.url,
        })),
      }),
    };
  }

  /**
   * Publishes a post now, in a transaction that holds its row. On its
   * first publish, a post that goes by email gets its broadcast, queued (or
   * paused with why, when sending is refused: a schedule that came due
   * after the records broke). A post is emailed once, whatever happens.
   */
  async function publishNow(
    tx: Tx,
    found: PostRow,
    actorId: string | null,
    { blocked }: { blocked: string | null },
  ) {
    const at = now();
    const first = !found.publishedAt;
    await tx
      .update(posts)
      .set({
        status: "published",
        publishedAt: found.publishedAt ?? at,
        scheduledAt: null,
        scheduleRequestedAt: null,
        updatedAt: at,
        updatedBy: actorId ?? found.updatedBy,
      })
      .where(eq(posts.id, found.id));
    if (!first || !sendsEmail(found.delivery as PostDelivery)) return null;
    const content = await contentOf(found, tx);
    const [send] = await tx
      .insert(sends)
      .values({
        id: crypto.randomUUID(),
        postId: found.id,
        kind: "broadcast",
        status: blocked ? "paused" : "queued",
        pausedReason: blocked,
        segment: segmentOf(found.segment),
        content,
        // The split happens when the send starts (sending.ts).
        subjectTest:
          content.subjectB && found.subjectTest
            ? { ...found.subjectTest }
            : null,
        createdBy: actorId,
        createdAt: at,
      })
      .onConflictDoNothing()
      .returning();
    return send ?? null;
  }

  return {
    row,
    adminPost,
    contentOf,
    publishNow,

    /**
     * A send that hasn't started, before it's resumed: the post checked
     * again (refused with what to fix), and its words read again, so a fix
     * made while it waited is what goes.
     */
    async refreshUnstarted(send: Pick<SendRow, "id" | "postId">) {
      if (!send.postId) return;
      const found = await row(send.postId);
      const issue = issueOf(found);
      if (issue) throw refused(issue);
      const content = await contentOf(found);
      await db
        .update(sends)
        .set({
          content,
          subjectTest:
            content.subjectB && found.subjectTest
              ? { ...found.subjectTest }
              : null,
        })
        .where(eq(sends.id, send.id));
    },

    /* Admin: posts ---------------------------------------------------- */

    async list(query: PostListQuery): Promise<AdminPostList> {
      // Campaigns (PRD 145, part C) have their own list.
      const isPost = eq(posts.kind, "post");
      const filters = [
        isPost,
        query.status ? eq(posts.status, query.status) : undefined,
        query.q
          ? or(
              ilike(posts.title, contains(query.q)),
              ilike(posts.slug, contains(query.q)),
            )
          : undefined,
      ].filter(Boolean);
      const where = filters.length ? and(...filters) : undefined;
      const [rows, [total], statusCounts, [audience], [suppressed]] =
        await Promise.all([
          db
            .select()
            .from(posts)
            .where(where)
            .orderBy(desc(posts.updatedAt))
            .limit(newsletterLimits.pageSize)
            .offset((query.page - 1) * newsletterLimits.pageSize),
          db.select({ value: count() }).from(posts).where(where),
          db
            .select({ status: posts.status, value: count() })
            .from(posts)
            .where(isPost)
            .groupBy(posts.status),
          db
            .select({ value: count() })
            .from(subscribers)
            .where(eq(subscribers.status, "confirmed")),
          db.select({ value: count() }).from(suppressions),
        ]);
      const broadcasts = await broadcastsOf(
        db,
        rows.map((post) => post.id),
      );
      const sendRows = [...broadcasts.values()];
      const [summaries, engagement] = await Promise.all([
        summariesOf(db, sendRows),
        engagementOf(db, sendRows),
      ]);
      const counts = Object.fromEntries(
        postStatuses.map((status) => [status, 0]),
      ) as Record<PostStatus, number>;
      for (const row of statusCounts)
        if (row.status in counts) counts[row.status as PostStatus] = row.value;
      return {
        posts: rows.map((post): AdminPostRow => {
          const send = broadcasts.get(post.id);
          return {
            id: post.id,
            slug: post.slug,
            title: post.title,
            status: post.status as PostStatus,
            delivery: post.delivery as PostDelivery,
            paid: hasPaidPart(post),
            scheduledAt: iso(post.scheduledAt),
            publishedAt: iso(post.publishedAt),
            updatedAt: post.updatedAt.toISOString(),
            agentDrafted: !!post.agentDraftedAt,
            scheduleRequested: !!post.scheduleRequestedAt,
            send: send ? (summaries.get(send.id) ?? null) : null,
            opens: send ? (engagement.get(send.id)?.opens ?? 0) : 0,
            clicks: send ? (engagement.get(send.id)?.clicks ?? 0) : 0,
          };
        }),
        total: total?.value ?? 0,
        counts,
        audience: {
          confirmed: audience?.value ?? 0,
          suppressed: suppressed?.value ?? 0,
        },
      };
    },

    async post(id: string) {
      return adminPost(await row(id));
    },

    /**
     * A new draft with its title, and an address made from it when none is
     * given. A campaign (PRD 145, part C) is email only, to a segment of
     * people; its address, never shown, only tags its links' visits.
     */
    async create(
      actorId: string,
      input: z.infer<typeof postCreateSchema>,
      {
        agent = false,
        campaign,
      }: { agent?: boolean; campaign?: { segmentId: string | null } } = {},
    ) {
      const at = now();
      const base = input.slug ?? (slugFrom(input.title) || "post");
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const id = crypto.randomUUID();
        const slug = campaign
          ? `${base.slice(0, 80)}-${id.slice(0, 8)}`
          : attempt === 0 || input.slug
            ? base
            : `${base.slice(0, 90)}-${attempt + 1}`;
        try {
          const created = await db.transaction(async (tx) => {
            // Held until the campaign is in, so it can't be deleted meanwhile.
            const segmentId = campaign?.segmentId;
            if (segmentId && !(await segmentsFound(tx, [segmentId])).size)
              throw refused(
                "That segment doesn't exist any more. Choose another.",
              );
            const [inserted] = await tx
              .insert(posts)
              .values({
                id,
                slug,
                title: input.title,
                ...input.start,
                // Only a campaign is built in Design (PRD 146); a post
                // started from a designed template takes its words.
                design: (campaign && input.start?.design) || null,
                ...(campaign && {
                  kind: "campaign",
                  delivery: "email",
                  comments: false,
                  segment: campaignSegment(segmentId ?? null),
                }),
                createdBy: actorId,
                updatedBy: actorId,
                createdAt: at,
                updatedAt: at,
                agentDraftedAt: agent ? at : null,
              })
              .returning();
            return inserted as PostRow;
          });
          return adminPost(created);
        } catch (error) {
          if (!slugTaken(error)) throw error;
          if (input.slug)
            throw new HTTPException(409, {
              message: "Another post uses that address",
              cause: { code: "CONFLICT" },
            });
        }
      }
      throw new HTTPException(409, {
        message: "Another post uses that address",
        cause: { code: "CONFLICT" },
      });
    },

    /**
     * Saves the fields given. A save from an editor that loaded an older
     * copy is refused with CONFLICT. A post that has gone out keeps its
     * address, and its email can't change once it's sending.
     */
    async update(
      actorId: string,
      id: string,
      input: PostUpdate,
      { agent = false }: { agent?: boolean } = {},
    ) {
      return db.transaction(async (tx) => {
        const [found] = await tx
          .select()
          .from(posts)
          .where(eq(posts.id, id))
          .for("update");
        if (!found) throw notFound();
        if (
          input.baseUpdatedAt &&
          new Date(input.baseUpdatedAt).getTime() !== found.updatedAt.getTime()
        )
          throw new HTTPException(409, {
            message:
              "Someone else saved this post. Reload to see their changes.",
            cause: { code: "CONFLICT" },
          });
        if (agent && found.status !== "draft")
          throw refused(
            "Agents only edit drafts. Ask an admin to change a scheduled or published post.",
          );
        if (input.slug && input.slug !== found.slug && found.publishedAt)
          throw refused(
            "A published post keeps its address, so links to it keep working.",
          );
        const {
          baseUpdatedAt: _base,
          authorIds,
          topicIds,
          poll: pollInput,
          ...given
        } = input;
        // A campaign stays one email to a segment of people: nothing on
        // the site, no paywall, episode or poll, and once it's scheduled
        // it can't be widened to every subscriber.
        const campaign = found.kind === "campaign";
        const savedSegment = segmentOf(found.segment).segmentId;
        if (campaign && given.segment) {
          if (found.publishedAt && given.segment.segmentId !== savedSegment)
            throw refused(
              "This campaign has been sent, so who it went to can't change.",
            );
          if (found.status !== "draft" && !given.segment.segmentId)
            throw refused(
              "A scheduled or sent campaign keeps a segment. Unschedule it to change who it goes to.",
            );
        }
        const designParts =
          !campaign && given.design
            ? emailTreeMarkdownParts(given.design, newsletterLimits.body)
            : null;
        const fields: typeof given = campaign
          ? {
              ...given,
              delivery: "email",
              access: null,
              paidBody: "",
              episode: null,
              comments: false,
              ...(given.segment && {
                segment: campaignSegment(given.segment.segmentId),
              }),
            }
          : designParts
            ? {
                ...given,
                // A designed post's words, split at any EmailPaywallBreak:
                // `body` (free part) feeds search, RSS, reading time and
                // translations; `paidBody` mirrors the paid portion below
                // the break so paid status and Markdown fallback stay in sync.
                body: designParts.body,
                paidBody: designParts.paidBody,
                ...(designParts.hasBreak &&
                  !(given.access ?? found.access) && {
                    access: {
                      rule: { ...defaultPostAccess.rule },
                      paywall: defaultPostAccess.paywall,
                    },
                  }),
              }
            : given;
        // An episode's audio is a library audio file (PRD 122).
        if (
          fields.episode &&
          !(await audioFiles(tx, [fields.episode.audioId])).size
        )
          throw refused(
            "That audio file isn't in the library any more. Choose another.",
          );
        // A saved segment of people it narrows to (PRD 123, part B), held
        // until the save is in so it can't be deleted meanwhile. The one it
        // has already isn't checked: a sent one's may be gone since, and
        // an unsent one's can't be deleted from under it.
        const segmentId = fields.segment?.segmentId;
        if (
          segmentId &&
          segmentId !== savedSegment &&
          !(await segmentsFound(tx, [segmentId])).size
        )
          throw refused(
            "That segment doesn't exist any more. Choose another, or none.",
          );
        // The poll keeps its ids through an edit, and loses the votes for
        // what the edit takes away. Left out, it stays as it is.
        let pollChange = {};
        if (pollInput !== undefined && !campaign) {
          const before = readPoll(found.poll);
          const poll = pollInput && settlePoll(pollInput, before);
          await polls.settleEdit(tx, before, poll);
          pollChange = { poll };
        }
        const at = now();
        try {
          await tx
            .update(posts)
            .set({
              ...fields,
              ...pollChange,
              updatedAt: at,
              updatedBy: actorId,
              // A person's edit makes it theirs; an agent's keeps the flag.
              ...(agent ? {} : { agentDraftedAt: null }),
            })
            .where(eq(posts.id, id));
        } catch (error) {
          if (slugTaken(error))
            throw new HTTPException(409, {
              message: "Another post uses that address",
              cause: { code: "CONFLICT" },
            });
          throw error;
        }
        await setLinks(tx, id, { authorIds, topicIds });
        return adminPost(await row(id, tx), tx);
      });
    },

    /** Deletes a draft, or a post that never went by email. */
    async remove(id: string) {
      const found = await row(id);
      const [send] = await db
        .select({ id: sends.id })
        .from(sends)
        .where(and(eq(sends.postId, id), eq(sends.kind, "broadcast")))
        .limit(1);
      if (send)
        throw refused(
          "This post was emailed, so it stays for its results. Archive it to take it off the site.",
        );
      await db.transaction(async (tx) => {
        await polls.forget(tx, readPoll(found.poll));
        await tx.delete(posts).where(eq(posts.id, id));
      });
      return { id: found.id, title: found.title };
    },

    /**
     * Publishes now, or schedules it for `at` (in the future, or refused).
     * A post that goes by email is refused while sending is (the records,
     * the provider, the postal address), with what to fix.
     */
    async publish(actorId: string, id: string, at?: string) {
      return db.transaction(async (tx) => {
        const [found] = await tx
          .select()
          .from(posts)
          .where(eq(posts.id, id))
          .for("update");
        if (!found) throw notFound();
        const issue = issueOf(found);
        if (issue) throw refused(issue);
        const emails =
          !found.publishedAt && sendsEmail(found.delivery as PostDelivery);
        if (emails) {
          const blocked = await sendBlock();
          if (blocked) throw refused(blocked, "SENDING_BLOCKED");
        }
        if (at) {
          // A schedule never sends now: a time that has passed (or a clock
          // that's behind) asks for a new one.
          if (new Date(at).getTime() <= now().getTime() + scheduleLeadMs / 2)
            throw refused("Pick a time at least a minute from now.");
          if (found.publishedAt)
            throw refused("This post is already published.");
          await tx
            .update(posts)
            .set({
              status: "scheduled",
              scheduledAt: new Date(at),
              scheduleRequestedAt: null,
              updatedAt: now(),
              updatedBy: actorId,
            })
            .where(eq(posts.id, id));
          return { post: await adminPost(await row(id, tx), tx), send: null };
        }
        const send = await publishNow(tx, found, actorId, { blocked: null });
        return { post: await adminPost(await row(id, tx), tx), send };
      });
    },

    /** Back to a draft: a scheduled post, or an agent's schedule request. */
    async unschedule(actorId: string, id: string) {
      const found = await row(id);
      if (found.status !== "scheduled" && !found.scheduleRequestedAt)
        throw refused("This post isn't scheduled.");
      await db
        .update(posts)
        .set({
          status: found.status === "scheduled" ? "draft" : found.status,
          scheduledAt: null,
          scheduleRequestedAt: null,
          updatedAt: now(),
          updatedBy: actorId,
        })
        .where(eq(posts.id, id));
      return adminPost(await row(id));
    },

    /** Off the site and the archive; its results stay. */
    async archive(actorId: string, id: string) {
      const found = await row(id);
      if (found.status === "archived") return adminPost(found);
      if (found.status === "scheduled") throw refused("Unschedule it first.");
      await db
        .update(posts)
        .set({ status: "archived", updatedAt: now(), updatedBy: actorId })
        .where(eq(posts.id, id));
      return adminPost(await row(id));
    },

    /** An agent asks for a time; nothing is scheduled until an admin confirms. */
    async requestSchedule(actorId: string, id: string, at: string) {
      const found = await row(id);
      if (found.status !== "draft")
        throw refused("Only a draft can be put forward for scheduling.");
      const when = new Date(at);
      if (when.getTime() <= now().getTime())
        throw refused("Pick a time in the future.");
      await db
        .update(posts)
        .set({
          scheduleRequestedAt: when,
          updatedAt: now(),
          updatedBy: actorId,
        })
        .where(eq(posts.id, id));
      return adminPost(await row(id));
    },

    /** Scheduled posts that are due, claimed so one replica publishes each. */
    async publishDue(
      onSend: (send: SendRow, post: PostRow) => Promise<unknown>,
    ) {
      let published = 0;
      for (;;) {
        const done = await db.transaction(async (tx) => {
          const [due] = await tx
            .select()
            .from(posts)
            .where(
              and(eq(posts.status, "scheduled"), lte(posts.scheduledAt, now())),
            )
            .orderBy(asc(posts.scheduledAt))
            .limit(1)
            .for("update", { skipLocked: true });
          if (!due) return null;
          // Edited since it was scheduled, it may no longer pass the check
          // Send runs (an emptied body): its send waits, saying why.
          const emails =
            !due.publishedAt && sendsEmail(due.delivery as PostDelivery);
          const issue = emails ? dueIssue(due) : null;
          const blocked = issue
            ? `${scheduleCheckFailed} ${issue}`
            : emails
              ? await sendBlock()
              : null;
          const send = await publishNow(tx, due, null, { blocked });
          return { due, send };
        });
        if (!done) break;
        published += 1;
        if (done.send) await onSend(done.send, done.due);
      }
      return published;
    },

    /* Who gets it ------------------------------------------------------ */

    /** The exact recipients a post's send would have now. */
    async audience(id: string, segment?: Segment): Promise<AudienceCount> {
      const found = await row(id);
      const { recipients, excluded } = await recipientsOf(
        db,
        segment ?? segmentOf(found.segment),
        hasPaidPart(found) ? (accessOf(found)?.rule ?? null) : null,
      );
      const paid = recipients.filter((recipient) => recipient.paid).length;
      return {
        total: recipients.length,
        paid,
        free: recipients.length - paid,
        excluded,
      };
    },

    /* What readers see ------------------------------------------------- */

    /**
     * Published posts on the web by slug, as cards: what an email's post
     * cards show (PRD 145, part B). Email-only posts have no page to link to.
     */
    async cardsBySlug(
      slugs: readonly string[],
    ): Promise<Pick<PostCard, "slug" | "title" | "subtitle" | "cover">[]> {
      if (!slugs.length) return [];
      const rows = await db
        .select({
          slug: posts.slug,
          title: posts.title,
          subtitle: posts.subtitle,
          cover: posts.cover,
        })
        .from(posts)
        .where(
          and(
            inArray(posts.slug, [...slugs]),
            eq(posts.status, "published"),
            ne(posts.delivery, "email"),
          ),
        );
      return rows.map((row) => ({ ...row, cover: coverOf(row) }));
    },

    /** The newest published posts on the web, for a digest's starter. */
    async latest(limit: number) {
      return db
        .select({ slug: posts.slug, title: posts.title })
        .from(posts)
        .where(and(eq(posts.status, "published"), ne(posts.delivery, "email")))
        .orderBy(desc(posts.publishedAt))
        .limit(limit);
    },

    /** Published posts on the web, newest first, for the archive. */
    async archiveOf(query: ArchiveQuery): Promise<Archive> {
      const live = and(
        eq(posts.status, "published"),
        ne(posts.delivery, "email"),
      );
      let topicId: string | null = null;
      if (query.topic) {
        const [topic] = await db
          .select({ id: topics.id })
          .from(topics)
          .where(eq(topics.slug, query.topic));
        if (!topic)
          return { posts: [], topics: await topicCounts(), matching: 0 };
        topicId = topic.id;
      }
      const where = and(
        live,
        query.q
          ? or(
              ilike(posts.title, contains(query.q)),
              ilike(posts.subtitle, contains(query.q)),
            )
          : undefined,
        topicId
          ? inArray(
              posts.id,
              db
                .select({ id: postTopics.postId })
                .from(postTopics)
                .where(eq(postTopics.topicId, topicId)),
            )
          : undefined,
      );
      const [rows, [matching], counts] = await Promise.all([
        db
          .select()
          .from(posts)
          .where(where)
          .orderBy(desc(posts.publishedAt))
          .limit(newsletterLimits.archivePage)
          .offset(query.offset),
        db.select({ value: count() }).from(posts).where(where),
        topicCounts(),
      ]);
      return {
        posts: await cards(rows),
        topics: counts,
        matching: matching?.value ?? 0,
      };

      async function topicCounts() {
        const found = await db
          .select({
            slug: topics.slug,
            name: topics.name,
            count: sql<number>`count(*)::int`,
          })
          .from(postTopics)
          .innerJoin(topics, eq(topics.id, postTopics.topicId))
          .innerJoin(posts, eq(posts.id, postTopics.postId))
          .where(live)
          .groupBy(topics.slug, topics.name)
          .orderBy(desc(sql`count(*)`), asc(topics.name));
        return found;
      }
    },

    /**
     * What a post's address shows: the post, with the part below its break
     * only for a reader who passes the lock (`lock` asks for them). A draft,
     * scheduled, archived or email-only post is a 404 unless an admin is
     * looking (`preview`).
     */
    async page(
      slug: string,
      {
        admin,
        lock,
      }: {
        admin: boolean;
        lock: (access: PostAccess) => Promise<LockCheck>;
      },
    ): Promise<{
      slug: string;
      newsletter: SiteNewsletter;
      preview: boolean;
      paywalled: boolean;
      signedIn?: boolean;
      paywalls?: SitePaywall[];
    }> {
      const [found] = await db.select().from(posts).where(eq(posts.slug, slug));
      const visible = !!found && postOnSite(found);
      if (!found || (!visible && !admin)) throw notFound();
      const [card] = await cards([found], { bios: true });
      const access = hasPaidPart(found) ? accessOf(found) : null;
      const check = access ? await lock(access) : null;
      const open = !check || check.open;
      const episode = episodeOf(found);
      const audio = episode
        ? (await audioFiles(db, [episode.audioId])).get(episode.audioId)
        : undefined;
      const paid = paidEpisode(found);
      const design = designOf(found);
      const post: PublicPost = {
        ...(card as PostCard),
        id: found.id,
        // An email's buttons, cards and columns read as links on the web.
        body: plainEmailMarkdown(found.body),
        paidBody: access
          ? open
            ? plainEmailMarkdown(found.paidBody)
            : null
          : null,
        // The player's audio for this reader (PRD 122): an admin's preview
        // of a post that isn't out plays the library's original.
        episode: episode
          ? {
              duration: episode.duration,
              number: episode.number,
              season: episode.season,
              type: episode.type,
              explicit: episode.explicit,
              paid,
              audio:
                audio && (open || !paid)
                  ? {
                      mime: audio.mime,
                      src: visible
                        ? episodeAudioPath(
                            found.id,
                            podcastAudio[audio.mime].extension,
                          )
                        : `/api/admin/media/${episode.audioId}/original`,
                    }
                  : null,
            }
          : null,
        sealed:
          access && !open
            ? { rule: access.rule, paywall: check?.paywall?.id ?? "" }
            : null,
        updatedAt: found.updatedAt.toISOString(),
        seoTitle: found.seoTitle,
        seoDescription: found.seoDescription,
        poll: readPoll(found.poll),
        // Designed on the canvas (PRD 146, part C; paywall break sealing in
        // PRD 159, part B): sealed readers receive only the blocks strictly
        // before the paywall break so paid blocks never leave the server.
        ...(design &&
          (await designedOnWeb(
            access && !open ? emailTreeBeforePaywall(design) : design,
          ))),
      };
      return {
        slug: newsletterPageSlugs.post,
        newsletter: { kind: "post", post, preview: !visible },
        preview: !visible,
        paywalled: !!access,
        ...(check ? { signedIn: check.signedIn } : {}),
        ...(check?.paywall ? { paywalls: [check.paywall] } : {}),
      };
    },

    /**
     * What the page editor can preview the Post page with (PRD 156, part
     * B): every post with a page on the web, newest first (drafts, which
     * have no date yet, after by their last change). Only published ones
     * unless `drafts`. Read only.
     */
    async pageItems({
      drafts,
    }: {
      drafts: boolean;
    }): Promise<PostPagePreview["items"]> {
      const rows = await db
        .select({
          id: posts.id,
          slug: posts.slug,
          title: posts.title,
          status: posts.status,
          cover: posts.cover,
        })
        .from(posts)
        .where(
          and(
            ne(posts.delivery, "email"),
            drafts ? undefined : eq(posts.status, "published"),
          ),
        )
        .orderBy(
          sql`${posts.publishedAt} desc nulls last`,
          desc(posts.updatedAt),
          asc(posts.id),
        )
        .limit(200);
      return rows.map((row) => ({
        ...row,
        status: row.status as PostStatus,
        cover: coverOf(row)?.src ?? null,
      }));
    },

    /** Whether a post's address is one visitors can't see yet (an admin's preview). */
    async hidden(slug: string) {
      const [found] = await db
        .select({ status: posts.status, delivery: posts.delivery })
        .from(posts)
        .where(eq(posts.slug, slug));
      return !!found && !postOnSite(found);
    },

    /** Whether the post at this slug has a part only some readers get. */
    async sealedAt(slug: string) {
      const [found] = await db
        .select({
          access: posts.access,
          paidBody: posts.paidBody,
          episode: posts.episode,
        })
        .from(posts)
        .where(and(eq(posts.slug, slug), eq(posts.status, "published")));
      return !!found && hasPaidPart(found);
    },

    /** Published web posts with their words (never a paid part), for feeds and search. */
    async catalogue(limit?: number) {
      const query = db
        .select()
        .from(posts)
        .where(and(eq(posts.status, "published"), ne(posts.delivery, "email")))
        .orderBy(desc(posts.publishedAt));
      const rows = limit ? await query.limit(limit) : await query;
      const [byAuthor, byTopic] = await Promise.all([
        authorsOf(
          db,
          rows.map((post) => post.id),
        ),
        topicsOf(
          db,
          rows.map((post) => post.id),
        ),
      ]);
      return rows.map((post) => ({
        row: post,
        authors: byAuthor.get(post.id) ?? [],
        topics: byTopic.get(post.id) ?? [],
      }));
    },

    /** The newsletter's system pages that are published. */
    async livePages() {
      const rows = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(
          and(
            inArray(pages.slug, newsletterPageSlugList),
            isNotNull(pages.publishedAt),
          ),
        );
      return new Set(rows.map((page) => page.slug));
    },

    /* Preferences (no sign-in: the email's link proves the address) ---- */

    async preferences(
      subscriberId: string,
    ): Promise<NewsletterPreferences | null> {
      const [found] = await db
        .select()
        .from(subscribers)
        .where(eq(subscribers.id, subscriberId));
      if (!found) return null;
      const available = await db
        .select({ id: topics.id, slug: topics.slug, name: topics.name })
        .from(topics)
        .orderBy(asc(topics.name));
      const known = new Set(available.map((topic) => topic.id));
      return {
        email: found.email,
        status: found.status as NewsletterPreferences["status"],
        topics: found.topicIds
          ? found.topicIds.filter((id) => known.has(id))
          : null,
        available,
      };
    },

    async savePreferences(subscriberId: string, chosen: string[] | null) {
      let topicIds: string[] | null = null;
      if (chosen?.length) {
        const known = await db
          .select({ id: topics.id })
          .from(topics)
          .where(inArray(topics.id, chosen));
        topicIds = known.map((topic) => topic.id);
      }
      await db
        .update(subscribers)
        .set({ topicIds, updatedAt: now() })
        .where(eq(subscribers.id, subscriberId));
    },

    /** Drafts an agent wrote that no person has touched, newest first. */
    async agentDrafts() {
      return db
        .select({ id: posts.id, title: posts.title })
        .from(posts)
        .where(
          and(
            eq(posts.status, "draft"),
            sql`${posts.agentDraftedAt} is not null`,
          ),
        )
        .orderBy(desc(posts.updatedAt));
    },
  };

  /** Posts as cards; a post's page has its authors' bios too (`bios`). */
  async function cards(
    rows: PostRow[],
    { bios = false }: { bios?: boolean } = {},
  ): Promise<PostCard[]> {
    const ids = rows.map((post) => post.id);
    const [byAuthor, byTopic] = await Promise.all([
      authorsOf(db, ids, { bios }),
      topicsOf(db, ids),
    ]);
    return rows.map((post) => ({
      ...episodeCard(post),
      slug: post.slug,
      title: post.title,
      subtitle: post.subtitle,
      cover: coverOf(post),
      authors: (byAuthor.get(post.id) ?? []).map(
        ({ id: _id, ...author }) => author,
      ),
      topics: (byTopic.get(post.id) ?? []).map(
        ({ id: _id, ...topic }) => topic,
      ),
      publishedAt: (post.publishedAt ?? post.updatedAt).toISOString(),
      paid: hasPaidPart(post),
      readingMinutes: readingMinutes(
        post.subtitle,
        `${post.body}\n\n${hasPaidPart(post) ? post.paidBody : ""}`,
      ),
    }));
  }
}
export type NewsletterPosts = ReturnType<typeof createNewsletterPosts>;

/** Why a send past the test list is refused now, or null when it may go. */
export function blockReason({
  problem,
  kind,
  settings,
  dns,
}: {
  problem: string | null;
  kind: string | null;
  settings: NewsletterSettings;
  dns: DnsCheck | null;
}) {
  if (problem) return problem;
  if (!settings.domain)
    return "Choose a sending domain, like news.example.com, in Sending settings.";
  if (!settings.postalAddress.trim())
    return "Add your postal address in Sending settings: every newsletter must carry one.";
  // The development log delivers nothing, so it needs no records.
  if (kind === "log") return null;
  if (dns && dns.domain !== settings.domain)
    return "The sending domain changed: check its records again.";
  return dnsBlock(dns);
}
