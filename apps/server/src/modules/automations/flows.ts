/*
 * Automations for people (PRD 123, part A): the service behind Admin →
 * Automations → For people and the agent tools. An automation is saved as a
 * draft (by an admin, or an agent through MCP), turned on by an admin, and
 * run by the engine in flow-engine.ts. Turning it off lets the people in it
 * finish, or takes them out now. Saving a live automation moves anyone on
 * a removed step to the step after it and looks at every waiting run again,
 * so a shorter wait takes effect at once. An agent changes only one that
 * isn't on and has nobody in it: what it writes reaches nobody until an
 * admin turns it on.
 *
 * What an email earned: payments (store orders by address, paid invoices by
 * the organisation's members) within 7 days after an automation email,
 * each credited once, to the latest such email before it.
 */
import { randomUUID } from "node:crypto";
import {
  checkoutExampleMessage,
  emailTreeHasContent,
  type Flow,
  type FlowActivity,
  type FlowCreate,
  type FlowDetail,
  type FlowEmailPreview,
  type FlowInput,
  type FlowList,
  type FlowPeople,
  type FlowPeopleQuery,
  type FlowPlace,
  type FlowRun,
  type FlowStep,
  type FlowStepStats,
  type FlowSummary,
  type FlowTurn,
  flowActivityOutcomes,
  flowAllConditions,
  flowAllSteps,
  flowInputSchema,
  flowLimits,
  flowPlaces,
  flowProblem,
  flowSegmentIds,
  flowStarter,
  flowStarters,
  planIds,
  plans,
  starterInput,
  waitMs,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import { maskEmail } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { byMachine, type PixelVisitor } from "../../lib/tracking-pixel.js";
import {
  createEmailSender,
  type EmailEnv,
  emailConfigured,
  type SendEmail,
} from "../auth/email.js";
import { missingBillingSettings } from "../billing/config.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import type { Transport } from "../email/transport.js";
import { readSettings } from "../newsletter/service.js";
import { createRecovery } from "../store/recovery.js";
import { type FlowSiteState, triggerCantFire } from "./can-fire.js";
import { createFlowEngine, readFlow } from "./flow-engine.js";
import {
  readFlowEmailToken,
  readFlowOpenToken,
  renderFlowEmail,
} from "./flow-mail.js";
import { segmentsFound } from "./segment-match.js";

const {
  automationFlowRuns: runs,
  automationFlowSteps: stepRows,
  automationFlows: flows,
  automationTags: tags,
  automationUnsubscribes: unsubscribes,
  communityEvents,
  courses,
  eventTicketTiers,
  peopleSegments,
  storeProducts,
  user: users,
} = schema;

type FlowRow = typeof flows.$inferSelect;
type Actor = { id: string; agent: boolean };

const notFound = () =>
  new HTTPException(404, { message: "That automation doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });
const invalid = (message: string) => new HTTPException(400, { message });

const iso = (value: Date | null) => (value ? value.toISOString() : null);

export function createAutomationFlows(
  db: Database,
  env: EmailEnv &
    Pick<
      Environment,
      "BETTER_AUTH_SECRET" | "STRIPE_SECRET_KEY" | "STRIPE_WEBHOOK_SECRET"
    >,
  deps: {
    /**
     * Whether billing is on, for what a trigger can't do without it
     * (can-fire.ts). From the Stripe keys when not given, as billing reads
     * them.
     */
    billing?: () => boolean;
    /** The newsletter's provider: automations' emails go through it. */
    transport: () => Transport | null;
    block: () => Promise<string | null>;
    /** Account mail for notes to the admins; tests pass their own. */
    sendEmail?: SendEmail | null;
    /**
     * The store's Stripe gateway, for an abandoned checkout's code (PRD
     * 151); read when an email makes one, since billing may come later.
     */
    storeGateway?: () => StoreCheckoutGateway | null | undefined;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const now = deps.now ?? (() => new Date());
  const origin = env.APP_ORIGIN.replace(/\/+$/, "");
  /**
   * What an abandoned checkout's email shows before there's a checkout (a
   * preview, a test): the example cart, and a button to the cart.
   */
  const exampleValues = (percentOff: number | null | undefined) => ({
    url: `${origin}/cart`,
    message: checkoutExampleMessage(percentOff, now()),
  });
  const engine = createFlowEngine(db, {
    transport: deps.transport,
    block: deps.block,
    sendEmail:
      deps.sendEmail !== undefined
        ? deps.sendEmail
        : emailConfigured(env)
          ? createEmailSender(env)
          : null,
    origin,
    siteName: env.APP_NAME,
    secret: env.BETTER_AUTH_SECRET,
    recovery: createRecovery(db, {
      secret: env.BETTER_AUTH_SECRET,
      origin,
      gateway: () => deps.storeGateway?.() ?? null,
      now,
    }),
    logger: deps.logger,
    now,
  });

  const billingOn =
    deps.billing ?? (() => missingBillingSettings(env).length === 0);

  /** What the site has that a trigger may need (can-fire.ts). */
  async function siteState(): Promise<FlowSiteState> {
    const rows = await db.select({ id: courses.id }).from(courses);
    return {
      billing: billingOn(),
      courseIds: new Set(rows.map((row) => row.id)),
    };
  }

  const creators = alias(users, "creators");
  const editors = alias(users, "editors");

  /** Automations with who made and last changed them. */
  function withPeople() {
    return db
      .select({
        flow: flows,
        createdByName: creators.name,
        updatedByName: editors.name,
      })
      .from(flows)
      .leftJoin(creators, eq(creators.id, flows.createdBy))
      .leftJoin(editors, eq(editors.id, flows.updatedBy));
  }
  type Named = Awaited<ReturnType<typeof withPeople>>[number];

  const personOf = (id: string | null, name: string | null, agent: boolean) =>
    id && name ? { name, agent } : null;

  function flowOf(
    { flow: row, createdByName, updatedByName }: Named,
    site: FlowSiteState,
  ): Flow {
    const read = readFlow(row);
    const fields = read ?? {
      trigger: { type: "signed_up" as const },
      conditions: [],
      steps: [],
    };
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      status: row.status as Flow["status"],
      trigger: fields.trigger,
      conditions: fields.conditions,
      steps: fields.steps,
      repeat: row.repeat,
      starter: row.starter,
      createdBy: personOf(row.createdBy, createdByName, row.createdByAgent),
      updatedBy: personOf(row.updatedBy, updatedByName, row.updatedByAgent),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      enabledAt: iso(row.enabledAt),
      problem: read
        ? flowProblem(read)
        : "This automation can't be read. Save it again.",
      cantFire: read ? triggerCantFire(read.trigger, site) : null,
    };
  }

  async function named(id: string) {
    const [found] = await withPeople().where(eq(flows.id, id));
    if (!found) throw notFound();
    return found;
  }

  /** An automation as the API gives it. */
  async function flowAt(id: string) {
    const [found, site] = await Promise.all([named(id), siteState()]);
    return flowOf(found, site);
  }

  async function countsOf(flowIds: string[]) {
    const byFlow = new Map<string, FlowSummary["counts"]>();
    if (!flowIds.length) return byFlow;
    const rows = await db
      .select({ flowId: runs.flowId, status: runs.status, n: count() })
      .from(runs)
      .where(inArray(runs.flowId, flowIds))
      .groupBy(runs.flowId, runs.status);
    for (const row of rows) {
      const counts = byFlow.get(row.flowId) ?? { active: 0, done: 0, left: 0 };
      if (
        row.status === "active" ||
        row.status === "done" ||
        row.status === "left"
      )
        counts[row.status] = row.n;
      byFlow.set(row.flowId, counts);
    }
    return byFlow;
  }

  async function emailReady() {
    const state = await engine.emailState();
    return state.ready
      ? { ready: true, reason: null }
      : { ready: false, reason: state.reason };
  }

  async function options(rows: FlowRow[]) {
    const [courseRows, productRows, tagRows, segmentRows, eventRows] =
      await Promise.all([
        db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .orderBy(courses.title),
        db
          .select({ slug: storeProducts.slug, title: storeProducts.title })
          .from(storeProducts)
          .where(ne(storeProducts.status, "archived"))
          .orderBy(storeProducts.title),
        db.selectDistinct({ tag: tags.tag }).from(tags).limit(200),
        db
          .select({ id: peopleSegments.id, name: peopleSegments.name })
          .from(peopleSegments)
          .orderBy(peopleSegments.name),
        // Events that sell tickets (PRD 147, part C2), for "Buys a ticket"
        // and "Checks in": the newest first.
        db
          .selectDistinct({
            id: communityEvents.id,
            title: communityEvents.title,
            startsAt: communityEvents.startsAt,
          })
          .from(communityEvents)
          .innerJoin(
            eventTicketTiers,
            eq(eventTicketTiers.eventId, communityEvents.id),
          )
          .orderBy(desc(communityEvents.startsAt))
          .limit(200),
      ]);
    const used = new Set(tagRows.map((row) => row.tag));
    for (const row of rows) {
      const read = readFlow(row);
      if (!read) continue;
      if (read.trigger.type === "tag_added") used.add(read.trigger.tag);
      for (const condition of flowAllConditions(read))
        if (condition.type === "has_tag" || condition.type === "lacks_tag")
          used.add(condition.tag);
      for (const step of flowAllSteps(read.steps))
        if (step.type === "tag") used.add(step.tag);
    }
    return {
      plans: planIds.map((id) => ({ id, name: plans[id].name })),
      courses: courseRows,
      products: productRows,
      tags: [...used].sort(),
      segments: segmentRows,
      events: eventRows.map(({ id, title }) => ({ id, title })),
    };
  }

  /**
   * A save naming a segment that isn't there is refused. In the save's
   * transaction, so the segments it names can't be deleted meanwhile.
   */
  async function segmentsExist(tx: Transaction, input: FlowInput) {
    const named = flowSegmentIds(input);
    const found = await segmentsFound(tx, [...named]);
    if (found.size < named.size)
      throw invalid("A condition names a segment that doesn't exist");
  }

  /** What each step has done, and what its emails earned. */
  async function statsOf(flow: Flow): Promise<FlowStepStats[]> {
    const [here, outcomes, unsubscribed, earned, opens, paths] =
      await Promise.all([
        db
          .select({ stepId: runs.stepId, n: count() })
          .from(runs)
          .where(and(eq(runs.flowId, flow.id), eq(runs.status, "active")))
          .groupBy(runs.stepId),
        db
          .select({
            stepId: stepRows.stepId,
            outcome: stepRows.outcome,
            n: count(),
          })
          .from(stepRows)
          .where(eq(stepRows.flowId, flow.id))
          .groupBy(stepRows.stepId, stepRows.outcome),
        db
          .select({ stepId: unsubscribes.stepId, n: count() })
          .from(unsubscribes)
          .where(eq(unsubscribes.flowId, flow.id))
          .groupBy(unsubscribes.stepId),
        db.execute<{
          step_id: string;
          currency: string;
          amount: string;
          email: string;
        }>(sql`
        with mine as (
          select distinct email from automation_flow_steps
          where flow_id = ${flow.id} and outcome = 'sent'
        ),
        pays as (
          select 'o:' || o.id as pid, lower(o.email) as email, o.paid_at as at,
            o.currency, o.total::bigint as amount
          from store_orders o
          where o.paid_at is not null and lower(o.email) in (select email from mine)
          union all
          select 'i:' || i.invoice_id, lower(u.email), i.paid_at, i.currency,
            i.amount_paid
          from paid_invoices i
          join member m on m.organization_id = i.organization_id
          join "user" u on u.id = m.user_id
          where i.amount_paid > 0 and lower(u.email) in (select email from mine)
        ),
        credited as (
          select distinct on (p.pid) p.pid, p.email, p.currency, p.amount,
            s.flow_id, s.step_id
          from pays p
          join automation_flow_steps s on s.outcome = 'sent'
            and s.email = p.email
            and s.sent_at <= p.at
            and s.sent_at > p.at - make_interval(days => ${flowLimits.earnedDays})
          order by p.pid, s.sent_at desc
        )
        select step_id, currency, sum(amount)::text as amount, email
        from credited where flow_id = ${flow.id}
        group by step_id, currency, email
      `),
        db
          .select({ stepId: stepRows.stepId, n: count() })
          .from(stepRows)
          .where(
            and(
              eq(stepRows.flowId, flow.id),
              sql`${stepRows.openedAt} is not null`,
            ),
          )
          .groupBy(stepRows.stepId),
        db
          .select({ stepId: stepRows.stepId, path: stepRows.path, n: count() })
          .from(stepRows)
          .where(
            and(
              eq(stepRows.flowId, flow.id),
              sql`${stepRows.path} is not null`,
            ),
          )
          .groupBy(stepRows.stepId, stepRows.path),
      ]);
    const took = (stepId: string, path: string) =>
      paths.find((row) => row.stepId === stepId && row.path === path)?.n ?? 0;
    return flowAllSteps(flow.steps).map((step) => {
      const outcome = (name: string) =>
        outcomes.find((row) => row.stepId === step.id && row.outcome === name)
          ?.n ?? 0;
      const mine = earned.rows.filter((row) => row.step_id === step.id);
      const money = new Map<string, number>();
      for (const row of mine)
        money.set(
          row.currency,
          (money.get(row.currency) ?? 0) + Number(row.amount),
        );
      const sent = outcome("sent");
      return {
        stepId: step.id,
        here: here.find((row) => row.stepId === step.id)?.n ?? 0,
        done: outcome("done") + sent,
        skipped: outcome("skipped"),
        failed: outcome("failed"),
        sent,
        opened: opens.find((row) => row.stepId === step.id)?.n ?? 0,
        unsubscribes:
          unsubscribed.find((row) => row.stepId === step.id)?.n ?? 0,
        earned: [...money].map(([currency, amount]) => ({ currency, amount })),
        buyers: new Set(mine.map((row) => row.email)).size,
        yes: took(step.id, "yes"),
        no: took(step.id, "no"),
      };
    });
  }

  function validInput(input: unknown): FlowInput {
    const parsed = flowInputSchema.safeParse(input);
    if (!parsed.success)
      throw invalid(
        parsed.error.issues[0]?.message ?? "That automation isn't valid",
      );
    return parsed.data;
  }

  /**
   * After a save, for the people on each step:
   * - a step that's gone, or that changed between a branch and a plain
   *   step, sends them on to the next step that stayed (or finishes them);
   * - a step that moved into a branch, between its paths or out of one
   *   sends them back to the branch that now decides (the new one, or the
   *   one they came through if it's still before the step), where they
   *   walk their path again and go straight past what they've done;
   * - a step whose kind or wait changed makes them due now, and the engine
   *   works out when it ends (a wait counts from when they reached it).
   * Everyone else keeps their due time, so a save sends nothing early. All
   * of it is due now.
   */
  async function rehome(
    tx: Transaction,
    row: FlowRow,
    next: FlowInput,
    at: Date,
  ) {
    const before = flowPlaces(readFlow(row)?.steps ?? []);
    const after = flowPlaces(next.steps);
    const isBranch = (step: FlowStep) => step.type === "branch";
    const sameBranch = (a: FlowPlace["branch"], b: FlowPlace["branch"]) =>
      a?.id === b?.id && a?.path === b?.path;
    for (const [id, place] of before) {
      const moved = after.get(id);
      const kept = moved?.step;
      let set: Partial<typeof runs.$inferInsert> | null = null;
      if (!moved || !kept || isBranch(kept) !== isBranch(place.step)) {
        // The step that came after it then, or after that, that's still here
        // as it was.
        let target = place.next;
        while (target) {
          const then = before.get(target)?.step;
          const still = after.get(target)?.step;
          if (then && still && isBranch(then) === isBranch(still)) break;
          target = before.get(target)?.next ?? null;
        }
        set = target
          ? { stepId: target, stepStartedAt: at, dueAt: at }
          : { status: "done", dueAt: null, finishedAt: at };
      } else if (!sameBranch(place.branch, moved.branch)) {
        const branches = [moved.branch?.id, place.branch?.id]
          .flatMap((branchId) => {
            const found = branchId ? after.get(branchId) : undefined;
            return found && isBranch(found.step) ? [found] : [];
          })
          // The one it came out of counts only if it's still before it.
          .filter(
            (found) =>
              found.step.id === moved.branch?.id || found.order < moved.order,
          )
          .sort((a, b) => a.order - b.order);
        const decides = branches[0]?.step.id;
        set = decides
          ? { stepId: decides, stepStartedAt: at, dueAt: at }
          : { dueAt: at };
      } else if (
        kept.type !== place.step.type ||
        (kept.type === "wait" &&
          place.step.type === "wait" &&
          waitMs(kept) !== waitMs(place.step))
      )
        set = { dueAt: at };
      if (set)
        await tx
          .update(runs)
          .set(set)
          .where(
            and(
              eq(runs.flowId, row.id),
              eq(runs.status, "active"),
              eq(runs.stepId, id),
            ),
          );
    }
  }

  async function load(id: string) {
    const [row] = await db.select().from(flows).where(eq(flows.id, id));
    if (!row) throw notFound();
    return row;
  }

  return {
    tick: engine.tick,
    emailReady,

    async list(): Promise<FlowList> {
      const rows = await withPeople().orderBy(desc(flows.updatedAt));
      const [counts, site] = await Promise.all([
        countsOf(rows.map((row) => row.flow.id)),
        siteState(),
      ]);
      const summaries: FlowSummary[] = rows.map((row) => {
        const flow = flowOf(row, site);
        return {
          id: flow.id,
          name: flow.name,
          description: flow.description,
          status: flow.status,
          trigger: flow.trigger,
          steps: flowAllSteps(flow.steps).length,
          emails: flowAllSteps(flow.steps).filter(
            (step) => step.type === "email",
          ).length,
          starter: flow.starter,
          counts: counts.get(flow.id) ?? { active: 0, done: 0, left: 0 },
          updatedAt: flow.updatedAt,
          updatedBy: flow.updatedBy,
          cantFire: flow.cantFire,
        };
      });
      return {
        flows: summaries,
        starters: flowStarters.map((starter) => ({
          id: starter.id,
          name: starter.name,
          description: starter.description,
          usedBy:
            [...rows].reverse().find((row) => row.flow.starter === starter.id)
              ?.flow.id ?? null,
          cantFire: triggerCantFire(starter.trigger, site),
        })),
        options: await options(rows.map((row) => row.flow)),
        email: await emailReady(),
      };
    },

    /** The editor's choices, for segments' rules too. */
    async options() {
      return options(await db.select().from(flows));
    },

    async flow(id: string): Promise<Flow> {
      return flowAt(id);
    },

    async detail(id: string): Promise<FlowDetail> {
      const flow = await flowAt(id);
      const [counts, stats, email] = await Promise.all([
        countsOf([id]),
        statsOf(flow),
        emailReady(),
      ]);
      return {
        flow,
        counts: counts.get(id) ?? { active: 0, done: 0, left: 0 },
        stats,
        email,
      };
    },

    /** A new draft: from a starter, or as given. Never on. */
    async create(actor: Actor, input: FlowCreate): Promise<Flow> {
      const starter = "starter" in input ? flowStarter(input.starter) : null;
      if ("starter" in input && !starter)
        throw invalid("There's no starter automation by that name");
      const fields = validInput(
        starter ? starterInput(starter, { billing: billingOn() }) : input,
      );
      const id = randomUUID();
      const at = now();
      await db.transaction(async (tx) => {
        await segmentsExist(tx, fields);
        await tx.insert(flows).values({
          id,
          name: fields.name,
          description: fields.description,
          status: "draft",
          trigger: fields.trigger,
          conditions: fields.conditions,
          steps: fields.steps,
          repeat: fields.repeat,
          starter: starter?.id ?? null,
          createdBy: actor.id,
          createdByAgent: actor.agent,
          updatedBy: actor.id,
          updatedByAgent: actor.agent,
          createdAt: at,
          updatedAt: at,
        });
      });
      return flowAt(id);
    },

    /**
     * Saves an automation. An agent may change only one that isn't on and
     * has nobody in it (people finishing after it was turned off would get
     * its new steps), and a save from an older copy (`baseUpdatedAt`) is
     * refused. Both are checked on the row locked for the save, so turning
     * it on can't slip in between.
     */
    async update(
      actor: Actor,
      id: string,
      input: FlowInput,
      options: { baseUpdatedAt?: string } = {},
    ): Promise<Flow> {
      const fields = validInput(input);
      const at = now();
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(flows)
          .where(eq(flows.id, id))
          .for("update");
        if (!row) throw notFound();
        if (
          options.baseUpdatedAt &&
          new Date(options.baseUpdatedAt).getTime() !== row.updatedAt.getTime()
        )
          throw conflict(
            "Someone saved this automation since you read it. Read it again and redo the change.",
          );
        if (actor.agent && row.status === "on")
          throw conflict(
            "This automation is on, so only an admin can change it. Ask one to turn it off first.",
          );
        if (actor.agent) {
          const [inIt] = await tx
            .select({ id: runs.id })
            .from(runs)
            .where(and(eq(runs.flowId, id), eq(runs.status, "active")))
            .limit(1);
          if (inIt)
            throw conflict(
              "People are still going through this automation, so only an admin can change it. Ask one to take them out (turn it off with people leaving now), or wait until they've finished.",
            );
        }
        // One that's on keeps running what's saved: it must still be
        // complete (an "opened" branch's email still before it, and so on).
        if (row.status === "on") {
          const problem = flowProblem(fields);
          if (problem) throw invalid(problem);
        }
        await segmentsExist(tx, fields);
        await tx
          .update(flows)
          .set({
            name: fields.name,
            description: fields.description,
            trigger: fields.trigger,
            conditions: fields.conditions,
            steps: fields.steps,
            repeat: fields.repeat,
            updatedBy: actor.id,
            updatedByAgent: actor.agent,
            updatedAt: at,
          })
          .where(eq(flows.id, id));
        await rehome(tx, row, fields, at);
        // A run the engine holds now was read with the old steps. A fresh
        // claim id makes that worker's next write fail, so the run is
        // picked up again with these steps once its lease lapses; each
        // step's own record stops a send from repeating.
        await tx
          .update(runs)
          .set({ claimId: randomUUID() })
          .where(and(eq(runs.flowId, id), isNotNull(runs.claimId)));
      });
      return flowAt(id);
    },

    async turn(actor: Actor, id: string, turn: FlowTurn): Promise<Flow> {
      const at = now();
      if (turn.on) {
        // On the locked row: what's checked is what's turned on, and no
        // save lands between.
        await db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(flows)
            .where(eq(flows.id, id))
            .for("update");
          if (!row) throw notFound();
          if (row.status === "on") return;
          if (
            turn.updatedAt &&
            new Date(turn.updatedAt).getTime() !== row.updatedAt.getTime()
          )
            throw conflict(
              "Someone saved this automation since you opened it. Check it again before turning it on.",
            );
          const read = readFlow(row);
          const problem = read
            ? flowProblem(read)
            : "This automation can't be read. Save it again.";
          if (problem) throw invalid(problem);
          await tx
            .update(flows)
            .set({
              status: "on",
              enabledAt: at,
              updatedBy: actor.id,
              updatedByAgent: false,
              updatedAt: at,
            })
            .where(eq(flows.id, id));
        });
        return flowAt(id);
      }
      const row = await load(id);
      if (row.status !== "on") throw conflict("This automation isn't on.");
      await db
        .update(flows)
        .set({
          status: "off",
          updatedBy: actor.id,
          updatedByAgent: false,
          updatedAt: at,
        })
        .where(eq(flows.id, id));
      if (turn.people === "leave")
        await db
          .update(runs)
          .set({
            status: "left",
            reason: "The automation was turned off.",
            dueAt: null,
            claimedAt: null,
            claimId: null,
            finishedAt: at,
          })
          .where(and(eq(runs.flowId, id), eq(runs.status, "active")));
      return flowAt(id);
    },

    async remove(id: string) {
      const row = await load(id);
      if (row.status === "on")
        throw conflict("Turn this automation off before deleting it.");
      await db.delete(flows).where(eq(flows.id, id));
    },

    /**
     * An email step as the editor has it, drawn as its test is (PRD 146):
     * the Design tab's preview. Sends nothing, saves nothing.
     */
    async preview(
      step: FlowEmailPreview["step"],
      by: { email: string; name: string },
      checkout?: FlowEmailPreview["checkout"],
    ) {
      const { settings } = await readSettings(db);
      const message = await renderFlowEmail({
        step,
        name: by.name,
        to: by.email,
        from: "",
        siteName: env.APP_NAME,
        origin,
        postalAddress: settings.postalAddress,
        links: null,
        values: checkout ? exampleValues(checkout.percentOff) : undefined,
      });
      return { html: message.html };
    },

    /** Sends an email step, as saved, to the admin asking. */
    async test(
      id: string,
      stepId: string,
      to: { email: string; name: string },
    ) {
      const read = readFlow(await load(id));
      const step = flowAllSteps(read?.steps ?? []).find(
        (each) => each.id === stepId,
      );
      if (step?.type !== "email")
        throw invalid("That step isn't one of this automation's emails");
      if (
        !step.subject ||
        (step.design ? !emailTreeHasContent(step.design) : !step.body.trim())
      )
        throw invalid("Give the email a subject and words first");
      const state = await engine.emailState();
      if (!state.ready) throw conflict(`Emails can't be sent: ${state.reason}`);
      const message = await renderFlowEmail({
        step,
        name: to.name,
        to: to.email,
        from: state.from,
        siteName: env.APP_NAME,
        origin,
        postalAddress: state.postalAddress,
        links: null,
        values:
          read?.trigger.type === "checkout_abandoned"
            ? exampleValues(step.discount?.percentOff)
            : undefined,
      });
      let result: Awaited<ReturnType<Transport["send"]>>[number] | undefined;
      try {
        [result] = await state.sender.send([message], randomUUID());
      } catch {
        throw conflict("The sending provider couldn't take it. Try again.");
      }
      if (!result?.ok)
        throw conflict(
          `The sending provider refused it${result ? `: ${result.error}` : "."}`,
        );
      return { sentTo: to.email };
    },

    async people(id: string, query: FlowPeopleQuery): Promise<FlowPeople> {
      await load(id);
      const where = and(
        eq(runs.flowId, id),
        query.status ? eq(runs.status, query.status) : undefined,
        query.step ? eq(runs.stepId, query.step) : undefined,
      );
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(runs)
          .where(where)
          .orderBy(desc(runs.startedAt), desc(runs.id))
          .limit(flowLimits.people)
          .offset(query.offset),
        db.select({ n: count() }).from(runs).where(where),
      ]);
      return {
        people: rows.map(
          (row): FlowRun => ({
            id: row.id,
            email: row.email,
            name: row.name,
            userId: row.userId,
            status: row.status as FlowRun["status"],
            stepId: row.stepId,
            dueAt: row.status === "active" ? iso(row.dueAt) : null,
            startedAt: row.startedAt.toISOString(),
            finishedAt: iso(row.finishedAt),
            reason: row.reason,
          }),
        ),
        total: total?.n ?? 0,
      };
    },

    async activity(id: string): Promise<{ activity: FlowActivity[] }> {
      await load(id);
      const rows = await db
        .select({
          id: stepRows.id,
          runId: stepRows.runId,
          email: runs.email,
          stepId: stepRows.stepId,
          outcome: stepRows.outcome,
          detail: stepRows.detail,
          at: stepRows.updatedAt,
        })
        .from(stepRows)
        .innerJoin(runs, eq(runs.id, stepRows.runId))
        .where(
          and(
            eq(stepRows.flowId, id),
            inArray(stepRows.outcome, [...flowActivityOutcomes]),
          ),
        )
        .orderBy(desc(stepRows.updatedAt), desc(stepRows.id))
        .limit(50);
      return {
        activity: rows.map((row) => ({
          ...row,
          outcome: row.outcome as FlowActivity["outcome"],
          at: row.at.toISOString(),
        })),
      };
    },

    /**
     * An email's unsubscribe link: no more automation emails to that
     * address. The link carries the address, so it works after the
     * automation is deleted; which email it came from is kept while that
     * email's row is there. Null when the link isn't one.
     */
    async unsubscribe(token: string) {
      const link = readFlowEmailToken(env.BETTER_AUTH_SECRET, token);
      if (!link) return null;
      const email = link.email.toLowerCase();
      const [sent] = await db
        .select({ flowId: stepRows.flowId, stepId: stepRows.stepId })
        .from(stepRows)
        .where(eq(stepRows.id, link.stepRowId));
      const record = (from: typeof sent) =>
        db
          .insert(unsubscribes)
          .values({
            email,
            flowId: from?.flowId ?? null,
            stepId: from?.stepId ?? null,
            at: now(),
          })
          .onConflictDoNothing();
      // The automation deleted between the read and the write: the address
      // is what counts.
      await record(sent).catch(() => record(undefined));
      return { email: maskEmail(email) };
    },

    /**
     * An email's open pixel was loaded: its first open is kept on its step
     * row, for a branch on "opened" and the step's numbers. A scanner's
     * load (its user agent, or within seconds of sending) isn't an open.
     * True when this load was that first open.
     */
    async open(token: string, visitor: PixelVisitor = {}) {
      const stepRowId = readFlowOpenToken(env.BETTER_AUTH_SECRET, token);
      if (!stepRowId) return false;
      const at = now();
      const [found] = await db
        .select({ sentAt: stepRows.sentAt })
        .from(stepRows)
        .where(eq(stepRows.id, stepRowId));
      if (!found || byMachine(visitor.agent, found.sentAt, at)) return false;
      const stamped = await db
        .update(stepRows)
        .set({ openedAt: at })
        .where(and(eq(stepRows.id, stepRowId), isNull(stepRows.openedAt)))
        .returning({ id: stepRows.id });
      return stamped.length > 0;
    },
  };
}

export type AutomationFlows = ReturnType<typeof createAutomationFlows>;
