/*
 * The engine behind automations for people (PRD 123, part A), ticked every
 * minute by the server.
 *
 * Starting people: triggers are read from what the product already
 * records, each through a cursor in `job_runs`: the app event outbox
 * (sign-ups, plans, store orders, courses), newsletter confirmations,
 * community events that have ended, and (PRD 147, part C2) tickets issued
 * and checked in. A window is read, everyone it starts is
 * inserted (unique per automation, address and entry key, so reading a
 * window twice starts nobody twice), then the cursor moves by
 * compare-and-set. Each tick also reads the ten minutes before the cursor
 * again, for rows stamped before it but committed after it was read.
 * Inactivity is looked for once an hour (claimed in `job_runs`), in one
 * query for every automation, and a tag step starts the automations
 * waiting for its tag at once, three in a row at most. Abandoned store
 * checkouts (PRD 151) are read from `store_abandoned_checkouts`, which the
 * Stripe webhook fills only for people who may be emailed about them; each
 * starts its person once a week at most, they leave once they've bought,
 * and its emails carry the checkout's resume link and message (from
 * `deps.recovery`). Anything that happened before an automation was turned on
 * starts nobody, and only people whose address is confirmed start: an
 * account's verified email, a newsletter confirmation or a paid order's.
 *
 * Moving people on: a run's `due_at` is when to look at it next (now, or a
 * wait's end), so a restart loses nothing. Each tick claims due runs with
 * `for update skip locked` and a five-minute lease, renewed before each
 * step that does something, so one server moves each run; a server that
 * dies mid-run lets the lease lapse and another picks it up. Each step a
 * run takes is a unique row in `automation_flow_steps`, written before its
 * effect, so a step runs once even when a run is picked up again; an
 * email's row id is its idempotency key with the provider, and a provider
 * without idempotency keys never gets an email again that was cut off
 * mid-send. Nobody gets more than five automation emails a day. Conditions
 * are checked when someone starts and before each step: anyone who stops
 * matching leaves.
 *
 * Branches (part B): a branch checks its condition once, records the path
 * on its step row, and sends the run down that path's steps, then on to
 * the step after the branch (`flowPlaces` in the contracts). A run picked
 * up again reads the path back, so it never changes its mind.
 */
import { randomUUID } from "node:crypto";
import {
  type AppEventPayload,
  type FlowBranchCondition,
  type FlowBranchPath,
  type FlowCondition,
  type FlowLeafStep,
  type FlowStep,
  type FlowTrigger,
  type FlowTriggerType,
  flowConditionLabels,
  flowConditionSchema,
  flowEventText,
  flowPlaces,
  flowStepSchema,
  flowTriggerSchema,
  fromAddress,
  higherPlan,
  isPaymentFailing,
  isPersonCondition,
  type PeopleSegmentRules,
  type PlanId,
  personConditionText,
  plans,
  recoveryLimits,
  waitMs,
  waitText,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  lte,
  min,
  schema,
  sql,
} from "@repo/db";
import { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { leaveStepJob } from "../agent-jobs/service.js";
import { emailFailureRetryable, type SendEmail } from "../auth/email.js";
import { grantPlan, revokePlanGrants } from "../billing/plan-grants.js";
import { emailCardsFor } from "../email/cards.js";
import { type Transport, TransportError } from "../email/transport.js";
import { readSettings } from "../newsletter/service.js";
import { plansOf } from "../paywalls/access.js";
import { paidSince } from "../store/recovery.js";
import { flowEmailLinks, renderFlowEmail } from "./flow-mail.js";
import { matchPeople, segmentRules } from "./segment-match.js";

const {
  analyticsEvents,
  appEvents,
  automationFlowRuns: runs,
  automationFlowSteps: stepRows,
  automationFlows: flows,
  automationTags: tags,
  automationUnsubscribes: unsubscribes,
  communityEventRsvps,
  communityEvents,
  eventRegistrations,
  eventTickets,
  eventTicketTiers,
  storeOrders,
  courseEnrolments,
  jobRuns,
  member,
  newsletterSuppressions,
  peopleSegments,
  planGrants,
  storeAbandonedCheckouts: abandonedCheckouts,
  storeOrderItems,
  storeProducts,
  subscribers,
  subscriptions,
  user: users,
} = schema;

export const flowJobs = {
  outbox: "automations.flows.outbox",
  subscribers: "automations.flows.subscribers",
  events: "automations.flows.events",
  inactive: "automations.flows.inactive",
  abandoned: "automations.flows.abandoned",
  tickets: "automations.flows.tickets",
  checkIns: "automations.flows.check-ins",
} as const;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** Triggers are read this far behind the clock. */
const settleMs = 5_000;
/**
 * And this far before the cursor again, each tick: a row's time is when
 * it was written, but it's seen when its transaction commits, which can be
 * later. Starts are unique, so reading a row again starts nobody twice.
 */
const overlapMs = 10 * minute;
/** Rows read per window; ties at its end are read with it. */
const batch = 500;
/** Runs claimed at a time, and how long a claim holds. */
const runBatch = 100;
const leaseMs = 5 * minute;
/** An email or a note the provider was too busy for: tries in all. */
const maxTries = 3;
const retryMs = 5 * minute;
/** People who went quiet are looked for within this many days of it. */
const quietBand = 2 * day;
/** Automations a tag can start in a row, so two can't start each other forever. */
const tagHops = 3;
/** Days between two abandoned-checkout runs for one address (PRD 151). */
const checkoutRunDays = recoveryLimits.runDays;
/** Automation emails one address gets in a day, at most; the rest wait. */
const emailsPerDay = 5;
/** Plan grants an automation gave carry this before their order ids. */
const automationPrefix = "automation:";

export type RunContext = {
  trigger: FlowTriggerType;
  organizationId?: string;
  courseId?: string;
  orderId?: string;
  eventId?: string;
  /** How many automations in a row started each other by tags to get here. */
  hops?: number;
};

export type LiveFlow = {
  id: string;
  name: string;
  status: string;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  steps: FlowStep[];
  repeat: boolean;
  enabledAt: Date | null;
};

type FlowRow = typeof flows.$inferSelect;
type RunRow = typeof runs.$inferSelect;
type Person = {
  email: string;
  userId: string | null;
  name: string | null;
  /** When their account was made, for sign-ups. */
  joinedAt?: Date;
};

/** Something that happened, as the triggers see it. */
type Signal = {
  type: FlowTriggerType;
  at: Date;
  /** Its own key, which a repeating automation starts someone once per. */
  key: string;
  context: RunContext;
  people: () => Promise<Person[]>;
  /** A plan's move: from and to. */
  plan?: { from: string; to: string; changed: boolean };
  products?: string[];
  courseId?: string;
  tag?: string;
  /** The event a ticket is for (PRD 147, part C2). */
  eventId?: string;
};

const stepsSchema = z.array(flowStepSchema);
const conditionsSchema = z.array(flowConditionSchema);

/** A stored automation, read; null when what's stored no longer parses. */
export function readFlow(row: FlowRow): LiveFlow | null {
  const trigger = flowTriggerSchema.safeParse(row.trigger);
  const conditions = conditionsSchema.safeParse(row.conditions);
  const steps = stepsSchema.safeParse(row.steps);
  if (!trigger.success || !conditions.success || !steps.success) return null;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    trigger: trigger.data,
    conditions: conditions.data,
    steps: steps.data,
    repeat: row.repeat,
    enabledAt: row.enabledAt,
  };
}

/**
 * A condition in words: "Their plan is Free", "They're in the segment
 * Customers". `segment` is the segment's name, when it's about one.
 */
export function conditionText(
  condition: FlowBranchCondition,
  /** The segment's name, or the opened email's step ("Step 1"). */
  name?: string,
) {
  if (isPersonCondition(condition))
    return personConditionText(condition, {
      plan: (id) => plans[id as PlanId]?.name ?? id,
      product: (slug) => slug,
    });
  const label = flowConditionLabels[condition.type];
  switch (condition.type) {
    case "in_segment":
      return `${label} ${name ?? "that was deleted"}`;
    case "opened":
      return `${label} in ${name ?? "an earlier step"}`;
    case "did":
      return flowEventText(condition.event);
    default:
      return label;
  }
}

