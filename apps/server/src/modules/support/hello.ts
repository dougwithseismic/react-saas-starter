/*
 * Support from Admin → Live (PRD 141, part B):
 *
 * - The team's presence: an admin whose open admin said so in the last two
 *   minutes is "here", and the bubble says "We're here" instead of the
 *   office hours. Kept in this server's memory, as Live's tabs are.
 * - Say hi: an admin greets a visitor listed in Live. The hello waits here,
 *   in memory, for that visitor's browser: its next beat
 *   (`POST /api/events/beat`, once a visible minute) answers that one
 *   waits, and its bubble takes it (`POST /api/support/hello`) on a page
 *   where the bubble shows. Only then is the conversation made: in their
 *   open one if they have one (only one is open at a time, PRD 140 C),
 *   else a new one, so a hello nobody took leaves nothing in the inbox. It's never emailed: the conversation
 *   is marked emailed as it's said, and the reply email only carries
 *   replies after that.
 * - Open chats for the Right now strip, as the inbox counts them.
 *
 * A hello is keyed by the visitor's analytics cookie (`exp_vid`), or by
 * their account when they were signed in, and by the row it was said on, so
 * Live shows it waiting and then opened.
 */
import { randomUUID } from "node:crypto";
import {
  isSitePath,
  type LiveHelloState,
  liveChatLimits,
  realtimeTopic,
  type SupportPlacement,
  type SupportSurface,
  supportLimits,
  supportPagePath,
  supportPathShows,
} from "@repo/contracts";
import { type Database, desc, eq, schema, sql } from "@repo/db";
import type { LiveChat, LiveChatRow } from "../analytics/live.js";
import type { Realtime } from "../realtime/hub.js";
import { clip } from "../seo/og.js";
import {
  eventText,
  type SupportWho,
  supportOpenCount,
  supportSettingsOf,
} from "./service.js";

const {
  supportContacts: contacts,
  supportConversations: conversations,
  supportMessages: messages,
  user,
} = schema;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/* The team's presence --------------------------------------------------- */

/** Admins with the admin open lately, in this server's memory. */
export function createTeamPresence(now: () => number = Date.now) {
  const seen = new Map<string, number>();
  return {
    /** An admin's open admin said so. */
    seen(userId: string) {
      seen.set(userId, now());
    },
    /** Someone on the team had the admin open in the last two minutes. */
    here() {
      const since = now() - liveChatLimits.hereMs;
      for (const [id, at] of seen) {
        if (at >= since) return true;
        seen.delete(id);
      }
      return false;
    },
  };
}
export type TeamPresence = ReturnType<typeof createTeamPresence>;

/* Hellos waiting -------------------------------------------------------- */

export type Hello = {
  /** `visitor:<exp_vid>` or `user:<id>`. */
  key: string;
  /** The row of Live it was said on. */
  rowId: string;
  body: string;
  adminId: string;
  path: string | null;
  surface: SupportSurface;
  at: number;
  /** Set once their bubble took it. */
  conversationId: string | null;
};

const keysOf = (visitorId: string | null, userId: string | null) => [
  ...(userId ? [`user:${userId}`] : []),
  ...(visitorId ? [`visitor:${visitorId}`] : []),
];

