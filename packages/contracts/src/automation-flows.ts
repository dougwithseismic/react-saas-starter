import { z } from "zod";
import { agentJobLimits } from "./agent-jobs.js";
import {
  type AnalyticsEventName,
  analyticsEvents,
  isGoalEvent,
} from "./analytics.js";
import {
  paidPlanIdSchema,
  paidPlanIds,
  planIdSchema,
  plans,
} from "./billing.js";
import { emailTreeProblems, emailTreeSchema } from "./email-builder.js";
import { planLines } from "./plan-facts.js";
import {
  type PersonCondition,
  personConditionLabels,
  personConditionOptions,
  personTagSchema,
} from "./segments.js";
import {
  checkoutEmailSlots,
  recoveryFirstDesign,
  recoveryLimits,
  recoverySecondDesign,
} from "./store-recovery.js";

/*
 * Automations for people (PRD 123): a trigger, optional conditions, and
 * steps run one after another for each person who sets it off. Part B adds
 * a branch, a step with two short paths of steps, taken on a condition.
 * Admin → Automations → For people edits them as a list. They're the
 * person-by-person kind; the recipes beside them (PRD 82, automations.ts)
 * report to the team. See docs/handbook/38-automations.md.
 */

export const flowLimits = {
  nameMax: 80,
  descriptionMax: 300,
  /** Steps in an automation's main list, in a branch's path, and in all. */
  steps: 20,
  pathSteps: 10,
  allSteps: 40,
  conditions: 5,
  subjectMax: 150,
  preheaderMax: 150,
  bodyMax: 20_000,
  noticeMax: 2_000,
  tagMax: 40,
  /** A wait's longest, in days, and an inactivity trigger's range. */
  waitDays: 365,
  inactiveDays: { min: 3, max: 365 },
  /** Months of a plan a step can give. */
  accessMonths: 24,
  /** Payments within this many days of an email are what it earned. */
  earnedDays: 7,
  /** People listed per page in a step. */
  people: 50,
} as const;

/** A tag: lower-case letters, digits and dashes, like `paid-customer`. */
export const flowTagSchema = personTagSchema;

/* Triggers ----------------------------------------------------------- */

export const flowTriggerTypes = [
  "signed_up",
  "subscribed",
  "bought",
  "plan_started",
  "plan_cancelled",
  "course_enrolled",
  "course_finished",
  "event_attended",
  "tag_added",
  "inactive",
  "plan_changed",
  "payment_failed",
  "checkout_abandoned",
  "ticket_bought",
  "ticket_checked_in",
] as const;
export type FlowTriggerType = (typeof flowTriggerTypes)[number];

export const flowTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("signed_up") }),
  z.object({ type: z.literal("subscribed") }),
  /** A store order was paid; a product's slug narrows it to that product. */
  z.object({ type: z.literal("bought"), product: z.string().nullable() }),
  /** Their organisation moved onto a paid plan (this one, or any). */
  z.object({
    type: z.literal("plan_started"),
    plan: paidPlanIdSchema.nullable(),
  }),
  /** Their organisation's subscription ended (on this plan, or any). */
  z.object({
    type: z.literal("plan_cancelled"),
    plan: paidPlanIdSchema.nullable(),
  }),
  z.object({
    type: z.literal("course_enrolled"),
    courseId: z.string().nullable(),
  }),
  z.object({
    type: z.literal("course_finished"),
    courseId: z.string().nullable(),
  }),
  /**
   * They said they're going to a community event, and it has ended. At an
   * event that sells tickets (PRD 147, part C2), it's being let in at the
   * door instead; one where nobody was, everyone with a ticket once it ends.
   */
  z.object({ type: z.literal("event_attended") }),
  z.object({ type: z.literal("tag_added"), tag: flowTagSchema }),
  /** Nothing from them (no visit, no sign-in) for this many days. */
  z.object({
    type: z.literal("inactive"),
    days: z
      .number()
      .int()
      .min(flowLimits.inactiveDays.min)
      .max(flowLimits.inactiveDays.max),
  }),
  /**
   * Their organisation moved from one plan to another: from and to are
   * each a plan, or null for any. Starting, changing and ending a paid
   * plan all count.
   */
  z.object({
    type: z.literal("plan_changed"),
    from: planIdSchema.nullable(),
    to: planIdSchema.nullable(),
  }),
  /** Stripe couldn't take a payment from their organisation. */
  z.object({ type: z.literal("payment_failed") }),
  /**
   * A store checkout of theirs expired unpaid (PRD 151), and they may be
   * emailed about it; a product's slug narrows it to carts that had it.
   */
  z.object({
    type: z.literal("checkout_abandoned"),
    product: z.string().nullable(),
  }),
  /**
   * PRD 147, part C2: a ticket became valid (paid, free, approved or sold
   * at the door), for this event or any. Each ticket starts its attendee.
   */
  z.object({
    type: z.literal("ticket_bought"),
    eventId: z.string().nullable(),
  }),
  /** PRD 147, part C2: a ticket was let in at the door, at this event or any. */
  z.object({
    type: z.literal("ticket_checked_in"),
    eventId: z.string().nullable(),
  }),
]);
export type FlowTrigger = z.infer<typeof flowTriggerSchema>;

