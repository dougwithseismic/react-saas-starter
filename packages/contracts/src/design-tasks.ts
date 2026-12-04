/*
 * Explore (PRD 109): design tasks an admin asks for on a component's view,
 * which the admin's own agent picks up over MCP and answers with variants.
 * The server keeps the tasks and what the agent saved; it calls no model.
 *
 * A task's target is a component view's id: `component:<id>` for a
 * reusable component (PRD 78), whose variants are data the agent saves as
 * draft variants, or a code component's design record (`ui:Button`,
 * `block:PricingPlans`, `feature:admin.Tile`), whose variants are files the
 * agent writes beside it in `<name>.variants/` and attaches by path. A task
 * with no target asks for a new component.
 */
import { z } from "zod";
import {
  componentLimits,
  componentOverrideSchema,
} from "./component-instance.js";

/**
 * What an admin picks in Explore. `fix` is a note's (PRD 111): Fix with
 * agent makes it from the note, never Explore's form. `apply` is a code
 * variant's Apply (part B): the agent makes it the baseline. `ship` is
 * Ship's Open a pull request (PRD 112, part B): the agent opens one from its
 * branch with a review board's brief, screenshots and link.
 */
export const designTaskAskPresets = [
  "alternatives",
  "polish",
  "screenshot",
  "figma",
  "states",
  "feature",
] as const;
export type DesignTaskAskPreset = (typeof designTaskAskPresets)[number];

export const designTaskPresets = [
  ...designTaskAskPresets,
  "fix",
  "apply",
  "ship",
] as const;
export type DesignTaskPreset = (typeof designTaskPresets)[number];

export const designTaskPresetLabels: Record<DesignTaskPreset, string> = {
  alternatives: "Generate alternatives",
  polish: "Polish",
  screenshot: "Match a screenshot",
  figma: "Match a Figma frame",
  states: "Show all states",
  feature: "Try a new feature",
  fix: "Fix a note",
  apply: "Apply a variant",
  ship: "Open a pull request",
};

/** The presets that work from an image the admin adds. */
export const designTaskImagePresets: readonly DesignTaskPreset[] = [
  "screenshot",
  "figma",
];

export const designTaskStatuses = [
  "open",
  "in_progress",
  "needs_input",
  "done",
  "cancelled",
] as const;
export type DesignTaskStatus = (typeof designTaskStatuses)[number];

export const designTaskStatusLabels: Record<DesignTaskStatus, string> = {
  open: "Waiting for an agent",
  in_progress: "In progress",
  needs_input: "Needs your input",
  done: "Done",
  cancelled: "Cancelled",
};

/** What an agent sets with update_design_task. */
export const designTaskAgentStatuses = [
  "in_progress",
  "needs_input",
  "done",
] as const;
/** What an admin sets: closes it, or asks again. */
export const designTaskAdminStatuses = ["open", "done", "cancelled"] as const;

/** Still waiting on the agent or the admin. */
export const designTaskOpenStatuses: readonly DesignTaskStatus[] = [
  "open",
  "in_progress",
  "needs_input",
];
export const isOpenDesignTask = (status: DesignTaskStatus) =>
  designTaskOpenStatuses.includes(status);

/** The images a task takes, as an admin adds them: raster only, no SVG. */
export const designTaskImageTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export const designTaskLimits = {
  count: { least: 1, default: 3, most: 6 },
  text: 2000,
  note: 500,
  widths: 4,
  screenshots: 4,
  /** One screenshot of a frame, as the view sends it. */
  screenshotBytes: 4 * 1024 * 1024,
  /** Images are kept as WebP no wider than this. */
  imageWidth: 1600,
  /** Code variant files one task attaches. */
  files: 6,
  /** Tasks a list returns, newest first. */
  list: 100,
  /** Open tasks at once, so a script can't fill the queue. */
  open: 50,
} as const;

/** A task's target: a component view's id. */
export const designTargetPattern =
  /^(?:component|block|ui|feature):[A-Za-z0-9_.-]{1,100}$/;
export type DesignTargetKind = "component" | "block" | "ui" | "feature";

export function designTargetKind(target: string): DesignTargetKind | null {
  if (!designTargetPattern.test(target)) return null;
  return target.slice(0, target.indexOf(":")) as DesignTargetKind;
}

/** A reusable component's view id: `component:<id>`. */
export const componentTargetPrefix = "component:";
export const componentTarget = (id: string) => `${componentTargetPrefix}${id}`;

