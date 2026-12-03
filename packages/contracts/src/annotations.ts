/*
 * Annotate (PRD 111): notes pinned on a component in Admin → Design, which
 * an admin can hand to their own agent as design tasks (PRD 109). A note is
 * a PRD 83 comment thread with a component as its target instead of a page:
 * replies, mentions, unread and resolve work as they do on a page.
 *
 * A note's target is the workshop's id for the component (`ui:Button`,
 * `block:PricingPlans`, `feature:admin.Tile`, `component:<id>`), a reusable
 * component's variant if it was pinned on one, and the state, width and
 * theme it was pinned at. The pin snaps to the nearest component boundary
 * under the click and keeps its name and a path to find it again.
 */
import { z } from "zod";
import { variantIdPattern } from "./components.js";
import {
  type DesignTaskStatus,
  designTargetKind,
  designTargetPattern,
  designTaskIdSchema,
  designTaskStatuses,
  isOpenDesignTask,
} from "./design-tasks.js";
import {
  commentBodySchema,
  commentPersonSchema,
  pageCommentSchema,
} from "./page-comments.js";

export const annotationLimits = {
  /** Open notes on one component; resolving makes room. */
  openPerComponent: 200,
  /** Notes one Fix all sends to the agent. */
  fix: 20,
  /** Notes a list returns: every open one, then the newest resolved. */
  list: 400,
  /** What the inbox lists of each kind. */
  inbox: 20,
} as const;

/** An element's path: child indexes from its state's root, `0.2.1`. */
export const annotationPathPattern = /^(?:\d{1,4}(?:\.\d{1,4}){0,40})?$/;

/** Where a note was pinned: a component's view, or compare (PRD 110). */
export const annotationViews = ["workshop", "compare"] as const;
export type AnnotationView = (typeof annotationViews)[number];

// A pin's element and state read whole to everyone who can see the note, a
// read-only demo account too (PRD 114), so neither can be a sentence: what
// the app writes there never holds an "@" or more than four digits.
const fewDigits = (value: string) => (value.match(/\d/g)?.length ?? 0) <= 4;

/**
 * What the app calls an element a pin snapped to inside a component
 * (`nameOf` in the web app's annotate/snap.ts): a slot, class, role or tag
 * name in sentence case ("Button", "Menu item", "Price card"). A pin on
 * the whole component is named after the component instead, which only the
 * server can check.
 */
export function isAnnotationElementLabel(name: string): boolean {
  const first = name.slice(0, 1);
  return (
    name === first.toUpperCase() + name.slice(1).toLowerCase() &&
    !/\s{2}|@/.test(name) &&
    fewDigits(name)
  );
}

/**
 * A workshop state's name as its code writes it (`default`, `hover`,
 * `readOnly`, `danger-solid`).
 */
export const annotationStatePattern = /^[A-Za-z][A-Za-z0-9-]{0,59}$/;
const annotationStateSchema = z
  .string()
  .regex(annotationStatePattern, "Not a state's name")
  .refine(fewDigits, "Not a state's name");

/**
 * The element a pin snapped to: the component it names (`Button`,
 * `PricingCard`) and where it is, as child indexes from its state's root
 * (`0.2.1`), so the pin finds it again at any width.
 */
export const annotationElementSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  path: z
    .string()
    .max(200)
    .regex(annotationPathPattern, "Not an element's path"),
});
export type AnnotationElement = z.infer<typeof annotationElementSchema>;

/**
 * Where a note is pinned. `x` and `y` are fractions of the element's box;
 * `frameX` and `frameY` its place in its state's frame (CSS pixels at that
 * width), used once the element has gone.
 */
export const annotationPinSchema = z.strictObject({
  state: z.string().trim().min(1).max(60).nullable(),
  width: z.number().int().min(240).max(2560),
  theme: z.enum(["light", "dark"]),
  element: annotationElementSchema,
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  frameX: z.number().min(0).max(10_000),
  frameY: z.number().min(0).max(1_000_000),
  view: z.enum(annotationViews),
});
export type AnnotationPin = z.infer<typeof annotationPinSchema>;

