/*
 * Explore's design tasks (PRD 109): what an admin asks their own agent for
 * on a component's view, and what the agent made. The server keeps tasks
 * and their images and calls no model: an agent picks a task up over MCP
 * (list_design_tasks), reads it (get_component_context), saves variants
 * and says how it went (save_component_variants, update_design_task).
 * Images live in media storage under design/, never public.
 *
 * Ship's Open a pull request (PRD 112, part B) asks with the `ship` preset:
 * a task about a review board or the code changes, not a component, whose
 * agent reports the pull request's address.
 */
import { randomBytes } from "node:crypto";
import {
  codeVariantPathIssue,
  codeVariantSlug,
  type DesignTask,
  type DesignTaskApply,
  type DesignTaskFile,
  type DesignTaskImage,
  type DesignTaskList,
  type DesignTaskPreset,
  type DesignTaskStatus,
  designTargetId,
  designTargetKind,
  type designTaskAdminStatuses,
  type designTaskAgentStatuses,
  designTaskApplySchema,
  designTaskCount,
  type designTaskCreateSchema,
  designTaskImagePresets,
  designTaskLimits,
  designTaskOpenStatuses,
  isOpenDesignTask,
  type MediaStorageStatus,
  mediaErrorCodes,
  mediaLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Components } from "../components/service.js";
import type { Design } from "../design/service.js";
import type { MediaStorage } from "../media/storage.js";
import { type TaskImageData, taskImage } from "./images.js";

const { designTasks, user } = schema;
type Row = typeof designTasks.$inferSelect;
type Stored = NonNullable<Row["image"]>;

/**
 * A new task: what Explore's form sends, or a note's Fix with agent (PRD
 * 111), which asks with the `fix` preset the form doesn't offer.
 */
export type DesignTaskInput = Omit<
  z.output<typeof designTaskCreateSchema>,
  "preset"
> & {
  preset: DesignTaskPreset;
  /** An Apply task's variant file (part B). */
  applyFrom?: string;
};
/** The images sent with a new task, as bytes. */
export type DesignTaskUploads = {
  image: Uint8Array | null;
  screenshots: Uint8Array[];
};

const notFound = () =>
  new HTTPException(404, { message: "That design task doesn't exist" });
/**
 * The open tasks' count is read and written under this lock, so two asks at
 * the same moment can't both take the queue's last place.
 */
const openTasksLock = sql`select pg_advisory_xact_lock(hashtext('design_tasks:open'))`;

/** The agent's queue is full: as many open tasks as it takes. */
export const queueFull = () =>
  new HTTPException(409, {
    message: `There are ${designTaskLimits.open} open tasks already: close some in Explore first.`,
    cause: { code: "CONFLICT" },
  });
const closed = (status: DesignTaskStatus) =>
  new HTTPException(409, {
    message: `This task is ${status === "done" ? "done" : "cancelled"}: an admin can ask again from Explore.`,
    cause: { code: "CONFLICT" },
  });

/** Where a task's image is read, for admins and their agents. */
const designTaskFilePath = (id: string, file: string) =>
  `/api/admin/design/tasks/${id}/files/${file}`;

/** The file names a task's images are read by: image.webp, shot-1.webp… */
export const designTaskFilePattern = /^(?:image|shot-[1-9])\.webp$/;