/** The id after a target's kind: the component's id or the record's name. */
export const designTargetId = (target: string) =>
  target.slice(target.indexOf(":") + 1);

/**
 * Where a code component's variants go: beside its file, in a folder named
 * after it (`packages/ui/src/button.tsx` → `packages/ui/src/button.variants/`).
 */
export function codeVariantsFolder(file: string): string {
  const slash = file.lastIndexOf("/");
  const base = file.slice(slash + 1).replace(/\.[^.]+$/, "");
  return `${file.slice(0, slash + 1)}${base}.variants/`;
}

/** A code variant's slug, its file's name: `compact` in `compact.tsx`. */
export const codeVariantSlugPattern = /^[a-z0-9][a-z0-9-]{0,59}$/;
/** The slug, then `.tsx`. */
const slugFile = /^[a-z0-9][a-z0-9-]{0,59}\.tsx$/;

/** Why a code variant's path can't be attached for this component's file, or null. */
export function codeVariantPathIssue(
  path: string,
  file: string,
): string | null {
  const folder = codeVariantsFolder(file);
  if (!path.startsWith(folder))
    return `Write variants in ${folder}, beside the component, never over it`;
  if (!slugFile.test(path.slice(folder.length)))
    return `Name each file <slug>.tsx in ${folder}: lower-case letters, digits and dashes`;
  return null;
}

/**
 * A code variant file's repo-relative path, as the web app's frames take it
 * (part B): `<folder>/<name>.variants/<slug>.tsx`, nothing that climbs out.
 */
export const codeVariantPathPattern =
  /^(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_-]+\.variants\/[a-z0-9][a-z0-9-]{0,59}\.tsx$/;

/** Inside a variants folder: an agent's draft, not the product's own code. */
export const isVariantFile = (path: string) => /\.variants[\\/]/.test(path);

/** A code variant's slug: `compact` for `…/button.variants/compact.tsx`. */
export const codeVariantSlug = (path: string) =>
  path.slice(path.lastIndexOf("/") + 1, -".tsx".length);

/** The other way: a code variant's path, from its component's file and slug. */
export const codeVariantPath = (file: string, slug: string) =>
  `${codeVariantsFolder(file)}${slug}.tsx`;

/**
 * Where Try a new feature's component may be written (part B): a UI kit
 * component, or a feature's, outside the design workspace itself.
 */
export const newComponentRoots = [
  "packages/ui/src/components/",
  "apps/web/src/features/",
] as const;

const newComponentFile =
  /^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]{0,59}\.tsx$/;

/** Why a new component's path can't be attached to a task, or null. */
export function newComponentPathIssue(path: string): string | null {
  const root = newComponentRoots.find((each) => path.startsWith(each));
  const rest = root ? path.slice(root.length) : "";
  if (!root || rest.startsWith("design/"))
    return `Write a new component in ${newComponentRoots.join(" or ")} (not features/design/)`;
  if (/\.(?:workshop|test)\.tsx$/.test(rest) || !newComponentFile.test(rest))
    return "Attach the component's own .tsx file (lower-case, dashes), not its workshop or a test";
  if (root === newComponentRoots[0] && rest.includes("/"))
    return `A UI kit component goes straight in ${root}`;
  return null;
}

/** A new component's workshop file, beside it. */
export const workshopFileOf = (path: string) =>
  path.replace(/\.tsx$/, ".workshop.tsx");

const width = z.number().int().min(240).max(2560);

/**
 * What was in view when the task was asked: the widths, the state focused
 * (or null for all of them) and the theme, with the workshop's states, which
 * only the app's own code knows.
 */
export const designTaskViewSchema = z.strictObject({
  widths: z.array(width).max(designTaskLimits.widths),
  state: z.string().max(60).nullable(),
  states: z.array(z.string().max(60)).max(60).default([]),
  theme: z.enum(["light", "dark"]),
});
export type DesignTaskView = z.infer<typeof designTaskViewSchema>;

/**
 * A new task: the JSON part of the request, beside the image (`image`) and
 * the view's screenshots (`screenshot`, once per entry in `screenshots`,
 * in the same order).
 */