/**
 * A new pin, whose state is a workshop state's name. What's read back keeps
 * the looser shape, so a note pinned before the check still lists.
 */
const newPinSchema = annotationPinSchema.extend({
  state: annotationStateSchema.nullable(),
});

export const annotationTargetSchema = z
  .string()
  .regex(designTargetPattern, "Not a component's id");

export const annotationCreateSchema = z.strictObject({
  component: annotationTargetSchema,
  variant: z
    .string()
    .regex(variantIdPattern, "Not a variant's id")
    .nullable()
    .default(null),
  pin: newPinSchema,
  body: commentBodySchema,
});
export type AnnotationCreate = z.input<typeof annotationCreateSchema>;

/**
 * Where a note is with the agent. A note no agent has been asked about is
 * open; Fix with agent makes it waiting, the agent picking the task up in
 * progress, and once it's saved something (or says it's fixed) it's ready
 * to review. Only a person resolves it.
 */
export const annotationStatuses = [
  "open",
  "waiting",
  "in_progress",
  "ready",
  "resolved",
] as const;
export type AnnotationStatus = (typeof annotationStatuses)[number];

export const annotationStatusLabels: Record<AnnotationStatus, string> = {
  open: "Open",
  waiting: "Waiting for agent",
  in_progress: "In progress",
  ready: "Ready to review",
  resolved: "Resolved",
};

/** The panel's filters; All is every open note. */
export const annotationFilters = [
  "all",
  "mine",
  "open",
  "waiting",
  "ready",
  "resolved",
] as const;
export type AnnotationFilter = (typeof annotationFilters)[number];

export const annotationFilterLabels: Record<AnnotationFilter, string> = {
  ...annotationStatusLabels,
  all: "All",
  mine: "Mine",
};

/** What a note knows of its design task. */
export type AnnotationTaskState = {
  status: DesignTaskStatus;
  variants: readonly string[];
  files: readonly unknown[];
};

/** A note's status, from when it was resolved or fixed and its task. */
export function annotationStatus(note: {
  resolvedAt: unknown;
  fixedAt: unknown;
  task: AnnotationTaskState | null;
}): AnnotationStatus {
  if (note.resolvedAt) return "resolved";
  const task = note.task;
  if (
    note.fixedAt ||
    (task &&
      task.status !== "cancelled" &&
      (task.status === "done" || task.variants.length || task.files.length))
  )
    return "ready";
  if (!task || !isOpenDesignTask(task.status)) return "open";
  return task.status === "open" ? "waiting" : "in_progress";
}

/**
 * Where to review what the agent made, once a note is ready: a reusable
 * component's newest variant against what the note was pinned on (its
 * variant, or the main), or a code component against main (a local
 * checkout's compare, PRD 110 part B). Null when there's nothing to show
 * there (an agent said a reusable component is fixed without a variant):
 * the component's own view is the place then.
 */
export type AnnotationReview = {
  component: string;
  variant?: string;
  base?: string;
};
export function annotationReview(note: {
  component: string;
  variant: string | null;
  task: AnnotationTaskState | null;
}): AnnotationReview | null {
  const kind = designTargetKind(note.component);
  if (!kind) return null;
  if (kind !== "component") return { component: note.component };
  const made = note.task?.variants.at(-1);
  if (!made) return null;
  return {
    component: note.component,
    variant: made,
    ...(note.variant && note.variant !== made ? { base: note.variant } : {}),
  };
}

/** A note's review (or its component's view, without one) as a path. */
export function annotationReviewPath(note: {
  component: string;
  review: AnnotationReview | null;
}): string {
  if (!note.review)
    return `/admin/design/c/${encodeURIComponent(note.component)}?panel=notes`;
  return `/admin/design/compare?${new URLSearchParams(note.review).toString()}`;
}

