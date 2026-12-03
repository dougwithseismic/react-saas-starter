/*
 * Explore's design tasks (PRD 109): what an admin asks their own agent for
 * on a component's view, and what the agent made. The server keeps tasks
 * and their images and calls no model: an agent picks a task up over MCP
 * (list_design_tasks), reads it (get_component_context), saves variants
 * and says how it went (save_component_variants, update_design_task).
 * Images live in media storage under design/, never public.
 */
import { randomBytes } from "node:crypto";
import {
  type DesignTask,
  type DesignTaskFile,
  type DesignTaskImage,
  type DesignTaskList,
  type DesignTaskPreset,
  type DesignTaskStatus,
  designTargetId,
  designTargetKind,
  type designTaskAdminStatuses,
  type designTaskAgentStatuses,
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
import { asc, count, type Database, desc, eq, inArray, schema } from "@repo/db";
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
> & { preset: DesignTaskPreset };
/** The images sent with a new task, as bytes. */
export type DesignTaskUploads = {
  image: Uint8Array | null;
  screenshots: Uint8Array[];
};

const notFound = () =>
  new HTTPException(404, { message: "That design task doesn't exist" });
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

  /** Changes a task under a row lock; `change` sees it as it is now. */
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
      const [saved] = await tx
        .update(designTasks)
        .set({ ...update(before), updatedAt: now() })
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
  async function room() {
    const [open] = await db
      .select({ value: count() })
      .from(designTasks)
      .where(inArray(designTasks.status, designTaskOpenStatuses));
    return designTaskLimits.open - (open?.value ?? 0);
  }

  return {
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

    /** The tasks an agent should pick up: still open, oldest first. */
    async open(): Promise<DesignTask[]> {
      const rows = await db
        .select()
        .from(designTasks)
        .where(inArray(designTasks.status, designTaskOpenStatuses))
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
        const [row] = await db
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
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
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

    /** The agent says how it's going; a closed task stays closed. */
    agentUpdate(
      actorId: string,
      id: string,
      next: (typeof designTaskAgentStatuses)[number],
      note: string | undefined,
    ) {
      return change(id, (row) => {
        stillOpen(row);
        return {
          status: next,
          ...(note !== undefined ? { note: note || null } : {}),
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
      return change(id, (row) => ({
        variants: saved.variants
          ? [...row.variants, ...saved.variants]
          : row.variants,
        files: saved.files
          ? [
              ...row.files.filter(
                (file) => !saved.files?.some((each) => each.path === file.path),
              ),
              ...saved.files,
            ]
          : row.files,
        status: row.status === "open" ? "in_progress" : row.status,
        updatedBy: actorId,
      }));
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
}
export type DesignTasks = ReturnType<typeof createDesignTasks>;

/** A new task's whole request: the image, the screenshots and the JSON. */
export const designTaskUploadLimit =
  mediaLimits.bytes.image +
  designTaskLimits.screenshots * designTaskLimits.screenshotBytes +
  64 * 1024;