/** Hellos said from Live, kept in this server's memory for half an hour. */
export function createHellos(now: () => number = Date.now) {
  const byKey = new Map<string, Hello>();
  const byRow = new Map<string, Hello>();
  const ttl = liveChatLimits.helloMinutes * 60_000;

  function forget(hello: Hello) {
    if (byKey.get(hello.key) === hello) byKey.delete(hello.key);
    if (byRow.get(hello.rowId) === hello) byRow.delete(hello.rowId);
  }
  function fresh(hello: Hello | undefined) {
    if (!hello) return null;
    if (now() - hello.at < ttl) return hello;
    forget(hello);
    return null;
  }
  // Oldest first, as a Map keeps them: the first still fresh ends it.
  function prune() {
    for (const hello of byKey.values()) if (fresh(hello)) break;
  }

  return {
    /** Keeps a hello for the visitor's tab, in place of one said before. */
    say(hello: Omit<Hello, "at" | "conversationId">) {
      prune();
      const kept: Hello = { ...hello, at: now(), conversationId: null };
      const before = byKey.get(kept.key);
      if (before) forget(before);
      byKey.set(kept.key, kept);
      byRow.set(kept.rowId, kept);
      // Bounded: the oldest go first.
      for (const oldest of byKey.values()) {
        if (byKey.size <= liveChatLimits.hellos) break;
        forget(oldest);
      }
      return kept;
    },
    /** A hello waits for this browser and hasn't been taken. */
    waiting(visitorId: string | null, userId: string | null) {
      return keysOf(visitorId, userId).some(
        (key) => fresh(byKey.get(key))?.conversationId === null,
      );
    },
    /**
     * The hello waiting for this browser, marked taken so a second tab
     * doesn't take it too; `opened` names its conversation after.
     */
    take(visitorId: string | null, userId: string | null) {
      for (const key of keysOf(visitorId, userId)) {
        const hello = fresh(byKey.get(key));
        if (hello?.conversationId !== null) continue;
        hello.conversationId = "";
        return hello;
      }
      return null;
    },
    /** Where a taken hello went; null puts it back to waiting. */
    opened(hello: Hello, conversationId: string | null) {
      hello.conversationId = conversationId;
    },
    /** A hello that can't go anywhere (a blocked contact). */
    drop(hello: Hello) {
      forget(hello);
    },
    /** A hello said on this row of Live lately. */
    ofRow(rowId: string): Pick<LiveHelloState, "said" | "conversationId"> {
      const hello = fresh(byRow.get(rowId));
      if (!hello) return { said: null, conversationId: null };
      return hello.conversationId
        ? { said: "opened", conversationId: hello.conversationId }
        : { said: "waiting", conversationId: null };
    },
  };
}
export type Hellos = ReturnType<typeof createHellos>;

/* Where the bubble shows ------------------------------------------------ */

// The app shell's screens, where the bubble shows to someone signed in
// while Chat in the app is on (the web's `supportSurface` decides by the
// route; this is the same list by path).
const appShell = new Set([
  "account",
  "affiliates",
  "dashboard",
  "invitations",
  "organisation",
]);

/**
 * Whether the bubble shows to this visitor on their page, and as what: on
 * a site page while Chat on the site is on and Which pages takes it, on
 * the app's screens for someone signed in while Chat in the app is on
 * (never on the app's Support page, which is the chat). Null: it doesn't.
 */
export function bubbleOn(
  placement: SupportPlacement,
  { path, userId }: Pick<LiveChatRow, "path" | "userId">,
): SupportSurface | null {
  if (!path) return null;
  if (isSitePath(path))
    return placement.siteChat && supportPathShows(placement.pages, path)
      ? "site"
      : null;
  if (!userId || !placement.appChat || path === supportPagePath) return null;
  return appShell.has(path.split("/")[1] ?? "") ? "app" : null;
}

/* Delivering a hello ---------------------------------------------------- */

/**
 * Puts a hello the browser took into its conversation: the contact asking
 * (their account's, or the visitor their cookie names, else a new
 * visitor), their open conversation, else a new one assigned to whoever
 * said hi. Returns null for a blocked contact: the
 * hello goes nowhere, as their messages do.
 */