export const flowTriggerLabels: Record<FlowTriggerType, string> = {
  signed_up: "Signs up",
  subscribed: "Subscribes to the newsletter",
  bought: "Buys from the store",
  plan_started: "Starts a paid plan",
  plan_cancelled: "Cancels a paid plan",
  course_enrolled: "Enrols in a course",
  course_finished: "Finishes a course",
  event_attended: "Attends an event",
  tag_added: "Gets a tag",
  inactive: "Goes quiet",
  plan_changed: "Changes plan",
  payment_failed: "A payment fails",
  checkout_abandoned: "Leaves a checkout",
  ticket_bought: "Buys a ticket",
  ticket_checked_in: "Checks in",
};

/* Conditions --------------------------------------------------------- */

/**
 * What a "they've done" condition can ask about: the events the product
 * records that Analytics can use as a goal (analytics.ts), each kept with
 * the account that did it.
 */
export const flowEventNames = (
  Object.keys(analyticsEvents) as AnalyticsEventName[]
).filter(isGoalEvent) as [AnalyticsEventName, ...AnalyticsEventName[]];

/** "They've finished onboarding": an event's label as something they did. */
export function flowEventText(event: AnalyticsEventName) {
  return `They've ${lowerFirst(analyticsEvents[event].label)}`;
}

