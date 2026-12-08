/*
 * Web push (PRD 102, part D): the bell's new notifications on a member's
 * phone or desktop, once they've tapped "Turn on notifications" in a
 * browser. Each browser's subscription is a row in
 * community_push_subscriptions. The server ticks this every minute: for
 * each member with a subscription and notifications it hasn't looked at
 * (`pushed_at`), it marks them, asks the bell what it shows (so a push
 * says only what the bell would, from spaces they can still read, at the
 * level they chose in the app), and sends one push to each of their
 * browsers. A push service that says an endpoint is gone (404 or 410)
 * removes it.
 *
 * Without VAPID keys (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT)
 * push isn't set up: the key route says so, subscribing is refused with
 * that reason, and the tick does nothing, so nothing builds up. Only
 * what's new in the last hour is pushed, so keys added later don't send
 * old news. A push that fails isn't tried again: the bell still has it.
 *
 * Direct messages (PRD 118, part A) have their own run, every few seconds:
 * unread messages a member wasn't pushed yet (`direct_participants.
 * pushed_at`), once they've waited a moment unread, so a conversation open
 * on screen is read first. One push per conversation, which the next
 * replaces on the device. Withheld and removed messages never go, nor
 * messages from someone the member has blocked or who's been banned or
 * muted everywhere since (`stillReaches`).
 */
import {
  type CommunityNotification,
  type CommunityPushKey,
  type CommunityPushSubscription,
  communityExcerpt,
  communityHref,
  communityNotificationSentence,
  isReadOnly,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  notInArray,
  or,
  schema,
  sql,
} from "@repo/db";
import { sendNotification, WebPushError } from "web-push";
import type { Logger } from "../../lib/logger.js";
import { stillReaches } from "../messages/counts.js";
import type { Community } from "./service.js";

const {
  communityEventNotices,
  communityJoinRequests,
  communityNotifications,
  communityPushSubscriptions,
  directMessages,
  directParticipants,
  user: users,
} = schema;

export const communityPushLimits = {
  // Only notifications this new are pushed.
  recentMs: 60 * 60 * 1000,
  // Members looked at per tick.
  batch: 100,
  // Browsers one member can have notifications on; the oldest goes first.
  devices: 10,
  // How long a push service keeps a push for a browser that's offline.
  ttlSeconds: 24 * 60 * 60,
  timeoutMs: 10_000,
  // A message waits this long unread before it's pushed.
  messageSettleMs: 10_000,
} as const;

/** What's missing for web push, in words for the deployment log. */
export const pushSetupHint =
  "Web push isn't set up: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (pnpm --filter @repo/server push:keys makes a pair).";

export type PushKeys = {
  publicKey: string;
  privateKey: string;
  /** A mailto: or https: address the push services can reach the site at. */
  subject: string;
};

/** The VAPID keys from the environment, or null while any is missing. */
export function pushKeysFrom(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}): PushKeys | null {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  } = env;
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}

/** What a push carries; the service worker shows it and opens `url`. */
export type PushMessage = {
  title: string;
  body: string;
  url: string;
  /** A later push with the same tag replaces this one on the device. */
  tag: string;
};

export type PushTarget = Pick<CommunityPushSubscription, "endpoint" | "keys">;

/** Sends one push; `gone` when the service says the browser unsubscribed. */
export type PushSender = (
  target: PushTarget,
  payload: string,
) => Promise<{ ok: true } | { ok: false; gone: boolean; error: string }>;

/** The real sender: web-push, signed with the site's VAPID keys. */
export function webPushSender(keys: PushKeys): PushSender {
  return async (target, payload) => {
    try {
      await sendNotification(target, payload, {
        vapidDetails: keys,
        TTL: communityPushLimits.ttlSeconds,
        timeout: communityPushLimits.timeoutMs,
      });
      return { ok: true };
    } catch (error) {
      if (error instanceof WebPushError)
        return {
          ok: false,
          gone: error.statusCode === 404 || error.statusCode === 410,
          error: `The push service answered ${error.statusCode}`,
        };
      return {
        ok: false,
        gone: false,
        error: error instanceof Error ? error.message : "Sending failed",
      };
    }
  };
}

/** One push for what's new: the one notification, or how many. */
export function pushMessageFor(
  fresh: CommunityNotification[],
  { home }: { home: string },
): PushMessage {
  const [first] = fresh;
  if (fresh.length === 1 && first)
    return {
      title: communityNotificationSentence(first),
      body: first.title,
      url: first.href,
      tag: `community-${first.id}`,
    };
  return {
    title: `${fresh.length} new notifications`,
    body: fresh
      .slice(0, 3)
      .map((note) => communityNotificationSentence(note))
      .join(" · "),
    url: home,
    tag: "community",
  };
}

type CommunityPushRun = { sent: number; failed: number; removed: number };