export function createHelloDelivery(
  db: Database,
  { realtime }: { realtime: Pick<Realtime, "publish"> },
) {
  async function contactFor(who: SupportWho) {
    if (who.userId) {
      const [found] = await db
        .select()
        .from(contacts)
        .where(eq(contacts.userId, who.userId))
        .limit(1);
      if (found) return found;
      const [account] = await db
        .select({ name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, who.userId))
        .limit(1);
      const [made] = await db
        .insert(contacts)
        .values({
          id: randomUUID(),
          userId: who.userId,
          name: account?.name ?? null,
          email: account?.email ?? null,
        })
        .onConflictDoNothing()
        .returning();
      if (made) return made;
      const [raced] = await db
        .select()
        .from(contacts)
        .where(eq(contacts.userId, who.userId))
        .limit(1);
      return raced ?? null;
    }
    if (who.visitorId) {
      const [found] = await db
        .select()
        .from(contacts)
        .where(eq(contacts.id, who.visitorId))
        .limit(1);
      if (found && !found.userId && !found.mergedIntoId) return found;
    }
    const [made] = await db
      .insert(contacts)
      .values({ id: randomUUID() })
      .returning();
    return made ?? null;
  }

  return {
    async deliver(who: SupportWho, hello: Hello) {
      const contact = await contactFor(who);
      if (!contact || contact.blockedAt) return null;
      const [admin] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, hello.adminId))
        .limit(1);
      // The admin who said it has gone since: nobody to say it from.
      if (!admin) return null;
      const now = new Date();
      let conversationId = "";
      await db.transaction(async (tx) => {
        // As a customer's message does (PRD 140 C): one at a time per
        // contact, and into their open conversation if they have one, so
        // a hello never opens a second.
        await tx.execute(
          sql`select pg_advisory_xact_lock(140, hashtext(${contact.id}))`,
        );
        const [latest] = await tx
          .select()
          .from(conversations)
          .where(eq(conversations.contactId, contact.id))
          .orderBy(
            sql`${conversations.status} = 'resolved'`,
            desc(conversations.lastMessageAt),
          )
          .limit(1);
        const into = latest && latest.status !== "resolved" ? latest : null;
        conversationId = into?.id ?? randomUUID();
        const assign = !into?.assigneeId;
        if (!into)
          await tx.insert(conversations).values({
            id: conversationId,
            contactId: contact.id,
            surface: hello.surface,
            startedPath: hello.path,
            subject: clip(hello.body, supportLimits.subject),
            createdAt: now,
            lastMessageAt: now,
          });
        if (assign)
          await tx.insert(messages).values({
            id: randomUUID(),
            conversationId,
            kind: "event",
            event: "assigned",
            authorId: hello.adminId,
            body: eventText("assigned", firstName(admin.name)),
            createdAt: new Date(now.getTime() - 1),
          });
        await tx.insert(messages).values({
          id: randomUUID(),
          conversationId,
          kind: "team",
          authorId: hello.adminId,
          body: hello.body,
          createdAt: now,
        });
        await tx
          .update(conversations)
          .set({
            status: "waiting",
            resolvedAt: null,
            lastMessageAt: now,
            lastTeamAt: now,
            teamReadAt: now,
            // Never emailed: the reply email carries replies after this.
            emailedAt: now,
            ...(assign ? { assigneeId: hello.adminId } : {}),
          })
          .where(eq(conversations.id, conversationId));
        await tx
          .update(contacts)
          .set({ lastSeenAt: now })
          .where(eq(contacts.id, contact.id));
        await realtime.publish(
          [
            realtimeTopic.support(conversationId),
            ...(contact.userId ? [realtimeTopic.user(contact.userId)] : []),
            realtimeTopic.staff("support"),
          ],
          "support.changed",
          { conversationId },
          tx,
        );
      });
      return { contactId: contact.id, conversationId };
    },
  };
}
export type HelloDelivery = ReturnType<typeof createHelloDelivery>;

/* Live's part ----------------------------------------------------------- */

/** What Live asks of support: open chats, Say hi, hellos waiting. */
export function createLiveChat(
  db: Database,
  { hellos }: { hellos: Hellos },
): LiveChat {
  return {
    openChats: () => supportOpenCount(db),
    async hellos() {
      const placement = await supportSettingsOf(db);
      return (row) => ({
        can: bubbleOn(placement, row) !== null,
        ...hellos.ofRow(row.id),
      });
    },
    waiting: (visitorId, userId) => hellos.waiting(visitorId, userId),
  };
}
