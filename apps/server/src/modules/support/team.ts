/*
 * Running support well (PRD 143, part A): saved replies, who gets new
 * conversations, snoozes coming back, the email when a customer has waited,
 * and the customer's "How did we do?". service.ts mixes these into the
 * support service and calls `assignRoundRobin` when a customer's message
 * opens a conversation nobody has. Shapes are in
 * packages/contracts/src/support-team.ts.
 *
 * - Round robin gives a conversation to the available admin it gave one
 *   least recently, in the same transaction as the message, so two at once
 *   go to two people.
 * - A customer's wait starts with their first message after the team's
 *   last reply (`awaitingSince`) and ends with a reply, a snooze or a
 *   change of status. Ten minutes of it in office hours emails the
 *   assignee, or every admin when nobody has it, once (`alertedAt`).
 * - A rating is kept once per conversation, only once it's resolved.
 */
import { randomUUID } from "node:crypto";
import {
  escapeHtml,
  type SupportEvent,
  type SupportRating,
  type SupportRatingInput,
  type SupportRatingScore,
  type SupportSavedReply,
  type SupportSavedReplyInput,
  type SupportTeam,
  type SupportTeamInput,
  type SupportTeammate,
  supportRatingLabels,
  supportRatingScores,
  supportTeamLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { TransactionalEmail } from "../auth/email.js";

const {
  supportSavedReplies: saved,
  supportAvailability: availability,
  supportRatings: ratings,
  supportConversations: conversations,
  supportContacts: contacts,
  supportMessages: messages,
  supportSettings: settingsTable,
  user,
} = schema;

export const iso = (value: Date) => value.toISOString();
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Event messages' words, for the customer and the team alike. */
export function eventText(event: SupportEvent, who: string | null) {
  switch (event) {
    case "assigned":
      return who ? `Assigned to ${who}` : "Assigned";
    case "unassigned":
      return "Unassigned";
    case "resolved":
      return who ? `${who} marked this resolved` : "Marked resolved";
    case "reopened":
      return "Reopened";
    case "handed_over":
      return "Asked for a person";
    case "snoozed":
      return who ? `${who} snoozed this` : "Snoozed";
    case "unsnoozed":
      return "Back from snooze";
  }
}

/**
 * When the customer's wait starts for a conversation back from a snooze:
 * now, if they wrote after the team's last reply; otherwise they aren't
 * waiting.
 */
export const waitingFrom = (now: Date) =>
  sql<Date | null>`case when ${conversations.lastCustomerAt} > coalesce(${conversations.lastTeamAt}, 'epoch'::timestamptz) then ${now}::timestamptz else null end`;

const toRating = (row: {
  score: string;
  comment: string | null;
  createdAt: Date;
}): SupportRating => ({
  score: row.score as SupportRatingScore,
  comment: row.comment,
  createdAt: iso(row.createdAt),
});

/**
 * Minutes of the team's office hours between two times (PRD 140 B1's
 * hours; the support service counts them). Without, every minute counts.
 */
export type OfficeMinutes = (from: Date, to: Date) => Promise<number>;
const everyMinute: OfficeMinutes = async (from, to) =>
  Math.max(0, (to.getTime() - from.getTime()) / 60_000);

type Publish = (
  conversationId: string,
  to?: { toCustomer?: boolean; toTeam?: boolean },
  on?: Database | Transaction,
) => Promise<void>;

/**
 * Gives a conversation nobody has to the next available admin, when
 * Assignment is round robin. Called inside the customer's message's
 * transaction; returns who got it, or null.
 */
export async function assignRoundRobin(
  tx: Transaction,
  conversationId: string,
  at: Date,
): Promise<string | null> {
  const [setting] = await tx
    .select({ assignment: settingsTable.assignment })
    .from(settingsTable)
    .limit(1);
  if (setting?.assignment !== "round_robin") return null;
  // One at a time, so a message at the same moment waits and takes the
  // next admin rather than nobody.
  await tx.execute(sql`select pg_advisory_xact_lock(143, 1)`);
  const [next] = await tx
    .select({ id: user.id, name: user.name })
    .from(availability)
    .innerJoin(user, eq(user.id, availability.userId))
    .where(and(eq(availability.available, true), eq(user.role, "admin")))
    .orderBy(
      sql`${availability.lastAssignedAt} asc nulls first`,
      asc(user.name),
      asc(user.id),
    )
    .limit(1);
  if (!next) return null;
  const [taken] = await tx
    .update(conversations)
    .set({ assigneeId: next.id })
    .where(
      and(
        eq(conversations.id, conversationId),
        isNull(conversations.assigneeId),
      ),
    )
    .returning({ id: conversations.id });
  // Someone took it first: their turn isn't spent.
  if (!taken) return null;
  await tx
    .update(availability)
    .set({ lastAssignedAt: at })
    .where(eq(availability.userId, next.id));
  await tx.insert(messages).values({
    id: randomUUID(),
    conversationId,
    kind: "event",
    event: "assigned",
    body: eventText("assigned", firstName(next.name)),
    createdAt: new Date(at.getTime() + 1),
  });
  return next.id;
}

/** A conversation's rating, as the customer and the team see it. */
export async function ratingOf(
  db: Database,
  conversationId: string,
): Promise<{
  rating: SupportRating;
  assigneeId: string | null;
  assigneeName: string | null;
} | null> {
  const [row] = await db
    .select({
      kept: ratings,
      assigneeName: user.name,
    })
    .from(ratings)
    .leftJoin(user, eq(user.id, ratings.assigneeId))
    .where(eq(ratings.conversationId, conversationId))
    .limit(1);
  return row
    ? {
        rating: toRating(row.kept),
        assigneeId: row.kept.assigneeId,
        assigneeName: row.assigneeName,
      }
    : null;
}

/**
 * A reply email that also asks "How did we do?": the replies, then a
 * link per answer that opens the panel with it picked. Nothing is
 * recorded by following one: mail scanners open links.
 */
export function ratingAskHtml(
  replies: { from: string; body: string }[],
  linkFor: (score: SupportRatingScore) => string,
) {
  const paragraph = (text: string) =>
    `<p style="margin:0 0 12px">${escapeHtml(text).replaceAll("\n", "<br>")}</p>`;
  const button = (score: SupportRatingScore) =>
    `<a href="${escapeHtml(linkFor(score))}" style="display:inline-block;margin:0 8px 8px 0;padding:8px 16px;border:1px solid #d4d4d8;border-radius:8px;color:#111;text-decoration:none;font-weight:600">${supportRatingLabels[score]}</a>`;
  return [
    ...replies.map((reply) => paragraph(`${reply.from}: ${reply.body}`)),
    `<p style="margin:20px 0 8px;font-weight:600">How did we do?</p>`,
    `<p style="margin:0 0 12px">${supportRatingScores.map(button).join("")}</p>`,
    paragraph("Or open the chat to reply."),
  ].join("");
}

export function createSupportTeam(
  db: Database,
  {
    publish,
    sendEmail,
    emailReady = false,
    origin,
    officeMinutes = everyMinute,
    logger,
  }: {
    publish: Publish;
    sendEmail?: (message: TransactionalEmail) => Promise<unknown>;
    emailReady?: boolean;
    origin: string;
    officeMinutes?: OfficeMinutes;
    logger?: Pick<Logger, "warn" | "info">;
  },
) {
  const teammate = (
    id: string | null,
    name: string | null,
    image: string | null,
    privacy: Privacy,
  ): SupportTeammate | null =>
    id && name
      ? {
          id,
          name: privacy.name(name, id),
          image: privacy.drop(image, id),
        }
      : null;

  // ---- Saved replies ----

  async function savedReplies(
    privacy: Privacy,
    id?: string,
  ): Promise<SupportSavedReply[]> {
    const rows = await db
      .select({
        reply: saved,
        name: user.name,
        image: user.image,
      })
      .from(saved)
      .leftJoin(user, eq(user.id, saved.updatedBy))
      .where(id ? eq(saved.id, id) : undefined)
      .orderBy(asc(saved.title), asc(saved.id));
    return rows.map(({ reply, name, image }) => ({
      id: reply.id,
      title: reply.title,
      body: reply.body,
      updatedBy: teammate(reply.updatedBy, name, image, privacy),
      updatedAt: iso(reply.updatedAt),
    }));
  }

  async function savedReply(id: string, privacy: Privacy) {
    const [found] = await savedReplies(privacy, id);
    if (!found)
      throw new HTTPException(404, { message: "No such saved reply" });
    return found;
  }

  async function createSavedReply(
    input: SupportSavedReplyInput,
    adminId: string,
    privacy: Privacy,
  ) {
    const [kept] = await db.select({ count: count() }).from(saved);
    if ((kept?.count ?? 0) >= supportTeamLimits.savedReplies)
      throw new HTTPException(409, {
        message: `The team has ${supportTeamLimits.savedReplies} saved replies: delete one first`,
      });
    const id = randomUUID();
    await db.insert(saved).values({
      id,
      title: input.title,
      body: input.body,
      createdBy: adminId,
      updatedBy: adminId,
    });
    return savedReply(id, privacy);
  }

  async function updateSavedReply(
    id: string,
    input: Partial<SupportSavedReplyInput>,
    adminId: string,
    privacy: Privacy,
  ) {
    const changed = await db
      .update(saved)
      .set({ ...input, updatedBy: adminId, updatedAt: new Date() })
      .where(eq(saved.id, id))
      .returning({ id: saved.id });
    if (!changed.length)
      throw new HTTPException(404, { message: "No such saved reply" });
    return savedReply(id, privacy);
  }

  async function deleteSavedReply(id: string) {
    const gone = await db
      .delete(saved)
      .where(eq(saved.id, id))
      .returning({ id: saved.id });
    if (!gone.length)
      throw new HTTPException(404, { message: "No such saved reply" });
  }

  // ---- Who gets new conversations ----

  async function team(privacy: Privacy): Promise<SupportTeam> {
    const [[setting], members] = await Promise.all([
      db
        .select({ assignment: settingsTable.assignment })
        .from(settingsTable)
        .limit(1),
      db
        .select({
          id: user.id,
          name: user.name,
          image: user.image,
          available: availability.available,
          lastAssignedAt: availability.lastAssignedAt,
        })
        .from(user)
        .leftJoin(availability, eq(availability.userId, user.id))
        .where(eq(user.role, "admin"))
        .orderBy(asc(user.name), asc(user.id)),
    ]);
    return {
      assignment:
        setting?.assignment === "round_robin" ? "round_robin" : "none",
      members: members.map((member) => ({
        id: member.id,
        name: privacy.name(member.name, member.id),
        image: privacy.drop(member.image, member.id),
        available: member.available ?? false,
        lastAssignedAt: member.lastAssignedAt
          ? iso(member.lastAssignedAt)
          : null,
      })),
    };
  }

  async function saveTeam(
    input: SupportTeamInput,
    adminId: string,
    privacy: Privacy,
  ) {
    const ids = input.members?.map((member) => member.id) ?? [];
    if (ids.length) {
      const admins = await db
        .select({ id: user.id })
        .from(user)
        .where(and(inArray(user.id, ids), eq(user.role, "admin")));
      if (admins.length !== new Set(ids).size)
        throw new HTTPException(400, {
          message: "Only admins take support conversations",
        });
    }
    await db.transaction(async (tx) => {
      if (input.assignment)
        await tx
          .insert(settingsTable)
          .values({
            id: "default",
            assignment: input.assignment,
            updatedBy: adminId,
          })
          .onConflictDoUpdate({
            target: settingsTable.id,
            set: {
              assignment: input.assignment,
              updatedAt: new Date(),
              updatedBy: adminId,
            },
          });
      for (const member of input.members ?? [])
        await tx
          .insert(availability)
          .values({ userId: member.id, available: member.available })
          .onConflictDoUpdate({
            target: availability.userId,
            set: { available: member.available, updatedAt: new Date() },
          });
    });
    return team(privacy);
  }

  // ---- Snoozes and waits, from the server's minute tick ----

  /** Snoozes whose time has come: back as open. Returns how many. */
  async function wakeSnoozed(now = new Date()) {
    return db.transaction(async (tx) => {
      const rows = await tx
        .update(conversations)
        .set({
          status: "open",
          snoozedUntil: null,
          awaitingSince: waitingFrom(now),
        })
        .where(
          and(
            eq(conversations.status, "snoozed"),
            lte(conversations.snoozedUntil, now),
          ),
        )
        .returning({ id: conversations.id });
      if (!rows.length) return 0;
      await tx.insert(messages).values(
        rows.map(({ id }) => ({
          id: randomUUID(),
          conversationId: id,
          kind: "event",
          event: "unsnoozed",
          body: eventText("unsnoozed", null),
          createdAt: now,
        })),
      );
      for (const { id } of rows) await publish(id, {}, tx);
      return rows.length;
    });
  }

  /**
   * Whether this wait hasn't been emailed about yet: `alertedAt` holds the
   * start of the last wait emailed about, so a new wait differs from it.
   */
  const notAlerted = sql`${conversations.alertedAt} is distinct from ${conversations.awaitingSince}`;

  /**
   * Emails the team about each customer who has waited
   * `unansweredMinutes` in office hours: the assignee, or every admin when
   * nobody has it, once a wait. Returns how many conversations it emailed
   * about.
   */
  async function alertUnanswered(now = new Date()) {
    if (!emailReady || !sendEmail) return 0;
    const due = new Date(
      now.getTime() - supportTeamLimits.unansweredMinutes * 60_000,
    );
    const rows = await db
      .select({
        id: conversations.id,
        subject: conversations.subject,
        assigneeId: conversations.assigneeId,
        awaitingSince: conversations.awaitingSince,
        customer: sql<string>`coalesce(${user.name}, ${contacts.name}, ${contacts.email}, 'A visitor')`,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .leftJoin(user, eq(user.id, contacts.userId))
      .where(
        and(
          eq(conversations.status, "open"),
          isNull(contacts.blockedAt),
          isNotNull(conversations.awaitingSince),
          lte(conversations.awaitingSince, due),
          notAlerted,
        ),
      )
      // The longest waits first.
      .orderBy(asc(conversations.awaitingSince))
      .limit(50);
    let alerted = 0;
    let admins: { id: string; email: string; name: string }[] | null = null;
    for (const row of rows) {
      if (!row.awaitingSince) continue;
      const waited = await officeMinutes(row.awaitingSince, now);
      if (waited < supportTeamLimits.unansweredMinutes) continue;
      // Taken first, so a failed send isn't retried every minute and an
      // overlapping run doesn't email twice.
      const [taken] = await db
        .update(conversations)
        .set({ alertedAt: sql`${conversations.awaitingSince}` })
        .where(and(eq(conversations.id, row.id), notAlerted))
        .returning({ id: conversations.id });
      if (!taken) continue;
      admins ??= await db
        .select({ id: user.id, email: user.email, name: user.name })
        .from(user)
        .where(eq(user.role, "admin"));
      const to = row.assigneeId
        ? admins.filter((admin) => admin.id === row.assigneeId)
        : admins;
      const sends = await Promise.allSettled(
        to.map((admin) =>
          sendEmail({
            kind: "notice",
            email: admin.email,
            name: firstName(admin.name),
            subject: `${row.customer} has waited ${supportTeamLimits.unansweredMinutes} minutes for a reply`,
            title: "Waiting for a reply",
            body: `“${row.subject}”\n\n${
              row.assigneeId
                ? "It's assigned to you, and nobody has replied yet."
                : "Nobody has it, and nobody has replied yet."
            }`,
            url: `${origin}/admin/support/${row.id}`,
          }),
        ),
      );
      for (const send of sends)
        if (send.status === "rejected")
          logger?.warn(
            {
              errorName:
                send.reason instanceof Error ? send.reason.name : "Error",
            },
            "A support waiting email couldn't be sent",
          );
      if (sends.some((send) => send.status === "fulfilled")) alerted++;
    }
    return alerted;
  }

  // ---- "How did we do?" ----

  /** The customer's rating of a resolved conversation of theirs, once. */
  async function rate(
    contactId: string | null,
    input: SupportRatingInput,
  ): Promise<SupportRating> {
    const [row] = contactId
      ? await db
          .select({
            status: conversations.status,
            assigneeId: conversations.assigneeId,
            blocked: sql<boolean>`${contacts.blockedAt} is not null`,
          })
          .from(conversations)
          .innerJoin(contacts, eq(contacts.id, conversations.contactId))
          .where(
            and(
              eq(conversations.id, input.conversationId),
              eq(conversations.contactId, contactId),
            ),
          )
          .limit(1)
      : [];
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    if (row.status !== "resolved")
      throw new HTTPException(409, {
        message: "You can rate it once it's resolved",
      });
    const [kept] = await db
      .insert(ratings)
      .values({
        conversationId: input.conversationId,
        score: input.score,
        comment: input.comment || null,
        assigneeId: row.assigneeId,
      })
      .onConflictDoNothing()
      .returning();
    if (!kept)
      throw new HTTPException(409, {
        message: "You've rated this conversation already",
      });
    // A blocked contact's rating reaches only their own view, as their
    // messages do.
    await publish(input.conversationId, {
      toCustomer: true,
      toTeam: !row.blocked,
    });
    return toRating(kept);
  }

  return {
    savedReplies,
    createSavedReply,
    updateSavedReply,
    deleteSavedReply,
    team,
    saveTeam,
    wakeSnoozed,
    alertUnanswered,
    rate,
  };
}

export type SupportTeamService = ReturnType<typeof createSupportTeam>;
