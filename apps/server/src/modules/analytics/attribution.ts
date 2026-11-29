import {
  type FirstTouch,
  referrerHostOf,
  referrerSource,
  utmKeys,
} from "@repo/contracts";
import { and, type Database, eq, isNull, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { BillingHooks } from "../billing/hooks.js";
import type { StoredEvent } from "./store.js";

// First touch (PRD 38): the page, referring site and campaign tags of a
// visitor's first stored page view, kept on the visitor and copied to the
// account it signs up as and to that account's organisation at its first
// payment. Attribution never fails the request, sign-up or webhook it rides on.

const { firstTouches } = schema;

/**
 * Where a visitor came from, as a referrer source ("google", "direct", ...):
 * its first touch, or on a first visit (the first touch is stored after the
 * page renders) the referrer the browser sent. Personalisation (PRD 49) and
 * contextual bandits (PRD 53) both decide by it, so they always agree.
 */
export async function visitorSource(
  db: Database,
  visitorId: string | null | undefined,
  referrer: string | null | undefined,
) {
  const [touch] = visitorId
    ? await db
        .select({ referrer: firstTouches.referrer })
        .from(firstTouches)
        .where(eq(firstTouches.visitorId, visitorId))
        .limit(1)
    : [];
  return referrerSource(
    referrerHostOf(touch ? touch.referrer : (referrer ?? null)),
  );
}

// Visitors already given a row by this process, so a page view from a known
// visitor doesn't reach the database. Cleared when it grows large.
const rememberLimit = 50_000;

function utmOf(event: StoredEvent) {
  const utm: Record<string, string> = {};
  for (const key of utmKeys) {
    const value = event.properties[key];
    // A tag holding an email address is personal data: drop it.
    if (typeof value === "string" && value.trim() && !value.includes("@"))
      utm[key] = value.trim();
  }
  return utm;
}

type Row = typeof firstTouches.$inferSelect;
const shape = (row: Row): FirstTouch => ({
  landingPath: row.landingPath,
  referrer: row.referrer,
  utm: row.utm,
  firstSeenAt: row.firstSeenAt.toISOString(),
  signedUpAt: row.signedUpAt?.toISOString() ?? null,
  paidAt: row.paidAt?.toISOString() ?? null,
});

export function createAttribution(
  db: Database,
  options: { logger?: Pick<Logger, "warn"> } = {},
) {
  const known = new Set<string>();
  const failed = (step: string, error: unknown) =>
    options.logger?.warn(
      { step, errorName: error instanceof Error ? error.name : "Error" },
      "First-touch attribution failed",
    );

  const hooks: BillingHooks = {
    invoicePaid: [
      // An organisation's first paid invoice takes the first touch of the
      // member who signed up through it (owners first). In a savepoint and
      // never throws: attribution must not fail a Stripe webhook.
      async (event, tx) => {
        if (event.amountPaid <= 0) return;
        try {
          await tx.transaction(async (savepoint) => {
            await savepoint.execute(sql`
              update first_touches set organization_id = ${event.organizationId},
                paid_at = ${event.paidAt}
              where visitor_id = (
                select f.visitor_id from first_touches f
                join member m on m.user_id = f.user_id
                where m.organization_id = ${event.organizationId}
                  and f.organization_id is null
                order by (m.role = 'owner') desc, m.created_at
                limit 1
              )
              and not exists (
                select 1 from first_touches
                where organization_id = ${event.organizationId}
              )`);
          });
        } catch (error) {
          failed("payment", error);
        }
      },
    ],
  };

  return {
    hooks,

    /**
     * Registered with the event store: a visitor's first page view becomes
     * its first touch. Later views change nothing, and someone already
     * signed in (a customer on a new browser) isn't a new arrival.
     */
    async recordEvent(event: StoredEvent) {
      if (
        event.name !== "page_viewed" ||
        !event.visitorId ||
        !event.path ||
        event.userId
      )
        return;
      if (known.has(event.visitorId)) return;
      await db
        .insert(firstTouches)
        .values({
          visitorId: event.visitorId,
          landingPath: event.path,
          referrer: event.referrer,
          utm: utmOf(event),
          firstSeenAt: event.occurredAt,
        })
        .onConflictDoNothing();
      if (known.size >= rememberLimit) known.clear();
      known.add(event.visitorId);
    },

    /** A new account takes the first touch of the visitor that signed up. */
    async recordSignup(userId: string, visitorId: string | null) {
      if (!visitorId) return;
      try {
        await db
          .update(firstTouches)
          .set({ userId, signedUpAt: new Date() })
          .where(
            and(
              eq(firstTouches.visitorId, visitorId),
              isNull(firstTouches.userId),
            ),
          );
      } catch (error) {
        failed("signup", error);
      }
    },

    async forUser(userId: string) {
      const [row] = await db
        .select()
        .from(firstTouches)
        .where(eq(firstTouches.userId, userId));
      return row ? shape(row) : null;
    },

    async forOrganization(organizationId: string) {
      const [row] = await db
        .select()
        .from(firstTouches)
        .where(eq(firstTouches.organizationId, organizationId));
      return row ? shape(row) : null;
    },
  };
}
export type Attribution = ReturnType<typeof createAttribution>;
