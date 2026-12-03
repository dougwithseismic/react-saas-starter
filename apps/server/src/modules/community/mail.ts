/*
 * Community email (PRD 102, part A2): instant emails for mentions, replies
 * and new posts in followed spaces, a daily or weekly digest, and an email
 * to admins when a report waits too long. The server ticks this every
 * minute. Everything goes through PRD 100's sending: its provider, its
 * block (no provider, unverified records, a pause) and its suppressions,
 * with a one-click unsubscribe per topic. While sending is blocked nothing
 * is claimed, so a site without a provider builds up no backlog: an
 * instant email older than two days is let go.
 *
 * Each email is claimed in community_emails on a unique (user, key)
 * before it's sent, so a second server ticking at the same moment sends
 * nothing twice. An instant email is also marked on its notification
 * (`emailed_at`), which is how a run finds the ones still to look at. A
 * send the provider was too busy for gives its claim back, and the next
 * tick tries again with the same idempotency key.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type CommunityEmailTopic,
  type CommunityNotification,
  communityEmailTopicSchema,
  communityExcerpt,
  communityHref,
  escapeHtml,
  fromAddress,
  isReadOnly,
} from "@repo/contracts";
import {
  alias,
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { CommentsService } from "../comments/service.js";
import { readSettings } from "../newsletter/service.js";
import {
  type OutgoingEmail,
  type Transport,
  TransportError,
} from "../newsletter/transport.js";
import {
  type Community,
  type CommunityScope,
  isLive,
  titleOf,
} from "./service.js";

const {
  communityBans,
  communityEmails,
  communityMemberSettings,
  communityNotifications,
  communityPosts,
  communityReports,
  communitySpaceSettings,
  communitySpaces,
  communityVisits,
  newsletterSuppressions,
  user: users,
} = schema;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const communityMailTimes = {
  // An instant email not sent within this (sending was blocked) is let go.
  recent: 2 * day,
  // Instant emails, digests and report alerts looked at per run.
  batch: 100,
  digests: 200,
  alerts: 20,
  // Digests go after this hour (UTC): daily each day, weekly on Mondays.
  digestHour: 8,
  // Claims are kept this long, then pruned once a day.
  keep: 180 * day,
} as const;

type CommunityMailRun = {
  sent: number;
  failed: number;
  skipped: number;
};

/* The one-click link ------------------------------------------------------ */

const encode = (value: string) => Buffer.from(value).toString("base64url");
const decode = (value: string) => Buffer.from(value, "base64url").toString();

function mailMac(secret: string, userId: string, topic: string) {
  return createHmac("sha256", secret)
    .update(`community-email:${userId}:${topic}`)
    .digest("base64url");
}

/** The token in an email's "turn these off" link: whose, and which topic. */
function communityMailToken(
  secret: string,
  userId: string,
  topic: CommunityEmailTopic,
) {
  return `${encode(userId)}.${encode(topic)}.${mailMac(secret, userId, topic)}`;
}

/** Whom and what a link was made for; null if it isn't one. */
export function readCommunityMailToken(secret: string, token: string) {
  const [user, topicPart, given, extra] = token.split(".");
  if (!user || !topicPart || !given || extra !== undefined) return null;
  const userId = decode(user);
  const topic = communityEmailTopicSchema.safeParse(decode(topicPart));
  if (!userId || !topic.success) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(mailMac(secret, userId, topic.data));
  return a.length === b.length && timingSafeEqual(a, b)
    ? { userId, topic: topic.data }
    : null;
}

/* Periods ---------------------------------------------------------------- */

/**
 * The digest period that's due at `at`: its claim key and when it began
 * (members active since then are skipped). Null before the day's hour.
 */
export function digestPeriod(choice: "daily" | "weekly", at: Date) {
  const due = new Date(
    Date.UTC(
      at.getUTCFullYear(),
      at.getUTCMonth(),
      at.getUTCDate(),
      communityMailTimes.digestHour,
    ),
  );
  if (choice === "weekly") {
    // Back to this week's Monday.
    due.setUTCDate(due.getUTCDate() - ((due.getUTCDay() + 6) % 7));
  }
  if (due.getTime() > at.getTime()) {
    due.setUTCDate(due.getUTCDate() - (choice === "weekly" ? 7 : 1));
  }
  const since = new Date(due.getTime() - (choice === "weekly" ? 7 : 1) * day);
  return {
    key: `digest:${choice}:${due.toISOString().slice(0, 10)}`,
    due,
    since,
  };
}

