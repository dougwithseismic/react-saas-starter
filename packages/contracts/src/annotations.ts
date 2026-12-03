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
 *
 * Part B adds two more places to pin: an app route's screen in development
 * (`route:/admin/users`, the design manifest's id for it), and the Map,
 * where a pin sits on a node's card. Clear resolved archives resolved
 * notes: they leave the panel and its counts, and nothing is deleted.
 */
import { z } from "zod";
import { variantIdPattern } from "./components.js";
import {
  type DesignTaskStatus,
  designTargetId,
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

/**
 * Where a note was pinned: a component's view, compare (PRD 110), an app
 * route's screen (`page`, in development) or the Map. A pin is drawn only
 * where it can be found again: the workshop's and compare's frames draw the
 * same states, so they share theirs.
 */
export const annotationViews = ["workshop", "compare", "page", "map"] as const;
export type AnnotationView = (typeof annotationViews)[number];

export const annotationViewLabels: Record<AnnotationView, string> = {
  workshop: "workshop",
  compare: "compare",
  page: "app page",
  map: "Map",
};

/** What each view draws a pin on: views that draw the same share pins. */
const annotationSurfaces: Record<AnnotationView, string> = {
  workshop: "component",
  compare: "component",
  page: "screen",
  map: "map",
};

/** Whether a pin made in `pinned` is drawn in a frame of `view`. */
export const annotationDrawnIn = (
  pinned: AnnotationView,
  view: AnnotationView,
) => annotationSurfaces[pinned] === annotationSurfaces[view];

/**
 * An app route's screen as the design manifest names it: a route with a
 * fixed address (one with a parameter can't be drawn on its own).
 */
const appRouteTargetPattern = /^route:\/[A-Za-z0-9_.~/-]{0,200}$/;
export const isAppRouteTarget = (target: string) =>
  appRouteTargetPattern.test(target);
/** The address an app route's target draws: `route:/admin/users` → `/admin/users`. */
export const appRoutePath: (target: string) => string = designTargetId;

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

/** A component's view id, or an app route's (part B). */
export const annotationTargetSchema = z
  .string()
  .max(210)
  .refine(
    (target) => designTargetPattern.test(target) || isAppRouteTarget(target),
    "Not a component's or an app route's id",
  );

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

/**
 * A note where it was pinned, with the note open: in its component's (or
 * app route's) view with the Notes panel, or on the Map with its node
 * selected.
 */
export function annotationPath(note: {
  id: string;
  component: string;
  view?: AnnotationView;
}) {
  if (note.view === "map")
    return `/admin/design?${new URLSearchParams({ view: "map", node: note.component, note: note.id }).toString()}`;
  return `/admin/design/c/${encodeURIComponent(note.component)}?${new URLSearchParams({ panel: "notes", note: note.id }).toString()}`;
}

/**
 * Whether Fix with agent takes a note: a design task (PRD 109) is made for
 * a component, so a note on an app route's screen stays with the people,
 * and the agent reads it with list_annotations.
 */
export const annotationFixable = (component: string) =>
  designTargetKind(component) !== null;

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
  /** Only notes pinned in this view: the Map reads its own (part B). */
  view: z.enum(annotationViews).optional(),
});

/** Clear resolved: one component's resolved notes, or every one, archived. */
export const annotationClearSchema = z.strictObject({
  component: annotationTargetSchema.optional(),
});
export const annotationClearResultSchema = z.object({
  /** How many resolved notes were archived. */
  cleared: z.number().int(),
});
export type AnnotationClearResult = z.infer<typeof annotationClearResultSchema>;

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

/* The digest ------------------------------------------------------------ */

/** What one admin's daily notes email lists, as the inbox does. */
export type AnnotationDigestItem = { title: string; href: string };

/**
 * The daily notes email (part B): unread mentions of the admin, then notes
 * ready to review, each with its link; null when there's nothing. `more`
 * counts what the lists leave out.
 */
export function annotationDigest(
  {
    mentions,
    ready,
  }: {
    mentions: readonly AnnotationDigestItem[];
    ready: readonly AnnotationDigestItem[];
  },
  origin: string,
): { subject: string; body: string } | null {
  if (!mentions.length && !ready.length) return null;
  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  const subject = [
    mentions.length
      ? plural(mentions.length, "unread mention", "unread mentions")
      : null,
    ready.length
      ? plural(ready.length, "note ready to review", "notes ready to review")
      : null,
  ]
    .filter(Boolean)
    .join(" and ");
  const section = (title: string, items: readonly AnnotationDigestItem[]) => {
    if (!items.length) return [];
    const shown = items.slice(0, annotationLimits.inbox);
    const more = items.length - shown.length;
    return [
      title,
      ...shown.map(
        (item) => `- ${item.title}: ${new URL(item.href, origin).toString()}`,
      ),
      ...(more > 0 ? [`and ${more} more in Admin → Design`] : []),
    ];
  };
  const body = [
    ...section("Mentions you haven't read", mentions),
    ...(mentions.length && ready.length ? [""] : []),
    ...section("Ready to review", ready),
  ].join("\n");
  return { subject, body };
}

/* The agent's side ------------------------------------------------------ */

export const annotationIdSchema = z.uuid("A note's id, from list_annotations");

export const listAnnotationsSchema = z.strictObject({
  component: annotationTargetSchema
    .optional()
    .describe(
      "One component's notes: its view id, e.g. ui:Button or component:<id>, or an app route's, e.g. route:/admin/users",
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
