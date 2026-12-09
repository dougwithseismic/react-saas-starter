/*
 * Community email (PRD 102, part A2): instant emails for mentions, replies
 * and new posts in followed spaces, a daily or weekly digest, and an email
 * to admins when a report waits too long. Part B adds events' reminders
 * and changes, from community_event_notices. PRD 118 (part A) adds one
 * email for direct messages left unread a while. The server ticks this every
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
import {
  type CommunityEmailTopic,
  type CommunityEventNotice,
  type CommunityNotification,
  communityEmailTopicSchema,
  communityExcerpt,
  communityHref,
  escapeHtml,
  eventWhen,
  fromAddress,
  isReadOnly,
  joinDate,
  joinRetryAt,
  sampleDataPrefix,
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
  or,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { CommentsService } from "../comments/service.js";
import {
  type OutgoingEmail,
  type Transport,
  TransportError,
} from "../email/transport.js";
import { stillReaches } from "../messages/counts.js";
import { readSettings } from "../newsletter/service.js";
import type { CommunityEventsService } from "./events.js";
import {
  type Community,
  type CommunityPerson,
  type CommunityScope,
  isLive,
  titleOf,
} from "./service.js";
import { signatureMatches, signatureOf } from "./signature.js";

const {
  communityBans,
  communityEmails,
  communityEventNotices,
  communityEvents,
  communityJoinRequests,
  communityMemberSettings,
  communityNotifications,
  communityPosts,
  communityReports,
  communitySpaceSettings,
  communitySpaces,
  communityVisits,
  directMessages,
  directParticipants,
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
  // A direct message waits this long unread before it's emailed.
  messageDelay: 15 * minute,
} as const;

type CommunityMailRun = {
  sent: number;
  failed: number;
  skipped: number;
};

/* The one-click link ------------------------------------------------------ */

const encode = (value: string) => Buffer.from(value).toString("base64url");
const decode = (value: string) => Buffer.from(value, "base64url").toString();

const mailMac = (secret: string, userId: string, topic: string) =>
  signatureOf(secret, "community-email", userId, topic);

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
  return signatureMatches(given, mailMac(secret, userId, topic.data))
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

/** Who an email goes to. */
const recipient = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
};
/**
 * The address isn't suppressed from sending (a bounce or a complaint), and
 * isn't someone the demo seed made up (a `sample_` id, whose address isn't
 * real).
 */
const mailable = sql`(not exists (select 1 from ${newsletterSuppressions} where ${newsletterSuppressions.email} = lower(${users.email})) and not starts_with(${users.id}, ${sampleDataPrefix}))`;

