/*
 * Messages to an event's attendees (PRD 147, part C2). A message is an
 * email designed on the email canvas, like a campaign: a draft that saves
 * as it's made (compare-and-set on `updatedAt`), then sent once.
 *
 * Who gets it is chosen on it: everyone with a valid ticket or a place
 * (a free registration that's going), or only the holders of some tiers,
 * and everyone or only who was (or wasn't) let in at the door. Sending
 * lists each address once (`event_message_deliveries`), with the ones
 * that won't get it marked skipped then and there: an address that
 * bounced, complained or was suppressed by the newsletter, and one that
 * stopped this event's messages by the link in an earlier one.
 *
 * The events tick sends them through the newsletter's provider, in its
 * batches, only while the newsletter isn't paused (an admin's pause, or
 * the one complaints set) and within its warm-up's daily cap, which they
 * share with broadcasts, each from the newsletter's sender with a footer
 * saying why it came and a one-click link that stops messages about this
 * event (RFC 8058). What's queued when the event is cancelled is skipped. A delivery is
 * claimed first, so two servers never send one, and one claimed but never
 * settled (a restart mid-send) isn't sent again, as it may have gone; a
 * provider's refusal is tried again, a minute then five minutes later,
 * before it's marked failed.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type EmailCardData,
  type EmailFrame,
  type EmailTree,
  type EventMessage,
  type EventMessageAudience,
  type EventMessageReach,
  type EventMessageUpdate,
  emailEnvelopeProblems,
  emailTreeFromMarkdown,
  emailTreeProblems,
  emailTreeSchema,
  eventMessageAudienceSchema,
  eventMessageLimits,
  eventMessageSlots,
  eventPath,
  eventWhenWords,
  fillEmail,
  fillEventFields,
  fillEventFieldsInTree,
  fillFirstName,
  fromAddress,
  hiddenEventEmailValues,
  mapEmailTreeText,
  usesEventFields,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  schema,
  sql,
} from "@repo/db";
import { oneLine, renderNewsletterEmail } from "@repo/emails";
import { HTTPException } from "hono/http-exception";
import { hiddenInDemo } from "../../lib/demo-privacy.js";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { currentEmailDesign } from "../email/brand.js";
import { emailCardsFor } from "../email/cards.js";
import {
  type OutgoingEmail,
  type Transport,
  TransportError,
} from "../email/transport.js";
import {
  readSettings,
  startWarmup,
  warmupLeftToday,
} from "../newsletter/service.js";

const {
  communityEvents: events,
  eventMessages: messages,
  eventMessageDeliveries: deliveries,
  eventMessageStops: stops,
  eventTickets: tickets,
  eventTicketTiers: tiers,
  eventRegistrations: registrations,
  newsletterSuppressions: suppressions,
  user: users,
} = schema;

type EventRow = typeof events.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

const minute = 60_000;
/** Deliveries sent in one call to the provider. */
const batchSize = 100;
/** Batches sent in one tick. */
const batchesPerTick = 10;
/** A claim older than this was cut off (a restart): sent again, or not. */
const leaseMs = 10 * minute;
const maxTries = 3;
const retryAfter = [minute, 5 * minute, 15 * minute];
const purpose = "event-message-stop";

const fail = (status: 400 | 404 | 409, message: string) =>
  new HTTPException(status, { message });

const encode = (value: string) => Buffer.from(value).toString("base64url");
const decode = (value: string) => Buffer.from(value, "base64url").toString();

/** The token in a message's "stop these" link: the event and the address. */
export function eventStopToken(secret: string, eventId: string, email: string) {
  const signed = `${eventId}\n${email.toLowerCase()}`;
  return `${encode(signed)}.${signatureOf(secret, purpose, signed)}`;
}

