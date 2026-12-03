/*
 * Ship (PRD 112, part A): what's changed since the last ship, review boards
 * and Publish for content, under Admin → Design.
 *
 * - The change set is worked out from what's stored each time: the site's
 *   styles, reusable components and pages whose drafts differ from what's
 *   live, the design tasks an agent attached code to, and the notes (PRD
 *   111) resolved since the last ship.
 * - A board keeps a fingerprint of each change's draft. A change whose
 *   draft moves shows as changed, and the board can't be approved until a
 *   new version shows the drafts as they are; decisions name the version
 *   they were made on.
 * - Publish calls each part's own publish (components, site styles,
 *   pages), with their versions, checks and schedules. Nothing here writes
 *   what's live itself.
 * - Screenshots live in media storage under design/, never public, read
 *   through the admin API.
 * - Part B: Open a pull request makes a `ship` design task for the admin's
 *   agent (design-tasks/service.ts), which reads the bundle, opens the pull
 *   request with its own tools and reports its address; a board shows its
 *   newest. The site setting "Publish needs an approved review" is read
 *   inside publish's lock, so it holds for a publish already waiting.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  annotationPath,
  type ComponentData,
  commentText,
  homeSlug,
  type MediaStorageStatus,
  mediaErrorCodes,
  type PageContent,
  type PageSummary,
  pagePath,
  publishedCopy,
  type ReviewBoard,
  type ReviewBoardCreate,
  type ReviewBoardState,
  type ReviewBoardSummary,
  type ReviewBoardUpdate,
  type ReviewChangeStatus,
  type ReviewDecision,
  type ReviewShot,
  reviewBoardState,
  reviewChangeMoved,
  reviewShotFile,
  reviewShotFilePattern,
  type ShipChange,
  type ShipChangeRef,
  type ShipChangeSet,
  type ShipCodeChange,
  type ShipContentKind,
  type ShipNote,
  type ShipPublish,
  type ShipPullRequest,
  type ShipSettings,
  type ShipSide,
  type ShipWidth,
  shipChangeId,
  shipChangeKind,
  shipChangeRef,
  shipKindLabels,
  shipLimits,
  shipSides,
  shipWidths,
  sitePartSlugs,
  withoutEditorKeys,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  max,
  ne,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  type Components,
  changed as componentChanged,
  partsShownOn,
} from "../components/service.js";
import { type TaskImageData, taskImage } from "../design-tasks/images.js";
import type { DesignTasks } from "../design-tasks/service.js";
import type { MediaStorage } from "../media/storage.js";
import {
  draftState,
  type Pages,
  publishedCopy as pageCopy,
  type ScheduleCleared,
} from "../pages/service.js";
import type { SiteStylesStore } from "../site-styles/service.js";

const {
  reviewBoards,
  reviewBoardDecisions,
  pages: pageTable,
  pageSchedules,
  siteComponents,
  designTasks,
  pageCommentThreads,
  pageComments,
  siteSettings,
  user,
} = schema;
type Row = typeof reviewBoards.$inferSelect;
type BoardChange = Row["changes"][number];
type BoardShot = Row["shots"][number];
type DecisionRow = typeof reviewBoardDecisions.$inferSelect;

/** A change's draft today: its fingerprint, and whether it differs from live. */
type Current = {
  fingerprint: string;
  pending: boolean;
  scheduledAt: string | null;
  updatedAt: string | null;
  /** A page's content as publishing it would put it live. */
  content?: PageContent;
};

/** What one publish from Ship did, for its audit entries. */
export type ShipPublishOutcome = {
  board: ReviewBoard;
  skipped: ShipChangeRef[];
  done: Pick<BoardChange, "ref" | "kind" | "id" | "label">[];
  /** A board's changes whose draft moved after its version, published as they are now. */
  moved: ShipChangeRef[];
};

const notFound = (message = "That review board doesn't exist") =>
  new HTTPException(404, { message, cause: { code: "NOT_FOUND" } });
const conflict = (message: string) =>
  new HTTPException(409, { message, cause: { code: "CONFLICT" } });
const invalid = (message: string) =>
  new HTTPException(400, { message, cause: { code: "INVALID_REQUEST" } });

/** JSON with its keys in order, so the same draft always hashes the same. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const fingerprint = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex").slice(0, 32);

/**
 * Where a board's screenshot is read, for admins (and the demo viewer). A
 * retaken one has a new key, so its address changes with it.
 */
const shotPath = (boardId: string, file: string, key: string) =>
  `/api/admin/design/boards/${boardId}/shots/${file}?v=${key.split("/")[2] ?? ""}`;

/** Components publish first, so the pages showing them go live with them. */
const publishOrder: Record<ShipContentKind, number> = {
  component: 0,
  styles: 1,
  page: 2,
};

/** Where a change on a board stands against its draft today. */
/**
 * A board's state from its version, its changes' statuses and its
 * decisions: what the board shows, and what publish's approval rule checks.
 */
