/*
 * Ship (PRD 112, part A): what's changed since the last ship, sent for
 * review on a board or published.
 *
 * - A change set is worked out from what's stored, never kept apart:
 *   content (the site's styles, reusable components and pages with
 *   unpublished drafts) and code (design tasks an agent attached files to,
 *   which live only in the agent's branch). The notes resolved since the
 *   last ship ride along.
 * - A review board holds a version of some content changes: one compare
 *   per change, with stored screenshots at three widths, a brief, the code
 *   changes and the resolved notes. Each change keeps a fingerprint of the
 *   draft it showed. An approval covers that version only, and only while
 *   every draft still matches: any later change reads "Changed since
 *   approval", and the server refuses to approve a board whose drafts moved.
 * - Publish sends content through the publish each part already has
 *   (components, site styles, pages), with their versions, schedules and
 *   audit entries. A publish without a review is kept as a board too, so
 *   the last ship is always a board's.
 *
 * Part B: Open a pull request makes a design task (preset `ship`) the
 * admin's own agent picks up over MCP. It reads the review bundle (the
 * board's brief, screenshots and link, the code changes, the notes), opens
 * the pull request from its branch with its own tools and reports the
 * address, which the board shows. The site holds no GitHub token. A site
 * setting can require an approved review before Ship publishes.
 */
import { z } from "zod";
import {
  componentTarget,
  designTaskFileSchema,
  designTaskPresets,
  designTaskSchema,
  designTaskStatuses,
} from "./design-tasks.js";

/** The widths a board's screenshots are taken at: a phone, a tablet, a laptop. */
export const shipWidths = [390, 768, 1280] as const;
export type ShipWidth = (typeof shipWidths)[number];
const shipWidthSchema = z.literal(shipWidths);
/** What was live, and the draft that would go live. */
export const shipSides = ["before", "after"] as const;
export type ShipSide = (typeof shipSides)[number];

export const shipLimits = {
  title: 120,
  brief: 4000,
  comment: 2000,
  /** Changes one board holds: each takes six screenshots. */
  changes: 8,
  /** Changes one publish takes. */
  publish: 100,
  /** One screenshot, as the view sends it. */
  shotBytes: 4 * 1024 * 1024,
  /** A screenshot is cut to this many CSS pixels tall. */
  shotHeight: 6000,
  /** Boards a list returns, newest first. */
  boards: 50,
  /** Resolved notes and code changes a board or change set lists. */
  notes: 30,
  code: 20,
} as const;

/** What a content change is about. */
export const shipContentKinds = ["styles", "component", "page"] as const;
export type ShipContentKind = (typeof shipContentKinds)[number];

export const shipKindLabels: Record<ShipContentKind, string> = {
  styles: "Site styles",
  component: "Component",
  page: "Page",
};

/**
 * A change's id: `styles`, `component:<id>` or `page:<id>`. The order kinds
 * publish in, components first, so the pages showing them go live with
 * their new look.
 */
const changeRefPattern = /^(?:styles|(?:component|page):[\w-]{1,100})$/;
export const shipChangeRefSchema = z
  .string()
  .regex(changeRefPattern, "That isn't a change Ship knows");
export type ShipChangeRef = z.infer<typeof shipChangeRefSchema>;

export function shipChangeKind(ref: string): ShipContentKind {
  return ref === "styles" ? "styles" : (ref.split(":")[0] as ShipContentKind);
}
/** The component's or page's id in a change's ref ("" for styles). */
export const shipChangeId = (ref: string) =>
  ref === "styles" ? "" : ref.slice(ref.indexOf(":") + 1);
export const shipChangeRef = (kind: ShipContentKind, id = "") =>
  kind === "styles" ? "styles" : `${kind}:${id}`;

