import { z } from "zod";
import { paidPlanIdSchema, planIdSchema } from "./billing.js";

/*
 * Automations for people (PRD 123, part A): a trigger, optional
 * conditions, and steps run one after another for each person who sets it
 * off. Admin → Automations → For people edits them as a list. They're the
 * person-by-person kind; the recipes beside them (PRD 82, automations.ts)
 * report to the team. See docs/handbook/38-automations.md.
 */

export const flowLimits = {
  nameMax: 80,
  descriptionMax: 300,
  steps: 20,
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
export const flowTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Name the tag")
  .max(flowLimits.tagMax)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lower-case letters, numbers and dashes, like paid-customer",
  );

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
  /** They said they're going to a community event, and it has ended. */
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
};

/* Conditions --------------------------------------------------------- */

export const flowConditionSchema = z.discriminatedUnion("type", [
  /** Their best plan, across their organisations, is one of these. */
  z.object({
    type: z.literal("plan"),
    plans: z.array(planIdSchema).min(1, "Pick at least one plan"),
  }),
  z.object({ type: z.literal("has_tag"), tag: flowTagSchema }),
  z.object({ type: z.literal("lacks_tag"), tag: flowTagSchema }),
  /** A confirmed newsletter subscriber. */
  z.object({ type: z.literal("subscribed") }),
  /** Enrolled and not finished: this course, or the one that set it off. */
  z.object({
    type: z.literal("course_unfinished"),
    courseId: z.string().nullable(),
  }),
]);
export type FlowCondition = z.infer<typeof flowConditionSchema>;
export type FlowConditionType = FlowCondition["type"];

export const flowConditionLabels: Record<FlowConditionType, string> = {
  plan: "Their plan is",
  has_tag: "They have the tag",
  lacks_tag: "They don't have the tag",
  subscribed: "They subscribe to the newsletter",
  course_unfinished: "They haven't finished the course",
};

/* Steps -------------------------------------------------------------- */

const stepId = z
  .string()
  .regex(
    /^[a-z0-9-]{1,40}$/,
    "A step id is short, lower-case letters, numbers and dashes",
  );

export const flowStepSchema = z.discriminatedUnion("type", [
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
]);
export type FlowStep = z.infer<typeof flowStepSchema>;
export type FlowStepType = FlowStep["type"];

export const flowStepLabels: Record<FlowStepType, string> = {
  wait: "Wait",
  email: "Send an email",
  tag: "Add or remove a tag",
  access: "Give or take access",
  notify: "Tell the admins",
};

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
    flow.steps.forEach((step, index) => {
      if (ids.has(step.id))
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "id"],
          message: "Two steps have the same id",
        });
      ids.add(step.id);
    });
  });
export type FlowInput = z.infer<typeof flowInputSchema>;

/**
 * What stops an automation being turned on, in plain words; null when it
 * can go. Drafts can be saved with any of these.
 */
export function flowProblem(flow: Pick<FlowInput, "steps">): string | null {
  if (!flow.steps.some((step) => step.type !== "wait"))
    return "Add a step that does something: an email, a tag, access or a note to the admins.";
  for (const [index, step] of flow.steps.entries()) {
    const n = index + 1;
    if (step.type === "email" && (!step.subject || !step.body.trim()))
      return `Step ${n}'s email needs a subject and words.`;
    if (step.type === "notify" && !step.subject)
      return `Step ${n}'s note to the admins needs a subject.`;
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
  unsubscribes: z.number().int(),
  earned: z.array(flowMoneySchema),
  buyers: z.number().int(),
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
});
export type FlowOptions = z.infer<typeof flowOptionsSchema>;

export const flowStarterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  /** An automation made from it already, if any. */
  usedBy: z.string().nullable(),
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
 * Ready-made automations, made as drafts to read and change before
 * turning on: a welcome for each paid plan, a win-back after a
 * cancellation and a nudge for a course left unfinished.
 */
export const flowStarters: readonly (FlowInput & { id: string })[] = [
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
];

export function flowStarter(id: string) {
  return flowStarters.find((starter) => starter.id === id) ?? null;
}

/* The one-click unsubscribe ------------------------------------------ */

export const flowUnsubscribeSchema = z.object({ token: z.string().min(1) });
export const flowUnsubscribeResultSchema = z.object({
  /** Their address, masked: `j•••@e•••.com`. */
  email: z.string(),
});
