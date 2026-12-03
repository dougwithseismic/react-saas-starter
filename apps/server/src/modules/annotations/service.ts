/*
 * Annotate (PRD 111, part A): notes pinned on components in Admin → Design.
 * A note is a PRD 83 comment thread with a component instead of a page, so
 * replies, mentions (and their emails), unread and resolve go through the
 * comments service's own code with a place of this module's: authors are
 * shown as page comments show them. Fix with agent makes a design task
 * (PRD 109) per note, carrying its text, component, state and width; the
 * note follows the task until a person resolves it. An agent can reply and
 * say a note is fixed, never resolve or delete one.
 *
 * Part B: notes on an app route's screen (`route:/admin/users`) and on the
 * Map's cards, Clear resolved (archived, never deleted: an archived note
 * leaves every list and count), and what the daily notes email lists.
 */
import {
  type Annotation,
  type AnnotationCreate,
  type AnnotationFixResult,
  type AnnotationList,
  type AnnotationStatus,
  type AnnotationView,
  annotationCreateSchema,
  annotationFixable,
  annotationLabel,
  annotationLimits,
  annotationPath,
  annotationReview,
  annotationStatus,
  breakpointMax,
  commentText,
  designTargetId,
  designTargetKind,
  designTaskLimits,
  type Inbox,
  isAnnotationElementLabel,
  isAppRouteTarget,
  isOpenDesignTask,
  mentionOf,
  type PageCommentRead,
  pageCommentPath,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { type DesignTasks, queueFull } from "../design-tasks/service.js";
import type {
  CommentActor,
  CommentDiscussion,
  CommentPlace,
  CommentThreadRow,
  CommentViewer,
  PageComments,
} from "../pages/comments.js";

const { pageCommentThreads, pageComments, pageCommentReads, pages } = schema;

type TaskStates = Awaited<ReturnType<DesignTasks["states"]>>;

const notFound = () =>
  new HTTPException(404, { message: "That note doesn't exist" });

type NoteRef = Pick<CommentThreadRow, "id" | "component" | "pin">;
const noteTitle = (thread: NoteRef) =>
  `${thread.pin?.name ?? "a component"} in Design`;
const noteLink = (thread: NoteRef) =>
  annotationPath({
    id: thread.id,
    component: thread.component ?? "",
    view: thread.pin?.view,
  });
/**
 * Every note on a component that isn't archived; a mention email links the
 * note. An archived note is out of reach as if it were gone.
 */
const notes: CommentPlace = {
  where: sql`${pageCommentThreads.component} is not null and ${pageCommentThreads.archivedAt} is null`,
  title: noteTitle,
  link: noteLink,
};
/** One component's notes, which its open-note cap counts. */
const notesOn = (component: string): CommentPlace => ({
  ...notes,
  where: sql`${notes.where} and ${pageCommentThreads.component} = ${component}`,
});

/**
 * A pin's element is named as the app names one (see
 * isAnnotationElementLabel), or after the component when the pin is on the
 * whole of it: its name, or its code's (`PricingPlans`), as the workshop
 * calls it.
 */
function namedRight(element: string, component: string, name: string) {
  const id = designTargetId(component);
  const own = [name, id.slice(id.lastIndexOf(".") + 1), "Component"];
  return (
    isAnnotationElementLabel(element) ||
    own.some((each) => each.slice(0, 80).trim() === element)
  );
}

/** The breakpoint a width draws at, as page comments keep it. */
const breakpointOf = (width: number) =>
  width < breakpointMax.phone
    ? "phone"
    : width < breakpointMax.tablet
      ? "tablet"
      : "desktop";

export function createAnnotations(
  db: Database,
  {
    comments,
    tasks,
    now = () => new Date(),
  }: {
    comments: PageComments;
    tasks: DesignTasks;
    now?: () => Date;
  },
) {
  /** The design tasks notes were sent as, by id. */
  const statesOf = (rows: CommentThreadRow[]) =>
    tasks.states(rows.flatMap((row) => row.designTaskId ?? []));
  /** Where a note is, from its row and its task. */
  const statusOf = (row: CommentThreadRow, states: TaskStates) =>
    annotationStatus({
      resolvedAt: row.resolvedAt,
      fixedAt: row.fixedAt,
      task: row.designTaskId ? (states.get(row.designTaskId) ?? null) : null,
    });

  function shape(
    { row, comments: list, resolvedBy, unread }: CommentDiscussion,
    states: TaskStates,
  ): Annotation | null {
    const { component, pin } = row;
    if (!component || !pin) return null;
    const task = row.designTaskId
      ? (states.get(row.designTaskId) ?? null)
      : null;
    const status = statusOf(row, states);
    return {
      id: row.id,
      component,
      componentName: pin.name,
      variant: row.variant,
      pin: {
        state: pin.state,
        width: pin.width,
        theme: pin.theme,
        element: pin.element,
        x: row.x,
        y: row.y,
        frameX: row.pageX,
        frameY: row.pageY,
        view: pin.view,
      },
      comments: list,
      status,
      task: task ? { id: task.id, status: task.status, note: task.note } : null,
      review:
        status === "ready"
          ? annotationReview({ component, variant: row.variant, task })
          : null,
      fixedAt: row.fixedAt?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      resolvedBy,
      unread,
      createdAt: row.createdAt.toISOString(),
      lastActivityAt: row.lastActivityAt.toISOString(),
    };
  }

  /** Note rows, open ones first, newest first, with their tasks. */
  async function rows(where: SQL | undefined) {
    const found = await db
      .select()
      .from(pageCommentThreads)
      .where(and(notes.where, where))
      .orderBy(
        sql`${pageCommentThreads.resolvedAt} is null desc`,
        desc(pageCommentThreads.lastActivityAt),
      )
      .limit(annotationLimits.list);
    return { found, states: await statesOf(found) };
  }

  /**
   * Notes as the caller sees them, open ones first, newest first: only
   * those in `status` when given, picked before their comments are read.
   */
  async function load(
    where: SQL | undefined,
    viewer: CommentViewer,
    status?: AnnotationStatus,
  ): Promise<Annotation[]> {
    const { found, states } = await rows(where);
    const kept = status
      ? found.filter((row) => statusOf(row, states) === status)
      : found;
    const shown = await comments.threads.discussions(kept, viewer);
    return shown.flatMap((each) => shape(each, states) ?? []);
  }

  // Only writers act on a note, so the answer is a writer's view.
  async function one(id: string, actorId: string) {
    const [note] = await load(eq(pageCommentThreads.id, id), {
      id: actorId,
      canWrite: true,
    });
    if (!note) throw notFound();
    return note;
  }

  async function counts(where: SQL | undefined) {
    const [row] = await db
      .select({
        open: sql<number>`count(*) filter (where ${pageCommentThreads.resolvedAt} is null)`.mapWith(
          Number,
        ),
        resolved:
          sql<number>`count(*) filter (where ${pageCommentThreads.resolvedAt} is not null)`.mapWith(
            Number,
          ),
      })
      .from(pageCommentThreads)
      .where(and(notes.where, where));
    return { open: row?.open ?? 0, resolved: row?.resolved ?? 0 };
  }

  async function row(id: string) {
    const [found] = await db
      .select()
      .from(pageCommentThreads)
      .where(and(eq(pageCommentThreads.id, id), notes.where));
    if (!found) throw notFound();
    return found;
  }

  return {
    /** One component's notes, or every note, with the counts on top. */
    async list(
      viewer: CommentViewer,
      component?: string,
      view?: AnnotationView,
    ): Promise<AnnotationList> {
      const where = and(
        component ? eq(pageCommentThreads.component, component) : undefined,
        view ? sql`${pageCommentThreads.pin}->>'view' = ${view}` : undefined,
      );
      const [annotations, counted] = await Promise.all([
        load(where, viewer),
        counts(where),
      ]);
      return { annotations, counts: counted };
    },

    /**
     * What list_annotations returns: open notes (or those in `status`),
     * one component's or one task's.
     */
    async find(
      viewer: CommentViewer,
      filter: {
        component?: string;
        status?: AnnotationStatus;
        taskId?: string;
      },
    ): Promise<Annotation[]> {
      return load(
        and(
          filter.component
            ? eq(pageCommentThreads.component, filter.component)
            : undefined,
          filter.taskId
            ? eq(pageCommentThreads.designTaskId, filter.taskId)
            : undefined,
          filter.status === "resolved"
            ? isNotNull(pageCommentThreads.resolvedAt)
            : isNull(pageCommentThreads.resolvedAt),
        ),
        viewer,
        filter.status,
      );
    },

    get: (id: string, actorId: string) => one(id, actorId),

    async create(
      actor: CommentActor,
      given: AnnotationCreate,
    ): Promise<Annotation> {
      const input = annotationCreateSchema.parse(given);
      if (input.variant && designTargetKind(input.component) !== "component")
        throw new HTTPException(400, {
          message: "Only a reusable component has variants to pin on",
        });
      // An app route is pinned on its screen or its card on the Map; a
      // component anywhere but a screen.
      const onRoute = isAppRouteTarget(input.component);
      const view = input.pin.view;
      if (onRoute ? view !== "page" && view !== "map" : view === "page")
        throw new HTTPException(400, {
          message: onRoute
            ? "A note on an app route is pinned on its screen or on the Map"
            : "Only an app route's screen is pinned as a page",
        });
      const name = await tasks.targetName(input.component);
      if (name === null)
        throw new HTTPException(404, {
          message: "There's no such component to pin a note on",
        });
      const { pin } = input;
      if (!namedRight(pin.element.name, input.component, name))
        throw new HTTPException(400, {
          message:
            "Name the element as the app does (Button, Menu item) or after its component",
        });
      const thread = await comments.threads.start(
        notesOn(input.component),
        actor,
        {
          pageId: null,
          component: input.component,
          variant: input.variant,
          pin: {
            state: pin.state,
            width: pin.width,
            theme: pin.theme,
            element: pin.element,
            view: pin.view,
            name,
          },
          nodeId: null,
          x: pin.x,
          y: pin.y,
          pageX: pin.frameX,
          pageY: pin.frameY,
          breakpoint: breakpointOf(pin.width),
        },
        input.body,
        {
          most: annotationLimits.openPerComponent,
          message: `${name} has ${annotationLimits.openPerComponent} open notes. Resolve some first.`,
        },
      );
      return one(thread.id, actor.id);
    },

    async reply(actor: CommentActor, id: string, body: string) {
      await comments.threads.reply(notes, actor, id, body);
      return one(id, actor.id);
    },

    async edit(
      actor: CommentActor,
      id: string,
      commentId: string,
      body: string,
    ) {
      await comments.threads.edit(notes, actor, id, commentId, body);
      return one(id, actor.id);
    },

    /** Null when the note went with its first comment. */
    async remove(actor: CommentActor, id: string, commentId: string) {
      const gone = await comments.threads.remove(notes, actor, id, commentId);
      return gone ? null : one(id, actor.id);
    },

    /**
     * A person resolves a note, or reopens it. Resolving closes its task
     * if the agent still has it: done once there's something to review,
     * cancelled otherwise, so the agent stops.
     */
    async resolve(actor: CommentActor, id: string, resolved: boolean) {
      const before = await comments.threads.resolve(notes, actor, id, resolved);
      if (resolved && !before.resolvedAt && before.designTaskId) {
        const [task] = (await statesOf([before])).values();
        if (task && isOpenDesignTask(task.status))
          await tasks.setStatus(
            actor.id,
            before.designTaskId,
            annotationStatus({
              resolvedAt: null,
              fixedAt: before.fixedAt,
              task,
            }) === "ready"
              ? "done"
              : "cancelled",
          );
      }
      return one(id, actor.id);
    },

    read(actorId: string, reads: PageCommentRead["threads"]) {
      return comments.threads.read(notes, actorId, reads);
    },

    /**
     * Clear resolved: archives one component's resolved notes, or every
     * one. They leave the panel and its counts; nothing is deleted.
     */
    async clearResolved(actor: CommentActor, component?: string) {
      const archived = await db
        .update(pageCommentThreads)
        .set({ archivedAt: now(), archivedBy: actor.id })
        .where(
          and(
            (component ? notesOn(component) : notes).where,
            isNotNull(pageCommentThreads.resolvedAt),
          ),
        )
        .returning({ id: pageCommentThreads.id });
      return { cleared: archived.length };
    },

    /**
     * Fix with agent: a design task per note, carrying its text, its
     * component and the state and width it was pinned at. A note already
     * with the agent makes none; one whose task was closed gets a new one.
     * Refused whole when the queue hasn't room for them all.
     */
    async fix(
      actor: CommentActor,
      ids: string[],
    ): Promise<AnnotationFixResult> {
      const unique = [...new Set(ids)];
      const asked = await load(inArray(pageCommentThreads.id, unique), {
        id: actor.id,
        canWrite: true,
      });
      if (asked.length !== unique.length) throw notFound();
      if (asked.some((note) => !annotationFixable(note.component)))
        throw new HTTPException(400, {
          message:
            "Fix with agent works on components. Your agent reads notes on app pages with list_annotations.",
        });
      if (asked.some((note) => note.resolvedAt))
        throw new HTTPException(409, {
          message: "A resolved note can't go to the agent. Reopen it first.",
          cause: { code: "CONFLICT" },
        });
      const send = asked.filter(
        (note) => !note.task || !isOpenDesignTask(note.task.status),
      );
      if (send.length) {
        const room = await tasks.room();
        if (room <= 0) throw queueFull();
        if (send.length > room)
          throw new HTTPException(409, {
            message: `The agent's queue has room for ${room} more. Close some tasks in Explore, or send fewer notes.`,
            cause: { code: "CONFLICT" },
          });
      }
      for (const note of send) {
        const { pin } = note;
        // The note's words; a mention reads "@someone", so a task names
        // nobody.
        const text = commentText(note.comments[0]?.body ?? "", {}).slice(
          0,
          designTaskLimits.text,
        );
        const task = await tasks.create(
          actor.id,
          {
            target: note.component,
            preset: "fix",
            text,
            view: {
              widths: [pin.width],
              state: pin.state,
              states: pin.state ? [pin.state] : [],
              theme: pin.theme,
            },
            screenshots: [],
          },
          { image: null, screenshots: [] },
        );
        await db
          .update(pageCommentThreads)
          .set({ designTaskId: task.id, fixedAt: null })
          .where(eq(pageCommentThreads.id, note.id));
      }
      const annotations = await load(inArray(pageCommentThreads.id, unique), {
        id: actor.id,
        canWrite: true,
      });
      return { annotations, tasks: send.length };
    },

    /**
     * The agent says a note is fixed: it's ready for a person to review,
     * and stays open until one resolves it. `note` is posted as a reply.
     */
    async markFixed(actor: CommentActor, id: string, note?: string) {
      const thread = await row(id);
      if (thread.resolvedAt)
        throw new HTTPException(409, {
          message: "A person has resolved this note already",
          cause: { code: "CONFLICT" },
        });
      const at = now();
      await db
        .update(pageCommentThreads)
        .set({ fixedAt: at, lastActivityAt: at })
        .where(eq(pageCommentThreads.id, id));
      if (note) await comments.threads.reply(notes, actor, id, note);
      return one(id, actor.id);
    },

    /**
     * The inbox: design tasks waiting for an agent, notes ready to review
     * and unread comments that mention the caller (a viewer can't be
     * mentioned), each item saying where, never who.
     */
    async inbox(viewer: CommentViewer): Promise<Inbox> {
      const [waiting, ready, mentions] = await Promise.all([
        tasks.waiting(),
        readyNotes(),
        viewer.canWrite ? mentionsOf(viewer.id) : [],
      ]);
      const items: Inbox["items"] = [
        ...ready.slice(0, annotationLimits.inbox),
        ...mentions.slice(0, annotationLimits.inbox),
      ];
      return {
        waiting,
        ready: ready.length,
        mentions: mentions.length,
        items,
      };
    },

    /** Notes ready to review, for the daily notes email (digest.ts). */
    readyNotes,
    /** One admin's unread mentions, for the daily notes email. */
    mentionsOf,
  };

  /** Notes ready to review, newest first, read from their rows: no comments. */
  async function readyNotes(): Promise<Inbox["items"]> {
    const { found, states } = await rows(
      and(
        isNull(pageCommentThreads.resolvedAt),
        or(
          isNotNull(pageCommentThreads.fixedAt),
          isNotNull(pageCommentThreads.designTaskId),
        ),
      ),
    );
    return found.flatMap((row) =>
      row.pin && statusOf(row, states) === "ready"
        ? [
            {
              kind: "ready" as const,
              id: row.id,
              title: annotationLabel(row.pin.element.name, row.pin.name),
              href: noteLink(row),
              at: row.lastActivityAt.toISOString(),
            },
          ]
        : [],
    );
  }

  /** Open threads, on pages or components, with an unread mention of `me`. */
  async function mentionsOf(me: string): Promise<Inbox["items"]> {
    const newest = sql<Date>`max(${pageComments.createdAt})`.mapWith(
      pageComments.createdAt,
    );
    const threads = await db
      .select({
        id: pageCommentThreads.id,
        pageId: pageCommentThreads.pageId,
        component: pageCommentThreads.component,
        pin: pageCommentThreads.pin,
        title: pages.title,
        at: newest,
      })
      .from(pageCommentThreads)
      .innerJoin(pageComments, eq(pageComments.threadId, pageCommentThreads.id))
      .leftJoin(
        pageCommentReads,
        and(
          eq(pageCommentReads.threadId, pageCommentThreads.id),
          eq(pageCommentReads.userId, me),
        ),
      )
      .leftJoin(pages, eq(pages.id, pageCommentThreads.pageId))
      .where(
        and(
          // Open notes only: an archived one is resolved.
          isNull(pageCommentThreads.resolvedAt),
          sql`${pageComments.authorId} is distinct from ${me}`,
          sql`position(${mentionOf(me)} in ${pageComments.body}) > 0`,
          or(
            isNull(pageCommentReads.readAt),
            sql`${pageComments.createdAt} > ${pageCommentReads.readAt}`,
          ),
        ),
      )
      .groupBy(pageCommentThreads.id, pages.title)
      .orderBy(desc(newest))
      .limit(100);
    return threads.map((found) => ({
      kind: "mention" as const,
      id: found.id,
      title: found.component
        ? noteTitle(found)
        : found.title?.trim() || "A page",
      href: found.component
        ? noteLink(found)
        : pageCommentPath(found.pageId ?? "", found.id),
      at: found.at.toISOString(),
    }));
  }
}
export type Annotations = ReturnType<typeof createAnnotations>;