/** One content change: what it is, where it shows and whether it's live. */
export const shipChangeSchema = z.object({
  ref: shipChangeRefSchema,
  kind: z.enum(shipContentKinds),
  /**
   * The component's or page's id. For site styles, the page they're drawn
   * on (the home page, or the first published page), or "" with none.
   */
  id: z.string(),
  label: z.string(),
  /** Where it is: a page's address, a component's pages, styles' page. */
  detail: z.string(),
  /** Something of it is live, so there's a before to draw. */
  live: z.boolean(),
  /** A page's scheduled publish, which publishing now takes the place of. */
  scheduledAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type ShipChange = z.infer<typeof shipChangeSchema>;

/** A code change: a design task whose agent attached variant files. */
export const shipCodeChangeSchema = z.object({
  taskId: z.string(),
  target: z.string().nullable(),
  targetName: z.string(),
  /** `fix` when it was made from a note, whose words its files' notes can quote. */
  preset: z.enum(designTaskPresets),
  status: z.enum(designTaskStatuses),
  files: z.array(designTaskFileSchema),
  updatedAt: z.string(),
});
export type ShipCodeChange = z.infer<typeof shipCodeChangeSchema>;

/** A note (PRD 111) resolved since the last ship. */
export const shipNoteSchema = z.object({
  id: z.string(),
  component: z.string(),
  componentName: z.string(),
  /** The part it was pinned on ("Button"). */
  part: z.string(),
  /** The note's first comment, mentions as "@someone". */
  text: z.string(),
  resolvedAt: z.string(),
  /** Where it was pinned, with it open. */
  path: z.string(),
});
export type ShipNote = z.infer<typeof shipNoteSchema>;

export const shipChangeSetSchema = z.object({
  content: z.array(shipChangeSchema),
  code: z.array(shipCodeChangeSchema),
  notes: z.array(shipNoteSchema),
  /** When the last ship was published; code and notes count from then. */
  since: z.string().nullable(),
});
export type ShipChangeSet = z.infer<typeof shipChangeSetSchema>;

/* Review boards ---------------------------------------------------------- */

export const reviewDecisions = ["approved", "changes_requested"] as const;
export type ReviewDecision = (typeof reviewDecisions)[number];

export const reviewBoardStates = [
  "in_review",
  "approved",
  "changes_requested",
  "changed",
  "published",
] as const;
export type ReviewBoardState = (typeof reviewBoardStates)[number];

export const reviewBoardStateLabels: Record<ReviewBoardState, string> = {
  in_review: "In review",
  approved: "Approved",
  changes_requested: "Changes requested",
  changed: "Changed since approval",
  published: "Published",
};

/**
 * Where a board stands. Only a decision on the version it's at counts: an
 * approval holds while no change's draft has moved since that version, and
 * an approval of an earlier version means the board changed after it.
 * `decisions` are newest first.
 */
export function reviewBoardState(board: {
  version: number;
  published: boolean;
  /** Some change's draft no longer matches what this version showed. */
  changed: boolean;
  decisions: readonly { version: number; decision: ReviewDecision }[];
}): ReviewBoardState {
  if (board.published) return "published";
  const latest = board.decisions.find((each) => each.version === board.version);
  if (latest?.decision === "approved")
    return board.changed ? "changed" : "approved";
  if (latest?.decision === "changes_requested") return "changes_requested";
  return board.decisions.some((each) => each.decision === "approved")
    ? "changed"
    : "in_review";
}

const personSchema = z.object({ id: z.string(), name: z.string() });

/** A screenshot a board keeps, read through the admin API. */
export const reviewShotSchema = z.object({
  side: z.enum(shipSides),
  width: shipWidthSchema,
  url: z.string(),
  imageWidth: z.number().int(),
  imageHeight: z.number().int(),
});
export type ReviewShot = z.infer<typeof reviewShotSchema>;

/** A board's file name for a change's screenshot: `2-after-1280.webp`. */
export const reviewShotFile = (
  index: number,
  side: ShipSide,
  width: ShipWidth,
) => `${index}-${side}-${width}.webp`;
/** A change's place on a board, as a pattern: `0|1|…|7`. */
export const reviewChangeIndexes = Array.from(
  { length: shipLimits.changes },
  (_, index) => index,
).join("|");
export const reviewShotFilePattern = new RegExp(
  `^(${reviewChangeIndexes})-(${shipSides.join("|")})-(${shipWidths.join("|")})\\.webp$`,
);

/**
 * Where a board's change stands against the draft today: as the version
 * showed it, changed since, published since by another route, or gone
 * (the page or component was deleted).
 */
export const reviewChangeStatuses = [
  "same",
  "changed",
  "published",
  "gone",
] as const;
export type ReviewChangeStatus = (typeof reviewChangeStatuses)[number];
/** A change no longer as its version showed it: an approval can't cover it. */
export const reviewChangeMoved = (status: ReviewChangeStatus) =>
  status === "changed" || status === "gone";

export const reviewChangeSchema = shipChangeSchema.extend({
  status: z.enum(reviewChangeStatuses),
  shots: z.array(reviewShotSchema),
});
export type ReviewChange = z.infer<typeof reviewChangeSchema>;

export const reviewDecisionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  decision: z.enum(reviewDecisions),
  comment: z.string(),
  by: personSchema.nullable(),
  createdAt: z.string(),
});

