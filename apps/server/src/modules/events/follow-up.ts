/*
 * After an event (PRD 147, part C2): the email two hours after it ends,
 * and what attendees answer to its "How was it?".
 *
 * Who it goes to: every address with a valid ticket (once, however many
 * tickets it holds) and every free registration that's going, as notices
 * the events tick writes once per event (their unique keys make writing
 * them again harmless) and sends with the other notices. Its words depend
 * on who it's for: someone let in at the door is thanked for coming; a
 * ticket holder who wasn't, at an event whose door let people in, gets a
 * sorry we missed you (and no feedback question); anyone else, at an event
 * that didn't scan tickets or took free registrations, is thanked for
 * joining. Each has the replay (once there's a lesson made from the
 * recording) or the event's page, and up to three events coming up.
 *
 * Feedback is one score from 1 to 5 and a comment, per address per event.
 * Each score in the email is a link signed over the event and the address
 * (`/feedback/<token>?score=n`): the page records the score as it opens
 * and offers a box for a comment. Answering again changes it.
 */
import { randomUUID } from "node:crypto";
import {
  type EmailBlock,
  type EventFeedbackLink,
  type EventFeedbackSummary,
  eventFeedbackPath,
  eventFeedbackScores,
  eventPath,
  eventWhenWords,
  pagePath,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
} from "@repo/db";
import { signatureMatches, signatureOf } from "../community/signature.js";

const {
  communityEvents: events,
  courseLessons,
  eventFeedback: feedback,
  eventRegistrations: registrations,
  eventRegistrationNotices: registrationNotices,
  eventTicketNotices: ticketNotices,
  eventTickets: tickets,
  pages,
} = schema;

type EventRow = typeof events.$inferSelect;

const hour = 60 * 60_000;
/** The email goes this long after an event ends. */
export const followUpAfter = 2 * hour;
/**
 * And is written only while an event ended within this long before that:
 * a server down for longer doesn't send old events' emails late, and one
 * deployed today doesn't send last month's.
 */
const followUpWindow = 4 * hour;
/** Events coming up, at the end of the email. */
const nextCount = 3;
const purpose = "event-feedback";

const encode = (value: string) => Buffer.from(value).toString("base64url");
const decode = (value: string) => Buffer.from(value, "base64url").toString();

/** The token in an after-event email's scores: the event and the address. */
export function feedbackToken(secret: string, eventId: string, email: string) {
  const signed = `${eventId}\n${email.toLowerCase()}`;
  return `${encode(signed)}.${signatureOf(secret, purpose, signed)}`;
}

/** The event and address a feedback link was made for; null if it isn't one. */
export function readFeedbackToken(secret: string, token: string) {
  const [body, given, extra] = token.split(".");
  if (!body || !given || extra !== undefined) return null;
  const signed = decode(body);
  const [eventId, email, more] = signed.split("\n");
  if (!eventId || !email?.includes("@") || more !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, purpose, signed))
    ? { eventId, email }
    : null;
}

/** Whether the event's door let anyone in: then not being let in counts. */
async function scanned(db: Database, eventId: string) {
  const [row] = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(and(eq(tickets.eventId, eventId), isNotNull(tickets.checkedInAt)))
    .limit(1);
  return !!row;
}

export type FollowUpDeps = {
  origin: string;
  secret: string;
  now?: () => Date;
};