export const designTaskCreateSchema = z
  .strictObject({
    target: z
      .string()
      .regex(designTargetPattern, "Not a component's id")
      .nullable(),
    preset: z.enum(designTaskAskPresets),
    count: z
      .number()
      .int()
      .min(designTaskLimits.count.least)
      .max(designTaskLimits.count.most)
      .optional(),
    text: z.string().trim().max(designTaskLimits.text).default(""),
    view: designTaskViewSchema,
    screenshots: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(80),
          width,
        }),
      )
      .max(designTaskLimits.screenshots)
      .default([]),
  })
  .refine(
    (task) => task.target !== null || task.preset === "feature",
    "Pick a component, or ask for a new feature",
  );
export type DesignTaskCreate = z.input<typeof designTaskCreateSchema>;

/** The variants a task asks for. */
export const designTaskCount = (task: {
  preset: DesignTaskPreset;
  count?: number;
}) =>
  task.count ??
  (task.preset === "alternatives" ? designTaskLimits.count.default : 1);

/** An image kept with a task: the reference the admin added, or a screenshot. */
export const designTaskImageSchema = z.object({
  label: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  /** Admins only: the task's files are never public. */
  url: z.string(),
});
export type DesignTaskImage = z.infer<typeof designTaskImageSchema>;

/** A code variant the agent wrote and attached. */
export const designTaskFileSchema = z.object({
  path: z.string(),
  name: z.string(),
  note: z.string(),
});
export type DesignTaskFile = z.infer<typeof designTaskFileSchema>;

export const designTaskSchema = z.object({
  id: z.string(),
  target: z.string().nullable(),
  /** The component's name when it was asked. */
  targetName: z.string(),
  preset: z.enum(designTaskPresets),
  count: z.number().int(),
  text: z.string(),
  view: designTaskViewSchema,
  status: z.enum(designTaskStatuses),
  /** The agent's last word: what it made, or what it needs. */
  note: z.string().nullable(),
  image: designTaskImageSchema.nullable(),
  screenshots: z.array(designTaskImageSchema),
  /** The draft variants the agent saved, by id, for a reusable component. */
  variants: z.array(z.string()),
  /**
   * The files it attached: a code component's variants, or Try a new
   * feature's new component.
   */
  files: z.array(designTaskFileSchema),
  /**
   * Variant files an admin discarded (part B): the agent deletes them when
   * it next picks the task up.
   */
  discarded: z.array(z.string()),
  /** An Apply task's variant file: what the agent makes the baseline. */
  applyFrom: z.string().nullable(),
  /** A pull request's review board (PRD 112, part B), when it has one. */
  board: z.string().nullable(),
  /** The pull request the agent opened, as it reported it. */
  prUrl: z.string().nullable(),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DesignTask = z.infer<typeof designTaskSchema>;

export const designTaskListSchema = z.object({
  tasks: z.array(designTaskSchema),
});
export type DesignTaskList = z.infer<typeof designTaskListSchema>;

export const designTaskListQuerySchema = z.object({
  target: z.string().regex(designTargetPattern).optional(),
});

export const designTaskUpdateSchema = z.strictObject({
  status: z.enum(designTaskAdminStatuses),
});
export type DesignTaskUpdate = z.infer<typeof designTaskUpdateSchema>;

/**
 * Apply on a code variant (part B): a follow-up task for the agent to make
 * the variant the baseline and remove the others.
 */
export const designTaskApplySchema = z.strictObject({
  target: z
    .string()
    .regex(designTargetPattern, "Not a component's id")
    .refine(
      (target) => designTargetKind(target) !== "component",
      "A reusable component's variant is applied in place",
    ),
  path: z.string().regex(codeVariantPathPattern, "Not a code variant's file"),
  text: z.string().trim().max(designTaskLimits.text).default(""),
});
export type DesignTaskApply = z.input<typeof designTaskApplySchema>;

/**
 * Discard on a code variant an agent attached (part B), or Keep to take it
 * back while the file is still there.
 */
export const designTaskFileChangeSchema = z.strictObject({
  path: z.string().regex(codeVariantPathPattern, "Not a code variant's file"),
  discarded: z.boolean(),
});
export type DesignTaskFileChange = z.infer<typeof designTaskFileChangeSchema>;

/* The agent's side ---------------------------------------------------- */

export const designTaskIdSchema = z
  .string()
  .regex(/^[0-9a-f]{32}$/, "A task's id, from list_design_tasks");

const variantName = z.string().trim().min(1).max(componentLimits.name);
const rationale = z
  .string()
  .trim()
  .min(1, "Say in a line why this variant")
  .max(componentLimits.note);

/** A reusable component's variant, as an agent saves it. */
export const designVariantInputSchema = z.strictObject({
  name: variantName.describe("What the admin sees it called, e.g. Compact"),
  note: rationale.describe(
    "The one-line rationale shown under it: what it tries and why",
  ),
  overrides: z
    .array(componentOverrideSchema)
    .min(1)
    .max(componentLimits.overrides)
    .describe(
      "Settings it changes on the main's layers: { layer, prop, value }, where layer is a layer id from the main's tree and prop a path in its props (text, style.desktop.color) or hidden",
    ),
});

export const codeVariantInputSchema = z.strictObject({
  path: z
    .string()
    .max(300)
    .describe(
      "Repo-relative path of the file you wrote, in the folder get_component_context names",
    ),
  name: variantName,
  note: rationale,
});

export const saveComponentVariantsSchema = z
  .strictObject({
    taskId: designTaskIdSchema,
    variants: z
      .array(designVariantInputSchema)
      .min(1)
      .max(designTaskLimits.count.most)
      .optional()
      .describe("For a reusable component (target component:<id>)"),
    files: z
      .array(codeVariantInputSchema)
      .min(1)
      .max(designTaskLimits.files)
      .optional()
      .describe(
        "For a code component: the variant files you wrote. For a new component (no target): its .tsx file, with name its export",
      ),
    baseUpdatedAt: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        "The component's updatedAt from get_component_context: refused with CONFLICT if it changed since",
      ),
  })
  .refine(
    (input) => Boolean(input.variants) !== Boolean(input.files),
    "Send variants for a reusable component or files for a code component",
  );

/**
 * A pull request's address, as an agent reports it (PRD 112, part B): an
 * https link, which the board opens in a new tab.
 */
export const pullRequestUrlSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s]+$/i, "Send the pull request's https address")
  .refine((url) => URL.canParse(url), "Send the pull request's https address");

