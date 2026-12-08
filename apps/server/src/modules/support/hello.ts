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
 *   where the bubble shows. Only then does it go in, as the support
 *   service's `hello` (service.ts): into their open conversation if they
 *   have one (only one is open at a time, PRD 140 C), else a new one, so a
 *   hello nobody took leaves nothing in the inbox. It's never emailed or
 *   pushed, and it never answers a question waiting on the team.
 * - Open chats for the Right now strip, as the inbox counts them, and on
 *   each row of Live the chat its visitor already has open: by their
 *   account, or by the support cookie their beats carry.
 *
 * A hello is keyed by the visitor's analytics cookie (`exp_vid`), or by
 * their account when they were signed in, and by the row it was said on, so
 * Live shows it waiting and then opened.
 */
import {
  isSitePath,
  type LiveHelloState,
  liveChatLimits,
  liveLimits,
  type SupportPlacement,
  type SupportSurface,
  supportAppPathShows,
  supportPathShows,
  supportVisitorCookie,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  ne,
  or,
  schema,
} from "@repo/db";
import { getSignedCookie } from "hono/cookie";
import type { LiveChat, LiveChatRow } from "../analytics/live.js";
import {
  type SupportHello,
  supportOpenCount,
  supportSettingsOf,
} from "./service.js";

const { supportContacts: contacts, supportConversations: conversations } =
  schema;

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

export type Hello = SupportHello & {
  /** `visitor:<exp_vid>` or `user:<id>`. */
  key: string;
  /** The row of Live it was said on. */
  rowId: string;
  at: number;
  /**
   * Waiting for their tab; being taken by it (its bubble asked, and the
   * conversation is being written); opened in `conversationId`.
   */
  state: "waiting" | "taking" | "opened";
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
  const any = (
    visitorId: string | null,
    userId: string | null,
    states: Hello["state"][],
  ) =>
    keysOf(visitorId, userId).some((key) => {
      const hello = fresh(byKey.get(key));
      return !!hello && states.includes(hello.state);
    });

  return {
    /** Keeps a hello for the visitor's tab, in place of one said before. */
    say(hello: Omit<Hello, "at" | "state" | "conversationId">) {
      prune();
      const kept: Hello = {
        ...hello,
        at: now(),
        state: "waiting",
        conversationId: null,
      };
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
    /** A hello waits for this browser's bubble to take it. */
    waiting(visitorId: string | null, userId: string | null) {
      return any(visitorId, userId, ["waiting"]);
    },
    /**
     * A hello for this browser isn't in its conversation yet: waiting, or
     * being taken. Another would land as a second.
     */
    pending(visitorId: string | null, userId: string | null) {
      return any(visitorId, userId, ["waiting", "taking"]);
    },
    /**
     * The hello waiting for this browser, marked as being taken so a second
     * tab doesn't take it too; `opened` names its conversation after.
     */
    take(visitorId: string | null, userId: string | null) {
      for (const key of keysOf(visitorId, userId)) {
        const hello = fresh(byKey.get(key));
        if (hello?.state !== "waiting") continue;
        hello.state = "taking";
        return hello;
      }
      return null;
    },
    /** Where a taken hello went; null puts it back to waiting. */
    opened(hello: Hello, conversationId: string | null) {
      hello.state = conversationId ? "opened" : "waiting";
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
      return hello.state === "opened"
        ? { said: "opened", conversationId: hello.conversationId }
        : { said: "waiting", conversationId: null };
    },
  };
}
export type Hellos = ReturnType<typeof createHellos>;

/* Where the bubble shows ------------------------------------------------ */

/**
 * Whether the bubble shows to this visitor on their page, and as what: on
 * a site page while Chat on the site is on and Which pages takes it, on
 * the app's screens for someone signed in while Chat in the app is on
 * (never on the app's Support page or under it, which is the chat; the
 * web decides by its routes, this by `supportAppPaths`). Null: it doesn't.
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
  if (!userId || !placement.appChat) return null;
  return supportAppPathShows(path) ? "app" : null;
}

/* Live's part ----------------------------------------------------------- */

// Browsers whose support cookie Live keeps, at most.
const linksKept = 10_000;

/**
 * What Live asks of support: open chats, Say hi and each row's open chat,
 * hellos waiting. Its beats tell it which support contact a visitor's
 * browser is (`secret` reads their support cookie), for as long as they
 * would be listed.
 */
export function createLiveChat(
  db: Database,
  {
    hellos,
    secret,
    now = Date.now,
  }: { hellos: Hellos; secret: string; now?: () => number },
): LiveChat {
  const contactOf = new Map<string, { contactId: string; at: number }>();
  const listed = liveLimits.nowMinutes * 60_000;

  function note(visitorId: string, contactId: string) {
    contactOf.delete(visitorId);
    contactOf.set(visitorId, { contactId, at: now() });
    // Oldest first: those gone from Live, and past the bound.
    for (const [id, link] of contactOf) {
      if (contactOf.size <= linksKept && now() - link.at < listed) break;
      contactOf.delete(id);
    }
  }

  /** The latest conversation not resolved, by account and by contact. */
  async function openChats(rows: LiveChatRow[]) {
    const byUser = new Map<string, string>();
    const byContact = new Map<string, string>();
    const userIds = [
      ...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : []))),
    ];
    const contactIds = [
      ...new Set(
        rows.flatMap((row) => {
          const link = contactOf.get(row.visitorId);
          return link ? [link.contactId] : [];
        }),
      ),
    ];
    if (!userIds.length && !contactIds.length) return { byUser, byContact };
    const found = await db
      .select({
        id: conversations.id,
        contactId: contacts.id,
        userId: contacts.userId,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(
        and(
          ne(conversations.status, "resolved"),
          or(
            userIds.length ? inArray(contacts.userId, userIds) : undefined,
            contactIds.length ? inArray(contacts.id, contactIds) : undefined,
          ),
        ),
      )
      .orderBy(desc(conversations.lastMessageAt));
    for (const row of found) {
      if (row.userId && !byUser.has(row.userId)) byUser.set(row.userId, row.id);
      if (!byContact.has(row.contactId)) byContact.set(row.contactId, row.id);
    }
    return { byUser, byContact };
  }

  return {
    openChats: () => supportOpenCount(db),
    async hellos(rows) {
      const [placement, open] = await Promise.all([
        supportSettingsOf(db),
        openChats(rows),
      ]);
      return (row) => {
        const link = contactOf.get(row.visitorId);
        return {
          can: bubbleOn(placement, row) !== null,
          ...hellos.ofRow(row.id),
          openChat:
            (row.userId ? open.byUser.get(row.userId) : undefined) ??
            (link ? open.byContact.get(link.contactId) : undefined) ??
            null,
        };
      };
    },
    async beat(c, visitorId, userId) {
      const contactId = await getSignedCookie(c, secret, supportVisitorCookie);
      if (typeof contactId === "string" && contactId)
        note(visitorId, contactId);
      return hellos.waiting(visitorId, userId);
    },
  };
}