function stateOf(
  row: Pick<Row, "version" | "publishedAt">,
  statuses: readonly ReviewChangeStatus[],
  decisions: readonly { version: number; decision: string }[],
) {
  return reviewBoardState({
    version: row.version,
    published: row.publishedAt !== null,
    changed: statuses.some((status) => reviewChangeMoved(status)),
    decisions: decisions.map((each) => ({
      version: each.version,
      decision: each.decision as ReviewDecision,
    })),
  });
}

/** Why publish refuses a board that isn't approved, when approval's needed. */
const notApproved: Record<
  Exclude<ReviewBoardState, "approved" | "published">,
  (version: number) => string
> = {
  in_review: (version) =>
    `isn't approved yet: approve version ${version} first`,
  changes_requested: () => "has changes requested",
  changed: () => "changed after its approval: update it and approve it again",
};

function statusOf(
  change: BoardChange,
  now: Current | undefined,
): ReviewChangeStatus {
  if (!now) return "gone";
  if (now.fingerprint !== change.fingerprint) return "changed";
  return now.pending ? "same" : "published";
}

/** A change from the change set as a board keeps it. */
const boardChange = (
  { ref, kind, id, label, detail, live }: ShipChange,
  fingerprint: string,
): BoardChange => ({ ref, kind, id, label, detail, live, fingerprint });

/** The code tasks and notes a board or a publish carries, by id. */
const carried = ({ code, notes }: Pick<ShipChangeSet, "code" | "notes">) => ({
  code: code.map((each) => each.taskId),
  notes: notes.map((each) => each.id),
});

/**
 * The page site styles are drawn on: the home page, or else the first
 * published page, preferring one with no draft of its own so only the
 * styles differ. Null when nothing's published.
 */
function stylesPage(list: readonly PageSummary[]) {
  const published = list.filter(
    (page) => page.status === "published" && !sitePartSlugs.includes(page.slug),
  );
  const home = published.find((page) => page.slug === homeSlug);
  return (
    (home && !home.hasUnpublishedChanges ? home : undefined) ??
    published.find((page) => !page.hasUnpublishedChanges) ??
    home ??
    published[0] ??
    null
  );
}