export const updateDesignTaskSchema = z.strictObject({
  taskId: designTaskIdSchema,
  status: z.enum(designTaskAgentStatuses),
  note: z
    .string()
    .trim()
    .max(designTaskLimits.note)
    .optional()
    .describe(
      "What you made, or the question the admin should answer (shown on the task)",
    ),
  prUrl: pullRequestUrlSchema
    .optional()
    .describe(
      "For an Open a pull request task: the pull request you opened, e.g. https://github.com/acme/site/pull/42. Its review board links it.",
    ),
});

/* The prompt ------------------------------------------------------------ */

function ask(task: Pick<DesignTask, "preset" | "count" | "targetName">) {
  const name = task.targetName;
  switch (task.preset) {
    case "alternatives":
      return `make ${task.count} alternative${task.count === 1 ? "" : "s"} of ${name}`;
    case "polish":
      return `polish ${name}: spacing, type, alignment and states, keeping what it does`;
    case "screenshot":
      return `make ${name} match the screenshot the admin attached`;
    case "figma":
      return `make ${name} match the Figma frame the admin attached`;
    case "states":
      return `show every state ${name} is missing (empty, loading, error, long text and the like)`;
    case "feature":
      return name ? `try a new feature in ${name}` : "make a new component";
    case "fix":
      return `fix what a note pinned on ${name} asks for`;
    case "apply":
      return `make a variant of ${name} its baseline`;
    case "ship":
      return `open a pull request for ${name}`;
  }
}

/**
 * The task as a prompt for the admin's agent: what Explore shows to copy
 * when no agent is connected, and what list_design_tasks returns.
 */