/** How a note is named in lists, the inbox and the audit log. */
export const annotationLabel = (element: string, component: string) =>
  `${element} in ${component}`;

/** A note where it was pinned, with the note open in the panel. */
export function annotationPath(note: { id: string; component: string }) {
  return `/admin/design/c/${encodeURIComponent(note.component)}?${new URLSearchParams({ panel: "notes", note: note.id }).toString()}`;
}

export const annotationSchema = z.object({
  id: z.string(),
  component: z.string(),
  /** The component's name when the note was pinned. */
  componentName: z.string(),
  variant: z.string().nullable(),
  pin: annotationPinSchema,
  // The note, then the replies, oldest first.
  comments: z.array(pageCommentSchema),
  status: z.enum(annotationStatuses),
  /** The design task it was sent as, if any. */
  task: z
    .object({
      id: z.string(),
      status: z.enum(designTaskStatuses),
      note: z.string().nullable(),
    })
    .nullable(),
  /** Once ready: what to compare (see annotationReview). */
  review: z
    .object({
      component: z.string(),
      variant: z.string().optional(),
      base: z.string().optional(),
    })
    .nullable(),
  fixedAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  resolvedBy: commentPersonSchema.nullable(),
  // Someone else wrote since the caller last opened it.
  unread: z.boolean(),
  createdAt: z.string(),
  lastActivityAt: z.string(),
});
export type Annotation = z.infer<typeof annotationSchema>;

export const annotationListSchema = z.object({
  annotations: z.array(annotationSchema),
  /** Of the component's notes (or all of them): open and resolved. */
  counts: z.object({
    open: z.number().int(),
    resolved: z.number().int(),
  }),
});
export type AnnotationList = z.infer<typeof annotationListSchema>;

export const annotationListQuerySchema = z.object({
  component: annotationTargetSchema.optional(),
});

/** Fix with agent (one note) or Fix all with agent (a selection or a group). */
export const annotationFixSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(annotationLimits.fix),
});

export const annotationFixResultSchema = z.object({
  annotations: z.array(annotationSchema),
  /** The design tasks made; a note already with the agent makes none. */
  tasks: z.number().int(),
});
export type AnnotationFixResult = z.infer<typeof annotationFixResultSchema>;

/* The inbox ------------------------------------------------------------- */

const inboxItemKinds = ["ready", "mention"] as const;

/**
 * The admin's inbox (in the admin header and on Admin → Design): design
 * tasks waiting for an agent, notes ready to review, and comments that
 * mention the caller they haven't read, on a page or a component. Items
 * say where, never who.
 */
export const inboxSchema = z.object({
  waiting: z.number().int(),
  ready: z.number().int(),
  mentions: z.number().int(),
  items: z.array(
    z.object({
      kind: z.enum(inboxItemKinds),
      id: z.string(),
      title: z.string(),
      href: z.string(),
      at: z.string(),
    }),
  ),
});
export type Inbox = z.infer<typeof inboxSchema>;

/* The agent's side ------------------------------------------------------ */

export const annotationIdSchema = z.uuid("A note's id, from list_annotations");

export const listAnnotationsSchema = z.strictObject({
  component: annotationTargetSchema
    .optional()
    .describe(
      "One component's notes: its view id, e.g. ui:Button or component:<id>",
    ),
  status: z
    .enum(annotationStatuses)
    .optional()
    .describe(
      "Only notes in this state; without it, every note that isn't resolved",
    ),
  taskId: designTaskIdSchema
    .optional()
    .describe("The note a design task from list_design_tasks was made for"),
});

export const replyToAnnotationSchema = z.strictObject({
  annotationId: annotationIdSchema,
  text: commentBodySchema.describe(
    "Your reply, as plain text: what you changed, or a question",
  ),
});

export const markAnnotationFixedSchema = z.strictObject({
  annotationId: annotationIdSchema,
  note: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe("What you changed, posted as a reply on the note"),
});
