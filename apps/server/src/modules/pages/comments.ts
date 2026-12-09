/*
 * Comments in the page editor (PRD 83, part A): threads pinned on a page's
 * canvas, with replies, edits and deletes by their authors, resolve and
 * reopen by any admin, and each person's own unread state. Any admin may
 * delete a thread that's resolved or whose author can't answer any more
 * (account deleted, no longer an admin, or banned). A comment that
 * mentions an admin emails them once, after the response, through the
 * notice template; never the author, and nobody who isn't an admin or is
 * banned.
 *
 * Notes on components (PRD 111) are the same threads with no page: the
 * annotations module works them through `threads` below, with a place of
 * its own, so authors, mentions, unread and resolve behave the same.
 */
import {
  type CommentPeople,
  commentLimits,
  commentText,
  mentionedIds,
  type PageComment,
  type PageCommentInput,
  type PageCommentList,
  type PageCommentRead,
  type PageCommentThread,
  type PageCommentThreadInput,
  pageCommentPath,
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
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import {
  createEmailSender,
  emailConfigured,
  emailSetupHint,
  type TransactionalEmail,
} from "../auth/email.js";

const { pages, pageCommentThreads, pageComments, pageCommentReads, user } =
  schema;

/** Who is making the change. */
export type CommentActor = { id: string; name: string };
/** Who is reading: viewers have no unread state, since they can't mark it. */
export type CommentViewer = { id: string; canWrite: boolean };

export type CommentThreadRow = typeof pageCommentThreads.$inferSelect;

/**
 * Where threads are: one page's, or every note on a component. `where`
 * picks its threads; a mention email names a thread with `title` and links
 * to `link`.
 */
export type CommentPlace = {
  where: SQL;
  title: (thread: CommentThreadRow) => string;
  link: (thread: CommentThreadRow) => string;
};

/** A thread as the caller sees it, before its place shapes it. */
export type CommentDiscussion = {
  row: CommentThreadRow;
  comments: PageComment[];
  resolvedBy: PageCommentThread["resolvedBy"];
  unread: boolean;
};

export type PageCommentsDeps = {
  sendEmail?: (message: TransactionalEmail) => Promise<void>;
  logger?: Pick<Logger, "warn" | "info">;
  now?: () => Date;
};

const quiet = { warn() {}, info() {} };
const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;
const notFound = (message: string) => new HTTPException(404, { message });
/** Whether someone can be mentioned (and answer): an admin who isn't banned. */
const canMention = (person: { role: string | null; banned: boolean | null }) =>
  person.role === "admin" && !person.banned;

export function createPageComments(
  db: Database,
  env: Environment,
  deps: PageCommentsDeps = {},
) {
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? quiet;
  const sendEmail = deps.sendEmail ?? createEmailSender(env);
  // Mention emails go after the response; tests wait for them with flush().
  const pending = new Set<Promise<void>>();

  /** A page's threads, as a place; 404 when there's no such page. */
  async function pagePlace(pageId: string): Promise<CommentPlace> {
    const [page] = await db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!page) throw notFound("No such page");
    return {
      where: eq(pageCommentThreads.pageId, pageId),
      title: () => page.title.trim() || "a page",
      link: (thread) => pageCommentPath(page.id, thread.id),
    };
  }

  async function threadIn(place: CommentPlace, threadId: string) {
    const [thread] = await db
      .select()
      .from(pageCommentThreads)
      .where(and(eq(pageCommentThreads.id, threadId), place.where));
    if (!thread) throw notFound("No such comment");
    return thread;
  }

  /**
   * Threads as the caller sees them: their comments with authors and
   * mentions by current name, who resolved them, and whether someone
   * else wrote since the caller last read them. A thread without comments
   * is mid-delete and left out.
   */
  async function discussions(
    rows: CommentThreadRow[],
    viewer: CommentViewer,
  ): Promise<CommentDiscussion[]> {
    if (!rows.length) return [];
    const viewerId = viewer.id;
    const ids = rows.map((row) => row.id);
    const [comments, reads] = await Promise.all([
      db
        .select({
          id: pageComments.id,
          threadId: pageComments.threadId,
          body: pageComments.body,
          createdAt: pageComments.createdAt,
          editedAt: pageComments.editedAt,
          authorId: pageComments.authorId,
          authorName: user.name,
          authorImage: user.image,
        })
        .from(pageComments)
        .leftJoin(user, eq(user.id, pageComments.authorId))
        .where(inArray(pageComments.threadId, ids))
        .orderBy(asc(pageComments.createdAt), asc(pageComments.id)),
      db
        .select({
          threadId: pageCommentReads.threadId,
          readAt: pageCommentReads.readAt,
        })
        .from(pageCommentReads)
        .where(
          and(
            inArray(pageCommentReads.threadId, ids),
            eq(pageCommentReads.userId, viewerId),
          ),
        ),
    ]);
    const readAt = new Map(reads.map((row) => [row.threadId, row.readAt]));
    // Everyone a comment names or who resolved a thread, by current name.
    const named = new Set<string>();
    for (const comment of comments)
      for (const id of mentionedIds(comment.body)) named.add(id);
    for (const row of rows) if (row.resolvedBy) named.add(row.resolvedBy);
    const people = named.size
      ? await db
          .select({
            id: user.id,
            name: user.name,
            image: user.image,
            role: user.role,
            banned: user.banned,
          })
          .from(user)
          .where(inArray(user.id, [...named]))
      : [];
    const person = new Map(people.map((entry) => [entry.id, entry]));
    const byThread = new Map<string, typeof comments>();
    for (const comment of comments) {
      const list = byThread.get(comment.threadId) ?? [];
      list.push(comment);
      byThread.set(comment.threadId, list);
    }
    return rows.flatMap((row) => {
      const list = byThread.get(row.id) ?? [];
      if (!list.length) return [];
      const seen = readAt.get(row.id);
      const resolver = row.resolvedBy ? person.get(row.resolvedBy) : undefined;
      return [
        {
          row,
          comments: list.map((comment) => ({
            id: comment.id,
            author:
              comment.authorId && comment.authorName !== null
                ? {
                    id: comment.authorId,
                    name: comment.authorName,
                    image: comment.authorImage ?? null,
                  }
                : null,
            body: comment.body,
            mentions: mentionedIds(comment.body).flatMap((id) => {
              const found = person.get(id);
              return found
                ? [{ id, name: found.name, mentionable: canMention(found) }]
                : [];
            }),
            createdAt: comment.createdAt.toISOString(),
            editedAt: comment.editedAt?.toISOString() ?? null,
          })),
          resolvedBy: resolver
            ? { id: resolver.id, name: resolver.name, image: resolver.image }
            : null,
          unread:
            viewer.canWrite &&
            list.some(
              (comment) =>
                comment.authorId !== viewerId &&
                (!seen || comment.createdAt > seen),
            ),
        },
      ];
    });
  }

  /**
   * The threads of a page or an email (or some of them) as the caller sees
   * them, each with `pageId` the page's id or the email's key.
   */
  async function pageThreads(
    pageId: string,
    viewer: CommentViewer,
    only?: string[],
    where: SQL = eq(pageCommentThreads.pageId, pageId),
  ): Promise<PageCommentThread[]> {
    // Every open thread (there are at most threadsPerPage), then the
    // newest resolved ones.
    const rows = await db
      .select()
      .from(pageCommentThreads)
      .where(
        and(where, only ? inArray(pageCommentThreads.id, only) : undefined),
      )
      .orderBy(
        sql`${pageCommentThreads.resolvedAt} is null desc`,
        desc(pageCommentThreads.lastActivityAt),
      )
      .limit(commentLimits.threadsPerPage * 2);
    return (await discussions(rows, viewer)).map(
      ({ row, comments, resolvedBy, unread }) => ({
        id: row.id,
        pageId,
        anchor: {
          nodeId: row.nodeId,
          x: row.x,
          y: row.y,
          pageX: row.pageX,
          pageY: row.pageY,
          breakpoint:
            row.breakpoint as PageCommentThread["anchor"]["breakpoint"],
        },
        comments,
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
        resolvedBy,
        unread,
        createdAt: row.createdAt.toISOString(),
        lastActivityAt: row.lastActivityAt.toISOString(),
      }),
    );
  }

  // Only writers act on a thread, so the answer is a writer's view.
  async function one(
    pageId: string,
    threadId: string,
    actorId: string,
    where?: SQL,
  ) {
    const [thread] = await pageThreads(
      pageId,
      { id: actorId, canWrite: true },
      [threadId],
      where,
    );
    if (!thread) throw notFound("No such comment");
    return thread;
  }

  /** Marks threads read up to a time each; a read never moves back. */
  async function markRead(
    reads: { threadId: string; at: Date }[],
    userId: string,
  ) {
    if (!reads.length) return;
    await db
      .insert(pageCommentReads)
      .values(
        reads.map(({ threadId, at }) => ({ threadId, userId, readAt: at })),
      )
      .onConflictDoUpdate({
        target: [pageCommentReads.threadId, pageCommentReads.userId],
        set: {
          readAt: sql`greatest(${pageCommentReads.readAt}, excluded.read_at)`,
        },
      });
  }

  /**
   * Emails each admin a comment newly mentions, once, in the background.
   * `before` is the comment's text before an edit: people it already named
   * aren't emailed again.
   */
  function mention(
    actor: CommentActor,
    place: CommentPlace,
    thread: CommentThreadRow,
    body: string,
    before = "",
  ) {
    const already = new Set(mentionedIds(before));
    const ids = mentionedIds(body)
      .slice(0, commentLimits.mentions)
      .filter((id) => id !== actor.id && !already.has(id));
    if (!ids.length) return;
    const work = (async () => {
      if (!emailConfigured(env)) {
        logger.info(
          {
            reason: `Email isn't set up on this server: add ${emailSetupHint(env)} to send it`,
            mentions: ids.length,
          },
          "Mention emails skipped",
        );
        return;
      }
      const people = await db
        .select({ id: user.id, email: user.email, name: user.name })
        .from(user)
        .where(
          and(
            inArray(user.id, ids),
            eq(user.role, "admin"),
            eq(user.banned, false),
          ),
        );
      if (!people.length) return;
      // Every name the comment shows, so the email reads as the editor does.
      const named = await db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(inArray(user.id, mentionedIds(body)));
      const text = clip(
        commentText(
          body,
          new Map(named.map((entry) => [entry.id, entry.name])),
        ),
        600,
      );
      const url = new URL(place.link(thread), env.APP_ORIGIN).toString();
      const title = place.title(thread);
      for (const person of people) {
        try {
          await sendEmail({
            kind: "notice",
            email: person.email,
            name: person.name,
            url,
            subject: clip(`${actor.name} mentioned you on ${title}`, 150),
            body: `${actor.name} mentioned you in a comment on ${title}:\n\n${text}\n\nOpen the comment to reply or resolve it.`,
          });
        } catch (error) {
          logger.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "A mention email failed",
          );
        }
      }
    })().catch((error: unknown) => {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Mention emails failed",
      );
    });
    pending.add(work);
    void work.finally(() => pending.delete(work));
  }

  /*
   * What a thread takes anywhere: started with its first comment, replied
   * to, a comment edited or deleted, resolved or reopened, read. The place
   * checks the thread is its own.
   */

  /** A new thread with its first comment; `cap` open ones at most. */
  async function startIn(
    place: CommentPlace,
    actor: CommentActor,
    values: Omit<
      typeof pageCommentThreads.$inferInsert,
      "id" | "createdAt" | "lastActivityAt"
    >,
    body: string,
    cap: { most: number; message: string },
  ) {
    // Only open threads count, so resolving makes room.
    const [row] = await db
      .select({ n: count() })
      .from(pageCommentThreads)
      .where(and(place.where, isNull(pageCommentThreads.resolvedAt)));
    if ((row?.n ?? 0) >= cap.most)
      throw new HTTPException(409, { message: cap.message });
    const at = now();
    const threadId = crypto.randomUUID();
    const thread = await db.transaction(async (tx) => {
      const [made] = await tx
        .insert(pageCommentThreads)
        .values({ ...values, id: threadId, createdAt: at, lastActivityAt: at })
        .returning();
      await tx.insert(pageComments).values({
        id: crypto.randomUUID(),
        threadId,
        authorId: actor.id,
        body,
        createdAt: at,
      });
      return made;
    });
    if (!thread) throw new Error("The comment wasn't saved");
    await markRead([{ threadId, at }], actor.id);
    mention(actor, place, thread, body);
    return thread;
  }

  async function replyIn(
    place: CommentPlace,
    actor: CommentActor,
    threadId: string,
    body: string,
  ) {
    const thread = await threadIn(place, threadId);
    const [row] = await db
      .select({ n: count() })
      .from(pageComments)
      .where(eq(pageComments.threadId, threadId));
    if ((row?.n ?? 0) >= commentLimits.commentsPerThread)
      throw new HTTPException(409, {
        message: "This thread is full. Start a new comment instead.",
      });
    const at = now();
    await db.transaction(async (tx) => {
      await tx.insert(pageComments).values({
        id: crypto.randomUUID(),
        threadId,
        authorId: actor.id,
        body,
        createdAt: at,
      });
      await tx
        .update(pageCommentThreads)
        .set({ lastActivityAt: at })
        .where(eq(pageCommentThreads.id, threadId));
    });
    await markRead([{ threadId, at }], actor.id);
    mention(actor, place, thread, body);
  }

  /** Changes the text of one of the actor's own comments. */
  async function editIn(
    place: CommentPlace,
    actor: CommentActor,
    threadId: string,
    commentId: string,
    body: string,
  ) {
    const thread = await threadIn(place, threadId);
    const [comment] = await db
      .select()
      .from(pageComments)
      .where(
        and(
          eq(pageComments.id, commentId),
          eq(pageComments.threadId, threadId),
        ),
      );
    if (!comment) throw notFound("No such comment");
    if (comment.authorId !== actor.id)
      throw new HTTPException(403, {
        message: "Only the person who wrote a comment can edit it",
      });
    if (comment.body !== body) {
      await db
        .update(pageComments)
        .set({ body, editedAt: now() })
        .where(eq(pageComments.id, commentId));
      mention(actor, place, thread, body, comment.body);
    }
  }

  /**
   * Deletes one of the actor's own comments. The first comment takes its
   * thread with it (true then). Any admin may delete a whole thread
   * (through its first comment) once it's resolved or its author can't
   * answer any more, so no thread is stuck.
   */
  async function removeIn(
    place: CommentPlace,
    actor: CommentActor,
    threadId: string,
    commentId: string,
  ): Promise<boolean> {
    const thread = await threadIn(place, threadId);
    const list = await db
      .select({
        id: pageComments.id,
        authorId: pageComments.authorId,
        role: user.role,
        banned: user.banned,
      })
      .from(pageComments)
      .leftJoin(user, eq(user.id, pageComments.authorId))
      .where(eq(pageComments.threadId, threadId))
      .orderBy(asc(pageComments.createdAt), asc(pageComments.id));
    const index = list.findIndex((entry) => entry.id === commentId);
    const comment = list[index];
    if (!comment) throw notFound("No such comment");
    const orphaned = !comment.authorId || !canMention(comment);
    if (
      comment.authorId !== actor.id &&
      !(index === 0 && (thread.resolvedAt || orphaned))
    )
      throw new HTTPException(403, {
        message:
          index === 0
            ? "Only the person who wrote a comment can delete it, until the thread is resolved"
            : "Only the person who wrote a reply can delete it",
      });
    if (index === 0) {
      await db
        .delete(pageCommentThreads)
        .where(eq(pageCommentThreads.id, threadId));
      return true;
    }
    await db.delete(pageComments).where(eq(pageComments.id, commentId));
    return false;
  }

  /** Resolves or reopens a thread; the row as it was before. */
  async function resolveIn(
    place: CommentPlace,
    actor: CommentActor,
    threadId: string,
    resolved: boolean,
  ) {
    const thread = await threadIn(place, threadId);
    if (!!thread.resolvedAt !== resolved) {
      const at = now();
      await db
        .update(pageCommentThreads)
        .set(
          resolved
            ? { resolvedAt: at, resolvedBy: actor.id, lastActivityAt: at }
            : { resolvedAt: null, resolvedBy: null, lastActivityAt: at },
        )
        .where(eq(pageCommentThreads.id, threadId));
    }
    return thread;
  }

  /**
   * Marks the place's threads read for the actor, each up to the newest
   * comment they were shown (never later than now), so a reply that came
   * in after stays unread.
   */
  async function readIn(
    place: CommentPlace,
    actorId: string,
    reads: PageCommentRead["threads"],
  ) {
    const found = await db
      .select({ id: pageCommentThreads.id })
      .from(pageCommentThreads)
      .where(
        and(
          place.where,
          inArray(
            pageCommentThreads.id,
            reads.map((entry) => entry.id),
          ),
        ),
      );
    const known = new Set(found.map((row) => row.id));
    const at = now().getTime();
    const seen = new Map<string, number>();
    for (const entry of reads)
      if (known.has(entry.id))
        seen.set(
          entry.id,
          Math.max(
            seen.get(entry.id) ?? 0,
            Math.min(Date.parse(entry.seen), at),
          ),
        );
    await markRead(
      [...seen].map(([threadId, time]) => ({
        threadId,
        at: new Date(time),
      })),
      actorId,
    );
  }

  /**
   * One page's or one email's threads (PRD 146, part C: an email is
   * commented on as a page is). `id` is the page's id or the email's key.
   */
  type Spot = {
    id: string;
    place: CommentPlace;
    values: Pick<typeof pageCommentThreads.$inferInsert, "pageId" | "email">;
    what: string;
  };

  function at(spots: (id: string) => Promise<Spot>) {
    const shown = (spot: Spot, threadId: string, actorId: string) =>
      one(spot.id, threadId, actorId, spot.place.where);
    return {
      async list(id: string, viewer: CommentViewer): Promise<PageCommentList> {
        const spot = await spots(id);
        return {
          threads: await pageThreads(
            spot.id,
            viewer,
            undefined,
            spot.place.where,
          ),
        };
      },

      async create(
        actor: CommentActor,
        id: string,
        input: PageCommentThreadInput,
      ): Promise<PageCommentThread> {
        const spot = await spots(id);
        const thread = await startIn(
          spot.place,
          actor,
          { ...spot.values, ...input.anchor },
          input.body,
          {
            most: commentLimits.threadsPerPage,
            message: `This ${spot.what} has ${commentLimits.threadsPerPage} open comments. Resolve some first.`,
          },
        );
        return shown(spot, thread.id, actor.id);
      },

      async reply(
        actor: CommentActor,
        id: string,
        threadId: string,
        input: PageCommentInput,
      ): Promise<PageCommentThread> {
        const spot = await spots(id);
        await replyIn(spot.place, actor, threadId, input.body);
        return shown(spot, threadId, actor.id);
      },

      /** Changes the text of one of the actor's own comments. */
      async edit(
        actor: CommentActor,
        id: string,
        threadId: string,
        commentId: string,
        input: PageCommentInput,
      ): Promise<PageCommentThread> {
        const spot = await spots(id);
        await editIn(spot.place, actor, threadId, commentId, input.body);
        return shown(spot, threadId, actor.id);
      },

      /**
       * Deletes one of the actor's own comments; the first takes its thread
       * with it, and null comes back.
       */
      async remove(
        actor: CommentActor,
        id: string,
        threadId: string,
        commentId: string,
      ): Promise<PageCommentThread | null> {
        const spot = await spots(id);
        const gone = await removeIn(spot.place, actor, threadId, commentId);
        return gone ? null : shown(spot, threadId, actor.id);
      },

      async resolve(
        actor: CommentActor,
        id: string,
        threadId: string,
        resolved: boolean,
      ): Promise<PageCommentThread> {
        const spot = await spots(id);
        await resolveIn(spot.place, actor, threadId, resolved);
        return shown(spot, threadId, actor.id);
      },

      async read(
        actorId: string,
        id: string,
        reads: PageCommentRead["threads"],
      ) {
        await readIn((await spots(id)).place, actorId, reads);
      },
    };
  }

  const onPages = at(async (pageId) => ({
    id: pageId,
    place: await pagePlace(pageId),
    values: { pageId },
    what: "page",
  }));

  return {
    ...onPages,

    /**
     * An email's threads, by its key: the caller checks the email exists
     * and names it, and says where its editor is.
     */
    email(name: (key: string) => Promise<{ title: string; link: string }>) {
      return at(async (key) => {
        const found = await name(key);
        return {
          id: key,
          place: {
            where: eq(pageCommentThreads.email, key),
            title: () => found.title,
            link: (thread) =>
              `${found.link}${found.link.includes("?") ? "&" : "?"}comment=${encodeURIComponent(thread.id)}`,
          },
          values: { pageId: null, email: key },
          what: "email",
        };
      });
    },

    /** The admins a comment can mention: admins who aren't banned. */
    async people(): Promise<CommentPeople> {
      const rows = await db
        .select({ id: user.id, name: user.name, image: user.image })
        .from(user)
        .where(and(eq(user.role, "admin"), eq(user.banned, false)))
        .orderBy(asc(user.name))
        .limit(500);
      return { people: rows };
    },

    /** Resolves once every mention email in flight has been tried. */
    async flush() {
      await Promise.allSettled([...pending]);
    },

    /** Threads in a place of the caller's own: notes on components (PRD 111). */
    threads: {
      discussions,
      start: startIn,
      reply: replyIn,
      edit: editIn,
      remove: removeIn,
      resolve: resolveIn,
      read: readIn,
    },
  };
}
export type PageComments = ReturnType<typeof createPageComments>;