export function designTaskPrompt(
  task: Pick<
    DesignTask,
    "id" | "target" | "targetName" | "preset" | "count" | "text"
  > &
    Partial<
      Pick<DesignTask, "applyFrom" | "board" | "discarded" | "files" | "status">
    >,
): string {
  if (task.preset === "ship") return shipPrompt(task);
  const kind = task.target ? designTargetKind(task.target) : null;
  const discarded = task.discarded ?? [];
  const files = discarded.map((path) => `\`${path}\``).join(", ");
  // A closed task comes back only for the files an admin discarded: its
  // ask is over, so there's nothing to make.
  if (task.status && !isOpenDesignTask(task.status) && discarded.length)
    return [
      `Design task ${task.id} in this site's admin (Design → Explore) is ${designTaskStatusLabels[task.status].toLowerCase()}, but the admin discarded ${discarded.length === 1 ? "a variant" : "variants"} it made: delete ${files} (and the folder, once it's empty), on your branch. Make nothing else for it.`,
      `Then call update_design_task with taskId "${task.id}" and status done: the task stays ${designTaskStatusLabels[task.status].toLowerCase()}, and the files leave it.`,
    ].join("\n\n");
  const lines = [
    `Design task ${task.id} in this site's admin (Design → Explore) asks you to ${ask(task)}.`,
  ];
  // What an admin threw away comes first: deleting it may be all that's
  // left to do.
  if (discarded.length)
    lines.push(
      `The admin discarded ${discarded.length === 1 ? "this variant" : "these variants"}: delete ${files} (and the folder, once it's empty). Make nothing in its place.`,
    );
  lines.push(
    `Call get_component_context with taskId "${task.id}": it returns the component, its states, the tokens and site styles, where it's used and screenshots.`,
  );
  if (task.preset === "apply") {
    const from = task.applyFrom ?? "the variant";
    lines.push(
      `Make \`${from}\` the baseline: move what it changes into the component's own file, keeping its exports, props and workshop states, then delete the whole variants folder (every variant in it). Do it on your branch; the admin ships it from there.`,
    );
    if (task.text) lines.push(`The admin adds: ${task.text}`);
  } else if (task.preset === "fix") {
    if (task.text) lines.push(`The note says: ${task.text}`);
    lines.push(
      `Call list_annotations with taskId "${task.id}" for the element it's pinned on, at the state and width in view. When it's fixed, call mark_annotation_fixed with the note's id and a line on what you changed: a person reviews it and resolves the note.`,
    );
  } else if (task.text) lines.push(`The admin adds: ${task.text}`);
  if (kind === "component")
    lines.push(
      `Save ${task.count === 1 ? "the variant" : `${task.count} variants`} with save_component_variants, each with a name, a one-line rationale (note) and overrides on the main's layers. They're saved as drafts: nothing on the site changes until an admin applies and publishes one.`,
    );
  else if (kind && task.preset !== "apply")
    lines.push(
      "Write each variant as a file in the variants folder get_component_context names, exporting a component with the same props under the same name, and never change the original. Then attach them with save_component_variants (files: path, name, rationale).",
    );
  else if (!kind)
    lines.push(
      `Write it as one .tsx file in ${newComponentRoots[0]} (a UI kit component) or ${newComponentRoots[1]}<area>/ (a feature's), with a .workshop.tsx beside it whose states draw it with sample props, listed in uiWorkshopFiles (packages/ui/src/workshops.ts) or featureWorkshopFiles (apps/web/src/features/design/feature-workshops.ts). Then attach it with save_component_variants (files: its path, its export's name and a one-line note).`,
    );
  lines.push(
    "Set the task in_progress with update_design_task when you start, and done with a note when you finish. If you need something from the admin, set needs_input with your question as the note.",
  );
  return lines.join("\n\n");
}

/**
 * Open a pull request (PRD 112, part B): the agent reads the bundle, opens
 * the pull request from its own branch and reports its address. The site
 * never holds a GitHub token, so the agent's own tools do the opening.
 */
function shipPrompt(
  task: Pick<DesignTask, "id" | "targetName" | "text"> &
    Partial<Pick<DesignTask, "board">>,
): string {
  const what = task.board
    ? `the design changes on the review board "${task.targetName}"`
    : "the code changes since the last ship";
  const lines = [
    `Design task ${task.id} in this site's admin (Design → Ship) asks you to open a pull request for ${what}.`,
    `Call get_review_bundle with taskId "${task.id}": it returns ${task.board ? "the board's brief, its screenshots and link, " : ""}the code changes (each design task's files on your branch) and the notes resolved, with a title and description for the pull request.`,
  ];
  if (task.text) lines.push(`The admin adds: ${task.text}`);
  lines.push(
    "Commit those files on your branch, push it and open the pull request yourself (for example with gh pr create), with the bundle's title and description. The site holds no GitHub token: never ask the admin for one.",
    `Then call update_design_task with taskId "${task.id}", status done and prUrl, the pull request's address: ${task.board ? "the board" : "the task"} links it. If something's in the way, set needs_input with it as the note.`,
  );
  return lines.join("\n\n");
}