const lowerFirst = (text: string) =>
  `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const flowConditionOptions = [
  ...personConditionOptions,
  /** Enrolled and not finished: this course, or the one that set it off. */
  z.object({
    type: z.literal("course_unfinished"),
    courseId: z.string().nullable(),
  }),
  /** In a saved segment (segments.ts), checked when it's read. */
  z.object({
    type: z.literal("in_segment"),
    segmentId: z.string().min(1, "Pick a segment"),
  }),
  /**
   * The trigger's organisation, or else one of theirs, has a subscription
   * Stripe couldn't charge (past due or unpaid).
   */
  z.object({ type: z.literal("payment_overdue") }),
  /**
   * Their account did this, as the product's events record it (kept 400 days; PRD
   * 145, part C): the site's key action. Events a browser sends are only
   * recorded while analytics is allowed, so someone who said no to it
   * hasn't done it as far as this knows.
   */
  z.object({ type: z.literal("did"), event: z.enum(flowEventNames) }),
] as const;

export const flowConditionSchema = z.discriminatedUnion(
  "type",
  flowConditionOptions,
);
export type FlowCondition = z.infer<typeof flowConditionSchema>;
export type FlowConditionType = FlowCondition["type"];

/** What a branch can check: any condition, or an earlier email opened. */
export const flowBranchConditionSchema = z.discriminatedUnion("type", [
  ...flowConditionOptions,
  /**
   * They opened this email step of the automation, as its pixel saw it.
   * Mail apps that load images for privacy open everything, so it's a hint.
   */
  z.object({
    type: z.literal("opened"),
    stepId: z.string().min(1, "Pick an email"),
  }),
]);
export type FlowBranchCondition = z.infer<typeof flowBranchConditionSchema>;
export type FlowBranchConditionType = FlowBranchCondition["type"];

export const flowConditionLabels: Record<FlowBranchConditionType, string> = {
  ...personConditionLabels,
  course_unfinished: "They haven't finished the course",
  in_segment: "They're in the segment",
  payment_overdue: "Their payment is overdue",
  did: "They've done something",
  opened: "They opened the email",
};

/** Whether a condition is about the person alone (a segment's kind). */
export const isPersonCondition = (
  condition: FlowBranchCondition,
): condition is PersonCondition =>
  personConditionOptions.some(
    (option) => option.shape.type.value === condition.type,
  );

/* Steps -------------------------------------------------------------- */

const stepId = z
  .string()
  .regex(
    /^[a-z0-9-]{1,40}$/,
    "A step id is short, lower-case letters, numbers and dashes",
  );

const flowLeafStepOptions = [
  z.object({
    id: stepId,
    type: z.literal("wait"),
    amount: z
      .number()
      .int()
      .min(1)
      .max(flowLimits.waitDays * 24),
    unit: z.enum(["hours", "days"]),
  }),
  /** An email to them, through the newsletter's sender. */
  z.object({
    id: stepId,
    type: z.literal("email"),
    subject: z.string().trim().max(flowLimits.subjectMax),
    preheader: z.string().trim().max(flowLimits.preheaderMax),
    /** Markdown. `{{first_name}}` is their first name, or "there". */
    body: z.string().max(flowLimits.bodyMax),
    /**
     * It markets something (a plan, an offer), so it goes only to people
     * who agreed to marketing email: confirmed newsletter subscribers (PRD
     * 145, part C). Anyone else is passed over and moves on.
     */
    marketing: z.boolean().optional(),
    /**
     * Built in Design (PRD 146): its blocks are sent in place of the body,
     * and `{{first_name}}` in them is filled as in the body.
     */
    design: emailTreeSchema.nullable().optional(),
    /**
     * An abandoned checkout's email (PRD 151): a single-use code for this
     * much off, made from the store's discounts as the email is sent and
     * expiring with its resume link. Null or missing: no code.
     */
    discount: z
      .object({
        percentOff: z
          .number()
          .int()
          .min(recoveryLimits.percentOff.min)
          .max(recoveryLimits.percentOff.max),
      })
      .nullable()
      .optional(),
  }),
  z.object({
    id: stepId,
    type: z.literal("tag"),
    action: z.enum(["add", "remove"]),
    tag: flowTagSchema,
  }),
  /**
   * Gives months of a plan to their organisation as a prepaid term (the
   * store's plan grants), or ends the terms automations gave it.
   */
  z.object({
    id: stepId,
    type: z.literal("access"),
    action: z.enum(["give", "take"]),
    plan: paidPlanIdSchema,
    months: z.number().int().min(1).max(flowLimits.accessMonths),
  }),
  /** An email to every admin, naming who and which automation. */
  z.object({
    id: stepId,
    type: z.literal("notify"),
    subject: z.string().trim().max(flowLimits.subjectMax),
    body: z.string().trim().max(flowLimits.noticeMax),
  }),
  /**
   * A job for the site's own agent about this person (PRD 152): it waits
   * until an agent claims it over MCP, and the person moves on at once.
   */
  z.object({
    id: stepId,
    type: z.literal("agent"),
    instructions: z.string().trim().max(agentJobLimits.instructionsMax),
  }),
] as const;

/** A step that does one thing: anything but a branch. */
export const flowLeafStepSchema = z.discriminatedUnion(
  "type",
  flowLeafStepOptions,
);
export type FlowLeafStep = z.infer<typeof flowLeafStepSchema>;

const flowPathSchema = z
  .array(flowLeafStepSchema)
  .max(
    flowLimits.pathSteps,
    `A path has at most ${flowLimits.pathSteps} steps`,
  );

/**
 * If its condition holds they take the yes path, else the no path, then
 * carry on after it. Either path can be empty; a branch holds no branches.
 */
export const flowBranchStepSchema = z.object({
  id: stepId,
  type: z.literal("branch"),
  condition: flowBranchConditionSchema,
  yes: flowPathSchema,
  no: flowPathSchema,
});
export type FlowBranchStep = z.infer<typeof flowBranchStepSchema>;

export const flowStepSchema = z.discriminatedUnion("type", [
  ...flowLeafStepOptions,
  flowBranchStepSchema,
]);
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowStepType = FlowStep["type"];
export const flowBranchPaths = ["yes", "no"] as const;
export type FlowBranchPath = (typeof flowBranchPaths)[number];

export const flowStepLabels: Record<FlowStepType, string> = {
  wait: "Wait",
  email: "Send an email",
  tag: "Add or remove a tag",
  access: "Give or take access",
  notify: "Tell the admins",
  branch: "If, otherwise",
  agent: "Ask your agent",
};

/** Where a step is in an automation, and what comes after it. */
export type FlowPlace = {
  step: FlowStep;
  /** "Step 3", or "Step 3's yes path, step 2". */
  name: string;
  /** The branch and path it's in, or null in the main list. */
  branch: { id: string; path: FlowBranchPath } | null;
  /**
   * The step after it, or null at the end. A path's last step goes on to
   * the step after its branch; a branch's own is where an empty path goes.
   */
  next: string | null;
  /** Its place in walking order: a branch, then its yes path, then no. */
  order: number;
};

/** Every step, by id, in walking order. */
export function flowPlaces(steps: readonly FlowStep[]) {
  const places = new Map<string, FlowPlace>();
  let order = 0;
  steps.forEach((step, index) => {
    const after = steps[index + 1]?.id ?? null;
    const name = `Step ${index + 1}`;
    places.set(step.id, { step, name, branch: null, next: after, order });
    order++;
    if (step.type !== "branch") return;
    for (const path of flowBranchPaths)
      step[path].forEach((inner, at) => {
        places.set(inner.id, {
          step: inner,
          name: `${name}'s ${path} path, step ${at + 1}`,
          branch: { id: step.id, path },
          next: step[path][at + 1]?.id ?? after,
          order,
        });
        order++;
      });
  });
  return places;
}

/** Every step in walking order, branches' paths included. */
export const flowAllSteps = (steps: readonly FlowStep[]) =>
  [...flowPlaces(steps).values()].map((place) => place.step);

/** Every condition an automation checks: its own, then its branches'. */
export const flowAllConditions = (
  flow: Pick<FlowInput, "conditions" | "steps">,
): FlowBranchCondition[] => [
  ...flow.conditions,
  ...flow.steps.flatMap((step) =>
    step.type === "branch" ? [step.condition] : [],
  ),
];

/** The saved segments of people an automation names. */
export const flowSegmentIds = (flow: Pick<FlowInput, "conditions" | "steps">) =>
  new Set(
    flowAllConditions(flow).flatMap((condition) =>
      condition.type === "in_segment" ? [condition.segmentId] : [],
    ),
  );