export function createFollowUp(db: Database, deps: FollowUpDeps) {
  const now = deps.now ?? (() => new Date());
  const origin = deps.origin.replace(/\/+$/, "");

  async function replayOf(event: EventRow) {
    if (!event.replayLessonId) return null;
    const [found] = await db
      .select({ slug: pages.slug })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.id, event.replayLessonId));
    return found ? `${origin}${pagePath(found.slug)}` : null;
  }

  /** Up to three listed events coming up, not this one. */
  async function comingUp(eventId: string) {
    return db
      .select()
      .from(events)
      .where(
        and(
          eq(events.audience, "anyone"),
          isNotNull(events.publishedAt),
          isNotNull(events.slug),
          isNull(events.cancelledAt),
          gt(events.startsAt, now()),
          ne(events.id, eventId),
        ),
      )
      .orderBy(asc(events.startsAt), asc(events.id))
      .limit(nextCount);
  }

  return {
    /**
     * Writes the after-event notices for events that ended two hours ago
     * (within the window), for their ticket holders and registrations. An
     * address with a ticket isn't written a registration's too.
     */
    async thank() {
      const at = now();
      const until = new Date(at.getTime() - followUpAfter);
      const after = new Date(until.getTime() - followUpWindow);
      const ended = sql`
        ${events.publishedAt} is not null
        and ${events.cancelledAt} is null
        and ${events.endsAt} > ${after.toISOString()}::timestamptz
        and ${events.endsAt} <= ${until.toISOString()}::timestamptz`;
      const holders = await db.execute(sql`
        insert into ${ticketNotices} (id, event_id, email, kind, key, created_at)
        select gen_random_uuid()::text, held.event_id, held.email, 'thanks',
          'thanks', ${at.toISOString()}::timestamptz
        from (
          select distinct ${tickets.eventId} as event_id,
            lower(${tickets.email}) as email
          from ${tickets}
          join ${events} on ${events.id} = ${tickets.eventId}
          where ${tickets.status} = 'valid' and ${ended}
        ) held
        on conflict do nothing`);
      const guests = await db.execute(sql`
        insert into ${registrationNotices} (id, registration_id, kind, key, created_at)
        select gen_random_uuid()::text, ${registrations.id}, 'thanks', 'thanks',
          ${at.toISOString()}::timestamptz
        from ${registrations}
        join ${events} on ${events.id} = ${registrations.eventId}
        where ${registrations.status} = 'going' and ${ended}
          and not exists (
            select 1 from ${tickets} t
            where t.event_id = ${registrations.eventId}
              and t.status = 'valid'
              and lower(t.email) = lower(${registrations.email})
          )
        on conflict do nothing`);
      return { made: (holders.rowCount ?? 0) + (guests.rowCount ?? 0) };
    },

    /**
     * The after-event email for one person, ready for `sendEmail` as an
     * `eventFollowUp`. `came` is whether they were let in: null when
     * nothing says (a registration, or an event that didn't scan tickets).
     */
    async email(
      event: EventRow,
      person: { email: string; name: string },
      came: boolean | null,
    ) {
      const missed = came === false && (await scanned(db, event.id));
      const [replay, next] = await Promise.all([
        replayOf(event),
        comingUp(event.id),
      ]);
      const page = `${origin}${eventPath(event.slug ?? "")}`;
      const title = event.title;
      const subject = missed
        ? `Sorry we missed you at ${title}`
        : came
          ? `Thanks for coming to ${title}`
          : `Thanks for joining ${title}`;
      const body = missed
        ? `We didn't see you at ${title}, so here's what you missed.${replay ? " The replay is ready to watch." : ""}`
        : `${came ? `Thanks for coming to ${title}.` : `Thanks for joining ${title}.`}${replay ? " The replay is ready if you'd like to watch it again or catch what you missed." : ""}`;
      const token = encodeURIComponent(
        feedbackToken(deps.secret, event.id, person.email),
      );
      const blocks: EmailBlock[] = [{ type: "paragraph", text: body }];
      if (!missed)
        blocks.push(
          { type: "heading", text: "How was it?" },
          {
            type: "choices",
            options: eventFeedbackScores.map((score) => ({
              label: String(score),
              href: `${origin}${eventFeedbackPath(token, score)}`,
            })),
          },
          {
            type: "paragraph",
            text: "1 is poor, 5 is great. You can add a comment on the next page.",
            quiet: true,
          },
        );
      if (next.length)
        blocks.push(
          { type: "heading", text: "What's next" },
          ...next.map((row) => ({
            type: "link" as const,
            href: `${origin}${eventPath(row.slug ?? "")}`,
            label: `${row.title}, ${eventWhenWords(row)}`,
          })),
        );
      return {
        kind: "eventFollowUp" as const,
        email: person.email,
        name: person.name.split(/\s+/)[0] || "there",
        subject,
        body,
        title: replay ? "Watch the replay" : "See the event",
        url: replay ?? page,
        blocks,
      };
    },

    link,

    /**
     * Records an answer: the score, and the comment when one is given (a
     * score alone, as a link in the email records it, keeps the comment).
     */
    async answer(
      token: string,
      input: { score: number; comment?: string | undefined },
    ) {
      const read = readFeedbackToken(deps.secret, token);
      if (!read) return null;
      const [event] = await db
        .select({ id: events.id })
        .from(events)
        .where(eq(events.id, read.eventId));
      if (!event) return null;
      const name = await nameOf(event.id, read.email);
      const at = now();
      await db
        .insert(feedback)
        .values({
          id: randomUUID(),
          eventId: event.id,
          email: read.email,
          name,
          score: input.score,
          comment: input.comment?.trim() ?? "",
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [feedback.eventId, feedback.email],
          set: {
            score: input.score,
            ...(input.comment !== undefined
              ? { comment: input.comment.trim() }
              : {}),
            updatedAt: at,
          },
        });
      return link(token);
    },

    /** An event's answers for its admin: the scores and the comments. */
    async summary(eventId: string): Promise<EventFeedbackSummary> {
      const rows = await db
        .select()
        .from(feedback)
        .where(eq(feedback.eventId, eventId))
        .orderBy(desc(feedback.updatedAt));
      const scores = eventFeedbackScores.map(
        (score) => rows.filter((row) => row.score === score).length,
      );
      return {
        count: rows.length,
        average: rows.length
          ? Math.round(
              (rows.reduce((sum, row) => sum + row.score, 0) / rows.length) *
                10,
            ) / 10
          : null,
        scores,
        answers: rows
          .filter((row) => row.comment)
          .map((row) => ({
            name: row.name,
            score: row.score,
            comment: row.comment,
            at: row.updatedAt.toISOString(),
          })),
      };
    },
  };

  /** What a feedback link shows: the event, and any answer already given. */
  async function link(token: string): Promise<EventFeedbackLink | null> {
    const read = readFeedbackToken(deps.secret, token);
    if (!read) return null;
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, read.eventId));
    if (!event) return null;
    const [given] = await db
      .select()
      .from(feedback)
      .where(
        and(eq(feedback.eventId, event.id), eq(feedback.email, read.email)),
      );
    return {
      event: {
        title: event.title,
        when: eventWhenWords(event),
        href: event.slug ? eventPath(event.slug) : null,
      },
      score: given?.score ?? null,
      comment: given?.comment ?? "",
    };
  }

  /** The name the address gave for the event: its ticket's or registration's. */
  async function nameOf(eventId: string, email: string) {
    const [ticket] = await db
      .select({ name: tickets.name })
      .from(tickets)
      .where(
        and(
          eq(tickets.eventId, eventId),
          sql`lower(${tickets.email}) = ${email}`,
        ),
      )
      .orderBy(asc(tickets.createdAt))
      .limit(1);
    if (ticket) return ticket.name;
    const [registration] = await db
      .select({ name: registrations.name })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, eventId),
          sql`lower(${registrations.email}) = ${email}`,
        ),
      )
      .limit(1);
    return registration?.name ?? email.split("@")[0] ?? "";
  }
}

export type FollowUp = ReturnType<typeof createFollowUp>;
