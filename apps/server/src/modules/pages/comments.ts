/*
 * Comments in the page editor (PRD 83, part A): threads pinned on a page's
 * canvas, with replies, edits and deletes by their authors, resolve and
 * reopen by any admin, and each person's own unread state. Any admin may
 * delete a thread that's resolved or whose author can't answer any more
 * (account deleted, no longer an admin, or banned). A comment that
 * mentions an admin emails them once, after the response, through the
 * notice template; never the author, and nobody who isn't an admin or is
 * banned.
 */
import {
  type CommentPeople,
  commentLimits,
  commentText,
  mentionedIds,
  type PageCommentInput,
  type PageCommentList,
  type PageCommentRead,
  type PageCommentThread,
  type PageCommentThreadInput,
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
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import {
  createEmailSender,
  emailConfigured,
  type TransactionalEmail,
} from "../auth/email.js";

const { pages, pageCommentThreads, pageComments, pageCommentReads, user } =
  schema;

/** Who is making the change. */
export type CommentActor = { id: string; name: string };
/** Who is reading: viewers have no unread state, since they can't mark it. */
export type CommentViewer = { id: string; canWrite: boolean };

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

  async function pageOf(pageId: string) {
    const [page] = await db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!page) throw notFound("No such page");
    return page;
  }

  async function threadOf(pageId: string, threadId: string) {
    const [thread] = await db
      .select()
      .from(pageCommentThreads)
      .where(
        and(
          eq(pageCommentThreads.id, threadId),
          eq(pageCommentThreads.pageId, pageId),
        ),
      );
    if (!thread) throw notFound("No such comment");
    return thread;
  }

  /** The threads of a page (or some of them) as the caller sees them. */
  async function threads(
    pageId: string,
    viewer: CommentViewer,
    only?: string[],
  ): Promise<PageCommentThread[]> {
    const viewerId = viewer.id;
    // Every open thread (there are at most threadsPerPage), then the
    // newest resolved ones.
    const rows = await db
      .select()
      .from(pageCommentThreads)
      .where(
        and(
          eq(pageCommentThreads.pageId, pageId),
          only ? inArray(pageCommentThreads.id, only) : undefined,
        ),
      )
      .orderBy(
        sql`${pageCommentThreads.resolvedAt} is null desc`,
        desc(pageCommentThreads.lastActivityAt),
      )
      .limit(commentLimits.threadsPerPage * 2);
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const comments = await db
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
      .orderBy(asc(pageComments.createdAt), asc(pageComments.id));
    const reads = await db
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
      );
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
      // A thread without comments is mid-delete; leave it out.
      if (!list.length) return [];
      const seen = readAt.get(row.id);
      return [
        {
          id: row.id,
          pageId: row.pageId,
          anchor: {
            nodeId: row.nodeId,
            x: row.x,
            y: row.y,
            pageX: row.pageX,
            pageY: row.pageY,
            breakpoint:
              row.breakpoint as PageCommentThread["anchor"]["breakpoint"],
          },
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
          resolvedAt: row.resolvedAt?.toISOString() ?? null,
          resolvedBy: row.resolvedBy
            ? (() => {
                const found = person.get(row.resolvedBy);
                return found
                  ? { id: found.id, name: found.name, image: found.image }
                  : null;
              })()
            : null,
          unread:
            viewer.canWrite &&
            list.some(
              (comment) =>
                comment.authorId !== viewerId &&
                (!seen || comment.createdAt > seen),
            ),
          createdAt: row.createdAt.toISOString(),
          lastActivityAt: row.lastActivityAt.toISOString(),
        },
      ];
    });
  }

  // Only writers act on a thread, so the answer is a writer's view.
  async function one(pageId: string, threadId: string, actorId: string) {
    const [thread] = await threads(pageId, { id: actorId, canWrite: true }, [
      threadId,
    ]);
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
    page: { id: string; title: string },
    threadId: string,
    body: string,
    before = "",
  ) {
    const already = new Set(mentionedIds(before));
    const ids = mentionedIds(body)
      .slice(0, commentLimits.mentions)
      .filter((id) => id !== actor.id && !already.has(id));
    if (!ids.length) return;
    const work = (async () => {
      if (!emailConfigured(env, "notice")) {
        logger.info(
          {
            reason:
              "Email isn't set up on this server: add LOOPS_API_KEY and LOOPS_NOTICE_TEMPLATE_ID to send it",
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
      const url = new URL(
        `/admin/pages/${encodeURIComponent(page.id)}/edit?comment=${encodeURIComponent(threadId)}`,
        env.APP_ORIGIN,
      ).toString();
      const title = page.title.trim() || "a page";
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

  return {
    async list(
      pageId: string,
      viewer: CommentViewer,
    ): Promise<PageCommentList> {
      await pageOf(pageId);
      return { threads: await threads(pageId, viewer) };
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

    async create(
      actor: CommentActor,
      pageId: string,
      input: PageCommentThreadInput,
    ): Promise<PageCommentThread> {
      const page = await pageOf(pageId);
      // Only open threads count, so resolving makes room.
      const [row] = await db
        .select({ n: count() })
        .from(pageCommentThreads)
        .where(
          and(
            eq(pageCommentThreads.pageId, pageId),
            isNull(pageCommentThreads.resolvedAt),
          ),
        );
      if ((row?.n ?? 0) >= commentLimits.threadsPerPage)
        throw new HTTPException(409, {
          message: `This page has ${commentLimits.threadsPerPage} open comments. Resolve some first.`,
        });
      const at = now();
      const threadId = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(pageCommentThreads).values({
          id: threadId,
          pageId,
          ...input.anchor,
          createdAt: at,
          lastActivityAt: at,
        });
        await tx.insert(pageComments).values({
          id: crypto.randomUUID(),
          threadId,
          authorId: actor.id,
          body: input.body,
          createdAt: at,
        });
      });
      await markRead([{ threadId, at }], actor.id);
      mention(actor, page, threadId, input.body);
      return one(pageId, threadId, actor.id);
    },

    async reply(
      actor: CommentActor,
      pageId: string,
      threadId: string,
      input: PageCommentInput,
    ): Promise<PageCommentThread> {
      const page = await pageOf(pageId);
      await threadOf(pageId, threadId);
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
          body: input.body,
          createdAt: at,
        });
        await tx
          .update(pageCommentThreads)
          .set({ lastActivityAt: at })
          .where(eq(pageCommentThreads.id, threadId));
      });
      await markRead([{ threadId, at }], actor.id);
      mention(actor, page, threadId, input.body);
      return one(pageId, threadId, actor.id);
    },

    /** Changes the text of one of the actor's own comments. */
    async edit(
      actor: CommentActor,
      pageId: string,
      threadId: string,
      commentId: string,
      input: PageCommentInput,
    ): Promise<PageCommentThread> {
      const page = await pageOf(pageId);
      await threadOf(pageId, threadId);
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
      if (comment.body !== input.body) {
        await db
          .update(pageComments)
          .set({ body: input.body, editedAt: now() })
          .where(eq(pageComments.id, commentId));
        mention(actor, page, threadId, input.body, comment.body);
      }
      return one(pageId, threadId, actor.id);
    },

    /**
     * Deletes one of the actor's own comments. The first comment takes its
     * thread with it; null then. Any admin may delete a whole thread
     * (through its first comment) once it's resolved or its author can't
     * answer any more, so no thread is stuck on the page.
     */
    async remove(
      actor: CommentActor,
      pageId: string,
      threadId: string,
      commentId: string,
    ): Promise<PageCommentThread | null> {
      await pageOf(pageId);
      const thread = await threadOf(pageId, threadId);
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
        return null;
      }
      await db.delete(pageComments).where(eq(pageComments.id, commentId));
      return one(pageId, threadId, actor.id);
    },

    async resolve(
      actor: CommentActor,
      pageId: string,
      threadId: string,
      resolved: boolean,
    ): Promise<PageCommentThread> {
      const thread = await threadOf(pageId, threadId);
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
      return one(pageId, threadId, actor.id);
    },

    /**
     * Marks threads of the page read for the actor, each up to the newest
     * comment they were shown (never later than now), so a reply that came
     * in after stays unread.
     */
    async read(
      actorId: string,
      pageId: string,
      reads: PageCommentRead["threads"],
    ) {
      await pageOf(pageId);
      const found = await db
        .select({ id: pageCommentThreads.id })
        .from(pageCommentThreads)
        .where(
          and(
            eq(pageCommentThreads.pageId, pageId),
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
    },

    /** Resolves once every mention email in flight has been tried. */
    async flush() {
      await Promise.allSettled([...pending]);
    },
  };
}
export type PageComments = ReturnType<typeof createPageComments>;