/** The event and address a stop link was made for; null if it isn't one. */
export function readEventStopToken(secret: string, token: string) {
  const [body, given, extra] = token.split(".");
  if (!body || !given || extra !== undefined) return null;
  const signed = decode(body);
  const [eventId, email, more] = signed.split("\n");
  if (!eventId || !email?.includes("@") || more !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, purpose, signed))
    ? { eventId, email }
    : null;
}

export type EventMessagesDeps = {
  origin: string;
  siteName: string;
  secret: string;
  /** The newsletter's provider, which messages go through; null without one. */
  transport: () => Transport | null;
  /**
   * Why the newsletter can't send now (no provider, domain or address), or
   * null. Its pause and warm-up are read from its settings.
   */
  block: () => Promise<string | null>;
  logger?: {
    warn: (details: Record<string, unknown>, message: string) => void;
  };
  now?: () => Date;
  /** An event's fields for its emails (PRD 155, part E). */
  emailFields?: (event: EventRow) => Promise<Record<string, string>>;
};

/** Who a message goes to, by address: the first name each was given. */
type Recipient = { email: string; name: string };

export function createEventMessages(db: Database, deps: EventMessagesDeps) {
  const now = deps.now ?? (() => new Date());
  const origin = deps.origin.replace(/\/+$/, "");

  async function eventOf(eventId: string) {
    const [row] = await db.select().from(events).where(eq(events.id, eventId));
    if (!row) throw fail(404, "That event isn't here any more");
    return row;
  }

  async function rowOf(eventId: string, messageId: string, lock = false) {
    const query = db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.eventId, eventId)));
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw fail(404, "That message isn't here any more");
    return row;
  }

  const audienceOf = (row: MessageRow): EventMessageAudience =>
    eventMessageAudienceSchema.parse(row.audience ?? {});

  const designOf = (row: MessageRow): EmailTree => {
    const parsed = emailTreeSchema.safeParse(row.design);
    return parsed.success ? parsed.data : emailTreeFromMarkdown("");
  };

  async function namesOf(ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, string>();
    const rows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, wanted));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  async function countsOf(ids: string[]) {
    if (!ids.length) return new Map<string, Record<string, number>>();
    const rows = await db
      .select({
        messageId: deliveries.messageId,
        status: deliveries.status,
        n: count(),
      })
      .from(deliveries)
      .where(inArray(deliveries.messageId, ids))
      .groupBy(deliveries.messageId, deliveries.status);
    const counts = new Map<string, Record<string, number>>();
    for (const row of rows) {
      const each = counts.get(row.messageId) ?? {};
      each[row.status] = row.n;
      counts.set(row.messageId, each);
    }
    return counts;
  }

  async function shape(rows: MessageRow[]): Promise<EventMessage[]> {
    const [names, counts] = await Promise.all([
      namesOf(rows.flatMap((row) => [row.sentBy, row.updatedBy])),
      countsOf(rows.map((row) => row.id)),
    ]);
    return rows.map((row) => {
      const each = counts.get(row.id) ?? {};
      return {
        id: row.id,
        eventId: row.eventId,
        subject: row.subject,
        preheader: row.preheader,
        design: designOf(row),
        audience: audienceOf(row),
        status: row.status as EventMessage["status"],
        recipients: row.recipients,
        sent: each.sent ?? 0,
        skipped: each.skipped ?? 0,
        failed: each.failed ?? 0,
        sentAt: row.sentAt?.toISOString() ?? null,
        sentBy: row.sentBy ? (names.get(row.sentBy) ?? null) : null,
        updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  const one = async (row: MessageRow) =>
    (await shape([row]))[0] as EventMessage;

  /* Who it goes to ------------------------------------------------------- */

  /**
   * Everyone the audience names, once per address: valid tickets (of the
   * tiers named, let in or not), then free registrations that are going
   * when it names no tier and doesn't ask who was let in (a registration
   * isn't scanned at a door).
   */
  async function recipientsOf(
    eventId: string,
    audience: EventMessageAudience,
  ): Promise<Recipient[]> {
    const ticketRows = await db
      .select({ email: tickets.email, name: tickets.name })
      .from(tickets)
      .where(
        and(
          eq(tickets.eventId, eventId),
          eq(tickets.status, "valid"),
          audience.tierIds.length
            ? inArray(tickets.tierId, audience.tierIds)
            : undefined,
          audience.in === "yes"
            ? sql`${tickets.checkedInAt} is not null`
            : audience.in === "no"
              ? isNull(tickets.checkedInAt)
              : undefined,
        ),
      )
      .orderBy(asc(tickets.createdAt), asc(tickets.code));
    const registered =
      audience.tierIds.length || audience.in
        ? []
        : await db
            .select({ email: registrations.email, name: registrations.name })
            .from(registrations)
            .where(
              and(
                eq(registrations.eventId, eventId),
                eq(registrations.status, "going"),
              ),
            )
            .orderBy(asc(registrations.createdAt));
    const seen = new Map<string, Recipient>();
    for (const row of [...ticketRows, ...registered]) {
      const email = row.email.trim().toLowerCase();
      if (!email.includes("@") || seen.has(email)) continue;
      seen.set(email, {
        email,
        name: row.name.trim().split(/\s+/)[0] ?? "",
      });
    }
    return [...seen.values()];
  }

  /** Of these addresses, the ones that won't get it, and why. */
  async function leftOut(eventId: string, emails: string[]) {
    const left = new Map<string, string>();
    if (!emails.length) return left;
    const [stopped, suppressed] = await Promise.all([
      db
        .select({ email: stops.email })
        .from(stops)
        .where(and(eq(stops.eventId, eventId), inArray(stops.email, emails))),
      db
        .select({ email: suppressions.email })
        .from(suppressions)
        .where(inArray(suppressions.email, emails)),
    ]);
    for (const row of suppressed)
      left.set(
        row.email,
        "Not sent: their address bounced, complained or was suppressed.",
      );
    for (const row of stopped)
      left.set(row.email, "Not sent: they stopped this event's messages.");
    return left;
  }

  async function tiersOf(eventId: string) {
    return db
      .select({ id: tiers.id, name: tiers.name })
      .from(tiers)
      .where(eq(tiers.eventId, eventId))
      .orderBy(asc(tiers.position));
  }

  /* Drawing it ----------------------------------------------------------- */

  const reasonOf = (event: EventRow) =>
    `You're getting this because you have a place at ${event.title}.`;

  async function sendingState() {
    const sender = deps.transport();
    if (!sender)
      return {
        ready: false as const,
        reason: "No sending provider is set up for the newsletter.",
      };
    const blocked = await deps.block();
    if (blocked) return { ready: false as const, reason: blocked };
    const saved = await readSettings(db);
    return {
      ready: true as const,
      sender,
      saved,
      from: fromAddress(saved.settings, deps.siteName),
      postalAddress: saved.settings.postalAddress,
    };
  }

  /**
   * The event's fields a message fills in (PRD 155, part E): looked up
   * only when it holds one, and hidden from a read-only demo account.
   */
  async function fieldsFor(
    event: EventRow,
    message: { subject: string; preheader: string; design: EmailTree },
    hidden = false,
  ): Promise<Record<string, string>> {
    if (!usesEventFields([message.subject, message.preheader, message.design]))
      return {};
    if (hidden) return hiddenEventEmailValues(hiddenInDemo);
    return (await deps.emailFields?.(event)) ?? {};
  }

  /** One message for one person, ready for the newsletter's transport. */
  async function render(input: {
    message: { subject: string; preheader: string; design: EmailTree };
    event: EventRow;
    /** The event's fields, by name (`event.when`). */
    fields: Record<string, string>;
    to: Recipient;
    from: string;
    postalAddress: string;
    cards: Record<string, EmailCardData>;
    /** Null for an admin's test, which has nothing to stop. */
    stop: { page: string; oneClick: string } | null;
  }): Promise<OutgoingEmail> {
    const name = input.to.name || null;
    // The first name, then the event's fields: a field's value is the
    // event's words, never filled again. As an account email's, the
    // subject and preview text are one line and capped, however long the
    // field (a description) or however many lines (directions).
    const subject = oneLine(
      fillEventFields(fillFirstName(input.message.subject, name), input.fields),
    );
    const frame: EmailFrame = {
      siteName: deps.siteName,
      origin,
      webUrl: null,
      upgradeUrl: origin,
      postalAddress: input.postalAddress,
      lifecycle: {
        reason: input.stop
          ? reasonOf(input.event)
          : "This is a test of a message to an event's attendees. Its link to stop them does nothing.",
        pixel: false,
      },
      design: await currentEmailDesign(),
    };
    const rendered = await renderNewsletterEmail(
      {
        title: subject,
        subtitle: "",
        cover: null,
        body: "",
        paidBody: "",
        access: null,
        preheader: oneLine(
          fillEventFields(
            fillFirstName(input.message.preheader, name),
            input.fields,
          ),
        ),
        authors: [],
        design: fillEventFieldsInTree(
          mapEmailTreeText(input.message.design, (text) =>
            fillFirstName(text, name),
          ),
          input.fields,
        ),
        cards: input.cards,
      },
      "full",
      frame,
    );
    const eventPage = `${origin}${eventPath(input.event.slug ?? "")}`;
    const stopPage = input.stop?.page ?? eventPage;
    const filled = fillEmail(rendered, {
      link: (index) => rendered.links[index] ?? origin,
      unsubscribe: stopPage,
      preferences: stopPage,
      vote: () => origin,
      pixel: "",
    });
    return {
      from: input.from,
      to: input.to.email,
      subject: input.stop ? subject : `[Test] ${subject}`,
      html: filled.html,
      text: filled.text,
      headers: input.stop
        ? {
            "List-Unsubscribe": `<${input.stop.oneClick}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : {},
      stream: "newsletter",
    };
  }

  const stopLinks = (eventId: string, email: string) => {
    const token = encodeURIComponent(
      eventStopToken(deps.secret, eventId, email),
    );
    return {
      page: `${origin}/email/events?token=${token}`,
      oneClick: `${origin}/api/event-messages/stop/one-click?token=${token}`,
    };
  };

  /**
   * Why it can't go: no subject, or what the checks call an error, in its
   * subject and preview text (a misspelt field) or its design.
   */
  function sendProblem(message: {
    subject: string;
    preheader: string;
    design: EmailTree;
  }) {
    if (!message.subject.trim()) return "Give it a subject line first.";
    const error = [
      ...emailEnvelopeProblems(message, eventMessageSlots),
      ...emailTreeProblems(message.design, eventMessageSlots),
    ].find((problem) => problem.level === "error");
    return error?.message ?? null;
  }

  /* Sending -------------------------------------------------------------- */

  /**
   * Deliveries claimed and never settled were cut off mid-send (a
   * restart): they may have gone, so they aren't sent again.
   */
  async function cutOff(at: Date) {
    const stale = new Date(at.getTime() - leaseMs);
    await db
      .update(deliveries)
      .set({
        status: "failed",
        claimedAt: null,
        detail: "Cut off while sending, so not sent again: it may have gone.",
      })
      .where(
        and(eq(deliveries.status, "queued"), lte(deliveries.claimedAt, stale)),
      );
  }

  /**
   * What's still queued for an event cancelled mid-send is left out: its
   * attendees were told it's off.
   */
  async function dropCancelled() {
    await db.execute(sql`
      update ${deliveries} d set status = 'skipped', claimed_at = null,
        detail = 'Not sent: the event was cancelled.'
      from ${messages} m, ${events} e
      where d.message_id = m.id and e.id = m.event_id
        and d.status = 'queued' and d.claimed_at is null
        and m.status = 'sending' and e.cancelled_at is not null`);
  }

  /** A batch of up to `limit` deliveries claimed now, oldest first. */
  async function claim(at: Date, limit: number) {
    const claimed = await db.execute<{ id: string }>(sql`
      update ${deliveries} set claimed_at = ${at.toISOString()}::timestamptz
      where id in (
        select d.id from ${deliveries} d
        join ${messages} m on m.id = d.message_id and m.status = 'sending'
        join ${events} e on e.id = m.event_id and e.cancelled_at is null
        where d.status = 'queued'
          and d.due_at <= ${at.toISOString()}::timestamptz
          and d.claimed_at is null
        order by d.due_at, d.id
        limit ${limit}
        for update of d skip locked
      )
      returning id`);
    const ids = claimed.rows.map((row) => row.id);
    if (!ids.length) return [];
    return db
      .select({ delivery: deliveries, message: messages, event: events })
      .from(deliveries)
      .innerJoin(messages, eq(messages.id, deliveries.messageId))
      .innerJoin(events, eq(events.id, messages.eventId))
      .where(inArray(deliveries.id, ids))
      .orderBy(asc(deliveries.dueAt), asc(deliveries.id));
  }

  async function settle(
    id: string,
    patch: Partial<typeof deliveries.$inferInsert>,
  ) {
    await db.update(deliveries).set(patch).where(eq(deliveries.id, id));
  }

  /** A refusal tried again later, or given up on after three tries. */
  async function retry(
    row: typeof deliveries.$inferSelect,
    detail: string,
    again: boolean,
    at: Date,
  ) {
    const tries = row.tries + 1;
    if (again && tries < maxTries)
      return settle(row.id, {
        tries,
        detail,
        claimedAt: null,
        dueAt: new Date(at.getTime() + (retryAfter[tries - 1] ?? minute)),
      });
    return settle(row.id, { tries, detail, status: "failed", claimedAt: null });
  }

  /** Messages with nothing left to send are sent. */
  async function finish() {
    await db.execute(sql`
      update ${messages} m set status = 'sent'
      where m.status = 'sending'
        and not exists (
          select 1 from ${deliveries} d
          where d.message_id = m.id and d.status = 'queued'
        )`);
  }

  async function deliver() {
    await dropCancelled();
    const state = await sendingState();
    // Paused (by an admin, or for complaints): queued until it's resumed,
    // as broadcasts are.
    if (!state.ready || state.saved.paused) {
      await finish();
      return { sent: 0, failed: 0 };
    }
    await cutOff(now());
    let sent = 0;
    let failed = 0;
    // The warm-up's cap for today, shared with broadcasts.
    let left = await warmupLeftToday(db, state.saved, now());
    for (let round = 0; round < batchesPerTick; round++) {
      const size = Math.min(batchSize, left ?? batchSize);
      if (size <= 0) break;
      const at = now();
      const batch = await claim(at, size);
      if (!batch.length) break;
      if (left !== null) left -= batch.length;
      // The warm-up counts its days from the sender's first email.
      if (!state.saved.warmupStartedAt) {
        await startWarmup(db, at);
        state.saved.warmupStartedAt = at;
      }
      // Each message's cards, looked up once.
      const cardsOf = new Map<string, Record<string, EmailCardData> | null>();
      const outgoing: { row: (typeof batch)[number]; email: OutgoingEmail }[] =
        [];
      for (const row of batch) {
        const design = designOf(row.message);
        if (!cardsOf.has(row.message.id))
          cardsOf.set(
            row.message.id,
            (await emailCardsFor([""], design)) ?? null,
          );
        const cards = cardsOf.get(row.message.id) ?? null;
        if (!cards) {
          await retry(
            row.delivery,
            "Its cards couldn't be looked up",
            true,
            at,
          );
          continue;
        }
        const message = {
          subject: row.message.subject,
          preheader: row.message.preheader,
          design,
        };
        const fields = await fieldsFor(row.event, message).catch(() => null);
        if (!fields) {
          await retry(
            row.delivery,
            "Its event's fields couldn't be looked up",
            true,
            at,
          );
          continue;
        }
        outgoing.push({
          row,
          email: await render({
            message,
            event: row.event,
            fields,
            to: { email: row.delivery.email, name: row.delivery.name },
            from: state.from,
            postalAddress: state.postalAddress,
            cards,
            stop: stopLinks(row.event.id, row.delivery.email),
          }),
        });
      }
      if (!outgoing.length) continue;
      // The same deliveries make the same key, and different ones never
      // share it, so a batch tried again with others in it isn't refused.
      const ids = outgoing.map((each) => each.row.delivery.id).sort();
      const key = `event-message-${createHash("sha256").update(ids.join("\n")).digest("hex")}`;
      try {
        const results = await state.sender.send(
          outgoing.map((each) => each.email),
          key,
        );
        for (const [index, { row }] of outgoing.entries()) {
          const result = results[index];
          if (result?.ok) {
            sent += 1;
            await settle(row.delivery.id, {
              status: "sent",
              sentAt: now(),
              tries: row.delivery.tries + 1,
              detail: null,
              claimedAt: null,
            });
          } else {
            failed += 1;
            await retry(
              row.delivery,
              result ? `The provider refused it: ${result.error}` : "No answer",
              result?.retry ?? true,
              at,
            );
          }
        }
      } catch (error) {
        deps.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Messages to an event's attendees couldn't go; the next run retries",
        );
        for (const { row } of outgoing) {
          failed += 1;
          await retry(
            row.delivery,
            "The provider couldn't take it",
            error instanceof TransportError ? error.retry : true,
            at,
          );
        }
      }
    }
    await finish();
    return { sent, failed };
  }

  return {
    /** An event's messages, the newest first. */
    async list(eventId: string) {
      await eventOf(eventId);
      const rows = await db
        .select()
        .from(messages)
        .where(eq(messages.eventId, eventId))
        .orderBy(desc(messages.createdAt));
      return (await shape(rows)).map(({ design: _design, ...rest }) => rest);
    },

    /**
     * A new message, to everyone: its subject the event's title, and its
     * design the event's name, when and where, for the words to go under.
     */
    async create(eventId: string, actorId: string) {
      const event = await eventOf(eventId);
      const [{ n } = { n: 0 }] = await db
        .select({ n: count() })
        .from(messages)
        .where(eq(messages.eventId, eventId));
      if (n >= eventMessageLimits.perEvent)
        throw fail(
          409,
          `An event can have ${eventMessageLimits.perEvent} messages; delete a draft first.`,
        );
      const where = [event.venueName, event.address].filter(Boolean).join(", ");
      const at = now();
      const [row] = await db
        .insert(messages)
        .values({
          id: randomUUID(),
          eventId,
          subject: event.title.slice(0, eventMessageLimits.subject),
          preheader: "",
          design: emailTreeFromMarkdown(
            `# ${event.title}\n\n${eventWhenWords(event)}${where ? `, ${where}` : ""}`,
          ),
          audience: { tierIds: [], in: null },
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      return one(row as MessageRow);
    },

    async read(eventId: string, messageId: string) {
      return one(await rowOf(eventId, messageId));
    },

    /**
     * Saves what changed on a draft. One saved since the copy it was made
     * from is refused (409), as a campaign's is.
     */
    async update(
      eventId: string,
      messageId: string,
      patch: EventMessageUpdate,
      actorId: string,
    ) {
      return db
        .transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(messages)
            .where(
              and(eq(messages.id, messageId), eq(messages.eventId, eventId)),
            )
            .for("update");
          if (!row) throw fail(404, "That message isn't here any more");
          if (row.status !== "draft")
            throw fail(409, "It's been sent, so it stays as it went.");
          if (row.updatedAt.toISOString() !== patch.baseUpdatedAt)
            throw fail(
              409,
              "This message changed elsewhere (another tab may have saved it).",
            );
          if (patch.audience?.tierIds.length) {
            const known = new Set(
              (
                await tx
                  .select({ id: tiers.id })
                  .from(tiers)
                  .where(eq(tiers.eventId, eventId))
              ).map((tier) => tier.id),
            );
            if (patch.audience.tierIds.some((id) => !known.has(id)))
              throw fail(400, "One of those tiers isn't this event's");
          }
          const [saved] = await tx
            .update(messages)
            .set({
              ...(patch.subject !== undefined
                ? { subject: patch.subject }
                : {}),
              ...(patch.preheader !== undefined
                ? { preheader: patch.preheader }
                : {}),
              ...(patch.design !== undefined ? { design: patch.design } : {}),
              ...(patch.audience !== undefined
                ? { audience: patch.audience }
                : {}),
              updatedBy: actorId,
              // Always later than the copy it replaces, however fast.
              updatedAt: new Date(
                Math.max(now().getTime(), row.updatedAt.getTime() + 1),
              ),
            })
            .where(eq(messages.id, messageId))
            .returning();
          return saved as MessageRow;
        })
        .then(one);
    },

    /** Deletes a draft; a sent message stays, with who it went to. */
    async remove(eventId: string, messageId: string) {
      const row = await rowOf(eventId, messageId);
      const sentStays = () =>
        fail(409, "A sent message stays, with who it went to.");
      if (row.status !== "draft") throw sentStays();
      // Only while it's a draft: a send between the read and here keeps it.
      const deleted = await db
        .delete(messages)
        .where(and(eq(messages.id, messageId), eq(messages.status, "draft")))
        .returning({ id: messages.id });
      if (!deleted.length) throw sentStays();
    },

    /** Who it would go to now, and the tiers to choose from. */
    async reach(
      eventId: string,
      audience: EventMessageAudience,
    ): Promise<EventMessageReach> {
      await eventOf(eventId);
      const [people, tierRows] = await Promise.all([
        recipientsOf(eventId, audience),
        tiersOf(eventId),
      ]);
      const left = await leftOut(
        eventId,
        people.map((person) => person.email),
      );
      return {
        people: people.length - left.size,
        left: left.size,
        tiers: tierRows,
      };
    },

    /**
     * The design as it would arrive, with a sample first name and the
     * event's fields.
     */
    async preview(
      eventId: string,
      input: { subject: string; preheader: string; design: EmailTree },
      /** A read-only demo account's: the event's fields hidden. */
      { hidden = false }: { hidden?: boolean } = {},
    ) {
      const event = await eventOf(eventId);
      const { settings } = await readSettings(db);
      const cards = (await emailCardsFor([""], input.design)) ?? {};
      const email = await render({
        message: input,
        // Its footer names the event: hidden too.
        event: hidden ? { ...event, title: hiddenInDemo } : event,
        fields: await fieldsFor(event, input, hidden),
        to: { email: "", name: "" },
        from: fromAddress(settings, deps.siteName),
        postalAddress: settings.postalAddress,
        cards,
        stop: stopLinks(event.id, "preview@example.com"),
      });
      return { html: email.html };
    },

    /** Sends the saved message to the admin: who it went to. */
    async test(
      eventId: string,
      messageId: string,
      to: { email: string; name: string },
    ) {
      const [event, row] = await Promise.all([
        eventOf(eventId),
        rowOf(eventId, messageId),
      ]);
      const state = await sendingState();
      if (!state.ready) throw fail(409, state.reason);
      const design = designOf(row);
      const cards = await emailCardsFor([""], design);
      if (!cards) throw fail(409, "Its cards couldn't be looked up; try again");
      const message = {
        subject: row.subject,
        preheader: row.preheader,
        design,
      };
      const email = await render({
        message,
        event,
        fields: await fieldsFor(event, message),
        to: { email: to.email, name: to.name.split(/\s+/)[0] ?? "" },
        from: state.from,
        postalAddress: state.postalAddress,
        cards,
        stop: null,
      });
      const [result] = await state.sender.send(
        [email],
        `event-message-test-${row.id}-${now().getTime()}`,
      );
      if (!result?.ok)
        throw fail(
          409,
          result ? `The provider refused it: ${result.error}` : "No answer",
        );
      return { sentTo: [to.email] };
    },

    /**
     * Sends it: lists who gets it once, marks the ones that won't, and
     * leaves the rest for the tick. Only from the copy the admin saw.
     */
    async send(
      eventId: string,
      messageId: string,
      baseUpdatedAt: string,
      actorId: string,
    ) {
      const event = await eventOf(eventId);
      if (event.cancelledAt)
        throw fail(409, "This event is cancelled; its attendees were told.");
      const state = await sendingState();
      if (!state.ready) throw fail(409, state.reason);
      const sent = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(messages)
          .where(and(eq(messages.id, messageId), eq(messages.eventId, eventId)))
          .for("update");
        if (!row) throw fail(404, "That message isn't here any more");
        if (row.status !== "draft") throw fail(409, "It's been sent already.");
        if (row.updatedAt.toISOString() !== baseUpdatedAt)
          throw fail(
            409,
            "This message changed elsewhere (another tab may have saved it).",
          );
        const problem = sendProblem({
          subject: row.subject,
          preheader: row.preheader,
          design: designOf(row),
        });
        if (problem) throw fail(400, problem);
        const people = await recipientsOf(eventId, audienceOf(row));
        const left = await leftOut(
          eventId,
          people.map((person) => person.email),
        );
        if (people.length === left.size)
          throw fail(
            409,
            people.length
              ? "Everyone it's for stopped these messages or can't be emailed."
              : "Nobody it's for has a ticket or a place yet.",
          );
        const at = now();
        for (let start = 0; start < people.length; start += 1000)
          await tx.insert(deliveries).values(
            people.slice(start, start + 1000).map((person) => {
              const why = left.get(person.email);
              return {
                id: randomUUID(),
                messageId,
                email: person.email,
                name: person.name,
                status: why ? "skipped" : "queued",
                detail: why ?? null,
                dueAt: at,
                createdAt: at,
              };
            }),
          );
        const [saved] = await tx
          .update(messages)
          .set({
            status: "sending",
            recipients: people.length,
            sentAt: at,
            sentBy: actorId,
            updatedAt: new Date(
              Math.max(at.getTime(), row.updatedAt.getTime() + 1),
            ),
          })
          .where(eq(messages.id, messageId))
          .returning();
        return saved as MessageRow;
      });
      return one(sent);
    },

    /** Stops an event's messages to the address a link was for. */
    async stop(token: string) {
      const read = readEventStopToken(deps.secret, token);
      if (!read) return null;
      const [event] = await db
        .select({ id: events.id, title: events.title })
        .from(events)
        .where(eq(events.id, read.eventId));
      if (!event) return null;
      await db
        .insert(stops)
        .values({ eventId: event.id, email: read.email, createdAt: now() })
        .onConflictDoNothing();
      // Anything still queued for them is left out too.
      await db.execute(sql`
        update ${deliveries} d set status = 'skipped',
          detail = 'Not sent: they stopped this event''s messages.'
        from ${messages} m
        where m.id = d.message_id and m.event_id = ${event.id}
          and d.email = ${read.email} and d.status = 'queued'`);
      return { email: read.email, event: event.title };
    },

    deliver,
  };
}

export type EventMessages = ReturnType<typeof createEventMessages>;
