/*
 * Subscriptions moved from elsewhere (PRD 100, part C3). A newsletter's
 * paid subscribers on Substack, Ghost or beehiiv pay through the creator's
 * own Stripe account, so their subscriptions are already here, billing at
 * their price; only nothing on the site knows whose they are.
 *
 * `match` reads Stripe for each customer an import names and says what
 * would happen: the subscription moves, or why it can't (no live
 * subscription, another address on the customer, a price that's on no plan,
 * already here). `record` keeps each one that moves as a claim, by address.
 *
 * A claim is linked once an account with its address is verified and
 * manages a workspace with nothing open to pay for: the server asks Stripe
 * to name that workspace in the subscription's metadata, and the
 * `customer.subscription.updated` that follows goes through the webhook
 * like any other, which links the customer and writes the subscription.
 * Nothing here writes `subscriptions` or `billing_customers`, and nothing is
 * charged. Accounts are tried when a workspace is made, when an address is
 * verified, after an import, and every 15 minutes (`sweep`).
 *
 * Stripe is never called inside a transaction. Taking a claim is one
 * conditional update, so two tries at once ask Stripe once.
 */
import {
  emptySubscriptionClaimCounts,
  formatPrice,
  isEntitled,
  type PaidPlanId,
  plans,
  prepaidCovers,
  type SubscriptionClaimCounts,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  like,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { describeError } from "../hooks/run.js";
import { type PlanPrices, planForPrice, planItem } from "./config.js";
import { payingWorkspace } from "./queries.js";
import type { BillingGateway, StripeCustomerSubscriptions } from "./stripe.js";

const { subscriptionClaims: claims } = schema;

/** What importing a paying subscriber would do with their subscription. */
export type ClaimMatch =
  | {
      kind: "moves";
      subscriptionId: string;
      plan: PaidPlanId;
      /** "£5.00 a month", as Stripe bills it. */
      price: string;
    }
  /** Already linked, or already waiting for its person. */
  | { kind: "here"; detail: string }
  /** Can't move: nothing to move, or it doesn't match. */
  | { kind: "unmatched"; detail: string };

/** Who claims: a verified account. */
export type Claimant = { id: string; email: string; emailVerified: boolean };

// A failed request is asked again after 15 minutes, doubling each time,
// and left after eight.
const retryMs = 15 * 60 * 1000;
const maxAttempts = 8;
// Checkout is held this long after asking Stripe, while its webhook comes.
const movingMs = 15 * 60 * 1000;
const sweepLimit = 50;

const chunks = <T>(items: readonly T[], size = 500) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );

function priceLabel(
  item: StripeCustomerSubscriptions["subscriptions"][number]["items"][number],
) {
  if (item.amount === null) return "a tiered price";
  const amount = formatPrice(item.amount, item.currency);
  return item.interval ? `${amount} a ${item.interval}` : amount;
}

