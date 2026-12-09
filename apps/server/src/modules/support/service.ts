/*
 * Support chat (PRD 140): conversations between the people who use the site
 * or the app and the team in Admin → Support. Shapes and limits are in
 * packages/contracts/src/support.ts; routes.ts checks who's asking.
 *
 * - A contact is who's asking: an account (`userId`), or a visitor the
 *   routes know by their signed `support_vid` cookie. A visitor who signs
 *   in hands their conversations to the account's contact (`claim`).
 * - The customer sees one conversation at a time: the one that isn't
 *   resolved, else their latest. A message reopens it if it was resolved
 *   less than `reopenHours` ago, or starts a new one after that. They have
 *   one open at a time (PRD 140 C): a new one, or a reply into an older
 *   one, waits until the open one is resolved. The team can reopen any.
 * - Notes are the team's alone: `thread` never reads them, and their live
 *   events go only to `staff:support`.
 * - A blocked contact's messages are kept for their own view, but their
 *   conversations leave the inbox and nobody on the team is told.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  isSampleConversation,
  realtimeTopic,
  type SupportConversation,
  type SupportCustomer,
  type SupportCustomerPanel,
  type SupportEvent,
  type SupportInbox,
  type SupportInboxQuery,
  type SupportListItem,
  type SupportMe,
  type SupportMessage,
  type SupportMessageKind,
  type SupportMyConversations,
  type SupportRatingInput,
  type SupportReply,
  type SupportReportDays,
  type SupportSend,
  type SupportSettings,
  type SupportSettingsInput,
  type SupportStatus,
  type SupportSurface,
  type SupportTeammate,
  type SupportThread,
  type SupportTranscript,
  type SupportTranscriptInput,
  type SupportUpdate,
  type SupportWidget,
  supportCustomerStatus,
  supportDefaultGreeting,
  supportErasedName,
  supportFilesText,
  supportHiddenText,
  supportHoursSchema,
  supportLimits,
  supportOneOpenMessage,
  supportOpenMinutes,
  supportPagePath,
  supportPagesSchema,
  supportRateParam,
  supportReplyTimeSchema,
  supportTeamLimits,
  supportTranscriptConfirm,
  supportTranscriptSignIn,
  templateSupport,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { TransactionalEmail } from "../auth/email.js";
import type { PushMessage } from "../community/push.js";
import type { Realtime } from "../realtime/hub.js";
import { clip } from "../seo/og.js";
import {
  type FileView,
  fileOwner,
  type SupportFiles,
  supportFilesRefused,
} from "./files.js";
import { supportReport } from "./reports.js";
import {
  eventText,
  firstName,
  iso,
  statusFields,
  teammateOf,
} from "./shared.js";
import {
  assignRoundRobin,
  createSupportTeam,
  type OfficeMinutes,
  ratingAskHtml,
  ratingOf,
} from "./team.js";

const {
  supportContacts: contacts,
  supportConversations: conversations,
  supportMessages: messages,
  supportEmailLinks: links,
  supportSettings: settingsTable,
  supportDrafts: agentDrafts,
  supportAttachments: attachments,
  communityPushSubscriptions: pushSubscriptions,
  supportRatings: ratings,
  user,
  member,
  organization,
  subscriptions,
  storeOrders,
  courseEnrolments,
  courses,
  courseLessons,
  courseProgress,
  memberProfiles,
} = schema;

/** Who's asking: their account, or the visitor their cookie names. */
export type SupportWho = { userId: string | null; visitorId: string | null };

type ContactRow = typeof contacts.$inferSelect;
type ConversationRow = typeof conversations.$inferSelect;

/**
 * A hello said to a visitor from Admin → Live (PRD 141, part B): what it
 * says, who said it and where they were when their bubble took it.
 */
export type SupportHello = {
  body: string;
  adminId: string;
  path: string | null;
  surface: SupportSurface;
};
type MessageRow = typeof messages.$inferSelect;

/**
 * The read-only demo doesn't read conversations' words, except the sample
 * conversation's, which the template made up (PRD 140, part B2).
 */
const wordsHidden = (privacy: Privacy, conversationId: string) =>
  privacy.masks && !isSampleConversation(conversationId);

const staffTopic = realtimeTopic.staff("support");
// Part B2: a team reply still unread this long after it went is pushed to a
// signed-in customer's browsers, so one read on screen isn't pushed; older
// than an hour, it isn't (keys set up later don't send old news).
const pushAfterMs = 10_000;
const pushWithinMs = 60 * 60_000;
const minutes = (n: number) => n * 60_000;
const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex");
/** A message's files, counted: its words when it has none (part B2). */
const fileCount = sql<number>`(select count(*)::int from ${attachments} where ${attachments.messageId} = ${messages.id})`;
const wordsOf = (message: { body: string; files: number }) =>
  message.body || supportFilesText(Math.max(message.files, 1));
/** Events the customer sees: whether it's resolved, not who has it. */
const customerEvents: SupportEvent[] = ["resolved", "reopened", "handed_over"];