export function createCommunityMail(
  db: Database,
  {
    community,
    events,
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
    /**
     * Events (part B): makes their reminders each tick, and (PRD 118 C)
     * puts ended events' live rooms into their chat summaries.
     */
    events?: Pick<
      CommunityEventsService,
      "remind" | "extendSeries" | "summariseRooms"
    >;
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

  /**
   * Sends a batch, one email each, to whoever can still have it. A row is
   * this run's once `take` marks it (another server's run skips it), and it
   * goes only to someone who takes email from us, isn't read-only or banned
   * and can still read its space (if it has one); `send` may skip it for
   * its own reasons.
   */
  async function eachMailable<
    Row extends {
      id: string;
      user: CommunityPerson;
      /** Null: the community's (PRD 124's requests to join). */
      space: { id: string } | null;
      mailable: boolean;
    },
  >(
    run: CommunityMailRun,
    rows: Row[],
    take: (ids: string[]) => Promise<{ id: string }[]>,
    send: (row: Row) => Promise<"skip" | undefined>,
  ) {
    if (!rows.length) return;
    const ours = new Set(
      (await take(rows.map((row) => row.id))).map((row) => row.id),
    );
    const scopes = new Map<string, CommunityScope>();
    for (const row of rows) {
      if (!ours.has(row.id)) continue;
      const person = row.user;
      let scope = scopes.get(person.id);
      if (!scope) {
        scope = await community.scopeFor(person);
        scopes.set(person.id, scope);
      }
      if (
        !row.mailable ||
        isReadOnly(person.role) ||
        scope.banned ||
        (row.space && !(scope.byId.get(row.space.id)?.open ?? false)) ||
        (await send(row)) === "skip"
      )
        run.skipped++;
    }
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
    await eachMailable(
      run,
      rows,
      (ids) =>
        db
          .update(n)
          .set({ emailedAt: now() })
          .where(and(inArray(n.id, ids), isNull(n.emailedAt)))
          .returning({ id: n.id }),
      async (row) => {
        if (!isLive(row.post) || !isLive(row.thread)) return "skip";
        const person = row.user;
        const key = `n:${row.id}`;
        const claimId = await claim(person.id, row.kind, key);
        if (!claimId) return;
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
            action: {
              label: kind === "post" ? "Read the post" : "Reply",
              href,
            },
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
      },
    );
  }

  /* Direct messages (PRD 118, part A) ----------------------------------- */

  /**
   * One email per member for the messages they've left unread: each
   * conversation whose unread messages (not yet emailed) began at least
   * `messageDelay` ago. It says who wrote and how many, never what: the
   * messages are read in the app. Members who turned message emails off
   * get none, and nobody hears of messages from someone they've blocked or
   * who's been banned or muted everywhere since (`stillReaches`).
   */
  async function messageEmails(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const p = directParticipants;
    const m = directMessages;
    const other = alias(users, "other");
    const at = now();
    const rows = await db
      .select({
        conversationId: p.conversationId,
        emailedAt: p.emailedAt,
        user: recipient,
        otherName: other.name,
        unread: sql<number>`count(${m.id})::int`,
        latest: sql<string>`max(${m.createdAt})::text`,
        mailable: sql<boolean>`${mailable}`,
      })
      .from(p)
      .innerJoin(users, eq(users.id, p.userId))
      .innerJoin(other, eq(other.id, p.otherId))
      .innerJoin(
        m,
        and(
          eq(m.conversationId, p.conversationId),
          eq(m.senderId, p.otherId),
          eq(m.withheld, false),
          isNull(m.removedAt),
          sql`${m.createdAt} > coalesce(${p.lastReadAt}, '-infinity'::timestamptz)`,
          sql`${m.createdAt} > coalesce(${p.emailedAt}, '-infinity'::timestamptz)`,
          // Up to the run's start: `emailed_at` is set to it below.
          lte(m.createdAt, at),
        ),
      )
      .leftJoin(
        communityMemberSettings,
        eq(communityMemberSettings.userId, p.userId),
      )
      .where(
        and(
          sql`coalesce(${communityMemberSettings.messageEmails}, true)`,
          stillReaches(p),
        ),
      )
      .groupBy(p.conversationId, p.userId, p.emailedAt, users.id, other.name)
      .having(
        and(
          lte(
            sql`min(${m.createdAt})`,
            new Date(at.getTime() - communityMailTimes.messageDelay),
          ),
          gt(
            sql`max(${m.createdAt})`,
            new Date(at.getTime() - communityMailTimes.recent),
          ),
        ),
      )
      .orderBy(sql`min(${m.createdAt})`)
      .limit(communityMailTimes.batch);
    if (!rows.length) return;
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byUser.get(row.user.id) ?? [];
      list.push(row);
      byUser.set(row.user.id, list);
    }
    const { path } = await community.settings();
    const home = await membersHome();
    for (const found of byUser.values()) {
      const [first] = found;
      if (!first) continue;
      const person = { ...first.user, role: first.user.role ?? "user" };
      // Ours once marked, each conversation only if no other server's run
      // marked it since we read it: each message is emailed at most once.
      const marked = await db
        .update(p)
        .set({ emailedAt: at })
        .where(
          and(
            eq(p.userId, person.id),
            or(
              ...found.map((row) =>
                and(
                  eq(p.conversationId, row.conversationId),
                  row.emailedAt
                    ? eq(p.emailedAt, row.emailedAt)
                    : isNull(p.emailedAt),
                ),
              ),
            ),
          ),
        )
        .returning({ id: p.conversationId });
      const ours = new Set(marked.map((row) => row.id));
      const group = found.filter((row) => ours.has(row.conversationId));
      const scope = group.length ? await community.scopeFor(person) : null;
      if (
        !scope ||
        !first.mailable ||
        isReadOnly(person.role) ||
        scope.banned ||
        !scope.openIds.length
      ) {
        run.skipped++;
        continue;
      }
      const latest =
        group
          .map((row) => row.latest)
          .sort()
          .at(-1) ?? "";
      const key = `messages:${latest}`;
      const claimId = await claim(person.id, "messages", key);
      if (!claimId) continue;
      const total = group.reduce((sum, row) => sum + row.unread, 0);
      const messages = (n: number) => (n === 1 ? "1 message" : `${n} messages`);
      const inbox = `${origin}${communityHref.messages(path)}`;
      const email = render(
        person,
        from,
        {
          subject:
            group.length === 1 && group[0]
              ? `${group[0].otherName} sent you ${messages(total)}`
              : `You have ${messages(total)} waiting`,
          intro: `You have unread messages in ${siteName}'s community.`,
          items: group.map((row) => ({
            title: row.otherName,
            meta: `${messages(row.unread)} unread`,
            excerpt: "",
            href: `${origin}${communityHref.conversation(path, row.conversationId)}`,
          })),
          action: { label: "Read your messages", href: inbox },
          footer: `You get this from ${siteName}'s community when messages wait unread. Choose what you hear at ${origin}${home}.`,
        },
        "messages",
      );
      await transmit(
        run,
        sender,
        claimId,
        `community-${person.id}-${key}`,
        email,
        // Too busy: the next run emails them again.
        () =>
          Promise.all(
            group.map((row) =>
              db
                .update(p)
                .set({ emailedAt: row.emailedAt })
                .where(
                  and(
                    eq(p.userId, person.id),
                    eq(p.conversationId, row.conversationId),
                  ),
                ),
            ),
          ),
      );
    }
  }

  /* Events (part B) ------------------------------------------------------ */

  /**
   * Event notices by email, to members who want event emails: reminders
   * (not once it's started or cancelled), a waitlist place, a cancellation
   * and a new time. Never the meeting's link: the event's page shows it.
   */
  async function eventNotices(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const e = communityEventNotices;
    const ms = communityMemberSettings;
    const rows = await db
      .select({
        id: e.id,
        kind: e.kind,
        user: recipient,
        event: communityEvents,
        space: { id: communitySpaces.id, name: communitySpaces.name },
        mailable: sql<boolean>`${mailable}`,
        // Read here, not filtered, so a notice they don't want is marked
        // and leaves the batch instead of crowding it out.
        wants: sql<boolean>`coalesce(${ms.eventEmails}, true)`,
      })
      .from(e)
      .innerJoin(users, eq(users.id, e.userId))
      .innerJoin(communityEvents, eq(communityEvents.id, e.eventId))
      .innerJoin(
        communitySpaces,
        eq(communitySpaces.id, communityEvents.spaceId),
      )
      .leftJoin(ms, eq(ms.userId, e.userId))
      .where(
        and(
          isNull(e.emailedAt),
          gt(
            e.createdAt,
            new Date(now().getTime() - communityMailTimes.recent),
          ),
        ),
      )
      .orderBy(asc(e.createdAt))
      .limit(communityMailTimes.batch);
    if (!rows.length) return;
    const { path } = await community.settings();
    const home = await membersHome();
    await eachMailable(
      run,
      rows,
      (ids) =>
        db
          .update(e)
          .set({ emailedAt: now() })
          .where(and(inArray(e.id, ids), isNull(e.emailedAt)))
          .returning({ id: e.id }),
      async (row) => {
        const person = row.user;
        const kind = row.kind as CommunityEventNotice;
        const started = row.event.startsAt.getTime() <= now().getTime();
        // A reminder or new time is old news once it's started or cancelled.
        const stale =
          kind !== "cancelled" &&
          (!!row.event.cancelledAt ||
            ((kind === "day" || kind === "hour" || kind === "moved") &&
              started));
        if (stale || !row.wants || !row.event.publishedAt) return "skip";
        const key = `e:${row.id}`;
        const claimId = await claim(person.id, "event", key);
        if (!claimId) return;
        const title = row.event.title;
        const when = eventWhen(row.event.startsAt, row.event.timeZone);
        const href = `${origin}${communityHref.event(path, row.event.id)}`;
        const words: Record<CommunityEventNotice, [string, string]> = {
          day: [`Reminder: ${title}, ${when}`, `${title} starts within a day.`],
          hour: [`Starting soon: ${title}`, `${title} starts within the hour.`],
          promoted: [
            `You're going to ${title}`,
            `A place opened up at ${title}, and it's yours: you're going.`,
          ],
          cancelled: [`Cancelled: ${title}`, `${title} is cancelled.`],
          moved: [`New time for ${title}`, `${title} has a new time: ${when}.`],
        };
        const [subject, intro] = words[kind] ?? words.day;
        const online =
          "Online: the link to join shows on the event's page 15 minutes before it starts.";
        const where =
          row.event.place === "online"
            ? online
            : row.event.place === "hybrid"
              ? `${row.event.address}, or ${online[0]?.toLowerCase()}${online.slice(1)}`
              : row.event.address;
        const email = render(
          person,
          from,
          {
            subject,
            intro,
            items: [
              {
                title,
                meta: `${when} · ${row.space.name}`,
                excerpt: kind === "cancelled" ? "" : where,
                href,
              },
            ],
            action: { label: "Open the event", href },
            footer: `You get this because you answered this event in ${siteName}'s community. Choose what you hear at ${origin}${home}.`,
          },
          "events",
        );
        await transmit(
          run,
          sender,
          claimId,
          `community-${person.id}-${key}`,
          email,
          () => db.update(e).set({ emailedAt: null }).where(eq(e.id, row.id)),
        );
      },
    );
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

  /* Requests to join (PRD 124, part A) ---------------------------------- */

  /**
   * How a request to join went, to whoever asked: in, or not (and when
   * they can ask again). The bell says it too. Nobody let in when approval
   * came on hears anything: they never asked.
   */
  async function joinDecisions(
    run: CommunityMailRun,
    sender: Transport,
    from: string,
  ) {
    const j = communityJoinRequests;
    const rows = await db
      .select({
        id: j.id,
        status: j.status,
        decidedAt: j.decidedAt,
        user: recipient,
        space: {
          id: communitySpaces.id,
          name: communitySpaces.name,
          slug: communitySpaces.slug,
        },
        mailable: sql<boolean>`${mailable}`,
      })
      .from(j)
      .innerJoin(users, eq(users.id, j.userId))
      .leftJoin(communitySpaces, eq(communitySpaces.id, j.spaceId))
      .where(
        and(
          eq(j.source, "asked"),
          inArray(j.status, ["approved", "declined"]),
          isNull(j.emailedAt),
          gt(
            j.decidedAt,
            new Date(now().getTime() - communityMailTimes.recent),
          ),
        ),
      )
      .orderBy(asc(j.decidedAt))
      .limit(communityMailTimes.batch);
    if (!rows.length) return;
    const { path } = await community.settings();
    // A space's request goes to someone who can't read it yet: the space
    // isn't checked, only the community's ban and read-only rules.
    await eachMailable(
      run,
      rows.map((row) => ({ ...row, space: null, joined: row.space })),
      (ids) =>
        db
          .update(j)
          .set({ emailedAt: now() })
          .where(and(inArray(j.id, ids), isNull(j.emailedAt)))
          .returning({ id: j.id }),
      async (row) => {
        const person = row.user;
        const key = `join:${row.id}`;
        const claimId = await claim(person.id, "join", key);
        if (!claimId) return;
        const approved = row.status === "approved";
        const space = row.joined;
        const where = space
          ? `${space.name} in ${siteName}'s community`
          : `${siteName}'s community`;
        const again = joinDate(joinRetryAt(row.decidedAt ?? now()));
        const email = render(
          person,
          from,
          {
            subject: approved
              ? `You're in: ${where}`
              : `Your request to join ${where}`,
            intro: approved
              ? `Your request to join ${where} was approved. You can take part now.`
              : `Your request to join ${where} wasn't approved. You can ask again from ${again}.`,
            items: [],
            action: {
              label: "Open the community",
              href: `${origin}${
                approved && space
                  ? communityHref.space(path, space.slug)
                  : communityHref.home(path)
              }`,
            },
            footer: `You get this because you asked to join ${siteName}'s community.`,
          },
          null,
        );
        await transmit(
          run,
          sender,
          claimId,
          `community-${person.id}-${key}`,
          email,
          () => db.update(j).set({ emailedAt: null }).where(eq(j.id, row.id)),
        );
      },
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
     * One run: repeating events' next dates (part E), then events'
     * reminders that are due (part B), which the bell
     * shows whether or not email can go; then instant emails, comment
     * emails, event emails, answers to requests to join, digests that are
     * due and reports that waited.
     * No email while sending is blocked. Once a day it prunes old claims.
     */
    async tick(): Promise<CommunityMailRun> {
      const run: CommunityMailRun = { sent: 0, failed: 0, skipped: 0 };
      const at = now().getTime();
      if (at - prunedAt > day) {
        prunedAt = at;
        await pruneCommunityEmails(db, now());
      }
      await escalate();
      await events?.extendSeries();
      await events?.remind();
      await events?.summariseRooms();
      const sender = transport();
      if (!sender || (await block())) return run;
      const from = fromAddress((await readSettings(db)).settings, siteName);
      await instant(run, sender, from);
      await commentEmails(run, sender, from);
      await eventNotices(run, sender, from);
      await joinDecisions(run, sender, from);
      await messageEmails(run, sender, from);
      await digests(run, sender, from);
      await alerts(run, sender, from);
      return run;
    },
  };
}