/** A wait's length in milliseconds. */
export function waitMs(step: Extract<FlowStep, { type: "wait" }>) {
  return step.amount * (step.unit === "days" ? 24 : 1) * 60 * 60 * 1000;
}

/** "3 days", "1 hour". */
export function waitText(
  step: Pick<Extract<FlowStep, { type: "wait" }>, "amount" | "unit">,
) {
  const unit = step.unit === "days" ? "day" : "hour";
  return `${step.amount} ${unit}${step.amount === 1 ? "" : "s"}`;
}

/**
 * `{{first_name}}` filled in: their first name, or "there". Only its
 * letters are kept, with an apostrophe or a dash inside it ("O'Brien",
 * "Jean-Luc"): whoever signs up types their name, and an email's words are
 * Markdown, so a name mustn't carry a link, an image or HTML into an email
 * the site sends.
 */
export function fillFirstName(text: string, name: string | null | undefined) {
  const word = (name ?? "").trim().split(/\s+/)[0] ?? "";
  const first =
    word
      .replace(/[^\p{L}\p{M}'’-]/gu, "")
      .replace(/^['’-]+|['’-]+$/g, "")
      .slice(0, 40) || "there";
  return text.replace(/\{\{\s*first_name\s*\}\}/g, () => first);
}

/* An automation ------------------------------------------------------ */

export const flowStatuses = ["draft", "on", "off"] as const;
export type FlowStatus = (typeof flowStatuses)[number];

export const flowInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name the automation")
      .max(flowLimits.nameMax),
    description: z.string().trim().max(flowLimits.descriptionMax).default(""),
    trigger: flowTriggerSchema,
    conditions: z.array(flowConditionSchema).max(flowLimits.conditions),
    steps: z.array(flowStepSchema).max(flowLimits.steps),
    /** Someone can go through it again each time it's set off. */
    repeat: z.boolean(),
  })
  .superRefine((flow, ctx) => {
    const ids = new Set<string>();
    const all = flow.steps.flatMap((step, index) => [
      { step, path: ["steps", index] },
      ...(step.type === "branch"
        ? flowBranchPaths.flatMap((side) =>
            step[side].map((inner, at) => ({
              step: inner,
              path: ["steps", index, side, at],
            })),
          )
        : []),
    ]);
    for (const { step, path } of all) {
      if (ids.has(step.id))
        ctx.addIssue({
          code: "custom",
          path: [...path, "id"],
          message: "Two steps have the same id",
        });
      ids.add(step.id);
    }
    if (all.length > flowLimits.allSteps)
      ctx.addIssue({
        code: "custom",
        path: ["steps"],
        message: `An automation has at most ${flowLimits.allSteps} steps in all`,
      });
  });
export type FlowInput = z.infer<typeof flowInputSchema>;

/**
 * What stops an automation being turned on, in plain words; null when it
 * can go. Drafts can be saved with any of these.
 */
export function flowProblem(
  flow: Pick<FlowInput, "steps"> & { trigger?: FlowTrigger },
): string | null {
  // An abandoned checkout's emails have its link and its message (PRD 151).
  const slots =
    flow.trigger?.type === "checkout_abandoned"
      ? checkoutEmailSlots
      : undefined;
  const places = [...flowPlaces(flow.steps).values()];
  if (
    !places.some(({ step }) => step.type !== "wait" && step.type !== "branch")
  )
    return "Add a step that does something: an email, a tag, access, a note to the admins or a job for your agent.";
  for (const { step, name, order } of places) {
    if (step.type === "email" && step.design) {
      if (!step.subject) return `${name}'s email needs a subject.`;
      const problem = emailTreeProblems(step.design, slots).find(
        (each) => each.level === "error",
      );
      if (problem) return `${name}'s email: ${problem.message}`;
    } else if (step.type === "email" && (!step.subject || !step.body.trim()))
      return `${name}'s email needs a subject and words.`;
    if (step.type === "email" && step.discount && !slots)
      return `${name}'s email makes a code, which only an abandoned checkout's emails can do.`;
    if (step.type === "notify" && !step.subject)
      return `${name}'s note to the admins needs a subject.`;
    if (step.type === "agent" && !step.instructions)
      return `${name}'s job for your agent needs instructions.`;
    if (step.type !== "branch") continue;
    if (!step.yes.length && !step.no.length)
      return `${name}'s branch needs a step on at least one of its paths.`;
    const { condition } = step;
    if (condition.type === "opened") {
      const email = places.find((place) => place.step.id === condition.stepId);
      if (email?.step.type !== "email" || email.order >= order)
        return `${name}'s branch checks an email that isn't before it.`;
    }
  }
  return null;
}

export const flowPersonSchema = z.object({
  /** An admin or an agent, by name; null once they're gone. */
  name: z.string(),
  agent: z.boolean(),
});

export const flowCountsSchema = z.object({
  /** In it now. */
  active: z.number().int(),
  /** Went through every step. */
  done: z.number().int(),
  /** Left early: it was turned off, they stopped matching, or a step failed. */
  left: z.number().int(),
});