export function createSupport(
  db: Database,
  {
    realtime,
    sendEmail,
    emailReady = false,
    origin,
    teamName = () => Promise.resolve("The team"),
    officeMinutes,
    logger,
    files,
    push,
    teamHere = () => false,
  }: {
    realtime: Realtime;
    sendEmail?: (message: TransactionalEmail) => Promise<unknown>;
    emailReady?: boolean;
    /** The site's address, for links in emails. */
    origin: string;
    /** Who the reply email says it's from ("Acme"). */
    teamName?: () => Promise<string>;
    /** Office minutes between two times (PRD 143's waiting email). */
    officeMinutes?: OfficeMinutes;
    logger?: Pick<Logger, "warn" | "info">;
    /** Part B2: files on messages. Without it, messages carry none. */
    files?: SupportFiles;
    /** Part B2: a push to a signed-in customer's browsers. */
    push?: (userId: string, message: PushMessage) => Promise<unknown>;
    /** An admin has the admin open (PRD 141, part B): "We're here". */
    teamHere?: () => boolean;
  },
) {
  // Who may hear a conversation: its customer (their account, or the
  // visitor their cookie names). The team listens on `staff:support`.
  realtime.authorise("support", async (person, id) => {
    const [row] = await db
      .select({ contactId: contacts.id, userId: contacts.userId })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(eq(conversations.id, id))
      .limit(1);
    if (!row) return false;
    // The demo hears ids only, as on `staff:support`, and reads masked.
    if (person.readOnly) return true;
    if (person.role === "visitor")
      return person.id === visitorPerson(row.contactId) && !row.userId;
    return row.userId === person.id;
  });
  realtime.authorise(
    "staff",
    async (person, id) =>
      id === "support" && (person.role === "admin" || person.readOnly),
  );

  /**
   * Where the customer hears a conversation: its own topic, and their
   * account's, so the app's Support page hears all of theirs on one.
   */
  const customerTopics = (conversationId: string, userId: string | null) => [
    realtimeTopic.support(conversationId),
    ...(userId ? [realtimeTopic.user(userId)] : []),
  ];

  // The demo hears that a teammate is typing, never who.
  realtime.mask("support.typing", (data) => ({ ...data, name: null }));

  /** To the team, and to the customer's own view when `toCustomer`. */
  async function publish(
    conversationId: string,
    { toCustomer = false, toTeam = true } = {},
    on: Database | Transaction = db,
  ) {
    let customer: string[] = [];
    if (toCustomer) {
      const [row] = await on
        .select({ userId: contacts.userId })
        .from(conversations)
        .innerJoin(contacts, eq(contacts.id, conversations.contactId))
        .where(eq(conversations.id, conversationId));
      customer = customerTopics(conversationId, row?.userId ?? null);
    }
    await realtime.publish(
      [...customer, ...(toTeam ? [staffTopic] : [])],
      "support.changed",
      { conversationId },
      on,
    );
  }

  /** Gives a message its files, refused when they can't be had. */
  async function claimFiles(
    tx: Transaction,
    ids: string[] | undefined,
    owners: string[],
    messageId: string,
  ) {
    if (!ids?.length) return;
    if (!files)
      throw new HTTPException(400, { message: "Files can't be sent here" });
    await files.claim(tx, ids, owners, messageId);
  }

  /** The files on these messages, by message. */
  const filesOf = async (rows: MessageRow[]) =>
    files
      ? files.ofMessages(rows.map((row) => row.id))
      : new Map<string, never[]>();
  // Saved replies, round robin, snoozes, the waiting email and ratings
  // (PRD 143), mixed into this service.
  const team = createSupportTeam(db, {
    publish,
    sendEmail,
    emailReady,
    origin,
    // A wait counts in office hours (part B1), as far as the email needs.
    officeMinutes:
      officeMinutes ??
      (async (from, to, enough) =>
        supportOpenMinutes(
          (await supportSettingsOf(db)).hours,
          from,
          to,
          enough,
        )),
    logger,
  });

  // ---- Settings ----

  const settings = () => supportSettingsOf(db);

  /** A save changes only what it sends. */
  async function saveSettings(
    input: SupportSettingsInput,
    adminId: string,
  ): Promise<SupportSettings> {
    // Only what it sends, so two saves at once (a switch and the form, or
    // two admins) never put back each other's old values.
    await db
      .insert(settingsTable)
      .values({ id: "default", ...input, updatedBy: adminId })
      .onConflictDoUpdate({
        target: settingsTable.id,
        set: { ...input, updatedAt: new Date(), updatedBy: adminId },
      });
    keptSettings.delete(db);
    keptFaces.delete(db);
    return settings();
  }

  /** The settings as the bubble reads them: the greeting and faces filled in. */
  async function widget(): Promise<SupportWidget> {
    const saved = await settings();
    return {
      ...saved,
      greeting: saved.greeting || supportDefaultGreeting,
      team: saved.teamFaces ? await supportFacesOf(db) : [],
      here: teamHere(),
    };
  }

  // ---- Contacts ----

  async function contactById(id: string) {
    const [row] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, id))
      .limit(1);
    return row ?? null;
  }

  /**
   * A visitor's contact, if their cookie still names one. One whose account
   * was deleted (PRD 143) is nobody's: the cookie starts a fresh contact.
   */
  async function visitorContact(visitorId: string | null) {
    if (!visitorId) return null;
    const row = await contactById(visitorId);
    return row && !row.userId && !row.mergedIntoId && !row.deletedAt
      ? row
      : null;
  }

  async function accountContact(userId: string) {
    const [row] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.userId, userId))
      .limit(1);
    return row ?? null;
  }

  /**
   * Hands a visitor's conversations to the account that signed in on the
   * same browser. Returns true when the visitor's cookie should go.
   */
  async function claim(who: SupportWho, retry = true): Promise<boolean> {
    if (!who.userId || !who.visitorId) return false;
    const visitor = await contactById(who.visitorId);
    if (!visitor) return true;
    if (visitor.userId || visitor.mergedIntoId || visitor.deletedAt)
      return true;
    try {
      await moveVisitor(who.userId, visitor);
    } catch (error) {
      // The account's contact was made meanwhile (another tab, a send):
      // merge into it instead.
      if (retry && isUniqueViolation(error)) return claim(who, false);
      throw error;
    }
    return true;
  }

  async function moveVisitor(userId: string, visitor: ContactRow) {
    await db.transaction(async (tx) => {
      // Files they picked as the visitor and haven't sent go with them.
      await files?.reown(
        tx,
        fileOwner.customer({ userId: null, visitorId: visitor.id }),
        fileOwner.customer({ userId, visitorId: null }),
      );
      const [account] = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.userId, userId))
        .limit(1);
      if (!account) {
        await tx
          .update(contacts)
          .set({ userId, lastSeenAt: new Date() })
          .where(eq(contacts.id, visitor.id));
      } else {
        const moved = await tx
          .update(conversations)
          .set({ contactId: account.id })
          .where(eq(conversations.contactId, visitor.id))
          .returning({ id: conversations.id });
        await tx
          .update(contacts)
          .set({ mergedIntoId: account.id })
          .where(eq(contacts.id, visitor.id));
        // A block on either stays on the account's contact.
        if (visitor.blockedAt && !account.blockedAt)
          await tx
            .update(contacts)
            .set({
              blockedAt: visitor.blockedAt,
              blockedBy: visitor.blockedBy,
            })
            .where(eq(contacts.id, account.id));
        for (const { id } of moved) await publish(id, {}, tx);
      }
    });
  }

  /** The contact asking, made if `create` and there's none yet. */
  async function contactOf(who: SupportWho, create: boolean) {
    if (who.userId) {
      const found = await accountContact(who.userId);
      if (found || !create) return found;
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
      return made ?? (await accountContact(who.userId));
    }
    const found = await visitorContact(who.visitorId);
    if (found || !create) return found;
    const [made] = await db
      .insert(contacts)
      .values({ id: randomUUID() })
      .returning();
    return made ?? null;
  }

  // ---- The customer's side ----

  /** Theirs that isn't resolved, else their latest. */
  async function latestOf(contactId: string, on: Database | Transaction = db) {
    const [row] = await on
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId))
      .orderBy(
        sql`${conversations.status} = 'resolved'`,
        desc(conversations.lastMessageAt),
      )
      .limit(1);
    return row ?? null;
  }

  async function teamPeople(ids: (string | null)[]) {
    const unique = [
      ...new Set(ids.filter((id): id is string => typeof id === "string")),
    ];
    if (!unique.length)
      return new Map<string, { name: string; image: string | null }>();
    const rows = await db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(inArray(user.id, unique));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async function messagesOf(conversationId: string, withNotes: boolean) {
    const rows = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          withNotes ? undefined : ne(messages.kind, "note"),
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(supportLimits.page);
    return rows.reverse();
  }

  function shaped(
    row: MessageRow,
    people: Map<string, { name: string; image: string | null }>,
    {
      forCustomer,
      privacy,
      attached,
    }: {
      forCustomer: boolean;
      privacy: Privacy;
      attached: Awaited<ReturnType<typeof filesOf>>;
    },
  ): SupportMessage {
    // The owner's agent's reply (PRD 142): under its name, to both sides.
    if (row.agentName)
      return {
        id: row.id,
        kind: row.kind as SupportMessageKind,
        body: privacy.masks ? supportHiddenText : row.body,
        event: null,
        author: { id: "agent", name: row.agentName, image: null },
        // The agent writes words only.
        attachments: [],
        createdAt: iso(row.createdAt),
        byAgent: true,
      };
    const person = row.authorId ? people.get(row.authorId) : undefined;
    const author =
      row.kind === "team" || row.kind === "note"
        ? person && row.authorId
          ? {
              id: row.authorId,
              name: forCustomer
                ? firstName(person.name)
                : privacy.name(person.name, row.authorId),
              image: forCustomer
                ? person.image
                : privacy.drop(person.image, row.authorId),
            }
          : null
        : null;
    const event = (row.event as SupportEvent | null) ?? null;
    const body =
      row.kind === "event"
        ? row.body
        : wordsHidden(privacy, row.conversationId)
          ? supportHiddenText
          : row.body;
    const view: FileView = forCustomer ? "customer" : "team";
    return {
      id: row.id,
      kind: row.kind as SupportMessageKind,
      body,
      event,
      author,
      attachments: files
        ? (attached.get(row.id) ?? []).map((file) => files.shaped(file, view))
        : [],
      createdAt: iso(row.createdAt),
    };
  }

  async function threadOf(row: ConversationRow): Promise<SupportThread> {
    const [all, rated] = await Promise.all([
      messagesOf(row.id, false),
      ratingOf(db, row.id),
    ]);
    const visible = all.filter(
      (message) =>
        message.kind !== "event" ||
        customerEvents.includes(message.event as SupportEvent),
    );
    const [people, attached] = await Promise.all([
      teamPeople(visible.map((message) => message.authorId)),
      filesOf(visible),
    ]);
    const readAt = row.customerReadAt?.getTime() ?? 0;
    return {
      id: row.id,
      status: supportCustomerStatus(row.status),
      messages: visible.map((message) =>
        shaped(message, people, {
          forCustomer: true,
          privacy: fullView,
          attached,
        }),
      ),
      unread: visible.filter(
        (message) =>
          message.kind === "team" && message.createdAt.getTime() > readAt,
      ).length,
      teamReadAt: row.teamReadAt ? iso(row.teamReadAt) : null,
      createdAt: iso(row.createdAt),
      // The agent answers here until they ask for a person (PRD 142).
      agentAnswering:
        !row.handedOverAt &&
        !row.assigneeId &&
        all.some((message) => !!message.agentName),
      rating: rated?.rating ?? null,
    };
  }

  /** One of this contact's own conversations, or a 404. */
  async function ownConversation(
    contactId: string,
    conversationId: string,
    on: Database | Transaction = db,
  ) {
    const [row] = await on
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.contactId, contactId),
        ),
      )
      .limit(1);
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    return row;
  }

  /** The app's Support page: every conversation of theirs, newest first. */
  async function mine(who: SupportWho): Promise<SupportMyConversations> {
    const contact = await contactOf(who, false);
    if (!contact) return { conversations: [] };
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contact.id))
      // The open one first, so it's never past the limit.
      .orderBy(
        sql`${conversations.status} = 'resolved'`,
        desc(conversations.lastMessageAt),
      )
      .limit(supportLimits.inbox);
    if (!rows.length) return { conversations: [] };
    const ids = rows.map((row) => row.id);
    const [latest, unread] = await Promise.all([
      db
        .selectDistinctOn([messages.conversationId], {
          conversationId: messages.conversationId,
          body: messages.body,
          files: fileCount,
        })
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, ids),
            inArray(messages.kind, ["customer", "team"]),
          ),
        )
        .orderBy(messages.conversationId, desc(messages.createdAt)),
      db
        .select({ conversationId: messages.conversationId, unread: count() })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            inArray(messages.conversationId, ids),
            eq(messages.kind, "team"),
            or(
              isNull(conversations.customerReadAt),
              gt(messages.createdAt, conversations.customerReadAt),
            ),
          ),
        )
        .groupBy(messages.conversationId),
    ]);
    const previews = new Map(
      latest.map((row) => [row.conversationId, wordsOf(row)]),
    );
    const counts = new Map(
      unread.map((row) => [row.conversationId, row.unread]),
    );
    return {
      conversations: rows.map((row) => ({
        id: row.id,
        status: supportCustomerStatus(row.status),
        subject: row.subject,
        preview: clip(previews.get(row.id) ?? "", supportLimits.subject),
        unread: counts.get(row.id) ?? 0,
        lastMessageAt: iso(row.lastMessageAt),
      })),
    };
  }

  /** One conversation of theirs, as their panel shows it. */
  async function one(
    who: SupportWho,
    conversationId: string,
  ): Promise<SupportThread> {
    const contact = await contactOf(who, false);
    if (!contact)
      throw new HTTPException(404, { message: "No such conversation" });
    return threadOf(await ownConversation(contact.id, conversationId));
  }

  async function me(who: SupportWho): Promise<SupportMe> {
    const [shown, contact] = await Promise.all([
      widget(),
      contactOf(who, false),
    ]);
    if (!contact) return { widget: shown, contact: null, thread: null };
    const latest = await latestOf(contact.id);
    return {
      widget: shown,
      contact: {
        email: contact.email,
        name: contact.name,
        signedIn: !!contact.userId,
      },
      thread: latest ? await threadOf(latest) : null,
    };
  }

  /**
   * A customer's message: into their latest conversation, reopened if it
   * was resolved lately, or a new one. From the app's Support page it may
   * name one of theirs (reopened however long ago it was resolved) or ask
   * for a new one (`fresh`). `startAllowed` spends the address's budget for
   * new conversations (429 when it's gone).
   */
  async function send(
    who: SupportWho,
    input: SupportSend,
    startAllowed: () => void,
  ): Promise<{ me: SupportMe; contactId: string }> {
    const contact = await contactOf(who, true);
    if (!contact) throw new HTTPException(500, { message: "Try again" });
    // Their files aren't kept; uploads are refused the same way.
    if (contact.blockedAt && input.attachments?.length)
      throw new HTTPException(403, { message: supportFilesRefused });
    const now = new Date();
    const blocked = !!contact.blockedAt;
    await db.transaction(async (tx) => {
      // A contact's messages go in one at a time, so two sent at once
      // can't both start a conversation.
      await tx.execute(
        sql`select pg_advisory_xact_lock(140, hashtext(${contact.id}))`,
      );
      const latest = input.conversationId
        ? await ownConversation(contact.id, input.conversationId, tx)
        : input.fresh
          ? null
          : await latestOf(contact.id, tx);
      // One open at a time: a new one, or a reply that reopens another,
      // waits until the open one is resolved. (Without either, `latestOf`
      // has already picked the open one.)
      if (
        input.fresh ||
        (input.conversationId && latest?.status === "resolved")
      ) {
        const open = await latestOf(contact.id, tx);
        if (open && open.status !== "resolved" && open.id !== latest?.id)
          throw new HTTPException(409, { message: supportOneOpenMessage });
      }
      const reopens =
        latest &&
        (!!input.conversationId ||
          latest.status !== "resolved" ||
          (latest.resolvedAt &&
            now.getTime() - latest.resolvedAt.getTime() <
              supportLimits.reopenHours * 3_600_000));
      if (!reopens) startAllowed();
      let conversationId: string;
      if (latest && reopens) {
        conversationId = latest.id;
        // Resolved, it reopens; snoozed, the snooze ends (PRD 143).
        const back =
          latest.status === "resolved"
            ? "reopened"
            : latest.status === "snoozed"
              ? "unsnoozed"
              : null;
        if (back)
          await tx.insert(messages).values({
            id: randomUUID(),
            conversationId,
            kind: "event",
            event: back,
            body: eventText(back, null),
            createdAt: new Date(now.getTime() - 1),
          });
      } else {
        conversationId = randomUUID();
        await tx.insert(conversations).values({
          id: conversationId,
          contactId: contact.id,
          surface: input.surface,
          startedPath: input.path ?? null,
          subject: clip(
            input.body || supportFilesText(input.attachments?.length ?? 1),
            supportLimits.subject,
          ),
          createdAt: now,
          lastMessageAt: now,
        });
      }
      const messageId = randomUUID();
      await tx.insert(messages).values({
        id: messageId,
        conversationId,
        kind: "customer",
        body: input.body,
        createdAt: now,
      });
      await claimFiles(
        tx,
        input.attachments,
        fileOwner.senders(who),
        messageId,
      );
      await tx
        .update(conversations)
        .set({
          // Their wait for the team starts with their first message since
          // its last reply (PRD 143).
          ...statusFields({ status: "open", wait: "start" }, now),
          lastMessageAt: now,
          lastCustomerAt: now,
          customerReadAt: now,
        })
        .where(eq(conversations.id, conversationId));
      await tx
        .update(contacts)
        .set({ lastSeenAt: now })
        .where(eq(contacts.id, contact.id));
      // Nobody has it: round robin may give it to someone (PRD 143).
      if (!blocked && !(latest && reopens && latest.assigneeId))
        await assignRoundRobin(tx, conversationId, now);
      // A blocked contact's message goes nowhere: only their own view.
      await publish(conversationId, { toCustomer: true, toTeam: !blocked }, tx);
    });
    // A new visitor is known by the contact just made.
    const asked = who.userId ? who : { ...who, visitorId: contact.id };
    return { me: await me(asked), contactId: contact.id };
  }

  /** The customer read their conversation. */
  async function read(who: SupportWho, conversationId?: string) {
    const contact = await contactOf(who, false);
    if (!contact) return;
    const latest = conversationId
      ? await ownConversation(contact.id, conversationId)
      : await latestOf(contact.id);
    if (!latest) return;
    await db
      .update(conversations)
      .set({ customerReadAt: new Date() })
      .where(eq(conversations.id, latest.id));
    await publish(latest.id);
  }

  /** Where to reply if a visitor leaves. Accounts use their own email. */
  async function setContact(
    who: SupportWho,
    input: { email: string; name?: string },
  ) {
    const contact = await contactOf(who, false);
    if (!contact)
      throw new HTTPException(404, { message: "Send a message first" });
    if (contact.userId)
      throw new HTTPException(409, {
        message: "You're signed in: replies go to your account's email.",
      });
    await db
      .update(contacts)
      .set({
        email: input.email.toLowerCase(),
        ...(input.name ? { name: input.name } : {}),
      })
      .where(eq(contacts.id, contact.id));
    const latest = await latestOf(contact.id);
    if (latest) await publish(latest.id);
    return me(who);
  }

  /** For the real-time channel: whether a visitor's cookie still holds. */
  async function visitorStill(visitorId: string) {
    return !!(await visitorContact(visitorId));
  }

  // ---- The team's side ----

  async function admins(): Promise<SupportTeammate[]> {
    const rows = await db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(eq(user.role, "admin"))
      .orderBy(user.name);
    return rows;
  }

  const listFields = {
    conversation: conversations,
    contactId: contacts.id,
    contactName: contacts.name,
    contactEmail: contacts.email,
    contactUserId: contacts.userId,
    contactBlockedAt: contacts.blockedAt,
    contactDeletedAt: contacts.deletedAt,
    accountName: user.name,
    accountEmail: user.email,
  };
  type ListRow = Awaited<ReturnType<typeof rowOf>>;

  /** Who a conversation is with: their account's details over the chat's. */
  function customerOf(row: ListRow, shown: Privacy): SupportCustomer {
    // The sample's visitor is made up: the demo reads them whole.
    const privacy = isSampleConversation(row.conversation.id)
      ? fullView
      : shown;
    const account = row.contactUserId ? row : null;
    return {
      contactId: row.contactId,
      name: row.contactDeletedAt
        ? supportErasedName
        : privacy.name(
            account?.accountName ?? row.contactName,
            row.contactUserId,
          ),
      email: privacy.email(
        account?.accountEmail ?? row.contactEmail,
        row.contactUserId,
      ),
      userId: row.contactUserId,
      blocked: !!row.contactBlockedAt,
      deleted: !!row.contactDeletedAt,
    };
  }

  async function listItems(
    rows: ListRow[],
    privacy: Privacy,
  ): Promise<SupportListItem[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.conversation.id);
    // The newest message of each, events left out.
    const [latest, people] = await Promise.all([
      db
        .selectDistinctOn([messages.conversationId], {
          conversationId: messages.conversationId,
          kind: messages.kind,
          body: messages.body,
          files: fileCount,
        })
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, ids),
            ne(messages.kind, "event"),
          ),
        )
        .orderBy(
          messages.conversationId,
          desc(messages.createdAt),
          desc(messages.id),
        ),
      teamPeople(rows.map((row) => row.conversation.assigneeId)),
    ]);
    const previews = new Map(latest.map((row) => [row.conversationId, row]));
    return rows.map((row) => {
      const c = row.conversation;
      const preview = previews.get(c.id);
      return {
        id: c.id,
        status: c.status as SupportStatus,
        subject: wordsHidden(privacy, c.id) ? supportHiddenText : c.subject,
        customer: customerOf(row, privacy),
        assignee: teammateOf(
          c.assigneeId,
          c.assigneeId ? people.get(c.assigneeId) : null,
          privacy,
        ),
        surface: c.surface as SupportListItem["surface"],
        startedPath: c.startedPath,
        preview: wordsHidden(privacy, c.id)
          ? supportHiddenText
          : clip(preview ? wordsOf(preview) : c.subject, 160),
        previewKind: (preview?.kind ?? "customer") as SupportMessageKind,
        unread:
          !!c.lastCustomerAt &&
          c.lastCustomerAt.getTime() > (c.teamReadAt?.getTime() ?? 0),
        // Only while it's snoozed: anything that moves it on ends the snooze.
        snoozedUntil:
          c.status === "snoozed" && c.snoozedUntil ? iso(c.snoozedUntil) : null,
        lastMessageAt: iso(c.lastMessageAt),
        createdAt: iso(c.createdAt),
      };
    });
  }

  async function inbox(
    query: SupportInboxQuery,
    adminId: string,
    privacy: Privacy,
  ): Promise<SupportInbox> {
    const conditions: (SQL | undefined)[] = [];
    if (query.status !== "all") {
      conditions.push(eq(conversations.status, query.status));
      conditions.push(isNull(contacts.blockedAt));
    }
    if (query.assignee === "me")
      conditions.push(eq(conversations.assigneeId, adminId));
    else if (query.assignee === "none")
      conditions.push(isNull(conversations.assigneeId));
    else if (query.assignee)
      conditions.push(eq(conversations.assigneeId, query.assignee));
    const q = query.q?.trim();
    if (q) {
      // The demo's search can't find people by their details.
      if (privacy.limitsSearch(q)) conditions.push(sql`false`);
      else {
        const like = `%${q.replace(/[%_\\]/g, (match) => `\\${match}`)}%`;
        conditions.push(
          or(
            ilike(conversations.subject, like),
            ilike(contacts.email, like),
            ilike(contacts.name, like),
            ilike(user.email, like),
            ilike(user.name, like),
          ),
        );
      }
    }
    if (query.before)
      conditions.push(lt(conversations.lastMessageAt, new Date(query.before)));
    const [rows, [counts], team] = await Promise.all([
      db
        .select(listFields)
        .from(conversations)
        .innerJoin(contacts, eq(contacts.id, conversations.contactId))
        .leftJoin(user, eq(user.id, contacts.userId))
        .where(and(...conditions))
        .orderBy(desc(conversations.lastMessageAt), desc(conversations.id))
        .limit(supportLimits.inbox + 1),
      db
        .select({
          open: sql<number>`count(*) filter (where ${conversations.status} = 'open')`.mapWith(
            Number,
          ),
          waiting:
            sql<number>`count(*) filter (where ${conversations.status} = 'waiting')`.mapWith(
              Number,
            ),
          snoozed:
            sql<number>`count(*) filter (where ${conversations.status} = 'snoozed')`.mapWith(
              Number,
            ),
          mine: sql<number>`count(*) filter (where ${conversations.status} in ('open', 'waiting') and ${conversations.assigneeId} = ${adminId})`.mapWith(
            Number,
          ),
          unassigned:
            sql<number>`count(*) filter (where ${conversations.status} in ('open', 'waiting') and ${conversations.assigneeId} is null)`.mapWith(
              Number,
            ),
        })
        .from(conversations)
        .innerJoin(contacts, eq(contacts.id, conversations.contactId))
        .where(isNull(contacts.blockedAt)),
      admins(),
    ]);
    const hasMore = rows.length > supportLimits.inbox;
    return {
      conversations: await listItems(
        rows.slice(0, supportLimits.inbox),
        privacy,
      ),
      counts: counts ?? {
        open: 0,
        waiting: 0,
        snoozed: 0,
        mine: 0,
        unassigned: 0,
      },
      team: team.flatMap(
        (person) => teammateOf(person.id, person, privacy) ?? [],
      ),
      hasMore,
    };
  }

  async function rowOf(conversationId: string) {
    const [row] = await db
      .select(listFields)
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .leftJoin(user, eq(user.id, contacts.userId))
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    return row;
  }

  async function panelOf(
    row: ListRow,
    privacy: Privacy,
  ): Promise<SupportCustomerPanel> {
    const customer = customerOf(row, privacy);
    const others = db
      .select({
        id: conversations.id,
        subject: conversations.subject,
        status: conversations.status,
        lastMessageAt: conversations.lastMessageAt,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.contactId, row.contactId),
          ne(conversations.id, row.conversation.id),
        ),
      )
      .orderBy(desc(conversations.lastMessageAt))
      .limit(10);
    const userId = row.contactUserId;
    const account = userId ? accountOf(userId, privacy) : null;
    const [otherRows, accountShown] = await Promise.all([others, account]);
    return {
      customer,
      account: accountShown,
      others: otherRows.map((other) => ({
        id: other.id,
        subject: privacy.masks ? supportHiddenText : other.subject,
        status: other.status as SupportStatus,
        lastMessageAt: iso(other.lastMessageAt),
      })),
    };
  }

  /** An account's workspaces and plans, orders, courses and profile. */
  async function accountOf(
    userId: string,
    privacy: Privacy,
  ): Promise<SupportCustomerPanel["account"]> {
    const [[created], workspaces, orders, enrolled, [profile]] =
      await Promise.all([
        db
          .select({ createdAt: user.createdAt })
          .from(user)
          .where(eq(user.id, userId))
          .limit(1),
        db
          .select({
            id: organization.id,
            name: organization.name,
            plan: sql<string | null>`(
            select ${subscriptions.plan} from ${subscriptions}
            where ${subscriptions.organizationId} = ${organization.id}
              and ${subscriptions.status} in ('active', 'trialing', 'past_due')
            order by ${subscriptions.createdAt} desc limit 1
          )`,
          })
          .from(member)
          .innerJoin(organization, eq(organization.id, member.organizationId))
          .where(eq(member.userId, userId))
          .limit(10),
        db
          .select({
            currency: storeOrders.currency,
            orders: count(),
            amount:
              sql<number>`coalesce(sum(${storeOrders.total} - ${storeOrders.amountRefunded}), 0)`.mapWith(
                Number,
              ),
          })
          .from(storeOrders)
          .where(
            and(
              eq(storeOrders.userId, userId),
              inArray(storeOrders.status, [
                "paid",
                "partially_refunded",
                "refunded",
              ]),
            ),
          )
          .groupBy(storeOrders.currency),
        db
          .select({
            title: courses.title,
            completedAt: courseEnrolments.completedAt,
            lessons:
              sql<number>`(select count(*) from ${courseLessons} where ${courseLessons.courseId} = ${courses.id})`.mapWith(
                Number,
              ),
            done: sql<number>`(select count(*) from ${courseProgress} where ${courseProgress.courseId} = ${courses.id} and ${courseProgress.userId} = ${userId} and ${courseProgress.completedAt} is not null)`.mapWith(
              Number,
            ),
          })
          .from(courseEnrolments)
          .innerJoin(courses, eq(courses.id, courseEnrolments.courseId))
          .where(eq(courseEnrolments.userId, userId))
          .limit(10),
        db
          .select({ handle: memberProfiles.handle })
          .from(memberProfiles)
          .where(eq(memberProfiles.userId, userId))
          .limit(1),
      ]);
    return {
      userId,
      createdAt: iso(created?.createdAt ?? new Date()),
      workspaces: workspaces.map((workspace) => ({
        id: workspace.id,
        name: privacy.name(workspace.name, userId),
        plan: workspace.plan,
      })),
      orders: {
        count: orders.reduce((total, row) => total + row.orders, 0),
        totals: orders.map((row) => ({
          currency: row.currency,
          amount: row.amount,
        })),
      },
      courses: enrolled.map((course) => ({
        title: course.title,
        progress: course.completedAt
          ? 1
          : course.lessons
            ? Math.min(1, course.done / course.lessons)
            : 0,
      })),
      profilePath:
        profile && !privacy.masks ? `/members/${profile.handle}` : null,
    };
  }

  async function conversation(
    conversationId: string,
    privacy: Privacy,
  ): Promise<SupportConversation> {
    const row = await rowOf(conversationId);
    const [[item], [all, people, attached], panel, rated] = await Promise.all([
      listItems([row], privacy),
      messagesOf(conversationId, true).then(
        async (all) =>
          [
            all,
            ...(await Promise.all([
              teamPeople(all.map((message) => message.authorId)),
              filesOf(all),
            ])),
          ] as const,
      ),
      panelOf(row, privacy),
      ratingOf(db, conversationId),
    ]);
    return {
      conversation: item as SupportListItem,
      messages: all.map((message) =>
        shaped(message, people, { forCustomer: false, privacy, attached }),
      ),
      customerReadAt: row.conversation.customerReadAt
        ? iso(row.conversation.customerReadAt)
        : null,
      panel,
      rating: rated && {
        ...rated.rating,
        // The demo reads no customer's words, the comment's included.
        comment:
          rated.rating.comment && wordsHidden(privacy, conversationId)
            ? supportHiddenText
            : rated.rating.comment,
        assignee: teammateOf(
          rated.assigneeId,
          rated.assigneeName === null
            ? null
            : { name: rated.assigneeName, image: null },
          privacy,
        ),
      },
    };
  }

  async function nameOf(userId: string) {
    const [row] = await db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return row ? firstName(row.name) : null;
  }

  async function addEvent(
    tx: Transaction,
    conversationId: string,
    event: SupportEvent,
    authorId: string,
    who: string | null,
    at: Date,
  ) {
    await tx.insert(messages).values({
      id: randomUUID(),
      conversationId,
      kind: "event",
      event,
      authorId,
      body: eventText(event, who),
      createdAt: at,
    });
  }

  /**
   * What the team's message (`at`, by `adminId`) does to its conversation,
   * in the message's transaction: the events either side of it, its
   * status and marks, and the agent's draft, out of date now (PRD 142).
   * Answering a resolved conversation without resolving it again opens it,
   * as changing its status would; answering ends a snooze and the
   * customer's wait (PRD 143).
   *
   * A hello from Live (`hello`) isn't an answer: in a conversation still
   * waiting on the team it leaves the status and the team's read mark
   * alone, so the customer's question there still counts as open and
   * unread. Nor is it emailed or pushed: it's marked as both unless a
   * reply before it is still waiting to go, which then goes with it.
   */
  async function teamReplied(
    tx: Transaction,
    conversation: ConversationRow,
    {
      adminId,
      me,
      at,
      resolve = false,
      hello = false,
    }: {
      adminId: string;
      me: string | null;
      at: Date;
      resolve?: boolean;
      hello?: boolean;
    },
  ) {
    const assign = !conversation.assigneeId;
    const wasResolved = conversation.status === "resolved";
    const unanswered = hello && conversation.status === "open";
    // Either side of the message, by a millisecond or two.
    const event = (what: SupportEvent, offset: number) =>
      addEvent(
        tx,
        conversation.id,
        what,
        adminId,
        me,
        new Date(at.getTime() + offset),
      );
    if (wasResolved && !resolve) await event("reopened", -2);
    if (conversation.status === "snoozed") await event("unsnoozed", -3);
    if (assign) await event("assigned", -1);
    if (resolve && !wasResolved) await event("resolved", 1);
    const lastTeam = conversation.lastTeamAt?.getTime() ?? 0;
    // Nothing earlier waits to be sent this way.
    const sent = (mark: Date | null) => (mark?.getTime() ?? 0) >= lastTeam;
    await tx
      .update(conversations)
      .set({
        // A hello into an open conversation keeps its status and the
        // customer's wait (PRD 143); anything else ends both.
        ...(unanswered
          ? {}
          : {
              ...statusFields({ status: resolve ? "resolved" : "waiting" }, at),
              teamReadAt: at,
            }),
        lastMessageAt: at,
        lastTeamAt: at,
        ...(hello && sent(conversation.emailedAt) ? { emailedAt: at } : {}),
        ...(hello && sent(conversation.pushedAt) ? { pushedAt: at } : {}),
        ...(assign ? { assigneeId: adminId } : {}),
      })
      .where(eq(conversations.id, conversation.id));
    await tx
      .delete(agentDrafts)
      .where(eq(agentDrafts.conversationId, conversation.id));
  }

  /** The team's reply (to the customer) or note (the team's only). */
  async function reply(
    conversationId: string,
    adminId: string,
    input: SupportReply,
    privacy: Privacy,
  ) {
    const row = await rowOf(conversationId);
    const now = new Date();
    const messageId = randomUUID();
    const me = await nameOf(adminId);
    await db.transaction(async (tx) => {
      await tx.insert(messages).values({
        id: messageId,
        conversationId,
        kind: input.kind,
        authorId: adminId,
        body: input.body,
        createdAt: now,
      });
      await claimFiles(
        tx,
        input.attachments,
        [fileOwner.team(adminId)],
        messageId,
      );
      if (input.kind === "team")
        await teamReplied(tx, row.conversation, {
          adminId,
          me,
          at: now,
          resolve: input.resolve,
        });
      else {
        await tx
          .update(conversations)
          .set({ teamReadAt: now })
          .where(eq(conversations.id, conversationId));
      }
      await publish(conversationId, { toCustomer: input.kind === "team" }, tx);
    });
    return {
      messageId,
      conversation: await conversation(conversationId, privacy),
    };
  }

  /**
   * A hello said from Admin → Live that the visitor's bubble took (PRD
   * 141, part B): a message from whoever said it, as their reply would be,
   * in the contact's open conversation (one is open at a time, PRD 140 C,
   * under the same lock a customer's message takes), else in a new one
   * waiting on them, so a hello nobody took leaves nothing in the inbox.
   * The contact is the account's, or the visitor's their cookie names,
   * else a new visitor. Null for a blocked contact, whose messages go
   * nowhere either, or once whoever said it has gone.
   */
  async function hello(who: SupportWho, said: SupportHello) {
    const contact = await contactOf(who, true);
    if (!contact || contact.blockedAt) return null;
    const [admin] = await db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, said.adminId))
      .limit(1);
    if (!admin) return null;
    const now = new Date();
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(140, hashtext(${contact.id}))`,
      );
      const latest = await latestOf(contact.id, tx);
      let into = latest && latest.status !== "resolved" ? latest : null;
      if (!into) {
        const [made] = await tx
          .insert(conversations)
          .values({
            id: randomUUID(),
            contactId: contact.id,
            surface: said.surface,
            startedPath: said.path,
            subject: clip(said.body, supportLimits.subject),
            status: "waiting",
            createdAt: now,
            lastMessageAt: now,
          })
          .returning();
        if (!made) throw new Error("The hello's conversation wasn't made");
        into = made;
      }
      await tx.insert(messages).values({
        id: randomUUID(),
        conversationId: into.id,
        kind: "team",
        authorId: said.adminId,
        body: said.body,
        createdAt: now,
        // Not an answer: Reports leave it out (PRD 143).
        hello: true,
      });
      await teamReplied(tx, into, {
        adminId: said.adminId,
        me: firstName(admin.name),
        at: now,
        hello: true,
      });
      await tx
        .update(contacts)
        .set({ lastSeenAt: now })
        .where(eq(contacts.id, contact.id));
      await publish(into.id, { toCustomer: true }, tx);
      return { contactId: contact.id, conversationId: into.id };
    });
  }

  async function update(
    conversationId: string,
    adminId: string,
    input: SupportUpdate,
    privacy: Privacy,
  ) {
    const row = await rowOf(conversationId);
    const c = row.conversation;
    const now = new Date();
    const [assignee, me] = await Promise.all([
      input.assigneeId
        ? db
            .select({ name: user.name, role: user.role })
            .from(user)
            .where(eq(user.id, input.assigneeId))
            .limit(1)
            .then(([found]) => found)
        : null,
      nameOf(adminId),
    ]);
    if (input.assigneeId && assignee?.role !== "admin")
      throw new HTTPException(400, {
        message: "Only an admin can be assigned",
      });
    const until = input.snoozeUntil ? new Date(input.snoozeUntil) : null;
    if (
      until &&
      (until.getTime() <= now.getTime() ||
        until.getTime() - now.getTime() >
          supportTeamLimits.snoozeDays * 86_400_000)
    )
      throw new HTTPException(400, {
        message: `Snooze it until a time in the next ${supportTeamLimits.snoozeDays} days`,
      });
    // Only a conversation still being answered can be put away: snoozing a
    // resolved one would reopen it for the customer (PRD 143).
    if (until && c.status === "resolved")
      throw new HTTPException(409, {
        message: "Only an open or waiting conversation can be snoozed",
      });
    let toCustomer = false;
    await db.transaction(async (tx) => {
      const set: Partial<
        Omit<ConversationRow, "awaitingSince"> & {
          awaitingSince: Date | null | SQL;
        }
      > = {};
      let at = now.getTime();
      const event = (what: SupportEvent, who: string | null) =>
        addEvent(tx, conversationId, what, adminId, who, new Date(at++));
      if (input.assigneeId !== undefined && input.assigneeId !== c.assigneeId) {
        set.assigneeId = input.assigneeId;
        await event(
          input.assigneeId ? "assigned" : "unassigned",
          assignee ? firstName(assignee.name) : null,
        );
      }
      // Snoozed again moves its time (PRD 143).
      if (
        until &&
        (input.status !== c.status || +until !== +(c.snoozedUntil ?? 0))
      ) {
        Object.assign(set, statusFields({ status: "snoozed", until }, now));
        await event("snoozed", me);
      } else if (input.status && input.status !== c.status) {
        // Only a customer's message starts a wait; back from a snooze, it's
        // still the team's turn if they wrote last.
        Object.assign(
          set,
          statusFields(
            input.status === "open"
              ? {
                  status: "open",
                  wait: c.status === "snoozed" ? "resume" : "keep",
                }
              : // Snoozed comes with its time (`snoozeUntil`), handled above.
                { status: input.status as "waiting" | "resolved" },
            now,
          ),
        );
        if (c.status === "snoozed" && input.status !== "resolved")
          await event("unsnoozed", null);
        if (input.status === "resolved") {
          await event("resolved", me);
          toCustomer = true;
        } else if (c.status === "resolved") {
          await event("reopened", me);
          toCustomer = true;
        }
      }
      if (!Object.keys(set).length) return;
      await tx
        .update(conversations)
        .set(set)
        .where(eq(conversations.id, conversationId));
      // Someone on the team has it now: the agent's draft is out of date
      // (PRD 142).
      if (set.assigneeId)
        await tx
          .delete(agentDrafts)
          .where(eq(agentDrafts.conversationId, conversationId));
      await publish(conversationId, { toCustomer }, tx);
    });
    return conversation(conversationId, privacy);
  }

  /**
   * The team has read it. Told only when that's news (something of the
   * customer's was unread): to the team for its counts, and to the
   * customer for "Seen".
   */
  async function teamRead(conversationId: string) {
    // One statement: mark it read, and say whether the customer had written
    // since the last mark (only then do they hear "Seen").
    const { rows } = await db.execute<{ news: boolean | null }>(sql`
      update ${conversations} as marked
      set team_read_at = now()
      from (
        select id, last_customer_at > coalesce(team_read_at, '-infinity') as news
        from ${conversations}
        where id = ${conversationId}
        for update
      ) as before
      where marked.id = before.id
      returning before.news`);
    const [row] = rows;
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    if (row.news) await publish(conversationId, { toCustomer: true });
  }

  // ---- Typing (the routes drop signals that come too often) ----

  /** The customer is typing: the team hears it, unless they're blocked. */
  async function customerTyping(who: SupportWho, conversationId: string) {
    const contact = await contactOf(who, false);
    if (!contact)
      throw new HTTPException(404, { message: "No such conversation" });
    await ownConversation(contact.id, conversationId);
    if (contact.blockedAt) return;
    await realtime.signal([staffTopic], "support.typing", {
      conversationId,
      who: "customer",
      name: null,
    });
  }

  /** A teammate is typing a reply: the customer hears their first name. */
  async function teamTyping(adminId: string, conversationId: string) {
    const [row] = await db
      .select({ name: user.name, userId: contacts.userId })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .innerJoin(user, eq(user.id, adminId))
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    await realtime.signal(
      customerTopics(conversationId, row.userId),
      "support.typing",
      { conversationId, who: "team", name: firstName(row.name) },
    );
  }

  async function block(contactId: string, adminId: string, on: boolean) {
    const contact = await contactById(contactId);
    if (!contact) throw new HTTPException(404, { message: "No such contact" });
    await db
      .update(contacts)
      .set(
        on
          ? { blockedAt: new Date(), blockedBy: adminId }
          : { blockedAt: null, blockedBy: null },
      )
      .where(eq(contacts.id, contactId));
    const rows = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.contactId, contactId));
    for (const { id } of rows) await publish(id);
  }

  // ---- Reply emails ----

  /** Not emailed since its latest reply, nor within the gap. */
  const notEmailedSince = (gap: Date) =>
    or(
      isNull(conversations.emailedAt),
      and(
        lt(conversations.emailedAt, conversations.lastTeamAt),
        lte(conversations.emailedAt, gap),
      ),
    );

  /**
   * Emails each customer whose team reply has gone unread for
   * `emailAfterMinutes`, at most once per `emailGapMinutes`, with the
   * replies since they last read and a link back. The server runs it every
   * minute. Returns how many went.
   */
  /** A link from an email that opens this conversation for its contact. */
  async function chatLink(
    contactId: string,
    conversationId: string,
    now: Date,
  ) {
    const token = randomBytes(24).toString("base64url");
    await db.insert(links).values({
      id: randomUUID(),
      contactId,
      conversationId,
      tokenHash: hashOf(token),
      expiresAt: new Date(now.getTime() + supportLimits.linkDays * 86_400_000),
    });
    return `${origin}/api/support/link/${token}`;
  }

  /**
   * "Email me this chat" (PRD 143, part B1): a conversation of theirs, to
   * their account's address, as the customer saw it: their messages and
   * the team's replies, never notes or events. Only a signed-in customer
   * whose address is confirmed: a visitor's address is whatever they typed,
   * so sending to it would let anyone mail a chat they wrote to a stranger
   * from us. The newest messages go when it's long, and the email says it's
   * cut short. Its link is the chat's page in the app, which signs nobody
   * in. A blocked contact is told it went and nothing is sent. `spend`
   * takes one from the caller's budgets for that address (it throws when
   * there's none left) just before it sends, so a refusal doesn't cost one.
   */
  async function emailTranscript(
    who: SupportWho,
    { conversationId }: SupportTranscriptInput,
    spend: (email: string) => void = () => {},
  ): Promise<SupportTranscript> {
    const contact = await contactOf(who, false);
    if (!contact)
      throw new HTTPException(404, { message: "No such conversation" });
    const conversation = await ownConversation(contact.id, conversationId);
    const [account] = contact.userId
      ? await db
          .select({
            email: user.email,
            name: user.name,
            confirmed: user.emailVerified,
          })
          .from(user)
          .where(eq(user.id, contact.userId))
          .limit(1)
      : [];
    if (!account)
      throw new HTTPException(409, { message: supportTranscriptSignIn });
    if (!account.confirmed)
      throw new HTTPException(409, { message: supportTranscriptConfirm });
    const email = account.email;
    if (!emailReady || !sendEmail)
      throw new HTTPException(503, {
        message: "Email isn't set up here yet",
      });
    spend(email.toLowerCase());
    if (contact.blockedAt) return { email };
    const most = supportTeamLimits.transcriptMessages;
    // Newest first, one past the most to know whether it's cut short.
    const newest = await db
      .select({
        kind: messages.kind,
        body: messages.body,
        files: fileCount,
        authorId: messages.authorId,
        agentName: messages.agentName,
      })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversation.id),
          inArray(messages.kind, ["customer", "team"]),
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(most + 1);
    const cut = newest.length > most;
    const said = newest.slice(0, most).reverse();
    const [from, people] = await Promise.all([
      teamName(),
      teamPeople(said.map((message) => message.authorId)),
    ]);
    const lines = said.map((message) => {
      const person = message.authorId ? people.get(message.authorId) : null;
      const name =
        message.kind === "customer"
          ? "You"
          : (message.agentName ?? (person ? firstName(person.name) : from));
      return `${name}: ${wordsOf(message)}`;
    });
    const started = conversation.createdAt.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const opening = cut
      ? `Started ${started}. It's a long chat, so here are its last ${most.toLocaleString("en-GB")} messages; the rest are in the chat.`
      : `Started ${started}.`;
    await sendEmail({
      kind: "notice",
      email,
      name: firstName(account.name),
      subject: `Your chat with ${from}`,
      title: `Your chat with ${from}`,
      body: `${opening}\n\n${lines.join("\n\n")}\n\nOpen the chat to carry on.`,
      url: `${origin}${supportPagePath}/${conversation.id}`,
    });
    return { email };
  }

  async function emailUnread(now = new Date()) {
    if (!emailReady || !sendEmail) return 0;
    const due = new Date(
      now.getTime() - minutes(supportLimits.emailAfterMinutes),
    );
    const gap = new Date(
      now.getTime() - minutes(supportLimits.emailGapMinutes),
    );
    const rows = await db
      .select({
        conversation: conversations,
        contactId: contacts.id,
        email: sql<string | null>`coalesce(${user.email}, ${contacts.email})`,
        name: sql<string | null>`coalesce(${user.name}, ${contacts.name})`,
        signedIn: sql<boolean>`${contacts.userId} is not null`,
        rated: sql<boolean>`exists (select 1 from ${ratings} where ${ratings.conversationId} = ${conversations.id})`,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .leftJoin(user, eq(user.id, contacts.userId))
      .where(
        and(
          isNotNull(conversations.lastTeamAt),
          lte(conversations.lastTeamAt, due),
          isNull(contacts.blockedAt),
          or(
            isNull(conversations.customerReadAt),
            lt(conversations.customerReadAt, conversations.lastTeamAt),
          ),
          notEmailedSince(gap),
          sql`coalesce(${user.email}, ${contacts.email}) is not null`,
          // The sample's visitor is made up (part B2): a reply to it is
          // practice, and its address isn't anyone's.
          ne(conversations.id, templateSupport.conversation.id),
        ),
      )
      .limit(50);
    let sent = 0;
    const from = await teamName();
    for (const row of rows) {
      const c = row.conversation;
      const since = new Date(
        Math.max(c.customerReadAt?.getTime() ?? 0, c.emailedAt?.getTime() ?? 0),
      );
      const replies = await db
        .select({
          body: messages.body,
          files: fileCount,
          authorId: messages.authorId,
          agentName: messages.agentName,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, c.id),
            eq(messages.kind, "team"),
            gt(messages.createdAt, since),
          ),
        )
        .orderBy(messages.createdAt)
        .limit(20);
      // Marked first, so a failed send isn't retried every minute, and only
      // if still due: a run that overlaps this one (or another server)
      // may have taken it.
      const [taken] = await db
        .update(conversations)
        .set({ emailedAt: now })
        .where(and(eq(conversations.id, c.id), notEmailedSince(gap)))
        .returning({ id: conversations.id });
      if (!taken || !replies.length || !row.email) continue;
      const people = await teamPeople(replies.map((reply) => reply.authorId));
      const url = await chatLink(row.contactId, c.id, now);
      const said = replies.map((reply) => {
        const person = reply.authorId ? people.get(reply.authorId) : null;
        return {
          from: reply.agentName ?? (person ? firstName(person.name) : from),
          body: wordsOf(reply),
        };
      });
      // Resolved and not rated: it asks "How did we do?" too (PRD 143).
      const asks =
        c.status === "resolved" && !row.rated
          ? ratingAskHtml(
              said,
              (score) => `${url}?${supportRateParam}=${score}`,
            )
          : null;
      try {
        await sendEmail({
          kind: "notice",
          email: row.email,
          name: row.name ? firstName(row.name) : "there",
          subject: `${from} replied to your message`,
          title: `${from} replied`,
          ...(asks
            ? { html: asks }
            : {
                body: `${said
                  .map((reply) => `${reply.from}: ${reply.body}`)
                  .join("\n\n")}\n\nOpen the chat to reply.`,
              }),
          url,
        });
        sent++;
      } catch (error) {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A support reply email couldn't be sent",
        );
      }
    }
    return sent;
  }

  // ---- Pushes (part B2) ----

  /**
   * Every few seconds: pushes each signed-in customer's team reply that's
   * gone unread `pushAfterMs`, once, to the browsers they turned
   * notifications on in. One push per conversation, which the next
   * replaces on the device. Notes never push (they aren't `lastTeamAt`).
   * Returns how many conversations were pushed.
   */
  async function pushReplies(now = new Date()) {
    if (!push) return 0;
    const settled = new Date(now.getTime() - pushAfterMs);
    const notPushed = or(
      isNull(conversations.pushedAt),
      lt(conversations.pushedAt, conversations.lastTeamAt),
    );
    const rows = await db
      .select({
        id: conversations.id,
        userId: contacts.userId,
        lastTeamAt: conversations.lastTeamAt,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(
        and(
          isNotNull(contacts.userId),
          isNull(contacts.blockedAt),
          lte(conversations.lastTeamAt, settled),
          gt(conversations.lastTeamAt, new Date(now.getTime() - pushWithinMs)),
          or(
            isNull(conversations.customerReadAt),
            lt(conversations.customerReadAt, conversations.lastTeamAt),
          ),
          notPushed,
          sql`exists (select 1 from ${pushSubscriptions} where ${pushSubscriptions.userId} = ${contacts.userId})`,
        ),
      )
      .limit(50);
    let pushed = 0;
    const from = rows.length ? await teamName() : "";
    for (const row of rows) {
      // Ours once marked: another server's run that got here first has it.
      const [taken] = await db
        .update(conversations)
        .set({ pushedAt: now })
        .where(and(eq(conversations.id, row.id), notPushed))
        .returning({ id: conversations.id });
      if (!taken || !row.userId) continue;
      const [latest] = await db
        .select({
          body: messages.body,
          files: fileCount,
          authorId: messages.authorId,
          agentName: messages.agentName,
        })
        .from(messages)
        .where(
          and(eq(messages.conversationId, row.id), eq(messages.kind, "team")),
        )
        .orderBy(desc(messages.createdAt))
        .limit(1);
      if (!latest) continue;
      // The agent's reply (PRD 142) comes under its name, as in the chat.
      const author =
        latest.agentName ??
        (latest.authorId ? await nameOf(latest.authorId) : null);
      try {
        await push(row.userId, {
          title: `${author ?? from} replied`,
          body: clip(wordsOf(latest), 140),
          url: `${supportPagePath}/${row.id}`,
          tag: `support-${row.id}`,
        });
        pushed++;
      } catch (error) {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A support reply push couldn't be sent",
        );
      }
    }
    return pushed;
  }

  /**
   * A reply email's link: unexpired, and within `linkReuseHours` of when
   * it was first followed (a mail scanner may have been first). Gives the
   * visitor's contact (to set their cookie) and where to send them.
   */
  async function followLink(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const now = new Date();
    const firstAfter = new Date(
      now.getTime() - supportLimits.linkReuseHours * 3_600_000,
    );
    const [row] = await db
      .update(links)
      .set({ usedAt: sql`coalesce(${links.usedAt}, ${now})` })
      .where(
        and(
          eq(links.tokenHash, hashOf(token)),
          or(isNull(links.usedAt), gt(links.usedAt, firstAfter)),
          gt(links.expiresAt, now),
        ),
      )
      .returning({
        contactId: links.contactId,
        conversationId: links.conversationId,
      });
    if (!row) return null;
    const contact = await contactById(row.contactId);
    const [c] = await db
      .select({
        startedPath: conversations.startedPath,
        surface: conversations.surface,
      })
      .from(conversations)
      .where(eq(conversations.id, row.conversationId))
      .limit(1);
    if (!contact) return null;
    const target = contact.mergedIntoId
      ? await contactById(contact.mergedIntoId)
      : contact;
    const started = c?.startedPath?.startsWith("/") ? c.startedPath : "/";
    return {
      conversationId: row.conversationId,
      visitorId: target && !target.userId ? target.id : null,
      // An account's: the link signs nobody in, so only a browser signed
      // in as them can open the chat it's about.
      userId: target?.userId ?? null,
      // Started on the app's Support page (where the bubble doesn't show):
      // back to that conversation there.
      path:
        started === supportPagePath || started.startsWith(`${supportPagePath}/`)
          ? `${supportPagePath}/${row.conversationId}`
          : started,
    };
  }

  // The jobs running now: each runs one at a time, since a slow mail server
  // can make an email job outlast the minute, but that doesn't hold up the
  // others (snoozes still come back).
  const running = new Set<string>();

  /**
   * The server's minute tick: snoozes due come back first, then replies
   * and waits are emailed (PRD 143). One failing or still running doesn't
   * stop the others.
   */
  async function tick(now = new Date()) {
    const jobs: [string, (now: Date) => Promise<unknown>, string][] = [
      [
        "snoozes",
        team.wakeSnoozed,
        "Waking snoozed support conversations failed",
      ],
      ["replies", emailUnread, "Emailing support replies failed"],
      ["waits", team.alertUnanswered, "Emailing the team about waits failed"],
    ];
    for (const [name, job, failed] of jobs) {
      if (running.has(name)) continue;
      running.add(name);
      await job(now)
        .catch((error) =>
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            `${failed}; the next run retries`,
          ),
        )
        .finally(() => running.delete(name));
    }
  }

  /** A rating from the customer asking (PRD 143). */
  async function rate(who: SupportWho, input: SupportRatingInput) {
    const contact = await contactOf(who, false);
    return team.rate(contact?.id ?? null, input);
  }

  /** Reports (PRD 143, part B1): the last `days` days' figures. */
  async function report(days: SupportReportDays, privacy: Privacy) {
    return supportReport(db, {
      days,
      hours: (await settings()).hours,
      privacy,
    });
  }

  return {
    ...team,
    rate,
    report,
    emailTranscript,
    settings,
    saveSettings,
    mine,
    one,
    customerTyping,
    teamTyping,
    claim,
    me,
    send,
    read,
    setContact,
    visitorStill,
    inbox,
    conversation,
    reply,
    hello,
    update,
    teamRead,
    block,
    emailUnread,
    tick,
    followLink,
    pushReplies,
    files,
  };
}