/** Whether a trigger fires on a signal. */
function fires(trigger: FlowTrigger, signal: Signal) {
  if (trigger.type !== signal.type) return false;
  switch (trigger.type) {
    case "bought":
    case "checkout_abandoned":
      return (
        trigger.product === null ||
        (signal.products ?? []).includes(trigger.product)
      );
    case "plan_started":
      // A move between paid plans starts only the automation for the new one.
      return trigger.plan === null
        ? !signal.plan?.changed
        : signal.plan?.to === trigger.plan;
    case "plan_cancelled":
      return trigger.plan === null || signal.plan?.from === trigger.plan;
    case "course_enrolled":
    case "course_finished":
      return trigger.courseId === null || signal.courseId === trigger.courseId;
    case "tag_added":
      return signal.tag === trigger.tag;
    case "ticket_bought":
    case "ticket_checked_in":
      return trigger.eventId === null || signal.eventId === trigger.eventId;
    case "plan_changed":
      return (
        (trigger.from === null || signal.plan?.from === trigger.from) &&
        (trigger.to === null || signal.plan?.to === trigger.to)
      );
    default:
      return true;
  }
}

const once = <T>(load: () => Promise<T>) => {
  let value: Promise<T> | null = null;
  return () => {
    value ??= load();
    return value;
  };
};

type StepResult =
  | { kind: "done" }
  | { kind: "retry"; at: Date }
  | { kind: "failed"; detail: string };

/** What an email step needs for a whole tick: the sender and its block. */
type EmailState =
  | { ready: true; sender: Transport; from: string; postalAddress: string }
  | { ready: false; reason: string };

/**
 * An abandoned checkout's email (PRD 151): its resume link, message block
 * and code, made once per step row (store/recovery.ts), or why it can't go.
 */
export type FlowRecovery = {
  prepare(input: {
    stepRowId: string;
    orderId: string;
    percentOff: number | null;
  }): Promise<
    | { url: string; message: string; code: string | null; note?: string }
    | { skip: string }
  >;
};

export type FlowEngineDeps = {
  /** The newsletter's provider, which automations' emails go through. */
  transport: () => Transport | null;
  /** Why the newsletter can't send now (no provider, a pause), or null. */
  block: () => Promise<string | null>;
  /** Account mail, for notes to the admins; null when it isn't set up. */
  sendEmail: SendEmail | null;
  origin: string;
  siteName: string;
  secret: string;
  /** Abandoned checkouts' links; without it their emails don't go. */
  recovery?: FlowRecovery;
  logger?: Pick<Logger, "info" | "warn">;
  now?: () => Date;
};

export type FlowTick = { started: number; moved: number };