/** What a publish did: the changes that went live and any refused. */
export const shipPublishedSchema = z.object({
  done: z.array(shipChangeRefSchema),
  failed: z.array(
    z.object({
      ref: shipChangeRefSchema,
      label: z.string(),
      message: z.string(),
    }),
  ),
  at: z.string(),
  by: personSchema.nullable(),
});

/** A board's pull request (part B): its ship task and what the agent reported. */
export const shipPullRequestSchema = z.object({
  taskId: z.string(),
  status: z.enum(designTaskStatuses),
  /** The pull request's address, once the agent reports it. */
  url: z.string().nullable(),
  /** The agent's last word: what it opened, or what's in the way. */
  note: z.string(),
  updatedAt: z.string(),
});
export type ShipPullRequest = z.infer<typeof shipPullRequestSchema>;

export const reviewBoardSchema = z.object({
  id: z.string(),
  title: z.string(),
  brief: z.string(),
  /** False for a publish without a review, kept as a board. */
  review: z.boolean(),
  version: z.number().int(),
  state: z.enum(reviewBoardStates),
  changes: z.array(reviewChangeSchema),
  code: z.array(shipCodeChangeSchema),
  notes: z.array(shipNoteSchema),
  /** Every decision, newest first. */
  decisions: z.array(reviewDecisionSchema),
  published: shipPublishedSchema.nullable(),
  /** The newest pull request asked for from this board, if any. */
  pullRequest: shipPullRequestSchema.nullable(),
  createdBy: personSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReviewBoard = z.infer<typeof reviewBoardSchema>;

export const reviewBoardSummarySchema = reviewBoardSchema
  .pick({
    id: true,
    title: true,
    review: true,
    version: true,
    state: true,
    createdBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    changes: z.array(
      shipChangeSchema.pick({
        ref: true,
        kind: true,
        id: true,
        label: true,
        live: true,
      }),
    ),
    /** Up to three after screenshots at 1280, to show the board by. */
    covers: z.array(z.string()),
    publishedAt: z.string().nullable(),
  });
export type ReviewBoardSummary = z.infer<typeof reviewBoardSummarySchema>;
export const reviewBoardListSchema = z.object({
  boards: z.array(reviewBoardSummarySchema),
});
export type ReviewBoardList = z.infer<typeof reviewBoardListSchema>;

const titleSchema = z
  .string()
  .trim()
  .min(1, "Give the board a title")
  .max(shipLimits.title);
const briefSchema = z.string().trim().max(shipLimits.brief);
const refsSchema = (most: number) =>
  z
    .array(shipChangeRefSchema)
    .min(1, "Pick a change")
    .max(most, `Pick up to ${most} changes`)
    .refine(
      (refs) => new Set(refs).size === refs.length,
      "A change is in twice",
    );

/** Submit for review: the changes, from the change set, and a brief. */
export const reviewBoardCreateSchema = z.strictObject({
  title: titleSchema,
  brief: briefSchema.default(""),
  changes: refsSchema(shipLimits.changes),
});
export type ReviewBoardCreate = z.infer<typeof reviewBoardCreateSchema>;

/**
 * A new version of a board: a new title or brief, other changes, or (with
 * nothing) the drafts as they are now. Every version needs its own approval.
 */
export const reviewBoardUpdateSchema = z.strictObject({
  title: titleSchema.optional(),
  brief: briefSchema.optional(),
  changes: refsSchema(shipLimits.changes).optional(),
});
export type ReviewBoardUpdate = z.infer<typeof reviewBoardUpdateSchema>;

/** A reviewer's decision on the version they looked at. */
export const reviewDecisionCreateSchema = z.strictObject({
  version: z.number().int().min(1),
  comment: z.string().trim().max(shipLimits.comment).default(""),
});
export const reviewChangesRequestSchema = reviewDecisionCreateSchema.extend({
  comment: z
    .string()
    .trim()
    .min(1, "Say what should change")
    .max(shipLimits.comment),
});

/** What one change's screenshots upload says each file is. */
export const reviewShotsMetaSchema = z
  .array(
    z.strictObject({
      side: z.enum(shipSides),
      width: shipWidthSchema,
    }),
  )
  .min(1)
  .max(shipSides.length * shipWidths.length);

/** A review board's id. */
export const reviewBoardIdSchema = z
  .string()
  .regex(/^[0-9a-f]{32}$/, "A board's id is 32 hex characters");

/**
 * Publish: some changes from the change set, or a board's at the version
 * the publisher looked at.
 */
export const shipPublishSchema = z.union([
  z.strictObject({
    board: reviewBoardIdSchema,
    version: z.number().int().min(1),
  }),
  z.strictObject({
    changes: refsSchema(shipLimits.publish),
    title: titleSchema.optional(),
  }),
]);
export type ShipPublish = z.infer<typeof shipPublishSchema>;

/**
 * Open a pull request (part B): from a board, with its brief and
 * screenshots, or from the code changes since the last ship. The note is
 * for the agent.
 */
export const shipPullRequestCreateSchema = z.strictObject({
  board: reviewBoardIdSchema.optional(),
  note: z.string().trim().max(shipLimits.brief).default(""),
});
export type ShipPullRequestCreate = z.input<typeof shipPullRequestCreateSchema>;

/** Its ship task; `created` is false when one was open already. */
export const shipPullRequestResultSchema = z.object({
  task: designTaskSchema,
  created: z.boolean(),
});

/** Ship's site settings (part B). */
export const shipSettingsSchema = z.object({
  /** Ship publishes only a board approved at the version it's at. */
  requireApproval: z.boolean(),
});
export type ShipSettings = z.infer<typeof shipSettingsSchema>;
export const shipSettingsUpdateSchema = shipSettingsSchema.strict();

export const shipPublishResultSchema = z.object({
  board: reviewBoardSchema,
  /** Changes asked for that had nothing left to publish. */
  skipped: z.array(shipChangeRefSchema),
});
export type ShipPublishResult = z.infer<typeof shipPublishResultSchema>;

/* Screens ---------------------------------------------------------------- */

/** A board's page in Admin → Design. */
export const reviewBoardPath = (id: string) => `/admin/design/boards/${id}`;

/** Where the review board's frames draw a side: compare's frame (PRD 110). */
export type ShipFrame =
  | { page: string; side: "draft" | "live" }
  | { component: string; live?: true };

/**
 * What a change's two sides draw: a page's live copy and draft, a
 * component's published main and draft main, or the page site styles are
 * drawn on, live and as the draft. Null where nothing's live yet, or
 * there's no page to draw styles on.
 */
export function shipFrames(
  change: Pick<ShipChange, "kind" | "id" | "live">,
): Record<ShipSide, ShipFrame | null> {
  if (!change.id) return { before: null, after: null };
  if (change.kind === "component")
    return {
      before: change.live ? { component: change.id, live: true } : null,
      after: { component: change.id },
    };
  return {
    before: change.live ? { page: change.id, side: "live" } : null,
    after: { page: change.id, side: "draft" },
  };
}

/** Where to see a change live and act on it. */
export function shipChangeLinks(
  change: Pick<ShipChange, "kind" | "id" | "live">,
) {
  if (change.kind === "component")
    return {
      open: `/admin/design/c/${encodeURIComponent(componentTarget(change.id))}`,
      compare: null,
    };
  const compare =
    change.id && change.live
      ? `/admin/design/compare?${new URLSearchParams({ page: change.id, before: "live", after: "draft" }).toString()}`
      : null;
  return {
    open: change.id
      ? `/admin/pages/${encodeURIComponent(change.id)}/edit`
      : null,
    compare,
  };
}