/**
 * Why nothing on this site can set the trigger off as the site is now
 * (billing is off, there's no course), in a sentence; null when it can.
 * The server decides (`triggerCantFire`). It's a warning: the automation
 * can still be made and turned on, and starts people once it can.
 */
const flowCantFireSchema = z.string().nullable().default(null);

export const flowSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  status: z.enum(flowStatuses),
  trigger: flowTriggerSchema,
  steps: z.number().int(),
  emails: z.number().int(),
  starter: z.string().nullable(),
  counts: flowCountsSchema,
  updatedAt: z.string(),
  updatedBy: flowPersonSchema.nullable(),
  cantFire: flowCantFireSchema,
});
export type FlowSummary = z.infer<typeof flowSummarySchema>;

export const flowSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  status: z.enum(flowStatuses),
  trigger: flowTriggerSchema,
  conditions: z.array(flowConditionSchema),
  steps: z.array(flowStepSchema),
  repeat: z.boolean(),
  starter: z.string().nullable(),
  createdBy: flowPersonSchema.nullable(),
  updatedBy: flowPersonSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** When it was last turned on; null for a draft. */
  enabledAt: z.string().nullable(),
  /** What stops it being turned on, or null. */
  problem: z.string().nullable(),
  cantFire: flowCantFireSchema,
});
export type Flow = z.infer<typeof flowSchema>;

export const flowMoneySchema = z.object({
  currency: z.string(),
  /** Minor units, after tax, before refunds. */
  amount: z.number().int(),
});

export const flowStepStatsSchema = z.object({
  stepId: z.string(),
  /** In this step now: waiting, or an email waiting on the sender. */
  here: z.number().int(),
  /** Went through it. */
  done: z.number().int(),
  /** Passed it without its effect, with why in the activity. */
  skipped: z.number().int(),
  failed: z.number().int(),
  /** Emails: sent, stopped by an unsubscribe from one, and what they earned. */
  sent: z.number().int(),
  /** Emails: opened, as their pixel saw it (a hint: some mail apps open all). */
  opened: z.number().int(),
  unsubscribes: z.number().int(),
  earned: z.array(flowMoneySchema),
  buyers: z.number().int(),
  /** A branch: who took each path. */
  yes: z.number().int(),
  no: z.number().int(),
});
export type FlowStepStats = z.infer<typeof flowStepStatsSchema>;

export const flowDetailSchema = z.object({
  flow: flowSchema,
  counts: flowCountsSchema,
  stats: z.array(flowStepStatsSchema),
  /** Whether its emails can go now, and why not. */
  email: z.object({ ready: z.boolean(), reason: z.string().nullable() }),
});
export type FlowDetail = z.infer<typeof flowDetailSchema>;

export const flowRunStatuses = ["active", "done", "left"] as const;

export const flowRunSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  userId: z.string().nullable(),
  status: z.enum(flowRunStatuses),
  /** The step they're on (active), or where they stopped. */
  stepId: z.string().nullable(),
  /** When the step they're on is due (a wait's end). */
  dueAt: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  /** Why they left, in a sentence. */
  reason: z.string().nullable(),
});
export type FlowRun = z.infer<typeof flowRunSchema>;

export const flowPeopleQuerySchema = z.object({
  step: z.string().optional(),
  status: z.enum(flowRunStatuses).optional(),
  offset: z.coerce.number().int().min(0).default(0),
});
export type FlowPeopleQuery = z.infer<typeof flowPeopleQuerySchema>;

export const flowPeopleSchema = z.object({
  people: z.array(flowRunSchema),
  total: z.number().int(),
});
export type FlowPeople = z.infer<typeof flowPeopleSchema>;

export const flowActivityOutcomes = [
  "done",
  "sent",
  "skipped",
  "failed",
] as const;

export const flowActivitySchema = z.object({
  id: z.string(),
  runId: z.string(),
  email: z.string(),
  stepId: z.string(),
  outcome: z.enum(flowActivityOutcomes),
  detail: z.string(),
  at: z.string(),
});
export type FlowActivity = z.infer<typeof flowActivitySchema>;

export const flowActivityListSchema = z.object({
  activity: z.array(flowActivitySchema),
});

export const flowTurnSchema = z.discriminatedUnion("on", [
  /**
   * On, with the `updatedAt` the admin saw: a save since then (theirs in
   * another tab, or an agent's) is refused, so what's turned on is what
   * they read.
   */
  z.object({ on: z.literal(true), updatedAt: z.string().optional() }),
  /** Off: people in it finish their steps, or leave now. */
  z.object({ on: z.literal(false), people: z.enum(["finish", "leave"]) }),
]);
export type FlowTurn = z.infer<typeof flowTurnSchema>;

export const flowTestSchema = z.object({ stepId: z.string() });