/** Deletes claims older than 180 days. Returns how many. */
async function pruneCommunityEmails(db: Database, now = new Date()) {
  const gone = await db
    .delete(communityEmails)
    .where(
      lt(
        communityEmails.createdAt,
        new Date(now.getTime() - communityMailTimes.keep),
      ),
    )
    .returning({ id: communityEmails.id });
  return gone.length;
}

/* The emails ------------------------------------------------------------- */

type Recipient = { id: string; name: string; email: string; role: string };
type Message = {
  subject: string;
  intro: string;
  items: { title: string; meta: string; excerpt: string; href: string }[];
  action: { label: string; href: string };
  footer: string;
};

/** The address isn't suppressed from sending (a bounce or a complaint). */
/** Who an email goes to. */
const recipient = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
};
const mailable = sql`not exists (select 1 from ${newsletterSuppressions} where ${newsletterSuppressions.email} = lower(${users.email}))`;

export function createCommunityMail(
  db: Database,
  {
    community,
    transport,
    block,
    origin: givenOrigin,
    siteName,
    secret,
    membersHome = async () => "/members",
    comments,
    logger,
    now = () => new Date(),
  }: {
    community: Pick<Community, "scopeFor" | "settings" | "digestFor">;
    /**
     * Comments on lessons and posts (PRD 101, part B): replies to a
     * member's comment, and comments on what someone teaches or wrote.
     */
    comments?: Pick<CommentsService, "unmailed" | "unmark" | "reads">;
    /** PRD 100's provider adapter; null when the site has none. */
    transport: () => Transport | null;
    /** PRD 100's block: a reason sending can't go now, or null. */
    block: () => Promise<string | null>;
    origin: string;
    siteName: string;
    /** Signs the one-click links (BETTER_AUTH_SECRET). */
    secret: string;
    /** Members' home, where the email settings are. */
    membersHome?: () => Promise<string>;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const origin = givenOrigin.replace(/\/+$/, "");
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
  const offLink = (userId: string, topic: CommunityEmailTopic) =>
    `${origin}/email/community?token=${encodeURIComponent(communityMailToken(secret, userId, topic))}`;
  const oneClick = (userId: string, topic: CommunityEmailTopic) =>
    `${origin}/api/community/email/unsubscribe/one-click?token=${encodeURIComponent(communityMailToken(secret, userId, topic))}`;
  let prunedAt = 0;

  function render(
    to: Recipient,
    from: string,
    message: Message,
    topic: CommunityEmailTopic | null,
  ): OutgoingEmail {
    const lines = [
      `Hi ${firstName(to.name)},`,
      "",
      message.intro,
      "",
      ...message.items.flatMap((item) => [
        item.title,
        item.meta,
        ...(item.excerpt ? [item.excerpt] : []),
        item.href,
        "",
      ]),
      `${message.action.label}: ${message.action.href}`,
      "",
      message.footer,
      ...(topic ? [`Turn these off: ${offLink(to.id, topic)}`] : []),
    ];
    const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1f1f1d">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 12px">Hi ${escapeHtml(firstName(to.name))},</p>
<p style="margin:0 0 20px;line-height:1.5">${escapeHtml(message.intro)}</p>
${message.items
  .map(
    (
      item,
    ) => `<div style="margin:0 0 18px;padding:0 0 18px;border-bottom:1px solid #ecebe7">
<a href="${escapeHtml(item.href)}" style="font-weight:600;color:#1f1f1d;text-decoration:none">${escapeHtml(item.title)}</a>
<div style="margin:4px 0 0;font-size:13px;color:#6b6a65">${escapeHtml(item.meta)}</div>
${item.excerpt ? `<p style="margin:8px 0 0;line-height:1.5;color:#3a3936">${escapeHtml(item.excerpt)}</p>` : ""}
</div>`,
  )
  .join("\n")}
<p style="margin:8px 0 24px"><a href="${escapeHtml(message.action.href)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#1f1f1d;color:#fff;text-decoration:none">${escapeHtml(message.action.label)}</a></p>
<p style="margin:0;font-size:12px;line-height:1.5;color:#6b6a65">${escapeHtml(message.footer)}${topic ? ` <a href="${escapeHtml(offLink(to.id, topic))}" style="color:#6b6a65">Turn these off</a>.` : ""}</p>
</div></body></html>`;
    return {
      from,
      to: to.email,
      subject: message.subject,
      text: lines.join("\n"),
      html,
      headers: topic
        ? {
            "List-Unsubscribe": `<${oneClick(to.id, topic)}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : {},
    };
  }

  /** The claim for one email: its id for this run, null if another holds it. */
  async function claim(
    userId: string,
    kind: string,
    key: string,
    status = "sending",
  ) {
    const [made] = await db
      .insert(communityEmails)
      .values({
        id: crypto.randomUUID(),
        userId,
        kind,
        key,
        status,
        createdAt: now(),
      })
      .onConflictDoNothing()
      .returning({ id: communityEmails.id });
    return made?.id ?? null;
  }

  /**
   * Sends a claimed email and records how it went. A provider too busy
   * for it gives the claim back (and `release` runs) for the next tick.
   */
  async function transmit(
    run: CommunityMailRun,
    sender: Transport,
    claimId: string,
    idempotency: string,
    email: OutgoingEmail,
    release?: () => Promise<unknown>,
  ) {
    let outcome: { ok: true } | { ok: false; error: string; retry: boolean };
    try {
      const [result] = await sender.send([email], idempotency);
      outcome = result
        ? result.ok
          ? { ok: true }
          : result
        : { ok: false, error: "No answer", retry: true };
    } catch (error) {
      outcome = {
        ok: false,
        error: error instanceof Error ? error.message : "Sending failed",
        retry: error instanceof TransportError ? error.retry : true,
      };
    }
    if (outcome.ok) {
      await db
        .update(communityEmails)
        .set({ status: "sent", sentAt: now() })
        .where(eq(communityEmails.id, claimId));
      run.sent++;
      return;
    }
    logger?.warn(
      { retry: outcome.retry },
      outcome.retry
        ? "A community email couldn't go; it's tried again next run"
        : "A community email was refused",
    );
    if (outcome.retry) {
      await db.delete(communityEmails).where(eq(communityEmails.id, claimId));
      await release?.();
      return;
    }
    await db
      .update(communityEmails)
      .set({ status: "failed", error: outcome.error.slice(0, 500) })
      .where(eq(communityEmails.id, claimId));
    run.failed++;
  }

  /* Instant emails ------------------------------------------------------- */

  async function instant(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const n = communityNotifications;
    const thread = alias(communityPosts, "thread");
    const actor = alias(users, "actor");
    const ms = communityMemberSettings;
    const ss = communitySpaceSettings;
    const rows = await db
      .select({
        id: n.id,
        kind: n.kind,
        createdAt: n.createdAt,
        user: recipient,
        actorName: actor.name,
        post: communityPosts,
        thread,
        space: {
          id: communitySpaces.id,
          slug: communitySpaces.slug,
          name: communitySpaces.name,
        },
        mailable: sql<boolean>`${mailable}`,
      })
      .from(n)
      .innerJoin(users, eq(users.id, n.userId))
      .innerJoin(communityPosts, eq(communityPosts.id, n.postId))
      .innerJoin(thread, eq(thread.id, n.threadId))
      .innerJoin(communitySpaces, eq(communitySpaces.id, thread.spaceId))
      .leftJoin(actor, eq(actor.id, n.actorId))
      .leftJoin(ms, eq(ms.userId, n.userId))
      .leftJoin(
        ss,
        and(eq(ss.userId, n.userId), eq(ss.spaceId, thread.spaceId)),
      )
      .where(
        and(
          isNull(n.emailedAt),
          inArray(n.kind, ["mention", "reply", "post"]),
          gt(
            n.createdAt,
            new Date(now().getTime() - communityMailTimes.recent),
          ),
          // What they asked to hear by email.
          sql`coalesce(${ss.email}, 'mentions') <> 'none'`,
          sql`(${n.kind} <> 'post' or ${ss.email} = 'all')`,
          sql`(${n.kind} <> 'mention' or coalesce(${ms.mentionEmails}, true))`,
          sql`(${n.kind} <> 'reply' or coalesce(${ms.replyEmails}, true))`,
        ),
      )
      .orderBy(asc(n.createdAt))
      .limit(communityMailTimes.batch);
    if (!rows.length) return;
    const { path } = await community.settings();
    const home = await membersHome();
    const scopes = new Map<string, CommunityScope>();
    // A notification is this run's once it's marked.
    const taken = await db
      .update(n)
      .set({ emailedAt: now() })
      .where(
        and(
          inArray(
            n.id,
            rows.map((row) => row.id),
          ),
          isNull(n.emailedAt),
        ),
      )
      .returning({ id: n.id });
    const ours = new Set(taken.map((row) => row.id));
    for (const row of rows) {
      if (!ours.has(row.id)) continue;
      const person = row.user;
      let scope = scopes.get(person.id);
      if (!scope) {
        scope = await community.scopeFor(person);
        scopes.set(person.id, scope);
      }
      const reads = scope.byId.get(row.space.id)?.open ?? false;
      if (
        !row.mailable ||
        isReadOnly(person.role) ||
        scope.banned ||
        !reads ||
        !isLive(row.post) ||
        !isLive(row.thread)
      ) {
        run.skipped++;
        continue;
      }
      const key = `n:${row.id}`;
      const claimId = await claim(person.id, row.kind, key);
      if (!claimId) continue;
      const kind = row.kind as CommunityNotification["kind"];
      const who = row.actorName ?? "Someone";
      const title = titleOf(row.thread) || "a post";
      const href = `${origin}${communityHref.post(
        path,
        row.space.slug,
        row.thread.id,
        row.post.id === row.thread.id ? undefined : row.post.id,
      )}`;
      const topic: CommunityEmailTopic =
        kind === "post"
          ? `space:${row.space.id}`
          : kind === "reply"
            ? "reply"
            : "mention";
      const subject =
        kind === "mention"
          ? `${who} mentioned you in "${title}"`
          : kind === "reply"
            ? `${who} replied to "${title}"`
            : `New in ${row.space.name}: ${title}`;
      const email = render(
        person,
        from,
        {
          subject,
          intro:
            kind === "mention"
              ? `${who} mentioned you in ${row.space.name}.`
              : kind === "reply"
                ? `${who} replied in ${row.space.name}.`
                : `${who} posted in ${row.space.name}, a space you follow.`,
          items: [
            {
              title,
              meta: `${who} · ${row.space.name}`,
              excerpt: communityExcerpt(row.post.body, 300),
              href,
            },
          ],
          action: { label: kind === "post" ? "Read the post" : "Reply", href },
          footer: `You get this from ${siteName}'s community. Choose what you hear at ${origin}${home}.`,
        },
        topic,
      );
      await transmit(
        run,
        sender,
        claimId,
        `community-${person.id}-${key}`,
        email,
        () => db.update(n).set({ emailedAt: null }).where(eq(n.id, row.id)),
      );
    }
  }

  /* Comment emails (PRD 101, part B) ----------------------------------- */

  /**
   * A reply to someone's comment (their reply emails, the community's
   * setting), and a comment on a lesson someone teaches or a post they
   * wrote (their comment emails). Never to whoever wrote it, nor to
   * someone who can't read it any more.
   */
  async function commentEmails(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    if (!comments) return;
    const due = await comments.unmailed(communityMailTimes.batch);
    if (!due.length) return;
    const ms = communityMemberSettings;
    const ids = [
      ...new Set(due.flatMap((item) => [item.recipientId, item.commenterId])),
    ];
    const people = new Map(
      (
        await db
          .select({
            ...recipient,
            replyEmails: ms.replyEmails,
            commentEmails: ms.commentEmails,
            mailable: sql<boolean>`${mailable}`,
            banned: sql<boolean>`exists (select 1 from ${communityBans} where ${communityBans.userId} = ${users.id})`,
          })
          .from(users)
          .leftJoin(ms, eq(ms.userId, users.id))
          .where(inArray(users.id, ids))
      ).map((row) => [row.id, row]),
    );
    const home = await membersHome();
    for (const item of due) {
      const person = people.get(item.recipientId);
      const wants =
        item.kind === "reply"
          ? (person?.replyEmails ?? true)
          : (person?.commentEmails ?? true);
      if (
        !person ||
        !wants ||
        !person.mailable ||
        person.banned ||
        isReadOnly(person.role) ||
        !(await comments.reads(item.target.kind, item.target.id, person))
      ) {
        run.skipped++;
        continue;
      }
      const key = `comment:${item.commentId}:${item.kind}`;
      const claimId = await claim(person.id, `comment-${item.kind}`, key);
      if (!claimId) continue;
      const who = people.get(item.commenterId)?.name || "Someone";
      const where = item.target.kind === "lesson" ? "lesson" : "post";
      const href = `${origin}${item.target.href}#comment-${item.commentId}`;
      const email = render(
        person,
        from,
        {
          subject:
            item.kind === "reply"
              ? `${who} replied to your comment on "${item.target.title}"`
              : `${who} commented on "${item.target.title}"`,
          intro:
            item.kind === "reply"
              ? `${who} replied to your comment on the ${where} "${item.target.title}".`
              : `${who} commented on your ${where} "${item.target.title}".`,
          items: [
            {
              title: item.target.title,
              meta: who,
              excerpt: communityExcerpt(item.body, 300),
              href,
            },
          ],
          action: { label: "Reply", href },
          footer: `You get this from ${siteName}. Choose what you hear at ${origin}${home}.`,
        },
        item.kind === "reply" ? "reply" : "comments",
      );
      await transmit(
        run,
        sender,
        claimId,
        `community-${person.id}-${key}`,
        email,
        () => comments.unmark(item.commentId),
      );
    }
  }

  /* Digests -------------------------------------------------------------- */

  async function digests(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const at = now();
    const ms = communityMemberSettings;
    const { path } = await community.settings();
    const home = await membersHome();
    let budget: number = communityMailTimes.digests;
    for (const choice of ["daily", "weekly"] as const) {
      const period = digestPeriod(choice, at);
      // Within a day of when it was due: a server down for longer lets it go.
      if (at.getTime() - period.due.getTime() > day) continue;
      const rows = await db
        .select({ ...recipient, seenAt: communityVisits.seenAt })
        .from(communityVisits)
        .innerJoin(users, eq(users.id, communityVisits.userId))
        .leftJoin(ms, eq(ms.userId, users.id))
        .where(
          and(
            sql`coalesce(${ms.digest}, 'weekly') = ${choice}`,
            mailable,
            sql`${users.role} <> 'viewer'`,
            // Active since the last digest: they've seen it already.
            lte(communityVisits.seenAt, period.since),
            sql`not exists (select 1 from ${communityEmails} where ${communityEmails.userId} = ${users.id} and ${communityEmails.key} = ${period.key})`,
          ),
        )
        .orderBy(asc(users.id))
        .limit(budget);
      budget -= rows.length;
      for (const row of rows) {
        const scope = await community.scopeFor(row);
        const posts = scope.banned
          ? []
          : await community.digestFor(scope, period.since);
        if (!posts.length) {
          // Nothing to show: none goes, and the period is settled for them.
          if (await claim(row.id, "digest", period.key, "skipped"))
            run.skipped++;
          continue;
        }
        const claimId = await claim(row.id, "digest", period.key);
        if (!claimId) continue;
        const email = render(
          row,
          from,
          {
            subject:
              choice === "daily"
                ? `Today in ${siteName}'s community`
                : `This week in ${siteName}'s community`,
            intro:
              choice === "daily"
                ? "The most active posts in your spaces since yesterday."
                : "The most active posts in your spaces this week.",
            items: posts.map((post) => ({
              title: post.title,
              meta: `${post.author} · ${post.space} · ${post.replies} ${post.replies === 1 ? "reply" : "replies"}`,
              excerpt: post.excerpt,
              href: `${origin}${post.href}`,
            })),
            action: {
              label: "Open the community",
              href: `${origin}${communityHref.home(path)}`,
            },
            footer: `You get a ${choice} digest from ${siteName}'s community. Change it at ${origin}${home}.`,
          },
          "digest",
        );
        await transmit(
          run,
          sender,
          claimId,
          `community-${row.id}-${period.key}`,
          email,
        );
      }
      if (budget <= 0) return;
    }
  }

  /* Reports that waited -------------------------------------------------- */

  /** Open reports past the wait go to admins, whether or not email can. */
  async function escalate() {
    const at = now();
    const { escalateHours } = await community.settings({ fresh: true });
    const r = communityReports;
    await db
      .update(r)
      .set({ escalatedAt: at })
      .where(
        and(
          eq(r.status, "open"),
          isNull(r.escalatedAt),
          lt(r.createdAt, new Date(at.getTime() - escalateHours * hour)),
        ),
      );
  }

  async function alerts(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const { path, escalateHours } = await community.settings();
    const r = communityReports;
    // One alert per round of reports: keyed on the round's first report,
    // so a post reported again after its reports were settled alerts
    // again. A post stays due while an admin who could get it hasn't.
    const key = sql<string>`'report-post:' || ${r.postId} || ':' || (array_agg(${r.id} order by ${r.createdAt}, ${r.id}))[1]`;
    const posts = await db
      .select({
        postId: r.postId,
        key,
        reports: sql<number>`count(*)::int`,
        since: sql<Date>`min(${r.createdAt})`,
      })
      .from(r)
      .where(and(eq(r.status, "open"), isNotNull(r.escalatedAt)))
      .groupBy(r.postId)
      .having(
        sql`exists (select 1 from "user" a where a.role = 'admin' and a.banned = false
          and not exists (select 1 from ${newsletterSuppressions} s where s.email = lower(a.email))
          and not exists (select 1 from ${communityEmails} e where e.user_id = a.id and e.key = ${key}))`,
      )
      .orderBy(sql`min(${r.createdAt})`)
      .limit(communityMailTimes.alerts);
    if (!posts.length) return;
    const admins = await db
      .select(recipient)
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.banned, false), mailable));
    const queue = `${origin}${communityHref.moderation(path)}`;
    const parent = alias(communityPosts, "parent");
    const found = await db
      .select({ post: communityPosts, space: communitySpaces.name })
      .from(communityPosts)
      .leftJoin(parent, eq(parent.id, communityPosts.parentId))
      .leftJoin(
        communitySpaces,
        eq(
          communitySpaces.id,
          sql`coalesce(${parent.spaceId}, ${communityPosts.spaceId})`,
        ),
      )
      .where(
        inArray(
          communityPosts.id,
          posts.map((waiting) => waiting.postId),
        ),
      );
    const byId = new Map(found.map((row) => [row.post.id, row]));
    for (const waiting of posts) {
      const post = byId.get(waiting.postId);
      if (!post) continue;
      const key = waiting.key;
      const count = Number(waiting.reports);
      for (const admin of admins) {
        const claimId = await claim(admin.id, "report", key);
        if (!claimId) continue;
        const email = render(
          admin,
          from,
          {
            subject: `A reported post in ${post.space ?? "the community"} is waiting`,
            intro: `${count === 1 ? "A report" : `${count} reports`} on a ${post.post.parentId ? "reply" : "post"} in ${post.space ?? "the community"} ${count === 1 ? "is" : "are"} waiting for a moderator.`,
            items: [
              {
                title: titleOf(post.post) || "A post",
                meta: `Reported ${new Date(waiting.since).toISOString().slice(0, 10)}`,
                excerpt: communityExcerpt(post.post.body, 200),
                href: queue,
              },
            ],
            action: { label: "Open the moderation queue", href: queue },
            footer: `You get this as an admin of ${siteName}. Reports go to admins when a space has no moderator, or after ${escalateHours} hours.`,
          },
          null,
        );
        await transmit(
          run,
          sender,
          claimId,
          `community-${admin.id}-${key}`,
          email,
        );
      }
    }
  }

  return {
    /**
     * One run: instant emails, comment emails, then digests that are
     * due, then reports that waited. Nothing while sending is blocked. Once a day it prunes
     * old claims.
     */
    async tick(): Promise<CommunityMailRun> {
      const run: CommunityMailRun = { sent: 0, failed: 0, skipped: 0 };
      const at = now().getTime();
      if (at - prunedAt > day) {
        prunedAt = at;
        await pruneCommunityEmails(db, now());
      }
      await escalate();
      const sender = transport();
      if (!sender || (await block())) return run;
      const from = fromAddress((await readSettings(db)).settings, siteName);
      await instant(run, sender, from);
      await commentEmails(run, sender, from);
      await digests(run, sender, from);
      await alerts(run, sender, from);
      return run;
    },
  };
}