/** Where the bubble shows: on everywhere until an admin turns it off. */
export function supportSettingsOf(db: Database): Promise<SupportSettings> {
  const kept = keptSettings.get(db);
  if (kept && Date.now() - kept.at < settingsTtl) return kept.value;
  const value = db
    .select()
    .from(settingsTable)
    .limit(1)
    .then(([row]) => settingsFrom(row));
  value.catch(() => keptSettings.delete(db));
  keptSettings.set(db, { at: Date.now(), value });
  return value;
}

/** A saved row as settings, a shape that no longer parses as the default. */
function settingsFrom(
  row: typeof settingsTable.$inferSelect | undefined,
): SupportSettings {
  return {
    siteChat: row?.siteChat ?? true,
    appChat: row?.appChat ?? true,
    greeting: row?.greeting ?? "",
    replyTime: supportReplyTimeSchema.catch("hours").parse(row?.replyTime),
    hours: row?.hours
      ? (supportHoursSchema.safeParse(row.hours).data ?? null)
      : null,
    pages: supportPagesSchema.safeParse(row?.pages).data ?? {
      mode: "all",
      paths: [],
    },
    teamFaces: row?.teamFaces ?? true,
    suggestions: row?.suggestions ?? true,
  };
}

/**
 * Up to three admins' faces for the panel, those with a photo first, first
 * names only. Kept as the settings are.
 */