function shown(row: Row, names: ReadonlyMap<string, string>): DesignTask {
  const image = (stored: Stored, file: string): DesignTaskImage => ({
    label: stored.label,
    width: stored.width,
    height: stored.height,
    url: designTaskFilePath(row.id, file),
  });
  return {
    id: row.id,
    target: row.target,
    targetName: row.targetName,
    preset: row.preset as DesignTask["preset"],
    count: row.count,
    text: row.text,
    view: row.view as DesignTask["view"],
    status: row.status as DesignTaskStatus,
    note: row.note,
    image: row.image ? image(row.image, "image.webp") : null,
    screenshots: row.screenshots.map((shot, index) =>
      image(shot, `shot-${index + 1}.webp`),
    ),
    variants: row.variants,
    files: row.files,
    discarded: row.discarded,
    applyFrom: row.applyFrom,
    board: row.boardId,
    prUrl: row.prUrl,
    createdBy: row.createdBy
      ? { id: row.createdBy, name: names.get(row.createdBy) ?? "" }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createDesignTasks(
  db: Database,
  {
    storage,
    status,
    components,
    design,
    now = () => new Date(),
  }: {
    storage: MediaStorage;
    status: MediaStorageStatus;
    components?: Pick<Components, "get">;
    design?: Pick<Design, "manifest">;
    now?: () => Date;
  },
) {
  async function namesOf(rows: Row[]) {
    const ids = [
      ...new Set(rows.flatMap((row) => (row.createdBy ? [row.createdBy] : []))),
    ];
    if (!ids.length) return new Map<string, string>();
    const found = await db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, ids));
    return new Map(found.map((each) => [each.id, each.name]));
  }
  async function showAll(rows: Row[]) {
    const names = await namesOf(rows);
    return rows.map((row) => shown(row, names));
  }
  async function showOne(row: Row) {
    return shown(row, await namesOf([row]));
  }
  async function find(id: string) {
    const [row] = await db
      .select()
      .from(designTasks)
      .where(eq(designTasks.id, id));
    if (!row) throw notFound();
    return row;
  }

  /**
   * What a target is called, or null when there's no such component: a
   * reusable component's name, a code component's from the design
   * manifest (taken on trust when there's no manifest to check).
   */
  async function targetName(target: string): Promise<string | null> {
    const kind = designTargetKind(target);
    const id = designTargetId(target);
    if (kind === "component") {
      if (!components) return null;
      try {
        return (await components.get(id)).name;
      } catch (error) {
        if (error instanceof HTTPException && error.status === 404) return null;
        throw error;
      }
    }
    const manifest = await design?.manifest();
    if (!manifest) return id.slice(id.lastIndexOf(".") + 1);
    return (
      manifest.records.find((record) => record.id === target)?.name ?? null
    );
  }

  /** How many more open tasks the queue takes, as `tx` sees it. */
  async function roomIn(tx: Database | Transaction) {
    const [open] = await tx
      .select({ value: count() })
      .from(designTasks)
      .where(inArray(designTasks.status, designTaskOpenStatuses));
    return designTaskLimits.open - (open?.value ?? 0);
  }

  /** Takes the queue's lock and refuses when it has no room left. */
  async function claimPlace(tx: Transaction) {
    await tx.execute(openTasksLock);
    if ((await roomIn(tx)) <= 0) throw queueFull();
  }

  /**
   * Changes a task under a row lock; `change` sees it as it is now. One
   * that opens a closed task takes a place in the queue.
   */
  async function change(
    id: string,
    update: (row: Row) => Partial<typeof designTasks.$inferInsert>,
  ) {
    const row = await db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(designTasks)
        .where(eq(designTasks.id, id))
        .for("update");
      if (!before) throw notFound();
      const next = update(before);
      if (
        next.status &&
        isOpenDesignTask(next.status as DesignTaskStatus) &&
        !isOpenDesignTask(before.status as DesignTaskStatus)
      )
        await claimPlace(tx);
      const [saved] = await tx
        .update(designTasks)
        .set({ ...next, updatedAt: now() })
        .where(eq(designTasks.id, id))
        .returning();
      return saved;
    });
    if (!row) throw notFound();
    return showOne(row);
  }

  /** Refused while the agent can't work on it any more. */
  function stillOpen(row: Row) {
    const current = row.status as DesignTaskStatus;
    if (!isOpenDesignTask(current)) throw closed(current);
  }

  /** How many more open tasks the queue takes. */
  const room = () => roomIn(db);

  const tasks = {
    targetName,
    room,

    /** Tasks no agent has picked up yet. */
    async waiting(): Promise<number> {
      const [open] = await db
        .select({ value: count() })
        .from(designTasks)
        .where(eq(designTasks.status, "open"));
      return open?.value ?? 0;
    },

    /** Where some tasks are, by id: notes (PRD 111) follow theirs. */
    async states(ids: readonly string[]) {
      const unique = [...new Set(ids)];
      const found = unique.length
        ? await db
            .select({
              id: designTasks.id,
              status: designTasks.status,
              variants: designTasks.variants,
              files: designTasks.files,
              note: designTasks.note,
            })
            .from(designTasks)
            .where(inArray(designTasks.id, unique))
        : [];
      return new Map(
        found.map((task) => [
          task.id,
          { ...task, status: task.status as DesignTaskStatus },
        ]),
      );
    },

    /** The newest tasks, all of them or one component's. */
    async list(target?: string): Promise<DesignTaskList> {
      const rows = await db
        .select()
        .from(designTasks)
        .where(target ? eq(designTasks.target, target) : undefined)
        .orderBy(desc(designTasks.createdAt))
        .limit(designTaskLimits.list);
      return { tasks: await showAll(rows) };
    },

    /**
     * The tasks an agent should pick up, oldest first: still open, or
     * closed with files an admin discarded, for it to delete (part B).
     */
    async open(): Promise<DesignTask[]> {
      const rows = await db
        .select()
        .from(designTasks)
        .where(
          or(
            inArray(designTasks.status, designTaskOpenStatuses),
            sql`jsonb_array_length(${designTasks.discarded}) > 0`,
          ),
        )
        .orderBy(asc(designTasks.createdAt))
        .limit(designTaskLimits.list);
      return showAll(rows);
    },

    async get(id: string): Promise<DesignTask> {
      return showOne(await find(id));
    },

    /**
     * A new task, with its images checked and kept first: one refused
     * (too large, not a raster image, unreadable) refuses the task.
     */
    async create(
      actorId: string,
      input: DesignTaskInput,
      uploads: DesignTaskUploads,
    ): Promise<DesignTask> {
      if (uploads.screenshots.length !== input.screenshots.length)
        throw new HTTPException(400, {
          message: "Send one screenshot for each one the task describes",
        });
      if (designTaskImagePresets.includes(input.preset) && !uploads.image)
        throw new HTTPException(400, {
          message: "Add the image for the agent to match",
        });
      if ((uploads.image || uploads.screenshots.length) && !status.ready)
        throw new HTTPException(503, {
          message:
            `Images can't be kept until media storage is set up. ${status.problem ?? ""}`.trim(),
          cause: { code: mediaErrorCodes.storageUnset },
        });
      const name = input.target ? await targetName(input.target) : "";
      if (name === null)
        throw new HTTPException(404, {
          message: "There's no such component to ask about",
        });
      if ((await room()) <= 0) throw queueFull();

      // Read and re-encoded before anything is kept.
      const image = uploads.image
        ? await taskImage(uploads.image, mediaLimits.bytes.image, "image")
        : null;
      const shots: TaskImageData[] = [];
      for (const bytes of uploads.screenshots)
        shots.push(
          await taskImage(
            bytes,
            designTaskLimits.screenshotBytes,
            "screenshot",
          ),
        );

      const id = randomBytes(16).toString("hex");
      const kept: string[] = [];
      const keep = async (
        data: TaskImageData,
        label: string,
      ): Promise<Stored> => {
        const key = `design/${id}/${randomBytes(4).toString("hex")}/original.webp`;
        await storage.put(key, data.data, "image/webp");
        kept.push(key);
        return { key, label, width: data.width, height: data.height };
      };
      try {
        const storedImage = image
          ? await keep(
              image,
              input.preset === "figma" ? "Figma frame" : "Reference",
            )
          : null;
        const storedShots: Stored[] = [];
        for (const [index, shot] of shots.entries())
          storedShots.push(
            await keep(shot, input.screenshots[index]?.label ?? "Screenshot"),
          );
        const at = now();
        // Counted again under the lock: the check above only fails fast.
        const row = await db.transaction(async (tx) => {
          await claimPlace(tx);
          const [inserted] = await tx
            .insert(designTasks)
            .values({
              id,
              target: input.target,
              targetName: name,
              preset: input.preset,
              count: designTaskCount(input),
              text: input.text,
              view: input.view,
              image: storedImage,
              screenshots: storedShots,
              applyFrom: input.applyFrom ?? null,
              createdBy: actorId,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          return inserted;
        });
        if (!row) throw new Error("The task wasn't saved");
        return await showOne(row);
      } catch (error) {
        await storage.remove(kept).catch(() => {});
        throw error;
      }
    },

    /** An admin closes a task, or asks again. */
    setStatus(
      actorId: string,
      id: string,
      next: (typeof designTaskAdminStatuses)[number],
    ) {
      return change(id, () => ({ status: next, updatedBy: actorId }));
    },

    /**
     * Apply on a code variant (part B): a follow-up task asking the agent
     * to make the variant the baseline and remove the rest. The file must
     * be in the component's own variants folder.
     */
    async apply(actorId: string, given: DesignTaskApply): Promise<DesignTask> {
      const input = designTaskApplySchema.parse(given);
      const manifest = await design?.manifest();
      const found = manifest?.records.find(
        (record) => record.id === input.target,
      );
      if (manifest && !found)
        throw new HTTPException(404, {
          message: "There's no such component to apply a variant to",
        });
      const issue = found ? codeVariantPathIssue(input.path, found.file) : null;
      if (issue)
        throw new HTTPException(400, {
          message: issue,
          cause: { code: "INVALID_REQUEST" },
        });
      const words = `Apply ${codeVariantSlug(input.path)}.${input.text ? ` ${input.text}` : ""}`;
      return tasks.create(
        actorId,
        {
          target: input.target,
          preset: "apply",
          text: words.slice(0, designTaskLimits.text),
          view: { widths: [], state: null, states: [], theme: "light" },
          screenshots: [],
          applyFrom: input.path,
        },
        { image: null, screenshots: [] },
      );
    },

    /**
     * Open a pull request (PRD 112, part B): a `ship` task for the agent,
     * about a review board or the code changes since the last ship. Asked
     * again while one for the same board (or for none) is still open, the
     * open one is returned instead of a second; `created` says which.
     */
    async ship(
      actorId: string,
      input: { board: string | null; name: string; text: string },
    ): Promise<{ task: DesignTask; created: boolean }> {
      const at = now();
      const { row, created } = await db.transaction(async (tx) => {
        // Under the queue's lock, so two asks at once make one task.
        await tx.execute(openTasksLock);
        const [same] = await tx
          .select()
          .from(designTasks)
          .where(
            and(
              eq(designTasks.preset, "ship"),
              input.board
                ? eq(designTasks.boardId, input.board)
                : isNull(designTasks.boardId),
              inArray(designTasks.status, designTaskOpenStatuses),
            ),
          )
          .orderBy(desc(designTasks.createdAt))
          .limit(1);
        if (same) return { row: same, created: false };
        if ((await roomIn(tx)) <= 0) throw queueFull();
        const [inserted] = await tx
          .insert(designTasks)
          .values({
            id: randomBytes(16).toString("hex"),
            target: null,
            targetName: input.name,
            preset: "ship",
            count: 1,
            text: input.text.slice(0, designTaskLimits.text),
            view: { widths: [], state: null, states: [], theme: "light" },
            boardId: input.board,
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
        return { row: inserted, created: true };
      });
      if (!row) throw new Error("The task wasn't saved");
      return { task: await showOne(row), created };
    },

    /**
     * Discard on a variant file the agent attached (part B): the agent
     * deletes it when it next picks the task up. A closed task stays
     * closed, listed to the agent only to delete the file, so Keep (which
     * takes it back while the file is still there) leaves the task as it
     * was. The file stays attached until the agent says it's done.
     */
    changeFile(actorId: string, id: string, path: string, discard: boolean) {
      return change(id, (row) => {
        if (!row.files.some((file) => file.path === path))
          throw new HTTPException(404, {
            message: "That file isn't attached to this task",
          });
        const others = row.discarded.filter((each) => each !== path);
        return {
          discarded: discard ? [...others, path] : others,
          updatedBy: actorId,
        };
      });
    },

    /**
     * The agent says how it's going; a closed task stays closed. Done
     * means the discarded files are gone too, and is the one word a closed
     * task with discarded files takes (it stays done or cancelled). A ship
     * task (PRD 112, part B) also takes the pull request's address.
     */
    agentUpdate(
      actorId: string,
      id: string,
      next: (typeof designTaskAgentStatuses)[number],
      note: string | undefined,
      prUrl?: string,
    ) {
      return change(id, (row) => {
        if (prUrl !== undefined && row.preset !== "ship")
          throw new HTTPException(400, {
            message:
              "Only an Open a pull request task takes a pull request's address",
            cause: { code: "INVALID_REQUEST" },
          });
        const cleanUp = next === "done" && row.discarded.length > 0;
        if (!cleanUp) stillOpen(row);
        const open = isOpenDesignTask(row.status as DesignTaskStatus);
        return {
          // An open task takes the word and the note; a closed one neither.
          ...(open && {
            status: next,
            ...(note !== undefined && { note: note || null }),
            ...(prUrl !== undefined && { prUrl }),
          }),
          ...(cleanUp && {
            files: row.files.filter(
              (file) => !row.discarded.includes(file.path),
            ),
            discarded: [],
          }),
          updatedBy: actorId,
        };
      });
    },

    /**
     * Refuses a task the agent can't add to any more: a closed one. Read
     * before the save itself; the tool checks the task's target.
     */
    async writable(id: string) {
      const row = await find(id);
      stillOpen(row);
      return shown(row, new Map());
    },

    /**
     * What the agent saved, on the task: a reusable component's variant
     * ids, or a code component's files. An open task is now in progress.
     */
    attach(
      actorId: string,
      id: string,
      saved: { variants?: string[]; files?: DesignTaskFile[] },
    ) {
      return change(id, (row) => {
        // A pull request's task has no files of its own: it would read as a
        // code change in Ship.
        if (row.preset === "ship")
          throw new HTTPException(400, {
            message: "An Open a pull request task takes no files",
            cause: { code: "INVALID_REQUEST" },
          });
        return {
          variants: saved.variants
            ? [...row.variants, ...saved.variants]
            : row.variants,
          files: saved.files
            ? [
                ...row.files.filter(
                  (file) =>
                    !saved.files?.some((each) => each.path === file.path),
                ),
                ...saved.files,
              ]
            : row.files,
          discarded: saved.files
            ? row.discarded.filter(
                (path) => !saved.files?.some((each) => each.path === path),
              )
            : row.discarded,
          status: row.status === "open" ? "in_progress" : row.status,
          updatedBy: actorId,
        };
      });
    },

    /** One of a task's images by its file name, or null. */
    async file(id: string, file: string) {
      if (!designTaskFilePattern.test(file)) return null;
      const [row] = await db
        .select({
          image: designTasks.image,
          screenshots: designTasks.screenshots,
        })
        .from(designTasks)
        .where(eq(designTasks.id, id));
      if (!row) return null;
      const stored =
        file === "image.webp"
          ? row.image
          : row.screenshots[Number(file.slice(5, -5)) - 1];
      return stored ? storage.get(stored.key) : null;
    },

    /**
     * A task's images as bytes, the reference first, until `budget` bytes:
     * what an agent sees inline with get_component_context.
     */
    async images(id: string, budget: number) {
      const row = await find(id);
      const all = [...(row.image ? [row.image] : []), ...row.screenshots];
      // Read together (a task has at most five), then kept in order.
      const read = await Promise.all(
        all.map(async (stored) => {
          const stream = await storage.get(stored.key);
          return stream
            ? {
                label: stored.label,
                data: Buffer.from(await new Response(stream).arrayBuffer()),
              }
            : null;
        }),
      );
      const out: { label: string; data: Buffer }[] = [];
      let used = 0;
      for (const each of read) {
        if (!each) continue;
        if (used + each.data.length > budget) break;
        used += each.data.length;
        out.push(each);
      }
      return out;
    },
  };
  return tasks;
}
export type DesignTasks = ReturnType<typeof createDesignTasks>;

/** A new task's whole request: the image, the screenshots and the JSON. */
export const designTaskUploadLimit =
  mediaLimits.bytes.image +
  designTaskLimits.screenshots * designTaskLimits.screenshotBytes +
  64 * 1024;