export function createFlowEngine(db: Database, deps: FlowEngineDeps) {
  const now = deps.now ?? (() => new Date());
  const origin = deps.origin.replace(/\/+$/, "");

  async function liveFlows() {
    const rows = await db.select().from(flows).where(eq(flows.status, "on"));
    return rows.map(readFlow).filter((flow): flow is LiveFlow => flow !== null);
  }

  /* Who someone is ------------------------------------------------------ */

  /** Accounts by id, with a confirmed address and not banned. */
  async function peopleByIds(ids: string[]): Promise<Person[]> {
    if (!ids.length) return [];
    return db
      .select({
        email: users.email,
        userId: users.id,
        name: users.name,
        joinedAt: users.createdAt,
      })
      .from(users)
      .where(
        and(
          inArray(users.id, ids),
          eq(users.banned, false),
          eq(users.emailVerified, true),
        ),
      );
  }

  async function personByEmail(email: string): Promise<Person> {
    const [found] = await db
      .select({ userId: users.id, name: users.name })
      .from(users)
      .where(sql`lower(${users.email}) = ${email.toLowerCase()}`)
      .limit(1);
    return { email, userId: found?.userId ?? null, name: found?.name ?? null };
  }

  /** An organisation's owners: who a plan's automations are for. */
  async function owners(organizationId: string): Promise<Person[]> {
    return db
      .select({ email: users.email, userId: users.id, name: users.name })
      .from(member)
      .innerJoin(users, eq(users.id, member.userId))
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.role, "owner"),
          eq(users.banned, false),
          eq(users.emailVerified, true),
        ),
      );
  }

  /* Conditions ---------------------------------------------------------- */

  type Checked = Pick<RunRow, "email" | "userId" | "context"> & {
    /** The run, once there is one: what "opened" looks in. */
    id?: string;
  };

  /** Their best plan, as the engine's clock reads their account's. */
  /** Their best plan, read once for a check however many rules ask. */
  const planOf = (run: Checked) => {
    const best = once(async () =>
      (run.userId ? await plansOf(db, run.userId, now()) : []).reduce<PlanId>(
        higherPlan,
        "free",
      ),
    );
    return async (emails: string[]) => {
      const plan = await best();
      return new Map(emails.map((email) => [email, plan]));
    };
  };

  /** The organisations a payment check looks at: the trigger's, else those they own. */
  async function organizationsOf(run: Checked) {
    const context = run.context as RunContext;
    if (context.organizationId) return [context.organizationId];
    if (!run.userId) return [];
    // The ones they own: a member who isn't an owner can't change the card.
    const rows = await db
      .select({ id: member.organizationId })
      .from(member)
      .where(and(eq(member.userId, run.userId), eq(member.role, "owner")));
    return rows.map((row) => row.id);
  }

  async function holds(
    condition: FlowBranchCondition,
    run: Checked,
  ): Promise<boolean> {
    const context = run.context as RunContext;
    if (isPersonCondition(condition) || condition.type === "in_segment") {
      const rules: PeopleSegmentRules = isPersonCondition(condition)
        ? { match: "all", conditions: [condition] }
        : await segmentRules(db, condition.segmentId);
      const matched = await matchPeople(db, rules, [run.email], {
        plans: planOf(run),
        now: now(),
      });
      return matched.size > 0;
    }
    switch (condition.type) {
      // Billing's own rule (`isPaymentFailing`): Stripe is retrying, or gave
      // up and left it unpaid.
      case "payment_overdue": {
        const organizations = await organizationsOf(run);
        if (!organizations.length) return false;
        const found = await db
          .select({
            status: subscriptions.status,
            paymentFailedAt: subscriptions.paymentFailedAt,
          })
          .from(subscriptions)
          .where(inArray(subscriptions.organizationId, organizations));
        return found.some(isPaymentFailing);
      }
      case "opened": {
        if (!run.id) return false;
        const [found] = await db
          .select({ id: stepRows.id })
          .from(stepRows)
          .where(
            and(
              eq(stepRows.runId, run.id),
              eq(stepRows.stepId, condition.stepId),
              isNotNull(stepRows.openedAt),
            ),
          )
          .limit(1);
        return !!found;
      }
      // Their account's events, as long as analytics keeps them (400 days).
      case "did": {
        if (!run.userId) return false;
        // Finishing onboarding is on the account too, so someone who said
        // no to analytics still counts.
        if (condition.event === "onboarding_completed") {
          const [account] = await db
            .select({ onboardedAt: users.onboardedAt })
            .from(users)
            .where(eq(users.id, run.userId))
            .limit(1);
          if (account?.onboardedAt) return true;
        }
        const [found] = await db
          .select({ id: analyticsEvents.id })
          .from(analyticsEvents)
          .where(
            and(
              eq(analyticsEvents.userId, run.userId),
              eq(analyticsEvents.name, condition.event),
            ),
          )
          .limit(1);
        return !!found;
      }
      case "course_unfinished": {
        if (!run.userId) return false;
        const courseId = condition.courseId ?? context.courseId ?? null;
        const [found] = await db
          .select({ id: courseEnrolments.id })
          .from(courseEnrolments)
          .where(
            and(
              eq(courseEnrolments.userId, run.userId),
              isNull(courseEnrolments.completedAt),
              courseId ? eq(courseEnrolments.courseId, courseId) : undefined,
            ),
          )
          .limit(1);
        return !!found;
      }
    }
  }

  /** A condition in words, with its segment's or email's name. */
  async function describe(condition: FlowBranchCondition, flow?: LiveFlow) {
    if (condition.type === "opened")
      return conditionText(
        condition,
        flow && flowPlaces(flow.steps).get(condition.stepId)?.name,
      );
    if (condition.type !== "in_segment") return conditionText(condition);
    const [found] = await db
      .select({ name: peopleSegments.name })
      .from(peopleSegments)
      .where(eq(peopleSegments.id, condition.segmentId));
    return conditionText(condition, found?.name);
  }

  /**
   * An abandoned checkout's person who has bought since (PRD 151): an
   * order by their address, or from that cart, paid after it.
   */
  async function boughtSince(run: Checked) {
    const context = run.context as RunContext;
    if (context.trigger !== "checkout_abandoned" || !context.orderId)
      return false;
    return paidSince(db, run.email, context.orderId);
  }

  /** The first condition someone doesn't meet, in words; null if none. */
  async function unmet(flow: LiveFlow, run: Checked) {
    if (await boughtSince(run)) return "They've bought from the store since";
    for (const condition of flow.conditions)
      if (!(await holds(condition, run))) return describe(condition);
    return null;
  }

  /* Starting people ----------------------------------------------------- */

  /** Starts someone on an automation; true when they started now. */
  async function enrol(
    flow: LiveFlow,
    person: Person,
    signal: Pick<Signal, "at" | "key" | "context">,
  ) {
    if (!flow.enabledAt || signal.at < flow.enabledAt) return false;
    const signUp = signal.context.trigger === "signed_up";
    // An account made before it was on started before it, whenever it's
    // confirmed.
    if (signUp && person.joinedAt && person.joinedAt < flow.enabledAt)
      return false;
    const email = person.email.trim().toLowerCase();
    const first = flow.steps[0];
    if (!email.includes("@") || !first) return false;
    const entryKey = flow.repeat ? signal.key : "once";
    // Read again (a window's overlap, a sign-up recorded twice): no need to
    // look at their conditions.
    const [before] = await db
      .select({ id: runs.id })
      .from(runs)
      .where(
        and(
          eq(runs.flowId, flow.id),
          eq(runs.email, email),
          eq(runs.entryKey, entryKey),
        ),
      )
      .limit(1);
    if (before) return false;
    // An account signs up once, whatever its address is now.
    if (signUp && person.userId) {
      const [theirs] = await db
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.flowId, flow.id), eq(runs.userId, person.userId)))
        .limit(1);
      if (theirs) return false;
    }
    // An abandoned checkout starts its person once a week at most, in all
    // its automations together (PRD 151).
    if (signal.context.trigger === "checkout_abandoned") {
      const since = new Date(now().getTime() - checkoutRunDays * day);
      const [recent] = await db
        .select({ id: runs.id })
        .from(runs)
        .where(
          and(
            eq(runs.email, email),
            sql`${runs.context}->>'trigger' = 'checkout_abandoned'`,
            gt(runs.startedAt, since),
          ),
        )
        .limit(1);
      if (recent) return false;
    }
    const run = { email, userId: person.userId, context: signal.context };
    if (await unmet(flow, run)) return false;
    const at = now().toISOString();
    // Only while it's on: this tick read it as on, but an admin may have
    // turned it off since, and an agent may have changed it after that.
    // One run per entry key, and one active run per person.
    const made = await db.execute<{ id: string }>(sql`
      insert into automation_flow_runs (id, flow_id, email, user_id, name,
        context, entry_key, status, step_id, step_started_at, due_at,
        started_at)
      select ${randomUUID()}, ${flow.id}, ${email}, ${person.userId},
        ${person.name}, ${JSON.stringify(signal.context)}::jsonb, ${entryKey},
        'active', ${first.id}, ${at}, ${at}, ${at}
      where exists (
        select 1 from automation_flows
        where id = ${flow.id} and status = 'on'
      )
      on conflict do nothing
      returning id
    `);
    return made.rows.length > 0;
  }

  async function start(signals: Signal[], live: LiveFlow[]) {
    let started = 0;
    for (const signal of signals)
      for (const flow of live) {
        if (!fires(flow.trigger, signal)) continue;
        for (const person of await signal.people())
          if (await enrol(flow, person, signal)) started++;
      }
    return started;
  }

  /**
   * Reads one source's window past its cursor, then moves the cursor by
   * compare-and-set. The first tick starts the cursor at now: old events
   * start nobody.
   */
  async function advance(
    job: string,
    at: Date,
    read: (after: Date, until: Date) => Promise<{ end: Date; started: number }>,
  ) {
    const until = new Date(at.getTime() - settleMs);
    const [cursor] = await db
      .select({ at: jobRuns.lastRunAt })
      .from(jobRuns)
      .where(eq(jobRuns.name, job));
    if (!cursor) {
      await db
        .insert(jobRuns)
        .values({ name: job, lastRunAt: until })
        .onConflictDoNothing();
      return 0;
    }
    if (until <= cursor.at) return 0;
    let started = 0;
    // The overlap: rows that committed late, behind the cursor.
    let from = new Date(cursor.at.getTime() - overlapMs);
    while (from < cursor.at) {
      const late = await read(from, cursor.at);
      started += late.started;
      if (late.end <= from) break;
      from = late.end;
    }
    const fresh = await read(cursor.at, until);
    await db
      .update(jobRuns)
      .set({ lastRunAt: fresh.end })
      .where(and(eq(jobRuns.name, job), eq(jobRuns.lastRunAt, cursor.at)));
    return started + fresh.started;
  }

  const wants = (live: LiveFlow[], types: FlowTriggerType[]) =>
    live.filter((flow) => types.includes(flow.trigger.type));

  const outboxNames = [
    "user.signed_up",
    "user.email_verified",
    "subscription.started",
    "subscription.changed",
    "subscription.cancelled",
    "payment.failed",
    "order.paid",
    "course.enrolled",
    "course.completed",
  ];
  const outboxTypes: FlowTriggerType[] = [
    "signed_up",
    "plan_started",
    "plan_cancelled",
    "plan_changed",
    "payment_failed",
    "bought",
    "course_enrolled",
    "course_finished",
  ];

  /**
   * What an outbox row sets off. A change of plan is two signals: the
   * start or end of a paid plan, and the change itself.
   */
  function signalsOf(row: typeof appEvents.$inferSelect): Signal[] {
    const signal = signalOf(row);
    if (!signal?.plan) return signal ? [signal] : [];
    return [
      signal,
      {
        ...signal,
        type: "plan_changed",
        context: { ...signal.context, trigger: "plan_changed" },
      },
    ];
  }

  function signalOf(row: typeof appEvents.$inferSelect): Signal | null {
    const base = { at: row.occurredAt, key: `event:${row.id}` };
    switch (row.name) {
      // Signing up starts someone once their address is confirmed: at once
      // for a Google or GitHub sign-up, else when they open the link.
      case "user.signed_up":
      case "user.email_verified": {
        const { user } = row.payload as AppEventPayload<"user.email_verified">;
        if (
          row.name === "user.signed_up" &&
          !(row.payload as AppEventPayload<"user.signed_up">).user.emailVerified
        )
          return null;
        return {
          ...base,
          key: `signed-up:${user.id}`,
          type: "signed_up",
          context: { trigger: "signed_up" },
          people: once(() => peopleByIds([user.id])),
        };
      }
      case "subscription.started":
      case "subscription.changed":
      case "subscription.cancelled": {
        const payload = row.payload as AppEventPayload<"subscription.started">;
        const changed = row.name === "subscription.changed";
        if (changed && payload.from.plan === payload.to.plan) return null;
        const type =
          row.name === "subscription.cancelled"
            ? "plan_cancelled"
            : "plan_started";
        const organizationId = payload.organization.id;
        return {
          ...base,
          type,
          context: { trigger: type, organizationId },
          plan: { from: payload.from.plan, to: payload.to.plan, changed },
          people: once(() => owners(organizationId)),
        };
      }
      // Stripe couldn't take a payment: the organisation's owners. Its own
      // retries each set it off again (a repeating automation runs once at
      // a time per person).
      case "payment.failed": {
        const { organization } =
          row.payload as AppEventPayload<"payment.failed">;
        return {
          ...base,
          type: "payment_failed",
          context: {
            trigger: "payment_failed",
            organizationId: organization.id,
          },
          people: once(() => owners(organization.id)),
        };
      }
      case "order.paid": {
        const { order, customer } =
          row.payload as AppEventPayload<"order.paid">;
        if (!order.email) return null;
        const email = order.email;
        return {
          ...base,
          type: "bought",
          context: { trigger: "bought", orderId: order.id },
          products: order.items
            .map((item) => item.slug)
            .filter((slug): slug is string => !!slug),
          people: async () => [
            {
              email,
              userId: customer.userId,
              name: customer.name,
            },
          ],
        };
      }
      case "course.enrolled":
      case "course.completed": {
        const { course, user } =
          row.payload as AppEventPayload<"course.enrolled">;
        const type =
          row.name === "course.enrolled"
            ? "course_enrolled"
            : "course_finished";
        return {
          ...base,
          type,
          context: { trigger: type, courseId: course.id },
          courseId: course.id,
          people: once(() => peopleByIds([user.id])),
        };
      }
      default:
        return null;
    }
  }

  /**
   * The end of a window: the time of its 500th row, or `until`. Rows tied
   * with it are read with it, so the next window misses none.
   */
  const windowEnd = (last: { at: Date | null } | undefined, until: Date) =>
    last?.at ?? until;

  async function fromOutbox(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, outboxTypes);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(appEvents.occurredAt, after),
        lte(appEvents.occurredAt, end),
        eq(appEvents.test, false),
        inArray(appEvents.name, outboxNames),
      );
    const [last] = await db
      .select({ at: appEvents.occurredAt })
      .from(appEvents)
      .where(inWindow(until))
      .orderBy(asc(appEvents.occurredAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const rows = await db
      .select()
      .from(appEvents)
      .where(inWindow(end))
      .orderBy(asc(appEvents.occurredAt), asc(appEvents.id));
    return { end, started: await start(rows.flatMap(signalsOf), listening) };
  }

  async function fromSubscribers(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, ["subscribed"]);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(subscribers.confirmedAt, after),
        lte(subscribers.confirmedAt, end),
        eq(subscribers.status, "confirmed"),
      );
    const [last] = await db
      .select({ at: subscribers.confirmedAt })
      .from(subscribers)
      .where(inWindow(until))
      .orderBy(asc(subscribers.confirmedAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const rows = await db
      .select({ email: subscribers.email, at: subscribers.confirmedAt })
      .from(subscribers)
      .where(inWindow(end))
      .orderBy(asc(subscribers.confirmedAt));
    const signals: Signal[] = rows.flatMap((row) =>
      row.at
        ? [
            {
              type: "subscribed" as const,
              at: row.at,
              key: `subscribed:${row.at.toISOString()}`,
              context: { trigger: "subscribed" as const },
              people: once(async () => [await personByEmail(row.email)]),
            },
          ]
        : [],
    );
    return { end, started: await start(signals, listening) };
  }

  /**
   * A ticket's address counts as confirmed (PRD 147, part C2) when it's
   * the verified email of the account that bought it (signed in for a free
   * ticket, or on its paid order), the email Stripe took for its paid
   * order, or its holder was let in at the door with it. Any account's
   * email isn't enough: anyone can type a member's address for a free
   * ticket, signed in or not. The rest are confirmed at the door.
   */
  const confirmedTicket = sql`(
    ${eventTickets.checkedInAt} is not null
    or exists (
      select 1 from ${users} u
      left join ${storeOrders} bo on bo.id = ${eventTickets.orderId}
      where u.id = coalesce(${eventTickets.buyerUserId}, bo.user_id)
        and lower(u.email) = lower(${eventTickets.email})
        and u.email_verified and u.banned is not true
    )
    or exists (
      select 1 from ${storeOrders} o
      where o.id = ${eventTickets.orderId}
        and o.stripe_session_id is not null
        and lower(o.email) = lower(${eventTickets.email})
    )
  )`;

  const holder = async (row: { email: string; name: string }) => {
    const person = await personByEmail(row.email.toLowerCase());
    return { ...person, name: person.name ?? row.name };
  };

  /**
   * "Buys a ticket" (PRD 147, part C2): tickets that became valid in the
   * window (paid, free, approved or sold at the door), once per holder per
   * event, however many tickets they hold.
   */
  async function fromTickets(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, ["ticket_bought"]);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(eventTickets.issuedAt, after),
        lte(eventTickets.issuedAt, end),
        eq(eventTickets.status, "valid"),
        confirmedTicket,
      );
    const [last] = await db
      .select({ at: eventTickets.issuedAt })
      .from(eventTickets)
      .where(inWindow(until))
      .orderBy(asc(eventTickets.issuedAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const rows = await db
      .select({
        eventId: eventTickets.eventId,
        email: eventTickets.email,
        name: eventTickets.name,
        at: eventTickets.issuedAt,
      })
      .from(eventTickets)
      .where(inWindow(end))
      .orderBy(asc(eventTickets.issuedAt));
    const signals: Signal[] = rows.flatMap((row) =>
      row.at
        ? [
            {
              type: "ticket_bought" as const,
              at: row.at,
              key: `ticket-bought:${row.eventId}`,
              context: {
                trigger: "ticket_bought" as const,
                eventId: row.eventId,
              },
              eventId: row.eventId,
              people: once(async () => [await holder(row)]),
            },
          ]
        : [],
    );
    return { end, started: await start(signals, listening) };
  }

  /**
   * "Checks in" and, for a ticketed event, "Attends an event" (PRD 147,
   * part C2): check-ins the server recorded in the window, a scan kept
   * offline included when it arrives. Once per holder per event.
   */
  async function fromCheckIns(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, ["ticket_checked_in", "event_attended"]);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(eventTickets.checkInRecordedAt, after),
        lte(eventTickets.checkInRecordedAt, end),
        eq(eventTickets.status, "valid"),
        isNotNull(eventTickets.checkedInAt),
      );
    const [last] = await db
      .select({ at: eventTickets.checkInRecordedAt })
      .from(eventTickets)
      .where(inWindow(until))
      .orderBy(asc(eventTickets.checkInRecordedAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const rows = await db
      .select({
        eventId: eventTickets.eventId,
        email: eventTickets.email,
        name: eventTickets.name,
        at: eventTickets.checkInRecordedAt,
      })
      .from(eventTickets)
      .where(inWindow(end))
      .orderBy(asc(eventTickets.checkInRecordedAt));
    const signals: Signal[] = rows.flatMap((row) => {
      if (!row.at) return [];
      const people = once(async () => [await holder(row)]);
      return [
        {
          type: "ticket_checked_in" as const,
          at: row.at,
          key: `ticket-checked-in:${row.eventId}`,
          context: {
            trigger: "ticket_checked_in" as const,
            eventId: row.eventId,
          },
          eventId: row.eventId,
          people,
        },
        {
          type: "event_attended" as const,
          at: row.at,
          key: `event-attended:${row.eventId}`,
          context: { trigger: "event_attended" as const, eventId: row.eventId },
          people,
        },
      ];
    });
    return { end, started: await start(signals, listening) };
  }

  async function fromEvents(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, ["event_attended"]);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(communityEvents.endsAt, after),
        lte(communityEvents.endsAt, end),
        isNull(communityEvents.cancelledAt),
        isNotNull(communityEvents.publishedAt),
      );
    const [last] = await db
      .select({ at: communityEvents.endsAt })
      .from(communityEvents)
      .where(inWindow(until))
      .orderBy(asc(communityEvents.endsAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const ended = await db
      .select({ id: communityEvents.id, endsAt: communityEvents.endsAt })
      .from(communityEvents)
      .where(inWindow(end))
      .orderBy(asc(communityEvents.endsAt));
    // A ticketed event (PRD 147, part C2) is attended at its door: its
    // check-ins start people as they're scanned (fromCheckIns). One whose
    // door let nobody in (it didn't scan) starts its holders at the end.
    const ticketed = ended.length
      ? await db
          .selectDistinct({
            eventId: eventTicketTiers.eventId,
            scanned: sql<boolean>`exists (
              select 1 from ${eventTickets} t
              where t.event_id = ${eventTicketTiers.eventId}
                and t.checked_in_at is not null
            )`,
          })
          .from(eventTicketTiers)
          .where(
            inArray(
              eventTicketTiers.eventId,
              ended.map((event) => event.id),
            ),
          )
      : [];
    const scanned = new Set(
      ticketed.filter((row) => row.scanned).map((row) => row.eventId),
    );
    const sells = new Set(ticketed.map((row) => row.eventId));
    const signals: Signal[] = ended
      .filter((event) => !scanned.has(event.id))
      .map((event) => ({
        type: "event_attended",
        at: event.endsAt,
        key: `event-attended:${event.id}`,
        context: { trigger: "event_attended", eventId: event.id },
        people: once(async () => {
          // Holders of its valid tickets, at a ticketed event nobody was
          // scanned in at, whose address is confirmed.
          const holders = sells.has(event.id)
            ? await Promise.all(
                (
                  await db
                    .select({
                      email: sql<string>`lower(${eventTickets.email})`,
                      name: sql<string>`min(${eventTickets.name})`,
                    })
                    .from(eventTickets)
                    .where(
                      and(
                        eq(eventTickets.eventId, event.id),
                        eq(eventTickets.status, "valid"),
                        confirmedTicket,
                      ),
                    )
                    .groupBy(sql`lower(${eventTickets.email})`)
                ).map(holder),
              )
            : [];
          // Members who answered going and (PRD 147) members who registered
          // with their account's email.
          const [going, registered] = await Promise.all([
            db
              .select({ userId: communityEventRsvps.userId })
              .from(communityEventRsvps)
              .where(
                and(
                  eq(communityEventRsvps.eventId, event.id),
                  eq(communityEventRsvps.status, "going"),
                ),
              ),
            db
              .select({ userId: eventRegistrations.userId })
              .from(eventRegistrations)
              .where(
                and(
                  eq(eventRegistrations.eventId, event.id),
                  eq(eventRegistrations.status, "going"),
                  isNotNull(eventRegistrations.userId),
                ),
              ),
          ]);
          const members = await peopleByIds([
            ...new Set(
              [...going, ...registered].flatMap((row) =>
                row.userId ? [row.userId] : [],
              ),
            ),
          ]);
          const seen = new Set(holders.map((person) => person.email));
          return [
            ...holders,
            ...members.filter(
              (person) => !seen.has(person.email.toLowerCase()),
            ),
          ];
        }),
      }));
    return { end, started: await start(signals, listening) };
  }

  /**
   * Abandoned store checkouts (PRD 151), as the webhook kept them: only
   * people who may be emailed about them are there. Each is its own entry,
   * with its order's products for a trigger that names one.
   */
  async function fromAbandoned(live: LiveFlow[], after: Date, until: Date) {
    const listening = wants(live, ["checkout_abandoned"]);
    if (!listening.length) return { end: until, started: 0 };
    const inWindow = (end: Date) =>
      and(
        gt(abandonedCheckouts.createdAt, after),
        lte(abandonedCheckouts.createdAt, end),
      );
    const [last] = await db
      .select({ at: abandonedCheckouts.createdAt })
      .from(abandonedCheckouts)
      .where(inWindow(until))
      .orderBy(asc(abandonedCheckouts.createdAt))
      .offset(batch - 1)
      .limit(1);
    const end = windowEnd(last, until);
    const rows = await db
      .select()
      .from(abandonedCheckouts)
      .where(inWindow(end))
      .orderBy(asc(abandonedCheckouts.createdAt));
    const sold = rows.length
      ? await db
          .select({
            orderId: storeOrderItems.orderId,
            slug: storeProducts.slug,
          })
          .from(storeOrderItems)
          .innerJoin(
            storeProducts,
            eq(storeProducts.id, storeOrderItems.productId),
          )
          .where(
            inArray(
              storeOrderItems.orderId,
              rows.map((row) => row.orderId),
            ),
          )
      : [];
    const signals: Signal[] = rows.map((row) => ({
      type: "checkout_abandoned",
      at: row.createdAt,
      key: `checkout-abandoned:${row.orderId}`,
      context: { trigger: "checkout_abandoned", orderId: row.orderId },
      products: sold
        .filter((each) => each.orderId === row.orderId)
        .map((each) => each.slug),
      people: once(async () => [await personByEmail(row.email)]),
    }));
    return { end, started: await start(signals, listening) };
  }

  /**
   * Once an hour (claimed in job_runs), each inactivity automation starts
   * the people whose last visit or sign-in passed its days in the last two
   * days. Their last sign-in is their session's, their last visit their
   * newest analytics event. One query finds them for every automation:
   * when each person was last seen is worked out once, then matched
   * against each automation's two days, a thousand at most for each.
   */
  async function fromInactivity(live: LiveFlow[], at: Date) {
    const listening = wants(live, ["inactive"]).flatMap((flow) =>
      flow.trigger.type === "inactive"
        ? [{ flow, quietFor: flow.trigger.days * day }]
        : [],
    );
    if (!listening.length) return 0;
    const [claimed] = await db
      .insert(jobRuns)
      .values({ name: flowJobs.inactive, lastRunAt: at })
      .onConflictDoUpdate({
        target: jobRuns.name,
        set: { lastRunAt: at },
        setWhere: sql`${jobRuns.lastRunAt} < ${new Date(at.getTime() - hour).toISOString()}`,
      })
      .returning({ name: jobRuns.name });
    if (!claimed) return 0;
    const bands = listening.map(({ flow, quietFor }) => {
      const to = new Date(at.getTime() - quietFor);
      return sql`(${flow.id}, ${new Date(to.getTime() - quietBand).toISOString()}::timestamptz, ${to.toISOString()}::timestamptz)`;
    });
    const quiet = await db.execute<{
      flow_id: string;
      id: string;
      email: string;
      name: string;
      seen: string;
    }>(sql`
      with bands (flow_id, from_at, to_at) as (values ${sql.join(bands, sql`, `)}),
      seen as (
        select u.id, u.email, u.name, greatest(
          u.created_at,
          (select max(s.updated_at) from session s where s.user_id = u.id),
          (select max(a.occurred_at) from analytics_events a where a.user_id = u.id)
        ) as at
        from "user" u
        where u.banned = false and u.email_verified = true
      ),
      matched as (
        select b.flow_id, s.id, s.email, s.name, s.at as seen,
          row_number() over (partition by b.flow_id order by s.at) as n
        from seen s
        join bands b on s.at > b.from_at and s.at <= b.to_at
      )
      select flow_id, id, email, name, seen from matched
      where n <= 1000
      order by flow_id, seen
    `);
    const byFlow = new Map(listening.map((each) => [each.flow.id, each]));
    let started = 0;
    for (const row of quiet.rows) {
      const listener = byFlow.get(row.flow_id);
      if (!listener) continue;
      const seen = new Date(row.seen);
      if (
        await enrol(
          listener.flow,
          { email: row.email, userId: row.id, name: row.name },
          {
            at: new Date(seen.getTime() + listener.quietFor),
            key: `inactive:${seen.toISOString()}`,
            context: { trigger: "inactive" },
          },
        )
      )
        started++;
    }
    return started;
  }

  /**
   * A tag step added a tag: the automations waiting for it start them,
   * unless tags have started three in a row to get here. How many it
   * didn't start for that.
   */
  async function tagAdded(run: RunRow, tag: string, at: Date) {
    const live = (await liveFlows()).filter(
      (flow) => flow.trigger.type === "tag_added" && flow.trigger.tag === tag,
    );
    const hops = ((run.context as RunContext).hops ?? 0) + 1;
    if (hops > tagHops) return live.length;
    for (const flow of live)
      await enrol(
        flow,
        { email: run.email, userId: run.userId, name: run.name },
        {
          at,
          key: `tag:${tag}:${at.toISOString()}`,
          context: { trigger: "tag_added", hops },
        },
      );
    return 0;
  }

  /* Steps --------------------------------------------------------------- */

  /**
   * The step's row for this run, made now (`fresh`) or found from before:
   * a run picked up again after a restart or a lapsed lease.
   */
  async function claimStep(run: RunRow, step: FlowStep) {
    const [made] = await db
      .insert(stepRows)
      .values({
        id: randomUUID(),
        runId: run.id,
        flowId: run.flowId,
        stepId: step.id,
        outcome: "sending",
        email: run.email,
      })
      .onConflictDoNothing()
      .returning();
    if (made) return { row: made, fresh: true };
    const [found] = await db
      .select()
      .from(stepRows)
      .where(and(eq(stepRows.runId, run.id), eq(stepRows.stepId, step.id)));
    return found ? { row: found, fresh: false } : null;
  }

  async function settle(
    rowId: string,
    outcome: "done" | "sent" | "skipped" | "failed" | "retry",
    detail: string,
    extra: { tries?: number; sentAt?: Date; path?: FlowBranchPath } = {},
  ) {
    await db
      .update(stepRows)
      .set({ outcome, detail, updatedAt: now(), ...extra })
      .where(eq(stepRows.id, rowId));
  }

  /** A failure the provider may get past: tried again, three times in all. */
  async function tryAgain(
    row: typeof stepRows.$inferSelect,
    detail: string,
    retry: boolean,
  ): Promise<StepResult> {
    const tries = row.tries + 1;
    if (retry && tries < maxTries) {
      await settle(row.id, "retry", detail, { tries });
      return {
        kind: "retry",
        at: new Date(now().getTime() + retryMs * 2 ** (tries - 1)),
      };
    }
    await settle(row.id, "failed", detail, { tries });
    return { kind: "failed", detail };
  }

  /** Whether an abandoned checkout's person ticked Stripe's box (PRD 151). */
  async function consentedAtCheckout(orderId: string) {
    const [kept] = await db
      .select({ consent: abandonedCheckouts.consent })
      .from(abandonedCheckouts)
      .where(eq(abandonedCheckouts.orderId, orderId));
    return kept?.consent === "checkout";
  }

  /**
   * Why someone mustn't be emailed, or null. `agreed` is consent to
   * marketing given elsewhere: Stripe's box at checkout (PRD 151).
   */
  async function stopped(email: string, marketing: boolean, agreed = false) {
    const [suppressed] = await db
      .select({ email: newsletterSuppressions.email })
      .from(newsletterSuppressions)
      .where(eq(newsletterSuppressions.email, email))
      .limit(1);
    if (suppressed)
      return "Not sent: their address bounced, complained or was suppressed.";
    const [left] = await db
      .select({ email: unsubscribes.email })
      .from(unsubscribes)
      .where(eq(unsubscribes.email, email))
      .limit(1);
    if (left) return "Not sent: they unsubscribed from these emails.";
    const [subscriber] = await db
      .select({ status: subscribers.status })
      .from(subscribers)
      .where(eq(subscribers.email, email))
      .limit(1);
    if (subscriber?.status === "unsubscribed")
      return "Not sent: they unsubscribed from the newsletter.";
    // Marketing goes only to people who agreed to it (PRD 145, part C).
    if (marketing && !agreed && subscriber?.status !== "confirmed")
      return "Not sent: it markets something, and they haven't agreed to marketing email (they haven't a confirmed newsletter subscription).";
    return null;
  }

  async function sendEmail(
    flow: LiveFlow,
    run: RunRow,
    step: Extract<FlowStep, { type: "email" }>,
    row: typeof stepRows.$inferSelect,
    cutOff: boolean,
    email: () => Promise<EmailState>,
  ): Promise<StepResult> {
    const state = await email();
    if (!state.ready) {
      await settle(row.id, "skipped", `Not sent: ${state.reason}`);
      return { kind: "done" };
    }
    // Cut off mid-send (a restart, or a lease that lapsed while the
    // provider was slow): a provider without idempotency keys may have
    // taken it, so it isn't sent again.
    if (cutOff && !state.sender.idempotent) {
      await settle(
        row.id,
        "skipped",
        "Not sent again: sending it was cut off, so it may have gone already.",
      );
      return { kind: "done" };
    }
    // An abandoned checkout's emails market, always (PRD 151): to someone
    // who ticked Stripe's box, or who's still a confirmed subscriber.
    const context = run.context as RunContext;
    const checkout =
      context.trigger === "checkout_abandoned" ? context.orderId : undefined;
    const stop = checkout
      ? await stopped(run.email, true, await consentedAtCheckout(checkout))
      : await stopped(run.email, step.marketing === true);
    if (stop) {
      await settle(row.id, "skipped", stop);
      return { kind: "done" };
    }
    // Five a day at most, whichever automations they're from: the rest
    // wait until the oldest is a day old.
    const since = new Date(now().getTime() - day);
    const [recent] = await db
      .select({ n: count(), oldest: min(stepRows.sentAt) })
      .from(stepRows)
      .where(
        and(
          eq(stepRows.email, run.email),
          eq(stepRows.outcome, "sent"),
          gt(stepRows.sentAt, since),
        ),
      );
    if (recent && recent.n >= emailsPerDay && recent.oldest) {
      await settle(
        row.id,
        "retry",
        `Waiting: they've had ${recent.n} automation emails in the last day.`,
      );
      return {
        kind: "retry",
        at: new Date(recent.oldest.getTime() + day + minute),
      };
    }
    // A failed card lookup waits and tries again, rather than sending
    // without its cards.
    const cards = await emailCardsFor([step.body], step.design);
    if (!cards) return tryAgain(row, "Its cards couldn't be looked up", true);
    // An abandoned checkout's resume link, message and code, made once for
    // this email (a retry finds the same).
    let values: { url: string; message: string } | undefined;
    let note: string | undefined;
    if (checkout) {
      if (!deps.recovery) {
        await settle(
          row.id,
          "skipped",
          "Not sent: the store can't make its link here.",
        );
        return { kind: "done" };
      }
      let prepared: Awaited<ReturnType<FlowRecovery["prepare"]>>;
      try {
        prepared = await deps.recovery.prepare({
          stepRowId: row.id,
          orderId: checkout,
          percentOff: step.discount?.percentOff ?? null,
        });
      } catch {
        return tryAgain(row, "Its link and code couldn't be made", true);
      }
      if ("skip" in prepared) {
        await settle(row.id, "skipped", prepared.skip);
        return { kind: "done" };
      }
      values = { url: prepared.url, message: prepared.message };
      note = prepared.code
        ? `Sent, with the code ${prepared.code}`
        : prepared.note
          ? `Sent. ${prepared.note}`
          : undefined;
    }
    const message = await renderFlowEmail({
      step,
      cards,
      name: run.name,
      to: run.email,
      from: state.from,
      siteName: deps.siteName,
      origin,
      postalAddress: state.postalAddress,
      links: flowEmailLinks(origin, deps.secret, row.id, run.email),
      values,
    });
    // A try after a retry is marked as sending again, so being cut off
    // during it reads as cut off too.
    if (row.outcome !== "sending")
      await db
        .update(stepRows)
        .set({ outcome: "sending", updatedAt: now() })
        .where(eq(stepRows.id, row.id));
    try {
      const [result] = await state.sender.send([message], row.id);
      if (result?.ok) {
        await settle(row.id, "sent", note ?? "Sent", {
          tries: row.tries + 1,
          sentAt: now(),
        });
        return { kind: "done" };
      }
      return tryAgain(
        row,
        result ? `The provider refused it: ${result.error}` : "No answer",
        result?.retry ?? true,
      );
    } catch (error) {
      deps.logger?.warn(
        {
          flowId: flow.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "An automation's email couldn't go",
      );
      return tryAgain(
        row,
        "The provider couldn't take it",
        error instanceof TransportError ? error.retry : true,
      );
    }
  }

  async function tag(
    run: RunRow,
    step: Extract<FlowStep, { type: "tag" }>,
    row: typeof stepRows.$inferSelect,
  ): Promise<StepResult> {
    const at = now();
    if (step.action === "add") {
      const [added] = await db
        .insert(tags)
        .values({
          email: run.email,
          tag: step.tag,
          flowId: run.flowId,
          addedAt: at,
        })
        .onConflictDoNothing()
        .returning({ tag: tags.tag });
      const held = added ? await tagAdded(run, step.tag, at) : 0;
      await settle(
        row.id,
        "done",
        added
          ? `Added the tag ${step.tag}.${held ? ` It started no automations: tags had already started ${tagHops} in a row.` : ""}`
          : `They already had the tag ${step.tag}.`,
      );
      return { kind: "done" };
    }
    const removed = await db
      .delete(tags)
      .where(and(eq(tags.email, run.email), eq(tags.tag, step.tag)))
      .returning({ tag: tags.tag });
    await settle(
      row.id,
      "done",
      removed.length
        ? `Removed the tag ${step.tag}.`
        : `They didn't have the tag ${step.tag}.`,
    );
    return { kind: "done" };
  }

  /** The organisation a plan goes to: the trigger's, else their own oldest. */
  async function organizationOf(run: RunRow) {
    const context = run.context as RunContext;
    if (context.organizationId) return context.organizationId;
    if (!run.userId) return null;
    const [owned] = await db
      .select({ id: member.organizationId })
      .from(member)
      .where(and(eq(member.userId, run.userId), eq(member.role, "owner")))
      .orderBy(asc(member.createdAt))
      .limit(1);
    return owned?.id ?? null;
  }

  async function access(
    run: RunRow,
    step: Extract<FlowStep, { type: "access" }>,
    row: typeof stepRows.$inferSelect,
  ): Promise<StepResult> {
    const organizationId = await organizationOf(run);
    const planName = plans[step.plan].name;
    if (!organizationId) {
      await settle(
        row.id,
        "skipped",
        "They have no organisation of their own to give it to.",
      );
      return { kind: "done" };
    }
    const at = now();
    if (step.action === "give") {
      await db.transaction((tx) =>
        grantPlan(tx, {
          organizationId,
          plan: step.plan,
          months: step.months,
          orderId: `${automationPrefix}${run.flowId}`,
          orderItemId: `${automationPrefix}${run.id}:${step.id}`,
          at,
        }),
      );
      await settle(
        row.id,
        "done",
        `Gave ${step.months} month${step.months === 1 ? "" : "s"} of ${planName} to their organisation.`,
      );
      return { kind: "done" };
    }
    const given = await db
      .select({ id: planGrants.orderItemId })
      .from(planGrants)
      .where(
        and(
          eq(planGrants.organizationId, organizationId),
          eq(planGrants.plan, step.plan),
          isNull(planGrants.revokedAt),
          gt(planGrants.endsAt, at),
          like(planGrants.orderId, `${automationPrefix}%`),
        ),
      );
    if (!given.length) {
      await settle(
        row.id,
        "skipped",
        `Their organisation has no ${planName} from an automation to end.`,
      );
      return { kind: "done" };
    }
    await db.transaction((tx) =>
      revokePlanGrants(
        tx,
        // An automation's grant always names its order line.
        given.flatMap((grant) => (grant.id ? [grant.id] : [])),
        at,
      ),
    );
    await settle(row.id, "done", `Ended the ${planName} automations gave.`);
    return { kind: "done" };
  }

  async function notify(
    flow: LiveFlow,
    run: RunRow,
    step: Extract<FlowStep, { type: "notify" }>,
    row: typeof stepRows.$inferSelect,
  ): Promise<StepResult> {
    if (!deps.sendEmail) {
      await settle(row.id, "skipped", "Not sent: account email isn't set up.");
      return { kind: "done" };
    }
    const admins = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.banned, false)))
      .orderBy(asc(users.createdAt));
    if (!admins.length) {
      await settle(row.id, "skipped", "There are no admins to tell.");
      return { kind: "done" };
    }
    const who = run.name ? `${run.name} (${run.email})` : run.email;
    const body = [
      step.body,
      "",
      `Who: ${who}`,
      `Automation: ${flow.name}`,
    ].join("\n");
    let sent = 0;
    let retry = false;
    for (const admin of admins) {
      try {
        await deps.sendEmail(
          {
            kind: "notice",
            email: admin.email,
            name: admin.name,
            url: `${origin}/admin/automations/people/${encodeURIComponent(flow.id)}`,
            subject: step.subject,
            body,
          },
          { idempotencyKey: `${row.id}:${admin.id}` },
        );
        sent++;
      } catch (error) {
        retry ||= emailFailureRetryable(error);
      }
    }
    if (!sent) return tryAgain(row, "No admin's email could be sent", retry);
    await settle(
      row.id,
      "done",
      `Told ${sent} admin${sent === 1 ? "" : "s"}${sent < admins.length ? ` of ${admins.length}` : ""}.`,
      { tries: row.tries + 1, sentAt: now() },
    );
    return { kind: "done" };
  }

  /**
   * Leaves a job for the site's own agent about this person (PRD 152),
   * once per step row, and moves them on at once: nothing waits for the
   * agent.
   */
  async function askAgent(
    flow: LiveFlow,
    run: RunRow,
    step: Extract<FlowStep, { type: "agent" }>,
    row: typeof stepRows.$inferSelect,
  ): Promise<StepResult> {
    const left = await leaveStepJob(
      db,
      {
        stepRowId: row.id,
        flowId: flow.id,
        flowName: flow.name,
        stepId: step.id,
        instructions: step.instructions,
        person: { email: run.email, name: run.name, userId: run.userId },
        context: run.context,
      },
      now(),
    );
    if ("skipped" in left) await settle(row.id, "skipped", left.skipped);
    else
      await settle(row.id, "done", "Left a job for your agent.", {
        tries: row.tries + 1,
      });
    return { kind: "done" };
  }

  async function perform(
    flow: LiveFlow,
    run: RunRow,
    step: Exclude<FlowLeafStep, { type: "wait" }>,
    email: () => Promise<EmailState>,
  ): Promise<StepResult> {
    const claimed = await claimStep(run, step);
    if (!claimed)
      return { kind: "retry", at: new Date(now().getTime() + minute) };
    const { row, fresh } = claimed;
    // Done before a restart cut the run off: move on.
    if (!["sending", "retry"].includes(row.outcome)) return { kind: "done" };
    try {
      switch (step.type) {
        case "email":
          return await sendEmail(
            flow,
            run,
            step,
            row,
            !fresh && row.outcome === "sending",
            email,
          );
        case "tag":
          return await tag(run, step, row);
        case "access":
          return await access(run, step, row);
        case "notify":
          return await notify(flow, run, step, row);
        case "agent":
          return await askAgent(flow, run, step, row);
      }
    } catch (error) {
      deps.logger?.warn(
        {
          flowId: flow.id,
          step: step.type,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "An automation's step failed",
      );
      return tryAgain(row, "Something went wrong on the server", true);
    }
  }

  /* Moving people on ---------------------------------------------------- */

  const mine = (run: RunRow, claim: string) =>
    and(eq(runs.id, run.id), eq(runs.claimId, claim));

  /** Extends this server's lease on a run; false when it isn't ours now. */
  async function renew(run: RunRow, claim: string) {
    const [held] = await db
      .update(runs)
      .set({ claimedAt: now() })
      .where(mine(run, claim))
      .returning({ id: runs.id });
    return !!held;
  }

  async function park(run: RunRow, claim: string, due: Date) {
    await db
      .update(runs)
      .set({ dueAt: due, claimedAt: null, claimId: null })
      .where(mine(run, claim));
  }

  async function end(
    run: RunRow,
    claim: string,
    status: "done" | "left",
    reason: string | null,
  ) {
    await db
      .update(runs)
      .set({
        status,
        reason,
        dueAt: null,
        claimedAt: null,
        claimId: null,
        finishedAt: now(),
      })
      .where(mine(run, claim));
  }

  /**
   * A branch's path for this run: decided once, on its step row, and read
   * back from there after that. Null when its row can't be claimed yet.
   */
  async function decide(
    flow: LiveFlow,
    run: RunRow,
    step: Extract<FlowStep, { type: "branch" }>,
  ): Promise<FlowBranchPath | null> {
    const claimed = await claimStep(run, step);
    if (!claimed) return null;
    const taken = (path: string | null) =>
      path === "yes" || path === "no" ? path : null;
    const before = taken(claimed.row.path);
    if (before) return before;
    const yes = await holds(step.condition, run);
    const path: FlowBranchPath = yes ? "yes" : "no";
    const detail = `${yes ? "Yes" : "No"}: ${await describe(step.condition, flow)}.`;
    // Two servers on the same run (a lease that lapsed): the first path
    // written stands.
    const [set] = await db
      .update(stepRows)
      .set({ outcome: "done", detail, path, updatedAt: now() })
      .where(and(eq(stepRows.id, claimed.row.id), isNull(stepRows.path)))
      .returning({ path: stepRows.path });
    if (set) return path;
    const [found] = await db
      .select({ path: stepRows.path })
      .from(stepRows)
      .where(eq(stepRows.id, claimed.row.id));
    return taken(found?.path ?? null) ?? path;
  }

  async function moveOn(
    given: RunRow,
    claim: string,
    flow: LiveFlow | null,
    email: () => Promise<EmailState>,
  ) {
    if (!flow) {
      await end(given, claim, "left", "The automation can't be read any more.");
      return;
    }
    const places = flowPlaces(flow.steps);
    let run = given;
    for (let hops = 0; hops <= places.size; hops++) {
      const place = run.stepId ? places.get(run.stepId) : undefined;
      if (!place) {
        await end(run, claim, "left", "The step they were on was removed.");
        return;
      }
      const { step } = place;
      const missing = await unmet(flow, run);
      if (missing) {
        await end(run, claim, "left", `They stopped matching: ${missing}.`);
        return;
      }
      const at = now();
      let next = place.next;
      if (step.type === "wait") {
        const due = new Date(
          (run.stepStartedAt ?? run.startedAt).getTime() + waitMs(step),
        );
        if (due > at) {
          // A wait they've done already (a save sent them back to a branch
          // before it) doesn't hold them again.
          const [waited] = await db
            .select({ id: stepRows.id })
            .from(stepRows)
            .where(
              and(
                eq(stepRows.runId, run.id),
                eq(stepRows.stepId, step.id),
                eq(stepRows.outcome, "done"),
              ),
            );
          if (!waited) {
            await park(run, claim, due);
            return;
          }
        } else {
          const claimed = await claimStep(run, step);
          if (claimed?.row.outcome === "sending")
            await settle(claimed.row.id, "done", `Waited ${waitText(step)}.`);
        }
      } else if (step.type === "branch") {
        const path = await decide(flow, run, step);
        if (!path) {
          await park(run, claim, new Date(at.getTime() + minute));
          return;
        }
        next = step[path][0]?.id ?? place.next;
      } else {
        // Hold the run a while longer before doing something: a batch's
        // last runs mustn't be picked up by another server meanwhile.
        if (!(await renew(run, claim))) return;
        const result = await perform(flow, run, step, email);
        if (result.kind === "retry") {
          await park(run, claim, result.at);
          return;
        }
        if (result.kind === "failed") {
          await end(
            run,
            claim,
            "left",
            `${place.name} failed: ${result.detail}.`,
          );
          return;
        }
      }
      if (!next) {
        await end(run, claim, "done", null);
        return;
      }
      const [moved] = await db
        .update(runs)
        .set({ stepId: next, stepStartedAt: at, dueAt: at })
        .where(mine(run, claim))
        .returning();
      // Another server took the run over: it carries on from here.
      if (!moved) return;
      run = moved;
    }
    await park(run, claim, now());
  }

  /** Claims due runs and moves each on; how many it claimed. */
  async function moveDue(email: () => Promise<EmailState>) {
    const at = now();
    const claim = randomUUID();
    const claimed = await db.execute<{ id: string }>(sql`
      update automation_flow_runs
      set claimed_at = ${at.toISOString()}, claim_id = ${claim}
      where id in (
        select id from automation_flow_runs
        where status = 'active'
          and due_at <= ${at.toISOString()}
          and (claimed_at is null or claimed_at < ${new Date(at.getTime() - leaseMs).toISOString()})
        order by due_at
        limit ${runBatch}
        for update skip locked
      )
      returning id
    `);
    const ids = claimed.rows.map((row) => row.id);
    if (!ids.length) return 0;
    const rows = await db.select().from(runs).where(inArray(runs.id, ids));
    const flowIds = [...new Set(rows.map((row) => row.flowId))];
    const flowRows = await db
      .select()
      .from(flows)
      .where(inArray(flows.id, flowIds));
    const byId = new Map(flowRows.map((row) => [row.id, readFlow(row)]));
    for (const run of rows) {
      try {
        await moveOn(run, claim, byId.get(run.flowId) ?? null, email);
      } catch (error) {
        deps.logger?.warn(
          {
            flowId: run.flowId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Moving someone through an automation failed; it's tried again",
        );
        await park(run, claim, new Date(now().getTime() + retryMs)).catch(
          () => {},
        );
      }
    }
    return ids.length;
  }

  /** Whether automations' emails can go now, and why not. */
  async function emailState(): Promise<EmailState> {
    const sender = deps.transport();
    if (!sender)
      return { ready: false, reason: "No sending provider is set up." };
    const blocked = await deps.block();
    if (blocked) return { ready: false, reason: blocked };
    const { settings } = await readSettings(db);
    return {
      ready: true,
      sender,
      from: fromAddress(settings, deps.siteName),
      postalAddress: settings.postalAddress,
    };
  }

  return {
    emailState,
    /**
     * Starts the people the triggers found since the last tick, then moves
     * everyone due on. Safe on every server at once.
     */
    async tick(): Promise<FlowTick> {
      const at = now();
      const live = await liveFlows();
      let started = 0;
      started += await advance(flowJobs.outbox, at, (after, until) =>
        fromOutbox(live, after, until),
      );
      started += await advance(flowJobs.subscribers, at, (after, until) =>
        fromSubscribers(live, after, until),
      );
      started += await advance(flowJobs.events, at, (after, until) =>
        fromEvents(live, after, until),
      );
      started += await advance(flowJobs.abandoned, at, (after, until) =>
        fromAbandoned(live, after, until),
      );
      started += await advance(flowJobs.tickets, at, (after, until) =>
        fromTickets(live, after, until),
      );
      started += await advance(flowJobs.checkIns, at, (after, until) =>
        fromCheckIns(live, after, until),
      );
      started += await fromInactivity(live, at);
      const email = once(emailState);
      let moved = 0;
      for (let round = 0; round < 10; round++) {
        const claimed = await moveDue(email);
        moved += claimed;
        if (claimed < runBatch) break;
      }
      return { started, moved };
    },
  };
}

export type FlowEngine = ReturnType<typeof createFlowEngine>;