export function supportFacesOf(db: Database): Promise<SupportTeammate[]> {
  const kept = keptFaces.get(db);
  if (kept && Date.now() - kept.at < settingsTtl) return kept.value;
  const value = db
    .select({ id: user.id, name: user.name, image: user.image })
    .from(user)
    .where(and(eq(user.role, "admin"), eq(user.banned, false)))
    .orderBy(sql`${user.image} is null`, user.createdAt)
    .limit(supportLimits.faces)
    .then((rows) =>
      rows.map((row) => ({
        id: row.id,
        name: firstName(row.name),
        image: row.image,
      })),
    );
  value.catch(() => keptFaces.delete(db));
  keptFaces.set(db, { at: Date.now(), value });
  return value;
}
const keptFaces = new WeakMap<
  Database,
  { at: number; value: Promise<SupportTeammate[]> }
>();

// Read for every public page, so kept a few seconds (as the site's own
// settings are) and dropped when an admin saves.
const settingsTtl = 10_000;
const keptSettings = new WeakMap<
  Database,
  { at: number; value: Promise<SupportSettings> }
>();

/** Open conversations, blocked contacts' left out, as the inbox counts them. */
export async function supportOpenCount(db: Database) {
  const [row] = await db
    .select({ open: count() })
    .from(conversations)
    .innerJoin(contacts, eq(contacts.id, conversations.contactId))
    .where(and(eq(conversations.status, "open"), isNull(contacts.blockedAt)));
  return row?.open ?? 0;
}

/** A visitor's id on the real-time channel. */
export const visitorPerson = (contactId: string) => `visitor-${contactId}`;

export type Support = ReturnType<typeof createSupport>;