export function createShip(
  db: Database,
  {
    storage,
    status,
    pages,
    components,
    styles,
    tasks,
    now = () => new Date(),
  }: {
    storage: MediaStorage;
    status: MediaStorageStatus;
    pages: Pick<Pages, "list" | "publish">;
    components: Pick<Components, "list" | "publish">;
    styles: Pick<SiteStylesStore, "state" | "publish">;
    tasks: Pick<DesignTasks, "ship">;
    now?: () => Date;
  },
) {
  /** When the last ship went live: code and notes count from then. */
  async function lastShip(): Promise<Date | null> {
    const [found] = await db
      .select({ at: max(reviewBoards.publishedAt) })
      .from(reviewBoards);
    return found?.at ?? null;
  }

  /** Content whose draft differs from what's live, in publish order. */
  async function contentChanges(): Promise<ShipChange[]> {
    const [pageList, componentList, state] = await Promise.all([
      pages.list(),
      components.list(),
      styles.state(),
    ]);
    const out: ShipChange[] = [];
    for (const component of componentList.components) {
      if (!component.hasUnpublishedChanges) continue;
      const on = component.usage;
      out.push({
        ref: shipChangeRef("component", component.id),
        kind: "component",
        id: component.id,
        label: component.name,
        detail:
          on.length === 0
            ? "Not on a page yet"
            : on.length === 1
              ? `On ${on[0]?.title}`
              : `On ${on.length} pages`,
        live: component.publishedAt !== null,
        scheduledAt: null,
        updatedAt: component.updatedAt,
      });
    }
    if (state.changed) {
      const page = stylesPage(pageList.pages);
      out.push({
        ref: shipChangeRef("styles"),
        kind: "styles",
        id: page?.id ?? "",
        label: shipKindLabels.styles,
        detail: page
          ? `Shown on ${page.title}`
          : "No published page to show them on",
        live: page !== null,
        scheduledAt: null,
        updatedAt: state.updatedAt,
      });
    }
    for (const page of pageList.pages) {
      if (!page.hasUnpublishedChanges) continue;
      out.push({
        ref: shipChangeRef("page", page.id),
        kind: "page",
        id: page.id,
        label: page.title,
        detail: sitePartSlugs.includes(page.slug)
          ? "On every page"
          : pagePath(page.slug),
        live: page.status === "published",
        scheduledAt: page.schedule?.publishAt ?? null,
        updatedAt: page.updatedAt,
      });
    }
    return out;
  }

  /**
   * Each change's draft as it is now: a fingerprint of what publishing it
   * would put live, and whether that differs from what's live. A deleted
   * page or component is missing.
   */
  async function currentOf(
    refs: readonly string[],
  ): Promise<Map<string, Current>> {
    const ids = (kind: ShipContentKind) => [
      ...new Set(
        refs.filter((ref) => shipChangeKind(ref) === kind).map(shipChangeId),
      ),
    ];
    const pageIds = ids("page");
    const componentIds = ids("component");
    const [pageRows, schedules, componentRows, state] = await Promise.all([
      pageIds.length
        ? db.select().from(pageTable).where(inArray(pageTable.id, pageIds))
        : [],
      pageIds.length
        ? db
            .select({
              pageId: pageSchedules.pageId,
              runAt: pageSchedules.runAt,
            })
            .from(pageSchedules)
            .where(
              and(
                inArray(pageSchedules.pageId, pageIds),
                eq(pageSchedules.action, "publish"),
              ),
            )
        : [],
      componentIds.length
        ? db
            .select({
              id: siteComponents.id,
              draft: siteComponents.draft,
              published: siteComponents.published,
              updatedAt: siteComponents.updatedAt,
            })
            .from(siteComponents)
            .where(
              and(
                inArray(siteComponents.id, componentIds),
                isNull(siteComponents.deletedAt),
              ),
            )
        : [],
      refs.includes("styles") ? styles.state() : null,
    ]);
    const out = new Map<string, Current>();
    const scheduled = new Map(
      schedules.map((each) => [each.pageId, each.runAt.toISOString()]),
    );
    for (const row of pageRows) {
      const { published } = pageCopy(row, row.updatedAt);
      out.set(shipChangeRef("page", row.id), {
        // A layer locked or renamed in the editor changes nothing visitors see.
        fingerprint: fingerprint({
          ...published,
          content: withoutEditorKeys(published.content),
        }),
        pending: draftState(row).hasUnpublishedChanges,
        scheduledAt: scheduled.get(row.id) ?? null,
        updatedAt: row.updatedAt.toISOString(),
        content: published.content as PageContent,
      });
    }
    for (const row of componentRows) {
      const copy = publishedCopy(row.draft as ComponentData);
      out.set(shipChangeRef("component", row.id), {
        fingerprint: fingerprint(copy),
        pending: componentChanged(row),
        scheduledAt: null,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
    if (state)
      out.set(shipChangeRef("styles"), {
        fingerprint: fingerprint(state.draft),
        pending: state.changed,
        scheduledAt: null,
        updatedAt: state.updatedAt,
      });
    return out;
  }

  /** Design tasks an agent attached code to: since a time, or by id. */
  async function codeChanges(
    where: { since: Date | null } | { ids: readonly string[] },
  ): Promise<ShipCodeChange[]> {
    if ("ids" in where && !where.ids.length) return [];
    const filter: SQL | undefined =
      "ids" in where
        ? inArray(designTasks.id, [...where.ids])
        : and(
            ne(designTasks.status, "cancelled"),
            sql`jsonb_array_length(${designTasks.files}) > 0`,
            where.since ? gt(designTasks.updatedAt, where.since) : undefined,
          );
    const rows = await db
      .select()
      .from(designTasks)
      .where(filter)
      .orderBy(desc(designTasks.updatedAt))
      .limit(shipLimits.code);
    return rows.map((row) => ({
      taskId: row.id,
      target: row.target,
      targetName: row.targetName,
      preset: row.preset as ShipCodeChange["preset"],
      status: row.status as ShipCodeChange["status"],
      files: row.files,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  /**
   * Notes resolved since a time, or by id while they're still resolved,
   * each with its first comment (mentions as "@someone").
   */
  async function resolvedNotes(
    where: { since: Date | null } | { ids: readonly string[] },
  ): Promise<ShipNote[]> {
    if ("ids" in where && !where.ids.length) return [];
    const threads = await db
      .select({
        id: pageCommentThreads.id,
        component: pageCommentThreads.component,
        pin: pageCommentThreads.pin,
        resolvedAt: pageCommentThreads.resolvedAt,
      })
      .from(pageCommentThreads)
      .where(
        and(
          isNotNull(pageCommentThreads.component),
          isNotNull(pageCommentThreads.resolvedAt),
          "ids" in where
            ? inArray(pageCommentThreads.id, [...where.ids])
            : where.since
              ? gt(pageCommentThreads.resolvedAt, where.since)
              : undefined,
        ),
      )
      .orderBy(desc(pageCommentThreads.resolvedAt))
      .limit(shipLimits.notes);
    if (!threads.length) return [];
    const first = new Map<string, string>();
    for (const comment of await db
      .select({ threadId: pageComments.threadId, body: pageComments.body })
      .from(pageComments)
      .where(
        inArray(
          pageComments.threadId,
          threads.map((thread) => thread.id),
        ),
      )
      .orderBy(asc(pageComments.createdAt)))
      if (!first.has(comment.threadId))
        first.set(comment.threadId, comment.body);
    return threads.map((thread) => {
      const component = thread.component ?? "";
      return {
        id: thread.id,
        component,
        componentName: thread.pin?.name ?? component,
        part: thread.pin?.element.name ?? "",
        text: commentText(first.get(thread.id) ?? "", new Map()),
        resolvedAt: (thread.resolvedAt as Date).toISOString(),
        path: annotationPath({ id: thread.id, component }),
      };
    });
  }

  /** The code changes and notes since the last ship, and when it was. */
  async function sinceLastShip() {
    const at = await lastShip();
    const [code, notes] = await Promise.all([
      codeChanges({ since: at }),
      resolvedNotes({ since: at }),
    ]);
    return { code, notes, since: at?.toISOString() ?? null };
  }

  async function changeSet(): Promise<ShipChangeSet> {
    // The content doesn't wait for the last ship; code and notes count from it.
    const [content, since] = await Promise.all([
      contentChanges(),
      sinceLastShip(),
    ]);
    return { content, ...since };
  }

  /**
   * A board's changes from the change set as it is now, in publish order,
   * with their fingerprints, and the code and notes since the last ship.
   * A change with nothing left to publish is refused.
   */
  async function prepare(refs: readonly string[]) {
    const [set, current] = await Promise.all([changeSet(), currentOf(refs)]);
    for (const ref of refs) {
      const change = set.content.find((each) => each.ref === ref);
      if (!change || !current.get(ref)?.pending)
        throw conflict(
          `${change?.label ?? "A change you picked"} has nothing to publish any more. Look at Ship's changes again and pick from those.`,
        );
    }
    const wanted = new Set(refs);
    return {
      // The change set's order is the publish order.
      changes: set.content
        .filter((each) => wanted.has(each.ref))
        .map((each) =>
          boardChange(each, current.get(each.ref)?.fingerprint ?? ""),
        ),
      ...carried(set),
    };
  }

  async function namesOf(ids: readonly (string | null)[]) {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (!unique.length) return new Map<string, string>();
    const found = await db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, unique));
    return new Map(found.map((each) => [each.id, each.name]));
  }

  /**
   * Everything boards are shown with: decisions, names, and the drafts of
   * the changes on `drawn` (all of them, unless only some need statuses).
   */
  async function contextOf(rows: readonly Row[], drawn = rows) {
    const ids = rows.map((row) => row.id);
    const [decisions, current] = await Promise.all([
      ids.length
        ? db
            .select()
            .from(reviewBoardDecisions)
            .where(inArray(reviewBoardDecisions.boardId, ids))
            .orderBy(desc(reviewBoardDecisions.createdAt))
        : ([] as DecisionRow[]),
      currentOf(drawn.flatMap((row) => row.changes.map((each) => each.ref))),
    ]);
    const names = await namesOf([
      ...rows.flatMap((row) => [row.createdBy, row.publishedBy]),
      ...decisions.map((each) => each.userId),
    ]);
    const byBoard = new Map<string, DecisionRow[]>();
    for (const each of decisions)
      byBoard.set(each.boardId, [...(byBoard.get(each.boardId) ?? []), each]);
    return { byBoard, current, names };
  }
  type Context = Awaited<ReturnType<typeof contextOf>>;

  /** One of a board's people by id; routes.ts masks them for the demo. */
  function personOf(id: string | null, names: ReadonlyMap<string, string>) {
    return id ? { id, name: names.get(id) ?? "" } : null;
  }

  /** Where a board stands, and each change's status and screenshots. */
  function standing(row: Row, context: Context) {
    const done = new Set(row.published?.done ?? []);
    const changes = row.changes.map((change, index) => {
      const draft = context.current.get(change.ref);
      const status: ReviewChangeStatus =
        row.publishedAt && done.has(change.ref)
          ? "published"
          : statusOf(change, draft);
      const shots: ReviewShot[] = row.shots
        .filter(
          (shot) =>
            shot.ref === change.ref && shot.fingerprint === change.fingerprint,
        )
        .sort(
          (a, b) =>
            shipSides.indexOf(a.side as ShipSide) -
              shipSides.indexOf(b.side as ShipSide) || a.width - b.width,
        )
        .map((shot) => ({
          side: shot.side as ShipSide,
          width: shot.width as ShipWidth,
          url: shotPath(
            row.id,
            reviewShotFile(
              index,
              shot.side as ShipSide,
              shot.width as ShipWidth,
            ),
            shot.key,
          ),
          imageWidth: shot.imageWidth,
          imageHeight: shot.imageHeight,
        }));
      return {
        ref: change.ref,
        kind: change.kind as ShipContentKind,
        id: change.id,
        label: change.label,
        detail: change.detail,
        live: change.live,
        scheduledAt: draft?.scheduledAt ?? null,
        updatedAt: draft?.updatedAt ?? null,
        status,
        shots,
      };
    });
    const decisions = context.byBoard.get(row.id) ?? [];
    const state = stateOf(
      row,
      changes.map((change) => change.status),
      decisions,
    );
    return { changes, decisions, state };
  }

  function summaryOf(row: Row, context: Context): ReviewBoardSummary {
    const { changes, state } = standing(row, context);
    const afters = changes.flatMap((change) => {
      const after = change.shots.filter((shot) => shot.side === "after");
      const cover =
        after.find((shot) => shot.width === 1280) ?? after.at(-1) ?? null;
      return cover ? [cover.url] : [];
    });
    return {
      id: row.id,
      title: row.title,
      review: row.review,
      version: row.version,
      state,
      changes: changes.map(({ ref, kind, id, label, live }) => ({
        ref,
        kind,
        id,
        label,
        live,
      })),
      covers: afters.slice(0, 3),
      createdBy: personOf(row.createdBy, context.names),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      publishedAt: row.publishedAt?.toISOString() ?? null,
    };
  }

  /** A board's newest pull request task (part B), or null. */
  async function pullRequestOf(
    boardId: string,
  ): Promise<ShipPullRequest | null> {
    const [task] = await db
      .select({
        taskId: designTasks.id,
        status: designTasks.status,
        url: designTasks.prUrl,
        note: designTasks.note,
        updatedAt: designTasks.updatedAt,
      })
      .from(designTasks)
      .where(
        and(eq(designTasks.boardId, boardId), eq(designTasks.preset, "ship")),
      )
      .orderBy(desc(designTasks.createdAt))
      .limit(1);
    return task
      ? {
          ...task,
          status: task.status as ShipPullRequest["status"],
          note: task.note ?? "",
          updatedAt: task.updatedAt.toISOString(),
        }
      : null;
  }

  /** Whether Ship publishes only approved boards, as stored right now. */
  async function requiresApproval(tx: Database | Transaction = db) {
    const [found] = await tx
      .select({ on: siteSettings.shipRequiresApproval })
      .from(siteSettings)
      .where(eq(siteSettings.id, "site"));
    return found?.on ?? false;
  }

  async function showOne(row: Row): Promise<ReviewBoard> {
    const [context, code, notes, pullRequest] = await Promise.all([
      contextOf([row]),
      codeChanges({ ids: row.code }),
      resolvedNotes({ ids: row.notes }),
      pullRequestOf(row.id),
    ]);
    const { changes, decisions, state } = standing(row, context);
    return {
      id: row.id,
      title: row.title,
      brief: row.brief,
      review: row.review,
      version: row.version,
      state,
      changes,
      code,
      notes,
      decisions: decisions.map((each) => ({
        id: each.id,
        version: each.version,
        decision: each.decision as ReviewDecision,
        comment: each.comment,
        by: personOf(each.userId, context.names),
        createdAt: each.createdAt.toISOString(),
      })),
      published:
        row.publishedAt && row.published
          ? {
              done: row.published.done,
              failed: row.published.failed,
              at: row.publishedAt.toISOString(),
              by: personOf(row.publishedBy, context.names),
            }
          : null,
      pullRequest,
      createdBy: personOf(row.createdBy, context.names),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function find(id: string) {
    const [row] = await db
      .select()
      .from(reviewBoards)
      .where(eq(reviewBoards.id, id));
    if (!row) throw notFound();
    return row;
  }

  /**
   * A board under a row lock in `tx`: refused once it's published, or at
   * another version than the one named.
   */
  async function lockBoard(tx: Transaction, id: string, version?: number) {
    const [row] = await tx
      .select()
      .from(reviewBoards)
      .where(eq(reviewBoards.id, id))
      .for("update");
    if (!row) throw notFound();
    stillOpen(row);
    if (version !== undefined) atVersion(row, version);
    return row;
  }

  /** Changes a board under its row lock. */
  async function change(
    id: string,
    update: (row: Row) => Partial<typeof reviewBoards.$inferInsert>,
    version?: number,
  ) {
    return db.transaction(async (tx) => {
      const before = await lockBoard(tx, id, version);
      const [saved] = await tx
        .update(reviewBoards)
        .set(update(before))
        .where(eq(reviewBoards.id, id))
        .returning();
      return saved as Row;
    });
  }

  function stillOpen(row: Row) {
    if (row.publishedAt)
      throw conflict(
        "This board is published. Start a new one from Ship for later changes.",
      );
  }
  function atVersion(row: Row, version: number) {
    if (row.version !== version)
      throw conflict(
        `This board is at version ${row.version} now. Look at it again first.`,
      );
  }

  return {
    changeSet,
    sinceLastShip,

    async settings(): Promise<ShipSettings> {
      return { requireApproval: await requiresApproval() };
    },

    /** Ship's site settings; site_settings' other columns stay as they are. */
    async saveSettings(
      actorId: string,
      input: ShipSettings,
    ): Promise<ShipSettings> {
      const at = now();
      await db
        .insert(siteSettings)
        .values({
          id: "site",
          shipRequiresApproval: input.requireApproval,
          updatedBy: actorId,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: siteSettings.id,
          set: {
            shipRequiresApproval: input.requireApproval,
            updatedBy: actorId,
            updatedAt: at,
          },
        });
      return { requireApproval: input.requireApproval };
    },

    /**
     * Open a pull request (part B): a ship task for the admin's agent, from
     * a board or from the code changes since the last ship. Refused with no
     * code changes, which live only in the agent's branch: content goes
     * live through Publish instead. An open one is returned, not doubled.
     */
    async openPullRequest(
      actorId: string,
      input: { board?: string; note: string },
    ) {
      let name = "Code changes";
      if (input.board) {
        const row = await find(input.board);
        if (!row.code.length)
          throw conflict(
            "This board has no code changes, so there's nothing for a pull request. Its content goes live with Publish.",
          );
        name = row.title;
      } else if (!(await codeChanges({ since: await lastShip() })).length)
        throw conflict(
          "There are no code changes since the last ship, so there's nothing for a pull request. Content goes live with Publish.",
        );
      return tasks.ship(actorId, {
        board: input.board ?? null,
        name,
        text: input.note,
      });
    },

    async list(): Promise<ReviewBoardSummary[]> {
      const rows = await db
        .select()
        .from(reviewBoards)
        .orderBy(desc(reviewBoards.createdAt))
        .limit(shipLimits.boards);
      // A list shows each board's state only: a published board's is
      // "published" whatever its drafts are now, so they aren't read.
      const context = await contextOf(
        rows,
        rows.filter((row) => !row.publishedAt),
      );
      return rows.map((row) => summaryOf(row, context));
    },

    async get(id: string) {
      return showOne(await find(id));
    },

    /** Submit for review: version 1 of a new board. */
    async create(actorId: string, input: ReviewBoardCreate) {
      const prepared = await prepare(input.changes);
      const [row] = await db
        .insert(reviewBoards)
        .values({
          id: randomBytes(16).toString("hex"),
          title: input.title,
          brief: input.brief,
          ...prepared,
          createdBy: actorId,
          updatedBy: actorId,
        })
        .returning();
      return showOne(row as Row);
    },

    /**
     * A new version: a new title, brief or changes, or the drafts as they
     * are now. Screenshots of drafts that moved are let go; decisions on
     * earlier versions stay, but count for nothing. With `version`, refused
     * once the board has moved past it (an agent's brief, part B).
     */
    async update(
      actorId: string,
      id: string,
      input: ReviewBoardUpdate,
      version?: number,
    ) {
      const before = await find(id);
      stillOpen(before);
      if (version !== undefined) atVersion(before, version);
      // Kept from the version before: only what still has something to
      // publish, so a change deleted or published elsewhere since drops off
      // instead of holding the board up. Changes named are all checked.
      let refs = input.changes;
      if (!refs) {
        const current = await currentOf(before.changes.map((each) => each.ref));
        refs = before.changes
          .map((each) => each.ref)
          .filter((ref) => current.get(ref)?.pending);
        if (!refs.length)
          throw conflict(
            "Nothing on this board has anything left to publish. Start a new board from Ship for later changes.",
          );
      }
      const prepared = await prepare(refs);
      let dropped: BoardShot[] = [];
      const row = await change(
        id,
        (locked) => {
          const kept = locked.shots.filter((shot) =>
            prepared.changes.some(
              (each) =>
                each.ref === shot.ref && each.fingerprint === shot.fingerprint,
            ),
          );
          dropped = locked.shots.filter((shot) => !kept.includes(shot));
          return {
            title: input.title ?? locked.title,
            brief: input.brief ?? locked.brief,
            ...prepared,
            shots: kept,
            version: locked.version + 1,
            updatedBy: actorId,
            updatedAt: now(),
          };
        },
        version,
      );
      if (dropped.length)
        await storage.remove(dropped.map((shot) => shot.key)).catch(() => {});
      return showOne(row);
    },

    /**
     * One change's screenshots, as the board's view took them right after
     * the board was made: refused once the board or the draft moved on.
     * A side and width taken again replaces the one before.
     */
    async addShots(
      id: string,
      index: number,
      version: number,
      meta: readonly { side: ShipSide; width: ShipWidth }[],
      files: readonly Uint8Array[],
    ) {
      if (!status.ready)
        throw new HTTPException(503, {
          message:
            `Screenshots can't be kept until media storage is set up. ${status.problem ?? ""}`.trim(),
          cause: { code: mediaErrorCodes.storageUnset },
        });
      if (meta.length !== files.length)
        throw invalid("Send one screenshot for each entry in `shots`");
      const seen = new Set(meta.map((each) => `${each.side}-${each.width}`));
      if (seen.size !== meta.length) throw invalid("A screenshot is in twice");
      const row = await find(id);
      stillOpen(row);
      atVersion(row, version);
      const target = row.changes[index];
      if (!target) throw notFound("That change isn't on this board");
      if (!target.live && meta.some((each) => each.side === "before"))
        throw invalid("Nothing of it is live yet, so there's no before");
      const draft = (await currentOf([target.ref])).get(target.ref);
      if (draft?.fingerprint !== target.fingerprint)
        throw conflict(
          `${target.label} changed after this version was made. Update the board, then its screenshots are taken again.`,
        );
      const images: TaskImageData[] = [];
      for (const bytes of files)
        images.push(await taskImage(bytes, shipLimits.shotBytes, "screenshot"));
      const added = images.map((image, at): BoardShot => {
        const { side, width } = meta[at] as (typeof meta)[number];
        return {
          ref: target.ref,
          fingerprint: target.fingerprint,
          side,
          width,
          key: `design/${id}/${randomBytes(4).toString("hex")}/original.webp`,
          imageWidth: image.width,
          imageHeight: image.height,
        };
      });
      let saved: Row | null = null;
      let replaced: BoardShot[] = [];
      try {
        // All settled before any is let go, so none lands after the cleanup.
        const puts = await Promise.allSettled(
          added.map((shot, at) =>
            storage.put(
              shot.key,
              (images[at] as TaskImageData).data,
              "image/webp",
            ),
          ),
        );
        const refused = puts.find((each) => each.status === "rejected");
        if (refused) throw refused.reason;
        saved = await change(
          id,
          (locked) => {
            const again = (shot: BoardShot) =>
              shot.ref === target.ref &&
              added.some(
                (each) => each.side === shot.side && each.width === shot.width,
              );
            replaced = locked.shots.filter(again);
            return {
              shots: [...locked.shots.filter((shot) => !again(shot)), ...added],
            };
          },
          version,
        );
      } finally {
        if (!saved && added.length)
          await storage.remove(added.map((shot) => shot.key)).catch(() => {});
      }
      if (replaced.length)
        await storage.remove(replaced.map((shot) => shot.key)).catch(() => {});
      return showOne(saved);
    },

    /** A board's screenshot by its file name, or null. */
    async shot(id: string, file: string) {
      const match = reviewShotFilePattern.exec(file);
      if (!match) return null;
      const [row] = await db
        .select({ changes: reviewBoards.changes, shots: reviewBoards.shots })
        .from(reviewBoards)
        .where(eq(reviewBoards.id, id));
      const target = row?.changes[Number(match[1])];
      if (!row || !target) return null;
      const found = row.shots.find(
        (shot) =>
          shot.ref === target.ref &&
          shot.fingerprint === target.fingerprint &&
          shot.side === match[2] &&
          shot.width === Number(match[3]),
      );
      return found ? storage.get(found.key) : null;
    },

    /**
     * A reviewer's Approve or Request changes, on the version they looked
     * at. An approval is refused while any change's draft has moved since
     * that version: it would cover something nobody saw.
     */
    async decide(
      actorId: string,
      id: string,
      decision: ReviewDecision,
      input: { version: number; comment: string },
    ) {
      // Under the board's lock, so a new version can't slip in between.
      const row = await db.transaction(async (tx) => {
        const locked = await lockBoard(tx, id, input.version);
        if (decision === "approved") {
          const current = await currentOf(
            locked.changes.map((each) => each.ref),
          );
          const away = locked.changes.find((each) =>
            reviewChangeMoved(statusOf(each, current.get(each.ref))),
          );
          if (away)
            throw conflict(
              `${away.label} changed after version ${locked.version} was made, so it can't be approved as it is. Update the board to show the drafts as they are now, look again, then approve.`,
            );
        }
        await tx.insert(reviewBoardDecisions).values({
          id: randomBytes(16).toString("hex"),
          boardId: id,
          version: locked.version,
          decision,
          comment: input.comment,
          userId: actorId,
        });
        return locked;
      });
      return showOne(row);
    },

    /**
     * Publish some changes from the change set, or a board's at the version
     * the publisher looked at, through each part's own publish: components
     * first, then the site's styles, then pages. One refused leaves the
     * rest done; a change with nothing left to publish is skipped. A
     * publish without a board is kept as one (`review` false), so the last
     * ship is always a board's.
     */
    async publish(
      actorId: string,
      input: ShipPublish,
      { cleared }: { cleared?: ScheduleCleared } = {},
    ): Promise<ShipPublishOutcome> {
      // One publish from Ship at a time, across servers: a second (a double
      // click, or two admins) waits for the first, then finds its board
      // published or its changes live before anything goes live twice. The
      // parts publish on their own connections; this holds only the lock
      // and the board.
      const outcome = await db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(112, hashtext('ship-publish'))`,
        );
        // Read under the lock: turned on while this publish waited, it
        // still counts.
        const needsApproval = await requiresApproval(tx);
        const skipped: ShipChangeRef[] = [];
        let board: Row | undefined;
        let planned: BoardChange[];
        let extra: ReturnType<typeof carried> | null = null;
        if ("board" in input) {
          board = await lockBoard(tx, input.board, input.version);
          planned = board.changes;
        } else if (needsApproval) {
          throw conflict(
            "This site publishes only approved reviews. Submit the changes for review, then publish the board once it's approved.",
          );
        } else {
          const set = await changeSet();
          planned = [];
          for (const ref of input.changes) {
            const found = set.content.find((each) => each.ref === ref);
            if (found) planned.push(boardChange(found, ""));
            else skipped.push(ref);
          }
          extra = carried(set);
        }
        const current = await currentOf(planned.map((each) => each.ref));
        if (needsApproval && board) {
          // The board's own state: an approval of this version, with no
          // draft moved since. Decisions are taken under the board's lock.
          const decisions = await tx
            .select({
              version: reviewBoardDecisions.version,
              decision: reviewBoardDecisions.decision,
            })
            .from(reviewBoardDecisions)
            .where(eq(reviewBoardDecisions.boardId, board.id))
            .orderBy(desc(reviewBoardDecisions.createdAt));
          const state = stateOf(
            board,
            board.changes.map((each) => statusOf(each, current.get(each.ref))),
            decisions,
          );
          if (state !== "approved" && state !== "published")
            throw conflict(
              `This site publishes only approved reviews, and this board ${notApproved[state](board.version)}.`,
            );
        }
        // A component goes live with the draft variants the pages publishing
        // with it show, as the editor's Publish sends them with a page, so
        // those pages look live as they were drawn.
        const pagesGoing = planned.flatMap((each) => {
          const content =
            each.kind === "page" ? current.get(each.ref)?.content : undefined;
          return content ? [content] : [];
        });
        const variantsShown = (componentId: string) => [
          ...new Set(
            pagesGoing.flatMap((content) =>
              partsShownOn(content, [componentId]).flatMap(
                (part) => part.variants ?? [],
              ),
            ),
          ),
        ];
        const attempted: BoardChange[] = [];
        const done: BoardChange[] = [];
        const moved: ShipChangeRef[] = [];
        const failed: { ref: string; label: string; message: string }[] = [];
        const ordered = [...planned].sort(
          (a, b) =>
            publishOrder[a.kind as ShipContentKind] -
            publishOrder[b.kind as ShipContentKind],
        );
        for (const each of ordered) {
          const draft = current.get(each.ref);
          if (draft && !draft.pending) {
            skipped.push(each.ref);
            continue;
          }
          const tried = { ...each, fingerprint: draft?.fingerprint ?? "" };
          attempted.push(tried);
          if (!draft) {
            failed.push({
              ref: each.ref,
              label: each.label,
              message: "It was deleted, so there's nothing of it to publish.",
            });
            continue;
          }
          if (board && draft.fingerprint !== each.fingerprint)
            moved.push(each.ref);
          try {
            if (each.kind === "component")
              await components.publish(
                actorId,
                each.id,
                variantsShown(each.id),
              );
            else if (each.kind === "styles") await styles.publish(actorId);
            else await pages.publish(actorId, each.id, { cleared });
            done.push(tried);
          } catch (error) {
            if (!(error instanceof HTTPException)) throw error;
            failed.push({
              ref: each.ref,
              label: each.label,
              message: error.message,
            });
          }
        }
        if (!done.length)
          throw conflict(
            failed[0]
              ? `Nothing was published. ${failed[0].label}: ${failed[0].message}`
              : "There's nothing left to publish: what you picked is live already.",
          );
        const at = now();
        const published = { done: done.map((each) => each.ref), failed };
        const [row] = board
          ? await tx
              .update(reviewBoards)
              .set({
                published,
                publishedAt: at,
                publishedBy: actorId,
                updatedBy: actorId,
                updatedAt: at,
              })
              .where(eq(reviewBoards.id, board.id))
              .returning()
          : await tx
              .insert(reviewBoards)
              .values({
                id: randomBytes(16).toString("hex"),
                title:
                  ("title" in input && input.title) ||
                  (done.length === 1
                    ? `Published ${done[0]?.label}`
                    : `Published ${done.length} changes`),
                review: false,
                changes: attempted,
                code: extra?.code ?? [],
                notes: extra?.notes ?? [],
                published,
                publishedAt: at,
                publishedBy: actorId,
                createdBy: actorId,
                updatedBy: actorId,
                createdAt: at,
                updatedAt: at,
              })
              .returning();
        return { row: row as Row, skipped, done, moved };
      });
      const { row, ...rest } = outcome;
      return { board: await showOne(row), ...rest };
    },
  };
}
export type Ship = ReturnType<typeof createShip>;

/** One change's screenshots upload: six at most, with the JSON. */
export const reviewShotsUploadLimit =
  shipSides.length * shipWidths.length * shipLimits.shotBytes + 64 * 1024;