export function createCommunityPush(
  db: Database,
  {
    community,
    keys,
    sender = keys ? webPushSender(keys) : null,
    logger,
    now = () => new Date(),
  }: {
    community: Pick<Community, "scopeFor" | "notifications" | "settings">;
    keys: PushKeys | null;
    /** Tests give their own; they never reach a real push service. */
    sender?: PushSender | null;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const s = communityPushSubscriptions;
  // Set up only with both the keys and something to send with.
  const live = keys && sender ? { keys, sender } : null;

  /** Marks a member's unlooked-at notifications; the ids it marked. */
  async function take(userId: string, since: Date) {
    const at = now();
    const j = communityJoinRequests;
    const [notes, events, joins] = await Promise.all([
      db
        .update(communityNotifications)
        .set({ pushedAt: at })
        .where(
          and(
            eq(communityNotifications.userId, userId),
            isNull(communityNotifications.pushedAt),
            gt(communityNotifications.createdAt, since),
          ),
        )
        .returning({ id: communityNotifications.id }),
      db
        .update(communityEventNotices)
        .set({ pushedAt: at })
        .where(
          and(
            eq(communityEventNotices.userId, userId),
            isNull(communityEventNotices.pushedAt),
            gt(communityEventNotices.createdAt, since),
          ),
        )
        .returning({ id: communityEventNotices.id }),
      // PRD 124: a request to join, decided.
      db
        .update(j)
        .set({ pushedAt: at })
        .where(
          and(
            eq(j.userId, userId),
            eq(j.source, "asked"),
            isNull(j.pushedAt),
            gt(j.decidedAt, since),
          ),
        )
        .returning({ id: j.id }),
    ]);
    return new Set([...notes, ...events, ...joins].map((row) => row.id));
  }

  /** Sends one push to each of a member's browsers, dropping gone ones. */
  async function deliver(
    run: CommunityPushRun,
    sender: PushSender,
    userId: string,
    message: PushMessage,
  ) {
    const payload = JSON.stringify(message);
    const devices = await db
      .select({
        id: s.id,
        endpoint: s.endpoint,
        p256dh: s.p256dh,
        auth: s.auth,
      })
      .from(s)
      .where(eq(s.userId, userId));
    const gone: string[] = [];
    // A member's browsers at once (at most `devices` of them).
    const sent = await Promise.all(
      devices.map(async (device) => ({
        device,
        result: await sender(
          {
            endpoint: device.endpoint,
            keys: { p256dh: device.p256dh, auth: device.auth },
          },
          payload,
        ),
      })),
    );
    for (const { device, result } of sent) {
      if (result.ok) run.sent++;
      else if (result.gone) gone.push(device.id);
      else {
        run.failed++;
        logger?.warn(
          { error: result.error },
          "A web push couldn't go; the app still has it",
        );
      }
    }
    if (gone.length) {
      await db.delete(s).where(inArray(s.id, gone));
      run.removed += gone.length;
    }
  }

  return {
    /** For the browser: whether push is on here, and the key to use. */
    key(): CommunityPushKey {
      return live
        ? { enabled: true, publicKey: live.keys.publicKey }
        : { enabled: false, publicKey: null };
    },

    /**
     * Turns notifications on in a browser for a member. The endpoint is
     * theirs from now on, whoever had it before. A member keeps their
     * newest browsers only.
     */
    async subscribe(userId: string, input: PushTarget) {
      if (!live) return { ok: false as const };
      await db.transaction(async (tx) => {
        await tx
          .insert(s)
          .values({
            id: crypto.randomUUID(),
            userId,
            endpoint: input.endpoint,
            p256dh: input.keys.p256dh,
            auth: input.keys.auth,
            createdAt: now(),
          })
          .onConflictDoUpdate({
            target: s.endpoint,
            set: {
              userId,
              p256dh: input.keys.p256dh,
              auth: input.keys.auth,
              createdAt: now(),
            },
          });
        const keep = tx
          .select({ id: s.id })
          .from(s)
          .where(eq(s.userId, userId))
          .orderBy(desc(s.createdAt), desc(s.id))
          .limit(communityPushLimits.devices);
        await tx
          .delete(s)
          .where(and(eq(s.userId, userId), notInArray(s.id, keep)));
      });
      return { ok: true as const };
    },

    /** Turns them off in a browser: only a member's own endpoint goes. */
    async unsubscribe(userId: string, endpoint: string) {
      await db
        .delete(s)
        .where(and(eq(s.userId, userId), eq(s.endpoint, endpoint)));
    },

    /**
     * One push to each of someone's browsers, for what another part of the
     * app tells them (a support reply, PRD 140); nothing without push set
     * up.
     */
    async send(userId: string, message: PushMessage) {
      const run: CommunityPushRun = { sent: 0, failed: 0, removed: 0 };
      if (live) await deliver(run, live.sender, userId, message);
      return run;
    },

    /** Every minute: pushes what's new in each subscribed member's bell. */
    async tick(): Promise<CommunityPushRun> {
      const run: CommunityPushRun = { sent: 0, failed: 0, removed: 0 };
      if (!live) return run;
      const since = new Date(now().getTime() - communityPushLimits.recentMs);
      const n = communityNotifications;
      const e = communityEventNotices;
      const j = communityJoinRequests;
      const people = await db
        .selectDistinct({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        })
        .from(s)
        .innerJoin(users, eq(users.id, s.userId))
        .where(
          or(
            sql`exists (select 1 from ${n} where ${n.userId} = ${s.userId} and ${n.pushedAt} is null and ${n.createdAt} > ${since})`,
            sql`exists (select 1 from ${e} where ${e.userId} = ${s.userId} and ${e.pushedAt} is null and ${e.createdAt} > ${since})`,
            sql`exists (select 1 from ${j} where ${j.userId} = ${s.userId} and ${j.source} = 'asked' and ${j.pushedAt} is null and ${j.decidedAt} > ${since})`,
          ),
        )
        .orderBy(asc(users.id))
        .limit(communityPushLimits.batch);
      if (!people.length) return run;
      const { path } = await community.settings();
      for (const row of people) {
        const taken = await take(row.id, since);
        if (!taken.size) continue; // another server's tick has them
        const person = { ...row, role: row.role ?? "user" };
        if (isReadOnly(person.role)) continue;
        const scope = await community.scopeFor(person);
        // Someone not in yet still hears how their request went.
        if (scope.banned) continue;
        const bell = await community.notifications(scope);
        const fresh = bell.notifications.filter(
          (note) => !note.read && taken.has(note.id),
        );
        if (!fresh.length) continue;
        await deliver(
          run,
          live.sender,
          person.id,
          pushMessageFor(fresh, { home: path }),
        );
      }
      return run;
    },

    /**
     * Every few seconds: each conversation's unread messages a member
     * wasn't pushed yet, once they've waited unread for a moment.
     */
    async messages(): Promise<CommunityPushRun> {
      const run: CommunityPushRun = { sent: 0, failed: 0, removed: 0 };
      if (!live) return run;
      const at = now();
      const since = new Date(at.getTime() - communityPushLimits.recentMs);
      const settled = new Date(
        at.getTime() - communityPushLimits.messageSettleMs,
      );
      const p = directParticipants;
      const m = directMessages;
      const waiting = sql`${m.conversationId} = ${p.conversationId}
        and ${m.senderId} = ${p.otherId}
        and not ${m.withheld} and ${m.removedAt} is null
        and ${m.createdAt} > coalesce(${p.lastReadAt}, '-infinity'::timestamptz)
        and ${m.createdAt} > coalesce(${p.pushedAt}, '-infinity'::timestamptz)
        and ${m.createdAt} > ${since}
        and ${m.createdAt} <= ${at}
        and ${stillReaches(p)}`;
      // Up to the run's start only: what arrives during it is marked by the
      // next run, not this one's `pushed_at`, so it's pushed once.
      const rows = await db
        .select({
          conversationId: p.conversationId,
          userId: p.userId,
          otherId: p.otherId,
          pushedAt: p.pushedAt,
        })
        .from(p)
        .where(
          and(
            sql`exists (select 1 from ${s} where ${s.userId} = ${p.userId})`,
            sql`exists (select 1 from ${m} where ${waiting} and ${m.createdAt} <= ${settled})`,
          ),
        )
        .limit(communityPushLimits.batch);
      if (!rows.length) return run;
      const { path } = await community.settings();
      for (const row of rows) {
        // What's waiting, read before it's marked.
        const [latest] = await db
          .select({
            body: m.body,
            unread: sql<number>`count(*) over ()::int`,
          })
          .from(m)
          .innerJoin(
            p,
            and(
              eq(p.conversationId, row.conversationId),
              eq(p.userId, row.userId),
            ),
          )
          .where(waiting)
          .orderBy(desc(m.createdAt))
          .limit(1);
        // Ours once marked; another server's run that got here first has it.
        const [taken] = await db
          .update(p)
          .set({ pushedAt: at })
          .where(
            and(
              eq(p.conversationId, row.conversationId),
              eq(p.userId, row.userId),
              row.pushedAt ? eq(p.pushedAt, row.pushedAt) : isNull(p.pushedAt),
            ),
          )
          .returning({ userId: p.userId });
        if (!taken || !latest) continue;
        const [person, sender] = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
          })
          .from(users)
          .where(inArray(users.id, [row.userId, row.otherId]))
          .then((found) => [
            found.find((each) => each.id === row.userId),
            found.find((each) => each.id === row.otherId),
          ]);
        if (!person || isReadOnly(person.role)) continue;
        const scope = await community.scopeFor({
          ...person,
          role: person.role ?? "user",
        });
        if (scope.banned || !scope.openIds.length) continue;
        await deliver(run, live.sender, person.id, {
          title: sender?.name ?? "A new message",
          body:
            latest.unread === 1
              ? communityExcerpt(latest.body, 140)
              : `${latest.unread} new messages`,
          url: communityHref.conversation(path, row.conversationId),
          tag: `message-${row.conversationId}`,
        });
      }
      return run;
    },
  };
}

export type CommunityPush = ReturnType<typeof createCommunityPush>;