export function createClaims(
  db: Database,
  {
    gateway,
    prices,
    logger,
    now = () => new Date(),
  }: {
    gateway: BillingGateway | null;
    prices: PlanPrices;
    logger: Pick<Logger, "warn">;
    now?: () => Date;
  },
) {
  const lookup = gateway?.liveSubscriptions?.bind(gateway);
  const claim = gateway?.claimSubscription?.bind(gateway);
  /** Billing is on and its gateway can read and tag subscriptions. */
  const available = Boolean(lookup && claim);

  /** What `match` says of each customer, given what's here already. */
  function verdict(
    email: string,
    customerId: string,
    customer: StripeCustomerSubscriptions | undefined,
    here: { claimed: Set<string>; linked: Set<string>; customers: Set<string> },
  ): ClaimMatch {
    if (here.customers.has(customerId))
      return {
        kind: "here",
        detail: "Already a customer of a workspace here: left as it is",
      };
    if (!customer)
      return {
        kind: "unmatched",
        detail: `Stripe has no live subscription for ${customerId} in this account: the free copy`,
      };
    if (customer.email && customer.email.toLowerCase() !== email)
      return {
        kind: "unmatched",
        detail: `${customerId} has another address in Stripe: not moved, the free copy`,
      };
    const paying = customer.subscriptions.filter((one) =>
      isEntitled(one.status),
    );
    const [subscription, ...more] = paying;
    if (!subscription) {
      const status = customer.subscriptions[0]?.status ?? "none";
      return {
        kind: "unmatched",
        detail: `${customerId}'s subscription isn't paying (${status.replaceAll("_", " ")}): the free copy`,
      };
    }
    if (more.length)
      return {
        kind: "unmatched",
        detail: `${customerId} has ${paying.length} live subscriptions: cancel the extra one in Stripe, then import again`,
      };
    if (here.linked.has(subscription.id))
      return {
        kind: "here",
        detail: "Already linked to a workspace: left as it is",
      };
    if (here.claimed.has(subscription.id))
      return {
        kind: "here",
        detail: "Imported before: links when they sign in",
      };
    const item = planItem(
      prices,
      subscription.items.map((each) => ({
        ...each,
        price: { id: each.priceId },
      })),
    );
    const plan = planForPrice(prices, item?.priceId);
    if (!item || !plan)
      return {
        kind: "unmatched",
        detail: `${customerId} pays on ${item?.priceId ?? "a price"}, which is on no plan: add it to the plan's STRIPE_PRICE_ setting after a comma, then import again`,
      };
    return {
      kind: "moves",
      subscriptionId: subscription.id,
      plan,
      price: `${priceLabel(item)} on ${plans[plan].name}`,
    };
  }

  type ClaimRow = typeof claims.$inferSelect;

  /** Waiting, or failed and due to be asked again. */
  const due = (at = now()) =>
    or(
      eq(claims.state, "waiting"),
      and(eq(claims.state, "failed"), lte(claims.nextAttemptAt, at)),
    );

  /**
   * The workspace a claim goes to: the one a plan checkout would bill (one
   * the person manages with nothing open), with no prepaid term that gives
   * the plan and no other Stripe customer.
   */
  async function workspaceFor(userId: string, claimed: ClaimRow) {
    const paying = await payingWorkspace(db, userId, null, {
      async fits(organizationId, { grant }) {
        // A prepaid term already gives it: paying for it too is twice.
        if (grant && prepaidCovers(grant.plan, claimed.plan as PaidPlanId))
          return false;
        // Another customer would leave its portal on the wrong account.
        const [customer] = await db
          .select({ id: schema.billingCustomers.stripeCustomerId })
          .from(schema.billingCustomers)
          .where(eq(schema.billingCustomers.organizationId, organizationId));
        return !customer || customer.id === claimed.stripeCustomerId;
      },
    });
    return paying.reason === null ? (paying.workspace?.id ?? null) : null;
  }

  /** Asks Stripe to name the workspace on one claim, once. */
  async function request(row: ClaimRow, userId: string) {
    if (!claim) return false;
    const at = now();
    const organizationId = await workspaceFor(userId, row);
    if (!organizationId) {
      // Nowhere to put it yet: the sweep's next turn goes to others first.
      await db
        .update(claims)
        .set({ nextAttemptAt: at })
        .where(and(eq(claims.id, row.id), eq(claims.state, "waiting")));
      return false;
    }
    const [taken] = await db
      .update(claims)
      .set({
        state: "requested",
        organizationId,
        userId,
        requestedAt: at,
        attempts: sql`${claims.attempts} + 1`,
        nextAttemptAt: null,
        lastError: null,
      })
      .where(and(eq(claims.id, row.id), due(at)))
      .returning({ attempts: claims.attempts });
    if (!taken) return false;
    try {
      await claim({
        subscriptionId: row.id,
        metadata: { organizationId, userId, movedFrom: row.source },
        idempotencyKey: `claim-${row.id}-${organizationId}`,
      });
      return true;
    } catch (error) {
      logger.warn(
        {
          provider: "stripe",
          subscriptionId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "A moved subscription couldn't be linked; it's tried again later",
      );
      await db
        .update(claims)
        .set({
          state: "failed",
          lastError: describeError(error),
          // Asked again later, doubling, until the last attempt.
          nextAttemptAt:
            taken.attempts < maxAttempts
              ? new Date(at.getTime() + retryMs * 2 ** (taken.attempts - 1))
              : null,
        })
        .where(eq(claims.id, row.id));
      return false;
    }
  }

  /** An address's due claims. */
  const dueFor = (email: string) =>
    db
      .select()
      .from(claims)
      .where(and(eq(claims.email, email), due()))
      .orderBy(asc(claims.createdAt));

  /**
   * Links a verified person's waiting subscriptions to a workspace they
   * manage. Never throws: an account or workspace change always stands.
   */
  async function attachFor(person: Claimant) {
    if (!available || !person.emailVerified) return 0;
    try {
      let linked = 0;
      for (const row of await dueFor(person.email.toLowerCase()))
        if (await request(row, person.id)) linked += 1;
      return linked;
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Moved subscriptions weren't checked for an account",
      );
      return 0;
    }
  }

  /**
   * Verified accounts that manage a workspace and have due claims (of one
   * import, or any): those never tried first, then the longest since, so a
   * few that can't be linked yet don't hold up the rest.
   */
  async function claimants(sourceId?: string) {
    const rows = await db
      .select({
        id: schema.user.id,
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
      })
      .from(claims)
      .innerJoin(
        schema.user,
        eq(sql`lower(${schema.user.email})`, claims.email),
      )
      .where(
        and(
          eq(schema.user.emailVerified, true),
          sourceId ? eq(claims.sourceId, sourceId) : undefined,
          due(),
          // Anyone else is tried when they make their workspace.
          sql`exists (select 1 from ${schema.member} where ${schema.member.userId} = ${schema.user.id} and ${schema.member.role} ~ '(^|,)(owner|admin)(,|$)')`,
        ),
      )
      .orderBy(
        sql`${claims.nextAttemptAt} asc nulls first`,
        asc(claims.createdAt),
      )
      .limit(sweepLimit);
    return [...new Map(rows.map((row) => [row.id, row])).values()];
  }

  /** Links the claimants' due subscriptions; how many were asked of Stripe. */
  async function attachAll(sourceId?: string) {
    let linked = 0;
    for (const person of await claimants(sourceId))
      linked += await attachFor(person);
    return linked;
  }

  let sweeping = false;

  return {
    /**
     * What would happen to each paying subscriber's subscription, by their
     * Stripe customer id. Null while billing is off. Reads Stripe; writes
     * nothing.
     */
    async match(
      people: ReadonlyArray<{ email: string; customerId: string }>,
    ): Promise<Map<string, ClaimMatch> | null> {
      if (!lookup || !available) return null;
      const ids = [...new Set(people.map((person) => person.customerId))];
      if (!ids.length) return new Map();
      let live: Map<string, StripeCustomerSubscriptions>;
      try {
        live = await lookup(ids);
      } catch (error) {
        logger.warn(
          {
            provider: "stripe",
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Stripe couldn't be read for an import's paid subscribers",
        );
        throw new HTTPException(502, {
          message:
            "Stripe couldn't be read to check the paid subscribers. Try again shortly.",
        });
      }
      const subscriptionIds = [...live.values()].flatMap((customer) =>
        customer.subscriptions.map((one) => one.id),
      );
      const here = {
        claimed: new Set<string>(),
        linked: new Set<string>(),
        customers: new Set<string>(),
      };
      const read = async (
        into: Set<string>,
        values: string[],
        query: (part: string[]) => Promise<{ id: string }[]>,
      ) => {
        for (const part of chunks(values))
          for (const row of await query(part)) into.add(row.id);
      };
      await Promise.all([
        read(here.claimed, subscriptionIds, (part) =>
          db
            .select({ id: claims.id })
            .from(claims)
            .where(inArray(claims.id, part)),
        ),
        read(here.linked, subscriptionIds, (part) =>
          db
            .select({ id: schema.subscriptions.id })
            .from(schema.subscriptions)
            .where(inArray(schema.subscriptions.id, part)),
        ),
        read(here.customers, ids, (part) =>
          db
            .select({ id: schema.billingCustomers.stripeCustomerId })
            .from(schema.billingCustomers)
            .where(inArray(schema.billingCustomers.stripeCustomerId, part)),
        ),
      ]);
      return new Map(
        people.map((person) => [
          person.customerId,
          verdict(
            person.email,
            person.customerId,
            live.get(person.customerId),
            here,
          ),
        ]),
      );
    },

    /** Keeps each subscription that moves, waiting for its person. Returns how many were new. */
    async record(
      rows: ReadonlyArray<{
        subscriptionId: string;
        customerId: string;
        email: string;
        plan: PaidPlanId;
      }>,
      from: { source: string; sourceId: string; actorId: string },
    ) {
      let added = 0;
      for (const part of chunks(rows)) {
        const inserted = await db
          .insert(claims)
          .values(
            part.map((row) => ({
              id: row.subscriptionId,
              stripeCustomerId: row.customerId,
              email: row.email.toLowerCase(),
              plan: row.plan,
              source: from.source,
              sourceId: from.sourceId,
              createdBy: from.actorId,
              createdAt: now(),
            })),
          )
          .onConflictDoNothing()
          .returning({ id: claims.id });
        added += inserted.length;
      }
      return added;
    },

    attachFor,

    /** Links an import's people who are here now, the first few; the sweep does the rest. */
    async attachSource(sourceId: string) {
      return available ? attachAll(sourceId) : 0;
    },

    /**
     * Every 15 minutes: waiting claims whose address now has a verified
     * account, and failed ones due again, a few at a time. Never throws.
     */
    async sweep() {
      if (!available || sweeping) return 0;
      sweeping = true;
      try {
        return await attachAll();
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "The moved subscriptions sweep failed",
        );
        return 0;
      } finally {
        sweeping = false;
      }
    },

    /**
     * A subscription asked for this workspace in the last few minutes that
     * the webhook hasn't written yet: checkout waits for it, so nobody pays
     * twice.
     */
    async moving(organizationId: string) {
      const [row] = await db
        .select({ id: claims.id })
        .from(claims)
        .leftJoin(schema.subscriptions, eq(schema.subscriptions.id, claims.id))
        .where(
          and(
            eq(claims.organizationId, organizationId),
            eq(claims.state, "requested"),
            sql`${claims.requestedAt} > ${new Date(now().getTime() - movingMs)}`,
            sql`${schema.subscriptions.id} is null`,
          ),
        )
        .limit(1);
      return Boolean(row);
    },

    /** Claims from a source ("newsletter-import:"), by where each stands. */
    async counts(sourcePrefix: string): Promise<SubscriptionClaimCounts> {
      const rows = await db
        .select({
          state: claims.state,
          linked: isNotNull(schema.subscriptions.id),
          count: sql<number>`count(*)::int`,
        })
        .from(claims)
        .leftJoin(schema.subscriptions, eq(schema.subscriptions.id, claims.id))
        .where(like(claims.source, `${sourcePrefix}%`))
        .groupBy(claims.state, isNotNull(schema.subscriptions.id));
      const counts = emptySubscriptionClaimCounts();
      for (const row of rows) {
        if (row.linked) counts.linked += row.count;
        else if (row.state === "requested") counts.requested += row.count;
        else if (row.state === "failed") counts.failed += row.count;
        else counts.waiting += row.count;
      }
      return counts;
    },
  };
}
export type Claims = ReturnType<typeof createClaims>;
