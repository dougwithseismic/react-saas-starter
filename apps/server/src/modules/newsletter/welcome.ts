/*
 * Welcome emails (PRD 100, part B): up to three after a subscriber
 * confirms, and three after a member upgrades to a paid plan, each on its
 * delay. Each email has one send (kind welcome) that stays open while it's
 * on; a new subscriber gets a delivery due at their confirmation plus the
 * delay. Deliveries go through the same queue as broadcasts: the provider
 * adapter, warm-up caps, the pause, suppressions and unsubscribes at send
 * time, tracked links and List-Unsubscribe. Nothing is queued while sending
 * is blocked (no provider, the records), so a site without a provider key
 * never builds up a backlog.
 */
import {
  type WelcomeEmail,
  type WelcomeEmailInput,
  type WelcomeSequence,
  welcomeCampaign,
  welcomeEmailIds,
  welcomeEmailRef,
  welcomeLateDays,
} from "@repo/contracts";
import { and, type Database, eq, inArray, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { BillingHooks } from "../billing/hooks.js";
import type { Sending } from "./sending.js";
import { deliveryCounts, type SendContent } from "./service.js";

const {
  newsletterWelcomeEmails: emails,
  newsletterSends: sends,
  newsletterDeliveries: deliveries,
  subscribers,
  member,
  user,
} = schema;
type Row = typeof emails.$inferSelect;
const dayMs = 24 * 60 * 60 * 1000;

export type WelcomeDeps = {
  sending: Pick<Sending, "block" | "prepareLinks" | "testContent">;
  logger: Pick<Logger, "warn">;
  now?: () => Date;
};

/** A welcome email as it's sent: no post on the web, its own campaign. */
export const contentOf = (
  row: Pick<Row, "id" | "subject" | "preheader" | "body">,
): SendContent => ({
  slug: welcomeCampaign(row.id),
  subject: row.subject,
  preheader: row.preheader,
  title: row.subject,
  subtitle: "",
  cover: null,
  body: row.body,
  paidBody: "",
  access: null,
  authors: [],
  webPath: null,
});

const blank = (id: string): Row => {
  const { sequence, step } = welcomeEmailRef(id);
  return {
    id,
    sequence,
    step,
    enabled: false,
    delayDays: step === 1 ? 0 : step === 2 ? 2 : 5,
    subject: "",
    preheader: "",
    body: "",
    updatedBy: null,
    updatedAt: new Date(0),
  };
};

export function createWelcome(db: Database, deps: WelcomeDeps) {
  const { sending, logger, now = () => new Date() } = deps;

  /** Queues a sequence's emails that are on, for each subscriber. */
  async function enrol(
    sequence: WelcomeSequence,
    people: { id: string; email: string }[],
    at: Date,
  ) {
    if (!people.length) return 0;
    const due = await db
      .select({ sendId: sends.id, delayDays: emails.delayDays })
      .from(emails)
      .innerJoin(
        sends,
        and(eq(sends.welcomeEmailId, emails.id), eq(sends.kind, "welcome")),
      )
      .where(
        and(
          eq(emails.sequence, sequence),
          eq(emails.enabled, true),
          eq(sends.status, "sending"),
        ),
      );
    // Nothing is queued while sending is blocked, so no backlog builds up.
    if (!due.length || (await sending.block())) return 0;
    const added = await db
      .insert(deliveries)
      .values(
        people.flatMap((person) =>
          due.map(({ sendId, delayDays }) => ({
            id: crypto.randomUUID(),
            sendId,
            subscriberId: person.id,
            email: person.email.toLowerCase(),
            copy: "full",
            nextAttemptAt: new Date(at.getTime() + delayDays * dayMs),
          })),
        ),
      )
      // Once per email and address: confirming again sends nothing more.
      .onConflictDoNothing()
      .returning({ id: deliveries.id });
    return added.length;
  }

  /** Emails, saved or not, with their counts (no addresses). */
  async function read(ids: readonly string[]): Promise<WelcomeEmail[]> {
    const [rows, stats] = await Promise.all([
      db
        .select()
        .from(emails)
        .where(inArray(emails.id, [...ids])),
      db
        .select({
          id: sends.welcomeEmailId,
          sent: deliveryCounts.sent,
          // A welcome email holds no one back, so these are the waiting.
          waiting: deliveryCounts.queued,
          opens: sql<number>`count(*) filter (where ${deliveries.openedAt} is not null)::int`,
          clickers: sql<number>`count(*) filter (where ${deliveries.clickedAt} is not null)::int`,
          unsubscribes: sql<number>`count(*) filter (where ${deliveries.unsubscribedAt} is not null)::int`,
        })
        .from(deliveries)
        .innerJoin(sends, eq(sends.id, deliveries.sendId))
        .where(
          and(
            eq(sends.kind, "welcome"),
            inArray(sends.welcomeEmailId, [...ids]),
          ),
        )
        .groupBy(sends.welcomeEmailId),
    ]);
    const saved = new Map(rows.map((row) => [row.id, row]));
    const counts = new Map(stats.map((row) => [row.id, row]));
    return ids.map((id) => {
      const row = saved.get(id) ?? blank(id);
      const found = counts.get(id);
      return {
        id,
        sequence: row.sequence as WelcomeSequence,
        step: row.step,
        enabled: row.enabled,
        delayDays: row.delayDays,
        subject: row.subject,
        preheader: row.preheader,
        body: row.body,
        updatedAt: saved.has(id) ? row.updatedAt.toISOString() : null,
        stats: {
          sent: found?.sent ?? 0,
          waiting: found?.waiting ?? 0,
          opens: found?.opens ?? 0,
          clickers: found?.clickers ?? 0,
          unsubscribes: found?.unsubscribes ?? 0,
        },
      };
    });
  }

  return {
    /** The six emails, saved or not, with their counts (no addresses). */
    list: () => read(welcomeEmailIds),

    /**
     * Saves an email and its send, and returns it with its counts. Turning
     * it off skips everyone still waiting for it; a new delay moves the
     * waiting ones by the change.
     */
    async save(
      actorId: string,
      id: string,
      input: WelcomeEmailInput,
    ): Promise<WelcomeEmail> {
      const { sequence, step } = welcomeEmailRef(id);
      const at = now();
      await db.transaction(async (tx) => {
        const [before] = await tx
          .select()
          .from(emails)
          .where(eq(emails.id, id))
          .for("update");
        const values = { ...input, updatedBy: actorId, updatedAt: at };
        await tx
          .insert(emails)
          .values({ id, sequence, step, ...values })
          .onConflictDoUpdate({ target: emails.id, set: values });
        const content = contentOf({ id, ...input });
        const status = input.enabled ? "sending" : "paused";
        const [existing] = await tx
          .select({ id: sends.id })
          .from(sends)
          .where(and(eq(sends.welcomeEmailId, id), eq(sends.kind, "welcome")))
          .for("update");
        const sendId = existing?.id ?? crypto.randomUUID();
        if (existing)
          await tx
            .update(sends)
            .set({ content, status, pausedReason: null })
            .where(eq(sends.id, sendId));
        else
          await tx.insert(sends).values({
            id: sendId,
            welcomeEmailId: id,
            kind: "welcome",
            status,
            segment: { audience: "all", topics: [] },
            content,
            createdBy: actorId,
            createdAt: at,
            startedAt: at,
          });
        if (!input.enabled)
          await tx
            .update(deliveries)
            .set({
              status: "skipped",
              error: "The welcome email was turned off",
            })
            .where(
              and(
                eq(deliveries.sendId, sendId),
                inArray(deliveries.status, ["queued", "retry"]),
              ),
            );
        else if (before && before.delayDays !== input.delayDays)
          await tx
            .update(deliveries)
            .set({
              nextAttemptAt: sql`${deliveries.nextAttemptAt} + make_interval(days => ${input.delayDays - before.delayDays})`,
            })
            .where(
              and(
                eq(deliveries.sendId, sendId),
                eq(deliveries.status, "queued"),
              ),
            );
        await sending.prepareLinks(tx, sendId, content);
      });
      const [saved] = await read([id]);
      return saved as WelcomeEmail;
    },

    /** A test of the saved email to the admin and the test list. */
    async test(id: string, adminEmail: string) {
      const [row] = await db.select().from(emails).where(eq(emails.id, id));
      if (!row?.subject || !row.body.trim())
        throw new HTTPException(400, {
          message: "Write and save this email before sending a test.",
        });
      return sending.testContent(contentOf(row), adminEmail);
    },

    /** Registered with the audience: a new confirmation starts the welcome. */
    async confirmed(subscriber: { id: string; email: string; at: Date }) {
      try {
        await enrol("welcome", [subscriber], subscriber.at);
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A welcome email wasn't queued",
        );
      }
    },

    /**
     * Billing's listener: an organisation that goes from the free plan to a
     * paid one starts the paid welcome for its members who are confirmed
     * subscribers. After the webhook commits, and it never throws.
     */
    hooks: {
      planChanged: [
        async ({ organizationId, from, to, moved }, _tx, { afterCommit }) => {
          // A subscription moved from another platform (part C3) was paid
          // for there: no paid welcome, as an import emails nobody.
          if (moved || from.plan !== "free" || to.plan === "free") return;
          afterCommit(
            () =>
              void (async () => {
                try {
                  const people = await db
                    .select({ id: subscribers.id, email: subscribers.email })
                    .from(member)
                    .innerJoin(user, eq(user.id, member.userId))
                    .innerJoin(
                      subscribers,
                      eq(subscribers.email, sql`lower(${user.email})`),
                    )
                    .where(
                      and(
                        eq(member.organizationId, organizationId),
                        eq(subscribers.status, "confirmed"),
                      ),
                    );
                  await enrol("paid", people, now());
                } catch (error) {
                  logger.warn(
                    {
                      errorName: error instanceof Error ? error.name : "Error",
                    },
                    "A paid welcome email wasn't queued",
                  );
                }
              })(),
          );
        },
      ],
    } satisfies BillingHooks,

    /**
     * Welcome emails that couldn't go within two days of their time (sending
     * was paused or the server was down) are skipped, not sent late.
     */
    async skipLate() {
      const cutoff = new Date(now().getTime() - welcomeLateDays * dayMs);
      const skipped = await db
        .update(deliveries)
        .set({
          status: "skipped",
          error:
            "It couldn't go within two days of its time, so it wasn't sent late.",
        })
        .where(
          and(
            eq(deliveries.status, "queued"),
            sql`${deliveries.nextAttemptAt} < ${cutoff}`,
            sql`exists (select 1 from ${sends} s where s.id = ${deliveries.sendId} and s.kind = 'welcome')`,
          ),
        )
        .returning({ id: deliveries.id });
      return skipped.length;
    },
  };
}
export type Welcome = ReturnType<typeof createWelcome>;

/**
 * Billing's hooks for the paid welcome, for an app that makes billing
 * before the newsletter: they ask for the welcome when a plan changes.
 */
export const paidWelcomeHooks = (
  welcome: () => Pick<Welcome, "hooks"> | undefined,
): BillingHooks => ({
  planChanged: [
    async (event, tx, context) => {
      for (const listener of welcome()?.hooks.planChanged ?? [])
        await listener(event, tx, context);
    },
  ],
});