/** An email step as the editor has it, to draw (PRD 146): saves nothing. */
export const flowEmailPreviewSchema = z.object({
  step: z.object({
    subject: z.string().max(flowLimits.subjectMax),
    preheader: z.string().max(flowLimits.preheaderMax),
    body: z.string().max(flowLimits.bodyMax),
    design: emailTreeSchema.nullable().optional(),
  }),
  /**
   * An abandoned checkout's email (PRD 151): drawn with an example cart in
   * its message block, and a code when the step makes one.
   */
  checkout: z
    .object({ percentOff: z.number().int().nullable() })
    .nullable()
    .optional(),
});
export type FlowEmailPreview = z.infer<typeof flowEmailPreviewSchema>;
export const flowTestResultSchema = z.object({ sentTo: z.string() });

export const flowCreateSchema = z.union([
  z.object({ starter: z.string() }),
  flowInputSchema,
]);
export type FlowCreate = z.infer<typeof flowCreateSchema>;

/* The editor's choices ----------------------------------------------- */

export const flowOptionsSchema = z.object({
  plans: z.array(z.object({ id: planIdSchema, name: z.string() })),
  courses: z.array(z.object({ id: z.string(), title: z.string() })),
  products: z.array(z.object({ slug: z.string(), title: z.string() })),
  /** Tags in use, by automations or on people. */
  tags: z.array(z.string()),
  /** Saved segments, for a condition or a branch. */
  segments: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Events that sell tickets (PRD 147, part C2), for a ticket's triggers. */
  events: z.array(z.object({ id: z.string(), title: z.string() })).default([]),
});
export type FlowOptions = z.infer<typeof flowOptionsSchema>;

export const flowStarterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  /** An automation made from it already, if any. */
  usedBy: z.string().nullable(),
  cantFire: flowCantFireSchema,
});
export type FlowStarterSummary = z.infer<typeof flowStarterSchema>;

export const flowListSchema = z.object({
  flows: z.array(flowSummarySchema),
  starters: z.array(flowStarterSchema),
  options: flowOptionsSchema,
  email: z.object({ ready: z.boolean(), reason: z.string().nullable() }),
});
export type FlowList = z.infer<typeof flowListSchema>;

/* The starters ------------------------------------------------------- */

/**
 * A ready-made automation. `billingSteps` go on the end only on a site
 * with billing on (`starterInput`).
 */
export type FlowStarter = FlowInput & {
  id: string;
  billingSteps?: readonly FlowStep[];
};

/** Each paid plan in a line: what it's for, its price and its trial. */
const paidPlansText = paidPlanIds
  .map((id) => {
    const plan = plans[id];
    const forWhom = lowerFirst(plan.description).replace(/\.$/, "");
    const trial = planLines(plan).trial;
    return `- **${plan.name}**, ${forWhom}: ${plan.price}${trial ? `, with a ${trial}` : ""}.`;
  })
  .join("\n");

/**
 * Ready-made automations, made as drafts to read and change before
 * turning on: onboarding and a welcome for everyone who signs up (which
 * any site can use, with no billing or courses), a welcome for each paid
 * plan, a win-back after a cancellation, a nudge for a course left
 * unfinished and a failed payment's reminders.
 */
export const flowStarters: readonly FlowStarter[] = [
  {
    id: "onboarding",
    name: "Onboarding",
    description:
      "A week for everyone who signs up: a welcome, getting started on day 1, a nudge on day 3 if they haven't done the key action, a check-in on day 7, and with billing on, a plan reminder on day 10 for anyone on Free. Works on any site.",
    trigger: { type: "signed_up" },
    conditions: [],
    repeat: false,
    steps: [
      {
        id: "welcome",
        type: "email",
        subject: "Welcome, {{first_name}}",
        preheader: "Your account is ready.",
        body: "Hi {{first_name}},\n\nThanks for signing up. Your account is ready, and you can sign in any time to pick up where you left off.\n\nTomorrow we'll send a short note on getting started. Until then, have a look around.\n\nReply to this email if you get stuck: a person reads every one.",
      },
      { id: "wait-1-day", type: "wait", amount: 1, unit: "days" },
      {
        id: "getting-started",
        type: "email",
        subject: "Getting started",
        preheader: "Three things worth doing first.",
        body: "Hi {{first_name}},\n\nHere's how most people get going:\n\n1. Finish setting up your account, so it's yours.\n2. Try the thing you came here to do, once, start to finish.\n3. Invite someone who'd find it useful.\n\nEach takes a few minutes. Reply if you'd like a hand with any of them.",
      },
      { id: "wait-2-days", type: "wait", amount: 2, unit: "days" },
      {
        id: "key-action",
        type: "branch",
        condition: { type: "did", event: "onboarding_completed" },
        yes: [],
        no: [
          {
            id: "nudge",
            type: "email",
            subject: "You're one step from getting going",
            preheader: "Pick up where you left off.",
            body: "Hi {{first_name}},\n\nYou signed up a few days ago but haven't finished setting up yet. It takes a couple of minutes, and it's where everything else starts.\n\nSign in to pick up where you left off, or reply and tell us what got in the way.",
          },
        ],
      },
      { id: "wait-4-days", type: "wait", amount: 4, unit: "days" },
      {
        id: "check-in",
        type: "email",
        subject: "How's your first week going?",
        preheader: "One line is plenty.",
        body: "Hi {{first_name}},\n\nYou've had your account for a week, so this is a quick check-in.\n\nIs there something you were hoping to do and couldn't? Reply and tell us. One line is plenty, and a person reads every reply.",
      },
    ],
    billingSteps: [
      { id: "wait-3-days", type: "wait", amount: 3, unit: "days" },
      {
        id: "on-free",
        type: "branch",
        condition: { type: "plan", plans: ["free"] },
        yes: [
          {
            id: "plans",
            type: "email",
            subject: plans.pro.trialDays
              ? `Try ${plans.pro.name} free for ${plans.pro.trialDays} days`
              : `When you're ready for more than ${plans.free.name}`,
            preheader: "What each plan adds, and what it costs.",
            body: `Hi {{first_name}},\n\nYou've been on the ${plans.free.name} plan for ten days. When you're ready for more:\n\n${paidPlansText}\n\nCompare them on your billing page, or reply with any questions.`,
            marketing: true,
          },
        ],
        no: [],
      },
    ],
  },
  {
    id: "welcome-member",
    name: "Welcome a new member",
    description:
      "Two emails for everyone who signs up: a welcome with where to begin, then a check-in three days later. Works on any site, with no billing or courses.",
    trigger: { type: "signed_up" },
    conditions: [],
    repeat: false,
    steps: [
      {
        id: "welcome",
        type: "email",
        subject: "Welcome, {{first_name}}",
        preheader: "Here's where to start.",
        body: "Hi {{first_name}},\n\nThanks for joining. Your account is ready, and you can sign in any time to pick up where you left off.\n\nA good place to start is to have a look around and say hello.\n\nReply to this email if you get stuck: a person reads every one.",
      },
      { id: "wait-3-days", type: "wait", amount: 3, unit: "days" },
      {
        id: "check-in",
        type: "email",
        subject: "How are you getting on?",
        preheader: "One line is plenty.",
        body: "Hi {{first_name}},\n\nYou joined a few days ago, so this is a quick check-in.\n\nIf there's something you were hoping to find and haven't, reply and tell us. One line is plenty, and it helps us make this better for you.",
      },
    ],
  },
  {
    id: "welcome-pro",
    name: "Welcome to Pro",
    description:
      "Two emails for people who start Pro: a welcome with where to begin, then the features they haven't tried.",
    trigger: { type: "plan_started", plan: "pro" },
    conditions: [{ type: "plan", plans: ["pro"] }],
    repeat: false,
    steps: [
      {
        id: "welcome",
        type: "email",
        subject: "Welcome to Pro, {{first_name}}",
        preheader: "Here's where to start.",
        body: "Hi {{first_name}},\n\nThanks for upgrading to Pro. Everything in your plan is open now.\n\nA good place to start is your dashboard, where you can invite your team.\n\nReply to this email if you get stuck: a person reads every one.",
      },
      { id: "wait-3-days", type: "wait", amount: 3, unit: "days" },
      {
        id: "tips",
        type: "email",
        subject: "Three things Pro does that you might not have tried",
        preheader: "Each takes a minute.",
        body: "Hi {{first_name}},\n\nNow you've had Pro for a few days, here are three things people like most:\n\n- the API, for connecting your own tools;\n- more projects, for keeping work apart;\n- room for up to five people.\n\nReply and tell us what you're working on.",
      },
    ],
  },
  {
    id: "welcome-team",
    name: "Welcome to Team",
    description:
      "For organisations that start Team: a welcome to the owner, then a nudge to invite everyone, and a note to the admins.",
    trigger: { type: "plan_started", plan: "team" },
    conditions: [{ type: "plan", plans: ["team"] }],
    repeat: false,
    steps: [
      {
        id: "welcome",
        type: "email",
        subject: "Welcome to Team, {{first_name}}",
        preheader: "Bring everyone in.",
        body: "Hi {{first_name}},\n\nThanks for choosing Team. Your organisation's seats are ready.\n\nInvite your colleagues from the organisation's settings, and they'll have everything you have.",
      },
      {
        id: "tell-admins",
        type: "notify",
        subject: "A new Team customer",
        body: "Someone started the Team plan. It may be worth a personal hello.",
      },
      { id: "wait-5-days", type: "wait", amount: 5, unit: "days" },
      {
        id: "invite",
        type: "email",
        subject: "Has everyone joined?",
        preheader: "Invitations take a minute.",
        body: "Hi {{first_name}},\n\nTeams get the most from the plan once everyone's in. If anyone's still missing, send them an invitation from your organisation's settings.",
      },
    ],
  },
  {
    id: "win-back",
    name: "Win back a cancelled customer",
    description:
      "After a paid plan ends: a note to the admins, then two emails a week apart. Anyone who comes back to a paid plan leaves it.",
    trigger: { type: "plan_cancelled", plan: null },
    conditions: [{ type: "plan", plans: ["free"] }],
    repeat: true,
    steps: [
      {
        id: "tell-admins",
        type: "notify",
        subject: "A customer cancelled",
        body: "A paid plan ended. The win-back emails start in two days.",
      },
      { id: "wait-2-days", type: "wait", amount: 2, unit: "days" },
      {
        id: "ask",
        type: "email",
        subject: "Can we ask why you left?",
        preheader: "One line is plenty.",
        body: "Hi {{first_name}},\n\nYour paid plan has ended. We're sorry to see you go.\n\nIf you have a minute, reply and tell us why. One line is plenty, and it helps us make the product better.\n\nYour account and your work are still here whenever you want them.",
      },
      { id: "wait-7-days", type: "wait", amount: 7, unit: "days" },
      {
        id: "come-back",
        type: "email",
        subject: "What's new since you left",
        preheader: "Pick up where you left off.",
        body: "Hi {{first_name}},\n\nA quick note on what's changed since you left. Everything you made is where you left it, and you can start your plan again from your billing page at any time.",
      },
    ],
  },
  {
    id: "unfinished-course",
    name: "Nudge an unfinished course",
    description:
      "A week after someone enrols, an email if they haven't finished, and another a week later. Finishing the course takes them out.",
    trigger: { type: "course_enrolled", courseId: null },
    conditions: [{ type: "course_unfinished", courseId: null }],
    repeat: false,
    steps: [
      { id: "wait-7-days", type: "wait", amount: 7, unit: "days" },
      {
        id: "nudge",
        type: "email",
        subject: "Pick up where you left off",
        preheader: "Your next lesson is waiting.",
        body: "Hi {{first_name}},\n\nYou started a course a week ago. Your place is saved, so the next lesson is one click away.\n\nTwenty minutes this week is enough to keep going.",
      },
      { id: "wait-7-days-2", type: "wait", amount: 7, unit: "days" },
      {
        id: "last-nudge",
        type: "email",
        subject: "Still want to finish?",
        preheader: "Everything's where you left it.",
        body: "Hi {{first_name}},\n\nJust a last note: your course is still waiting for you, with your progress saved. Reply if something's in the way, and we'll help.",
      },
    ],
  },
  {
    id: "failed-payment",
    name: "Recover a failed payment",
    description:
      "When a payment fails: an email asking them to update their card, then three days later, if it's still overdue, a second email and a note to the admins.",
    trigger: { type: "payment_failed" },
    conditions: [],
    repeat: true,
    steps: [
      {
        id: "update-card",
        type: "email",
        subject: "Your payment didn't go through",
        preheader: "Updating your card takes a minute.",
        body: "Hi {{first_name}},\n\nWe couldn't take your last payment. It happens: a card expires, or the bank says no.\n\nYou can update your card from your billing page. Your plan carries on meanwhile, and we'll try the payment again.",
      },
      { id: "wait-3-days", type: "wait", amount: 3, unit: "days" },
      {
        id: "still-overdue",
        type: "branch",
        condition: { type: "payment_overdue" },
        yes: [
          {
            id: "reminder",
            type: "email",
            subject: "Your plan needs a new card",
            preheader: "So nothing stops.",
            body: "Hi {{first_name}},\n\nYour payment still hasn't gone through. Update your card from your billing page so your plan doesn't end.\n\nReply if something's wrong and we'll help.",
          },
          {
            id: "tell-admins",
            type: "notify",
            subject: "A payment is still overdue",
            body: "A customer's payment failed three days ago and still hasn't gone through. A personal note may help.",
          },
        ],
        no: [],
      },
    ],
  },
  {
    id: "abandoned-checkout",
    name: "Win back an abandoned checkout",
    description:
      "When a store checkout expires unpaid: an hour later an email with their cart and a link that opens it again, then a day later a reminder, with a single-use code if you set one. Only people who agreed to marketing email, once a week at most, and anyone who buys leaves it.",
    trigger: { type: "checkout_abandoned", product: null },
    conditions: [],
    repeat: true,
    steps: [
      { id: "wait-1-hour", type: "wait", amount: 1, unit: "hours" },
      {
        id: "your-cart",
        type: "email",
        subject: "You left something in your cart",
        preheader: "It's saved just as you left it.",
        body: "Hi {{first_name}}, your cart is saved just as you left it.",
        design: recoveryFirstDesign,
      },
      { id: "wait-1-day", type: "wait", amount: 1, unit: "days" },
      {
        id: "still-waiting",
        type: "email",
        subject: "Your cart is still waiting",
        preheader: "Everything's where you left it.",
        body: "Hi {{first_name}}, your cart is still saved.",
        design: recoverySecondDesign,
        discount: null,
      },
    ],
  },
];

export function flowStarter(id: string) {
  return flowStarters.find((starter) => starter.id === id) ?? null;
}

/** A starter as a site's draft: its billing steps only with billing on. */
export function starterInput(
  starter: FlowStarter,
  site: { billing: boolean },
): FlowInput {
  const { id: _id, billingSteps = [], ...input } = starter;
  return {
    ...input,
    steps: site.billing ? [...input.steps, ...billingSteps] : input.steps,
  };
}

/* The one-click unsubscribe ------------------------------------------ */

export const flowUnsubscribeSchema = z.object({ token: z.string().min(1) });
export const flowUnsubscribeResultSchema = z.object({
  /** Their address, masked: `j•••@e•••.com`. */
  email: z.string(),
});
