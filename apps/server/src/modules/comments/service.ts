/*
 * Comments on course lessons and newsletter posts (PRD 101, part B).
 *
 * Who reads: a lesson's comments go with the lesson (its course's access,
 * or a free preview); a published post's are for everyone. Who writes: a
 * signed-in member with a confirmed email who isn't read-only, muted or
 * banned (the community's mutes and bans: one place says who can't
 * write), with the course's access for a lesson, and for a post anyone
 * signed in or a paid plan, as Admin → Comments sets. A member's first
 * comment waits for approval (on by default), and so does one with a
 * blocked word or a link from a new account; admins and the lesson's
 * teachers or the post's authors never wait.
 *
 * Replies are one level deep: a reply to a reply joins its thread. Deleting
 * a comment with replies leaves its place ("Deleted"). Hiding one takes it
 * away from everyone but its author and admins at once. Every admin action
 * is recorded by the audit middleware (audit/actions.ts).
 */
import {
  type AdminComment,
  type AdminComments,
  type AdminCommentsQuery,
  type Comment,
  type CommentAction,
  type CommentEmailSettings,
  type CommentHoldReason,
  type CommentMade,
  type CommentMark,
  type CommentSettings,
  type Comments,
  type CommentTargetKind,
  type CommentThreadItem,
  type CommunityReportReason,
  commentHoldReasons,
  communityExcerpt,
  communityReportLimits,
  communityReportReasons,
  defaultCommentSettings,
  defaultCommunityEmailSettings,
  isReadOnly,
  markdownLinkCounts,
  memberCommentLimits,
  opensCourse,
  pagePath,
  passes,
  postPath,
  readCourseAccess,
  showsOnWeb,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { viewerOf } from "../courses/service.js";
import type { Profiles } from "../members/profiles.js";

const {
  authors,
  commentReactions,
  commentReports,
  commentSettings,
  comments,
  communityBans,
  communityMemberSettings,
  communityMutes,
  courseLessons,
  courses,
  newsletterPostAuthors,
  newsletterPosts,
  pages,
  user: users,
} = schema;

/** Held for approval: waiting in Admin → Comments' queue. */
export const heldNow = and(
  isNull(comments.publishedAt),
  isNotNull(comments.heldAt),
  isNull(comments.deletedAt),
);
/** Still up with an open report: the queue's other half. */
export const reportedNow = and(
  isNull(comments.deletedAt),
  sql`exists (select 1 from ${commentReports} where ${commentReports.commentId} = ${comments.id} and ${commentReports.status} = 'open')`,
);

const settingsId = "comments";
const minute = 60_000;
const day = 24 * 60 * minute;
/** A comment's emails not sent within this (sending was blocked) are let go. */
const mailWindow = 2 * day;

type Row = typeof comments.$inferSelect;

/** Who's asking: the session's user, or null signed out. */
export type CommentPerson = {
  id: string;
  name: string;
  email: string;
  role: string;
} | null;

const fail = (
  status: 400 | 401 | 403 | 404 | 409 | 429,
  message: string,
): never => {
  throw new HTTPException(status, { message });
};

const notFound = () => fail(404, "That comment isn't here any more");

/** A lesson or post comments can be on, as one person may use it. */
type Target = {
  kind: CommentTargetKind;
  id: string;
  title: string;
  href: string;
  /** Comments are on here: the site's switch and the course's or post's. */
  open: boolean;
  /** The lesson's teachers or the post's authors, by account. */
  writers: string[];
  /** Their mark beside a writer's comment. */
  mark: CommentMark;
};

const isHeld = (row: Pick<Row, "publishedAt" | "heldAt">) =>
  !row.publishedAt && !!row.heldAt;

const stateOf = (row: Row): AdminComment["state"] =>
  row.deletedAt
    ? "deleted"
    : row.hiddenAt
      ? "hidden"
      : isHeld(row)
        ? "held"
        : "published";

const holdReason = (value: string | null): CommentHoldReason | null =>
  (commentHoldReasons as readonly string[]).includes(value ?? "")
    ? (value as CommentHoldReason)
    : null;

const reportReason = (value: string): CommunityReportReason =>
  (communityReportReasons as readonly string[]).includes(value)
    ? (value as CommunityReportReason)
    : "other";

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first blocked word in a body, matched as a whole word, any case. */
export function blockedWordIn(
  body: string,
  words: readonly string[],
): string | null {
  for (const word of words) {
    const trimmed = word.trim();
    if (!trimmed) continue;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escapeRegExp(trimmed)}($|[^\\p{L}\\p{N}])`,
      "iu",
    );
    if (pattern.test(body)) return trimmed;
  }
  return null;
}

/**
 * Whether a body links anywhere, as it renders: a Markdown link or a bare
 * address, never one in code.
 */
export const hasLink = (body: string) => markdownLinkCounts(body).links > 0;

const cursorOf = (row: { createdAt: Date; id: string }) =>
  Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString("base64url");
function readCursor(value: string | undefined) {
  if (!value) return null;
  const [at, id] = Buffer.from(value, "base64url").toString().split("|");
  const when = at ? new Date(at) : null;
  return when && !Number.isNaN(when.getTime()) && id ? { when, id } : null;
}

export function createComments(
  db: Database,
  {
    profiles,
    onHeld,
    released,
    now = () => new Date(),
  }: {
    /** Member profiles (part A2): names, photos and links beside comments. */
    profiles?: Pick<Profiles, "cards">;
    /** A comment was held for approval: Admin's alert channels hear. */
    onHeld?: (held: {
      id: string;
      why: CommentHoldReason;
      target: { kind: CommentTargetKind; title: string };
    }) => Promise<unknown> | unknown;
    /** Whether a timed lesson has opened for this person (courses, B1). */
    released?: (lessonId: string, userId: string | null) => Promise<boolean>;
    now?: () => Date;
  } = {},
) {
  // The newsletter is made later: it says whether email can go (`connect`).
  let mailReady = async () => false;

  async function settings(): Promise<CommentSettings> {
    const [row] = await db
      .select()
      .from(commentSettings)
      .where(eq(commentSettings.id, settingsId));
    if (!row) return defaultCommentSettings;
    return {
      enabled: row.enabled,
      posts: row.posts === "paid" ? "paid" : "members",
      holdFirst: row.holdFirst,
      blockedWords: row.blockedWords,
      linkHoldDays: row.linkHoldDays,
      rateCount: row.rateCount,
      rateMinutes: row.rateMinutes,
    };
  }

  /** The accounts behind authors' ids: the course's teachers or the post's authors. */
  async function lessonTarget(
    id: string,
    staff: boolean,
    enabled: boolean,
  ): Promise<
    Target & { course: { id: string; access: unknown }; preview: boolean }
  > {
    const [found] = await db
      .select({
        lessonId: courseLessons.id,
        title: pages.title,
        preview: courseLessons.preview,
        course: {
          id: courses.id,
          status: courses.status,
          access: courses.access,
          teachers: courses.teachers,
          comments: courses.comments,
          createdBy: courses.createdBy,
        },
        page: { slug: pages.slug, publishedAt: pages.publishedAt },
      })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.id, id));
    if (
      !found?.page.publishedAt ||
      (found.course.status !== "published" && !staff)
    )
      return fail(404, "That lesson doesn't exist");
    const teachers = found.course.teachers.length
      ? await db
          .select({ userId: authors.userId })
          .from(authors)
          .where(inArray(authors.id, found.course.teachers))
      : [];
    const writers = teachers.flatMap((row) => (row.userId ? [row.userId] : []));
    return {
      kind: "lesson",
      id: found.lessonId,
      title: found.title,
      href: pagePath(found.page.slug),
      open: enabled && found.course.comments,
      writers: writers.length
        ? writers
        : found.course.createdBy
          ? [found.course.createdBy]
          : [],
      mark: "teacher",
      course: found.course,
      preview: found.preview && found.course.status === "published",
    };
  }

  async function postTarget(id: string, enabled: boolean): Promise<Target> {
    const [found] = await db
      .select({
        id: newsletterPosts.id,
        slug: newsletterPosts.slug,
        title: newsletterPosts.title,
        status: newsletterPosts.status,
        delivery: newsletterPosts.delivery,
        comments: newsletterPosts.comments,
        createdBy: newsletterPosts.createdBy,
      })
      .from(newsletterPosts)
      .where(eq(newsletterPosts.id, id));
    // Comments are on published web posts only, never an admin's preview.
    if (
      found?.status !== "published" ||
      !showsOnWeb(found.delivery as Parameters<typeof showsOnWeb>[0])
    )
      return fail(404, "That post doesn't exist");
    const byline = await db
      .select({ userId: authors.userId })
      .from(newsletterPostAuthors)
      .innerJoin(authors, eq(authors.id, newsletterPostAuthors.authorId))
      .where(eq(newsletterPostAuthors.postId, id));
    const writers = byline.flatMap((row) => (row.userId ? [row.userId] : []));
    return {
      kind: "post",
      id: found.id,
      title: found.title,
      href: postPath(found.slug),
      open: enabled && found.comments,
      writers: writers.length
        ? writers
        : found.createdBy
          ? [found.createdBy]
          : [],
      mark: "author",
    };
  }

  /** Whether this account can't write now: muted everywhere, or banned. */
  async function silenced(userId: string) {
    const [[mute], [ban]] = await Promise.all([
      db
        .select({ until: communityMutes.until })
        .from(communityMutes)
        .where(
          and(
            eq(communityMutes.userId, userId),
            isNull(communityMutes.spaceId),
            or(isNull(communityMutes.until), gt(communityMutes.until, now())),
          ),
        )
        .limit(1),
      db
        .select({ userId: communityBans.userId })
        .from(communityBans)
        .where(eq(communityBans.userId, userId))
        .limit(1),
    ]);
    if (ban) return "You can't comment on this site.";
    if (mute)
      return mute.until
        ? `You can't comment until ${mute.until.toISOString().slice(0, 10)}.`
        : "You can't comment on this site.";
    return null;
  }

  /**
   * The lesson or post, whether this person can read its comments (or a
   * refusal), and whether they can write: null, or why not in their words.
   */
  async function access(
    kind: CommentTargetKind,
    id: string,
    person: CommentPerson,
  ) {
    const [site, found] = await Promise.all([
      settings(),
      person ? viewerOf(db, person.id) : null,
    ]);
    const viewer = found?.viewer ?? {
      signedIn: false,
      plans: [],
      staff: false,
    };
    const staff = viewer.staff;
    let target: Target;
    let opens = true;
    if (kind === "lesson") {
      const lesson = await lessonTarget(id, staff, site.enabled);
      const course = {
        id: lesson.course.id,
        access: readCourseAccess(lesson.course.access),
      };
      opens = staff || opensCourse(course, viewer);
      // A free preview's comments read like its lesson; writing needs the
      // course.
      if (!opens && !lesson.preview)
        fail(403, "Enrol in the course to read its comments.");
      // A lesson whose timing hasn't opened it keeps its thread sealed.
      if (
        !staff &&
        released &&
        !(await released(lesson.id, person?.id ?? null))
      )
        fail(403, "This lesson's comments open with the lesson.");
      target = lesson;
    } else target = await postTarget(id, site.enabled);
    const why = await (async (): Promise<string | null> => {
      if (!target.open) return "Comments are off here.";
      if (!person || !found) return "Sign in to comment.";
      if (isReadOnly(person.role))
        return "This account can read comments but not write them.";
      if (!found.learner.emailVerified)
        return "Confirm your email address to comment. The link is in the email we sent when you signed up.";
      if (staff) return null;
      if (kind === "lesson" && !opens) return "Enrol in the course to comment.";
      if (
        kind === "post" &&
        site.posts === "paid" &&
        !passes({ paid: true }, viewer)
      )
        return "Comments here are for members on a paid plan.";
      return silenced(person.id);
    })();
    return {
      target,
      site,
      why,
      staff,
    };
  }

  async function findComment(id: string) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    return row ?? notFound();
  }

  const targetOfRow = (row: Pick<Row, "lessonId" | "postId">) =>
    row.lessonId
      ? { kind: "lesson" as const, id: row.lessonId }
      : { kind: "post" as const, id: row.postId as string };

  /** Whether a person may see this comment where it is. */
  const seesRow = (row: Row, me: string | null, admin: boolean) =>
    admin ||
    (!row.deletedAt &&
      ((!row.hiddenAt && !!row.publishedAt) || row.authorId === me));

  async function people(ids: string[], person: CommentPerson) {
    const wanted = [...new Set(ids)];
    if (!wanted.length)
      return new Map<
        string,
        { name: string; image: string | null; path: string | null }
      >();
    const [rows, cards] = await Promise.all([
      db
        .select({ id: users.id, name: users.name, image: users.image })
        .from(users)
        .where(inArray(users.id, wanted)),
      profiles
        ? profiles.cards(
            wanted,
            person ? { id: person.id, role: person.role } : null,
          )
        : undefined,
    ]);
    return new Map(
      rows.map((row) => {
        const card = cards?.get(row.id);
        return [
          row.id,
          card
            ? { name: card.name, image: card.avatar, path: card.path }
            : { name: row.name, image: row.image, path: null },
        ];
      }),
    );
  }

  /** The hearts on these comments, and which this person gave. */
  async function heartsOf(ids: string[], me: string | null) {
    if (!ids.length)
      return { counts: new Map<string, number>(), mine: new Set<string>() };
    const [counted, given] = await Promise.all([
      db
        .select({ id: commentReactions.commentId, count: count() })
        .from(commentReactions)
        .where(inArray(commentReactions.commentId, ids))
        .groupBy(commentReactions.commentId),
      me
        ? db
            .select({ id: commentReactions.commentId })
            .from(commentReactions)
            .where(
              and(
                inArray(commentReactions.commentId, ids),
                eq(commentReactions.userId, me),
              ),
            )
        : [],
    ]);
    return {
      counts: new Map(counted.map((row) => [row.id, Number(row.count)])),
      mine: new Set(given.map((row) => row.id)),
    };
  }

  const targetWhere = (kind: CommentTargetKind, id: string) =>
    kind === "lesson" ? eq(comments.lessonId, id) : eq(comments.postId, id);

  /** Comments one member wrote in the last minutes the limit counts. */
  async function recentBy(userId: string, minutes: number) {
    const [row] = await db
      .select({ count: count() })
      .from(comments)
      .where(
        and(
          eq(comments.authorId, userId),
          gt(comments.createdAt, new Date(now().getTime() - minutes * minute)),
        ),
      );
    return Number(row?.count ?? 0);
  }

  /** Why a new or edited comment should wait, or null. */
  async function holdFor(
    body: string,
    author: string,
    site: CommentSettings,
    { first }: { first: boolean },
  ): Promise<CommentHoldReason | null> {
    if (blockedWordIn(body, site.blockedWords)) return "words";
    if (site.linkHoldDays > 0 && hasLink(body)) {
      const [account] = await db
        .select({ createdAt: users.createdAt })
        .from(users)
        .where(eq(users.id, author));
      if (
        account &&
        now().getTime() - account.createdAt.getTime() < site.linkHoldDays * day
      )
        return "link";
    }
    if (first && site.holdFirst) {
      const [earlier] = await db
        .select({ id: comments.id })
        .from(comments)
        .where(
          and(eq(comments.authorId, author), isNotNull(comments.publishedAt)),
        )
        .limit(1);
      if (!earlier) return "first";
    }
    return null;
  }

  async function resolveReports(
    commentId: string,
    outcome: "hidden" | "deleted" | "dismissed",
    actorId: string,
  ) {
    const settled = await db
      .update(commentReports)
      .set({
        status: outcome === "dismissed" ? "dismissed" : "resolved",
        outcome,
        resolvedBy: actorId,
        resolvedAt: now(),
      })
      .where(
        and(
          eq(commentReports.commentId, commentId),
          eq(commentReports.status, "open"),
        ),
      )
      .returning({ id: commentReports.id });
    return settled.length;
  }

  async function adminRows(rows: Row[]): Promise<AdminComment[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const lessonIds = [
      ...new Set(rows.flatMap((row) => (row.lessonId ? [row.lessonId] : []))),
    ];
    const postIds = [
      ...new Set(rows.flatMap((row) => (row.postId ? [row.postId] : []))),
    ];
    const authorIds = [...new Set(rows.map((row) => row.authorId))];
    const [lessonRows, postRows, authorRows, reportRows, muteRows] =
      await Promise.all([
        lessonIds.length
          ? db
              .select({
                id: courseLessons.id,
                title: pages.title,
                slug: pages.slug,
              })
              .from(courseLessons)
              .innerJoin(pages, eq(pages.id, courseLessons.pageId))
              .where(inArray(courseLessons.id, lessonIds))
          : [],
        postIds.length
          ? db
              .select({
                id: newsletterPosts.id,
                title: newsletterPosts.title,
                slug: newsletterPosts.slug,
              })
              .from(newsletterPosts)
              .where(inArray(newsletterPosts.id, postIds))
          : [],
        db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, authorIds)),
        db
          .select({
            commentId: commentReports.commentId,
            reason: commentReports.reason,
            note: commentReports.note,
          })
          .from(commentReports)
          .where(
            and(
              inArray(commentReports.commentId, ids),
              eq(commentReports.status, "open"),
            ),
          )
          .orderBy(asc(commentReports.createdAt)),
        db
          .select({
            userId: communityMutes.userId,
            until: communityMutes.until,
          })
          .from(communityMutes)
          .where(
            and(
              inArray(communityMutes.userId, authorIds),
              isNull(communityMutes.spaceId),
              or(isNull(communityMutes.until), gt(communityMutes.until, now())),
            ),
          ),
      ]);
    const lessons = new Map(lessonRows.map((row) => [row.id, row]));
    const posts = new Map(postRows.map((row) => [row.id, row]));
    const accounts = new Map(authorRows.map((row) => [row.id, row]));
    const mutes = new Map(muteRows.map((row) => [row.userId, row.until]));
    const reports = new Map<
      string,
      { reasons: Set<CommunityReportReason>; notes: string[]; count: number }
    >();
    for (const report of reportRows) {
      const entry = reports.get(report.commentId) ?? {
        reasons: new Set<CommunityReportReason>(),
        notes: [],
        count: 0,
      };
      entry.count++;
      entry.reasons.add(reportReason(report.reason));
      if (report.note.trim()) entry.notes.push(report.note.trim());
      reports.set(report.commentId, entry);
    }
    return rows.map((row): AdminComment => {
      const lesson = row.lessonId ? lessons.get(row.lessonId) : undefined;
      const post = row.postId ? posts.get(row.postId) : undefined;
      const account = accounts.get(row.authorId);
      const report = reports.get(row.id);
      const muted = mutes.has(row.authorId);
      return {
        id: row.id,
        parentId: row.parentId,
        target: lesson
          ? {
              kind: "lesson",
              id: lesson.id,
              title: lesson.title,
              href: pagePath(lesson.slug),
            }
          : {
              kind: "post",
              id: row.postId ?? "",
              title: post?.title ?? "A post",
              href: post ? postPath(post.slug) : "",
            },
        author: {
          id: row.authorId,
          name: account?.name ?? "Former member",
          email: account?.email ?? "",
          muted: muted
            ? { until: mutes.get(row.authorId)?.toISOString() ?? null }
            : null,
        },
        body: row.body,
        state: stateOf(row),
        heldWhy: isHeld(row) ? holdReason(row.heldWhy) : null,
        pinned: !!row.pinnedAt,
        reports: report
          ? {
              count: report.count,
              reasons: [...report.reasons],
              notes: report.notes,
            }
          : null,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async function waiting() {
    const [[held], [reported]] = await Promise.all([
      db.select({ count: count() }).from(comments).where(heldNow),
      db.select({ count: count() }).from(comments).where(reportedNow),
    ]);
    return {
      held: Number(held?.count ?? 0),
      reported: Number(reported?.count ?? 0),
    };
  }

  return {
    settings,

    connect(more: { mailReady: () => Promise<boolean> }) {
      mailReady = more.mailReady;
    },

    async saveSettings(input: Partial<CommentSettings>) {
      const next = { ...(await settings()), ...input };
      next.blockedWords = [
        ...new Set(
          next.blockedWords.map((word) => word.trim()).filter(Boolean),
        ),
      ];
      await db
        .insert(commentSettings)
        .values({ id: settingsId, ...next, updatedAt: now() })
        .onConflictDoUpdate({
          target: commentSettings.id,
          set: { ...next, updatedAt: now() },
        });
      return next;
    },

    /** A lesson's or post's comments, as this person may read them. */
    async list(
      kind: CommentTargetKind,
      id: string,
      person: CommentPerson,
    ): Promise<Comments> {
      const { target, why } = await access(kind, id, person);
      const me = person?.id ?? null;
      const admin = person?.role === "admin";
      const rows = await db
        .select()
        .from(comments)
        .where(targetWhere(kind, target.id))
        .orderBy(asc(comments.createdAt));
      const seen = rows.filter((row) => seesRow(row, me, admin));
      const byParent = new Map<string, Row[]>();
      // Replies are one level deep, so a deleted one leaves nothing behind.
      for (const row of seen)
        if (row.parentId && !row.deletedAt) {
          const list = byParent.get(row.parentId) ?? [];
          list.push(row);
          byParent.set(row.parentId, list);
        }
      // A deleted comment keeps its place while a reply to it shows.
      const tops = rows.filter(
        (row) =>
          !row.parentId &&
          (row.deletedAt
            ? (byParent.get(row.id)?.length ?? 0) > 0
            : seesRow(row, me, admin)),
      );
      const ordered = [...tops].sort(
        (a, b) =>
          (b.pinnedAt?.getTime() ?? 0) - (a.pinnedAt?.getTime() ?? 0) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
      const page = ordered.slice(0, memberCommentLimits.page);
      const all = [
        ...page,
        ...page.flatMap((row) => byParent.get(row.id) ?? []),
      ];
      const [names, hearts] = await Promise.all([
        people(
          all.map((row) => row.authorId),
          person,
        ),
        heartsOf(
          all.map((row) => row.id),
          me,
        ),
      ]);
      const writers = new Set(target.writers);
      const toComment = (row: Row): Comment => {
        const deleted = !!row.deletedAt;
        const shownAuthor = names.get(row.authorId);
        const editableUntil = new Date(
          row.createdAt.getTime() + memberCommentLimits.editMinutes * minute,
        );
        const mine = row.authorId === me;
        return {
          id: row.id,
          parentId: row.parentId,
          author: deleted
            ? { id: "", name: "Deleted", image: null, path: null, mark: null }
            : {
                id: row.authorId,
                name: shownAuthor?.name ?? "Former member",
                image: shownAuthor?.image ?? null,
                path: shownAuthor?.path ?? null,
                mark: writers.has(row.authorId) ? target.mark : null,
              },
          body: deleted ? "" : row.body,
          createdAt: row.createdAt.toISOString(),
          edited: !!row.editedAt,
          editableUntil:
            mine && !deleted && !row.hiddenAt && editableUntil > now()
              ? editableUntil.toISOString()
              : null,
          pinned: !!row.pinnedAt,
          held: isHeld(row),
          hidden: !!row.hiddenAt,
          deleted,
          hearts: hearts.counts.get(row.id) ?? 0,
          hearted: hearts.mine.has(row.id),
          mine: mine && !deleted,
        };
      };
      const items: CommentThreadItem[] = page.map((row) => ({
        ...toComment(row),
        replies: (byParent.get(row.id) ?? []).map(toComment),
      }));
      const count = rows.filter(
        (row) => row.publishedAt && !row.hiddenAt && !row.deletedAt,
      ).length;
      return {
        kind,
        id: target.id,
        open: target.open,
        count,
        comments: items,
        more: ordered.length > page.length,
        viewer: {
          signedIn: !!person,
          canWrite: !why,
          why,
          admin,
        },
      };
    },

    /** A new comment or reply. A filled honeypot is dropped without a word. */
    async create(
      kind: CommentTargetKind,
      id: string,
      person: CommentPerson,
      input: { body: string; parentId: string | null; website?: string },
    ): Promise<CommentMade> {
      if (!person) return fail(401, "Sign in to comment.");
      if (input.website?.trim())
        return { id: crypto.randomUUID(), held: false };
      const { target, site, why, staff } = await access(kind, id, person);
      if (why) return fail(403, why);
      let parentId: string | null = null;
      if (input.parentId) {
        const [parent] = await db
          .select()
          .from(comments)
          .where(
            and(eq(comments.id, input.parentId), targetWhere(kind, target.id)),
          );
        if (!parent || !seesRow(parent, person.id, staff) || parent.deletedAt)
          return fail(
            404,
            "The comment you're replying to isn't here any more",
          );
        // One level deep: a reply to a reply joins its thread.
        parentId = parent.parentId ?? parent.id;
      }
      const trusted = staff || target.writers.includes(person.id);
      if (!trusted) {
        const recent = await recentBy(person.id, site.rateMinutes);
        if (recent >= site.rateCount)
          fail(
            429,
            `That's ${site.rateCount} comments in ${site.rateMinutes} minutes. Wait a little and try again.`,
          );
      }
      const why_ = trusted
        ? null
        : await holdFor(input.body, person.id, site, { first: true });
      const at = now();
      const commentId = crypto.randomUUID();
      await db.insert(comments).values({
        id: commentId,
        lessonId: kind === "lesson" ? target.id : null,
        postId: kind === "post" ? target.id : null,
        parentId,
        authorId: person.id,
        body: input.body,
        heldAt: why_ ? at : null,
        heldWhy: why_,
        publishedAt: why_ ? null : at,
        createdAt: at,
        updatedAt: at,
      });
      if (why_)
        await onHeld?.({
          id: commentId,
          why: why_,
          target: { kind, title: target.title },
        });
      return { id: commentId, held: !!why_ };
    },

    /** Its author's edit, within 15 minutes of writing it. */
    async edit(commentId: string, person: CommentPerson, body: string) {
      if (!person) return fail(401, "Sign in to continue");
      const row = await findComment(commentId);
      if (row.authorId !== person.id || row.deletedAt) return notFound();
      if (row.hiddenAt) return fail(403, "A hidden comment can't be edited.");
      if (
        now().getTime() - row.createdAt.getTime() >
        memberCommentLimits.editMinutes * minute
      )
        return fail(
          409,
          `Comments can be edited for ${memberCommentLimits.editMinutes} minutes after posting.`,
        );
      const { target, site, why, staff } = await access(
        ...(Object.values(targetOfRow(row)) as [CommentTargetKind, string]),
        person,
      );
      if (why) return fail(403, why);
      const trusted = staff || target.writers.includes(person.id);
      // A blocked word or a new account's link added after it went up
      // waits again; a held comment stays held.
      const hold =
        trusted || (!row.publishedAt && row.heldAt)
          ? null
          : await holdFor(body, person.id, site, { first: false });
      const at = now();
      await db
        .update(comments)
        .set({
          body,
          editedAt: at,
          updatedAt: at,
          ...(hold ? { heldAt: at, heldWhy: hold, publishedAt: null } : {}),
        })
        .where(eq(comments.id, commentId));
      if (hold)
        await onHeld?.({
          id: commentId,
          why: hold,
          target: { kind: target.kind, title: target.title },
        });
      return { id: commentId, held: hold !== null || isHeld(row) };
    },

    /** Its author deletes it. Replies to it stay, under "Deleted". */
    async remove(commentId: string, person: CommentPerson) {
      if (!person) return fail(401, "Sign in to continue");
      const row = await findComment(commentId);
      if (row.authorId !== person.id || row.deletedAt) return notFound();
      if (isReadOnly(person.role))
        return fail(403, "This account can read comments but not change them.");
      await db
        .update(comments)
        .set({ deletedAt: now(), deletedBy: person.id, updatedAt: now() })
        .where(eq(comments.id, commentId));
      return { ok: true as const };
    },

    /** One "helpful" heart per member, on someone else's published comment. */
    async heart(commentId: string, person: CommentPerson, on: boolean) {
      if (!person) return fail(401, "Sign in to continue");
      if (isReadOnly(person.role))
        return fail(403, "This account can read comments but not react.");
      const row = await findComment(commentId);
      const target = targetOfRow(row);
      const { why } = await access(target.kind, target.id, person);
      // Only a published comment that's up takes hearts.
      if (row.deletedAt || row.hiddenAt || !row.publishedAt) return notFound();
      // Hearting is joining in: anyone who can't comment here can't heart.
      // Taking one back always works.
      if (on && why) return fail(403, why);
      if (row.authorId === person.id)
        return fail(400, "You can't heart your own comment.");
      if (on)
        await db
          .insert(commentReactions)
          .values({ commentId, userId: person.id, createdAt: now() })
          .onConflictDoNothing();
      else
        await db
          .delete(commentReactions)
          .where(
            and(
              eq(commentReactions.commentId, commentId),
              eq(commentReactions.userId, person.id),
            ),
          );
      const { counts, mine } = await heartsOf([commentId], person.id);
      return {
        hearts: counts.get(commentId) ?? 0,
        hearted: mine.has(commentId),
      };
    },

    /** A member reports someone else's comment, once while it's open. */
    async report(
      commentId: string,
      person: CommentPerson,
      input: { reason: CommunityReportReason; note: string },
    ) {
      if (!person) return fail(401, "Sign in to continue");
      if (isReadOnly(person.role))
        return fail(403, "This account can read comments but not report them.");
      const row = await findComment(commentId);
      const target = targetOfRow(row);
      const { staff } = await access(target.kind, target.id, person);
      if (!seesRow(row, person.id, staff) || row.deletedAt) return notFound();
      if (row.authorId === person.id)
        return fail(
          400,
          "You can't report your own comment. Edit or delete it instead.",
        );
      const [recent] = await db
        .select({ count: count() })
        .from(commentReports)
        .where(
          and(
            eq(commentReports.reporterId, person.id),
            gt(
              commentReports.createdAt,
              new Date(now().getTime() - 60 * minute),
            ),
          ),
        );
      if (Number(recent?.count ?? 0) >= communityReportLimits.perHour)
        return fail(
          429,
          "You've reported a lot in the last hour. Try again later.",
        );
      const made = await db
        .insert(commentReports)
        .values({
          id: crypto.randomUUID(),
          commentId,
          reporterId: person.id,
          reason: input.reason,
          note: input.note,
          createdAt: now(),
        })
        .onConflictDoNothing()
        .returning({ id: commentReports.id });
      return { already: !made.length };
    },

    /* Admin → Comments --------------------------------------------------- */

    waiting,

    /** The queue (held and reported, oldest first) or every comment (newest first). */
    async adminList(query: AdminCommentsQuery): Promise<AdminComments> {
      const view = query.view ?? "queue";
      const filters: (SQL | undefined)[] = [];
      if (view === "queue") filters.push(or(heldNow, reportedNow));
      if (query.state === "held") filters.push(heldNow);
      if (query.state === "reported") filters.push(reportedNow);
      if (query.state === "deleted")
        filters.push(isNotNull(comments.deletedAt));
      if (query.state === "hidden")
        filters.push(
          and(isNotNull(comments.hiddenAt), isNull(comments.deletedAt)),
        );
      if (query.state === "published")
        filters.push(
          and(
            isNotNull(comments.publishedAt),
            isNull(comments.hiddenAt),
            isNull(comments.deletedAt),
          ),
        );
      if (query.kind === "lesson")
        filters.push(
          query.target
            ? eq(comments.lessonId, query.target)
            : isNotNull(comments.lessonId),
        );
      if (query.kind === "post")
        filters.push(
          query.target
            ? eq(comments.postId, query.target)
            : isNotNull(comments.postId),
        );
      if (query.q?.trim()) {
        const words = `%${query.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
        filters.push(
          or(
            ilike(comments.body, words),
            sql`exists (select 1 from ${users} where ${users.id} = ${comments.authorId} and (${users.name} ilike ${words} or ${users.email} ilike ${words}))`,
          ),
        );
      }
      // The queue reads oldest first, so what waited longest is on top.
      const oldest = view === "queue";
      const cursor = readCursor(query.cursor);
      if (cursor)
        filters.push(
          oldest
            ? or(
                gt(comments.createdAt, cursor.when),
                and(
                  eq(comments.createdAt, cursor.when),
                  gt(comments.id, cursor.id),
                ),
              )
            : or(
                lt(comments.createdAt, cursor.when),
                and(
                  eq(comments.createdAt, cursor.when),
                  lt(comments.id, cursor.id),
                ),
              ),
        );
      const rows = await db
        .select()
        .from(comments)
        .where(and(...filters))
        .orderBy(
          ...(oldest
            ? [asc(comments.createdAt), asc(comments.id)]
            : [desc(comments.createdAt), desc(comments.id)]),
        )
        .limit(memberCommentLimits.admin + 1);
      const page = rows.slice(0, memberCommentLimits.admin);
      const last = page.at(-1);
      return {
        items: await adminRows(page),
        next: rows.length > page.length && last ? cursorOf(last) : null,
        waiting: await waiting(),
      };
    },

    /** One comment as Admin → Comments shows it, after an action. */
    async adminOne(commentId: string) {
      const [item] = await adminRows([await findComment(commentId)]);
      return item ?? notFound();
    },

    /** An admin's action on a comment; the audit middleware records it. */
    async moderate(commentId: string, action: CommentAction, actorId: string) {
      const row = await findComment(commentId);
      const at = now();
      const set = (values: Partial<typeof comments.$inferInsert>) =>
        db
          .update(comments)
          .set({ ...values, updatedAt: at })
          .where(eq(comments.id, commentId));
      switch (action) {
        case "approve":
          if (!isHeld(row) || row.deletedAt)
            return fail(409, "That comment isn't waiting for approval");
          await set({ heldAt: null, publishedAt: at });
          break;
        case "hide":
          if (row.deletedAt) return fail(409, "That comment was deleted");
          await set({ hiddenAt: row.hiddenAt ?? at, hiddenBy: actorId });
          await resolveReports(commentId, "hidden", actorId);
          break;
        case "unhide":
          if (!row.hiddenAt) return fail(409, "That comment isn't hidden");
          await set({ hiddenAt: null, hiddenBy: null });
          break;
        case "delete":
          if (row.deletedAt)
            return fail(409, "That comment was already deleted");
          await set({ deletedAt: at, deletedBy: actorId, pinnedAt: null });
          await resolveReports(commentId, "deleted", actorId);
          break;
        case "dismiss":
          if (!(await resolveReports(commentId, "dismissed", actorId)))
            return fail(409, "Those reports were already handled");
          break;
        case "pin": {
          if (row.parentId)
            return fail(400, "Only a comment, not a reply, can be pinned");
          if (row.deletedAt || row.hiddenAt || !row.publishedAt)
            return fail(409, "Only a published comment can be pinned");
          // One pinned comment per lesson or post.
          const target = targetOfRow(row);
          await db
            .update(comments)
            .set({ pinnedAt: null })
            .where(
              and(
                targetWhere(target.kind, target.id),
                isNotNull(comments.pinnedAt),
              ),
            );
          await set({ pinnedAt: at });
          break;
        }
        case "unpin":
          await set({ pinnedAt: null });
          break;
      }
      return { id: commentId, action };
    },

    /**
     * Mutes a member everywhere (the community's mute with no space): no
     * comments, posts, replies or reactions for a day, a week or for good.
     */
    async mute(
      userId: string,
      input: { days: number | null; reason: string },
      actorId: string,
    ) {
      if (userId === actorId) return fail(400, "You can't mute yourself");
      const [target] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, userId));
      if (!target) return fail(404, "That account isn't here any more");
      if (target.role === "admin") return fail(409, "Admins can't be muted");
      const at = now();
      const until = input.days
        ? new Date(at.getTime() + input.days * day)
        : null;
      await db.transaction(async (tx) => {
        await tx
          .delete(communityMutes)
          .where(
            and(
              eq(communityMutes.userId, userId),
              isNull(communityMutes.spaceId),
            ),
          );
        await tx.insert(communityMutes).values({
          id: crypto.randomUUID(),
          userId,
          spaceId: null,
          until,
          reason: input.reason,
          byId: actorId,
          createdAt: at,
        });
      });
      return { userId, until: until?.toISOString() ?? null };
    },

    async unmute(userId: string) {
      const gone = await db
        .delete(communityMutes)
        .where(
          and(
            eq(communityMutes.userId, userId),
            isNull(communityMutes.spaceId),
          ),
        )
        .returning({ id: communityMutes.id });
      if (!gone.length) return fail(404, "They aren't muted");
      return { userId };
    },

    /* Email settings, in members' home ----------------------------------- */

    async emailSettings(
      person: NonNullable<CommentPerson>,
    ): Promise<CommentEmailSettings> {
      const [[saved], [writes], sending] = await Promise.all([
        db
          .select({
            replyEmails: communityMemberSettings.replyEmails,
            commentEmails: communityMemberSettings.commentEmails,
          })
          .from(communityMemberSettings)
          .where(eq(communityMemberSettings.userId, person.id)),
        db
          .select({ id: authors.id })
          .from(authors)
          .where(eq(authors.userId, person.id))
          .limit(1),
        mailReady(),
      ]);
      return {
        replyEmails:
          saved?.replyEmails ?? defaultCommunityEmailSettings.replyEmails,
        commentEmails: saved?.commentEmails ?? true,
        writes: !!writes || person.role === "admin",
        sending,
        readOnly: isReadOnly(person.role),
      };
    },

    async saveEmailSettings(
      person: NonNullable<CommentPerson>,
      input: { replyEmails?: boolean; commentEmails?: boolean },
    ) {
      if (isReadOnly(person.role))
        fail(403, "This account can't change its settings");
      const change = Object.fromEntries(
        Object.entries(input).filter(([, value]) => typeof value === "boolean"),
      );
      if (Object.keys(change).length)
        await db
          .insert(communityMemberSettings)
          .values({ userId: person.id, ...change, updatedAt: now() })
          .onConflictDoUpdate({
            target: communityMemberSettings.userId,
            set: { ...change, updatedAt: now() },
          });
    },

    /* Email: replies and comments on what someone teaches or wrote ------- */

    /**
     * Published comments whose emails haven't been looked at, marked as
     * this run's (`emailed_at`), each with whom to tell: the comment it
     * replies to's author (their reply emails on), and the lesson's
     * teachers or the post's authors (their comment emails on), never the
     * commenter. Older than two days is let go.
     */
    async unmailed(limit = 100) {
      const at = now();
      const rows = await db
        .select()
        .from(comments)
        .where(
          and(
            isNull(comments.emailedAt),
            isNotNull(comments.publishedAt),
            gt(comments.publishedAt, new Date(at.getTime() - mailWindow)),
          ),
        )
        .orderBy(asc(comments.publishedAt))
        .limit(limit);
      if (!rows.length) return [];
      const taken = await db
        .update(comments)
        .set({ emailedAt: at })
        .where(
          and(
            inArray(
              comments.id,
              rows.map((row) => row.id),
            ),
            isNull(comments.emailedAt),
          ),
        )
        .returning({ id: comments.id });
      const ours = new Set(taken.map((row) => row.id));
      const live = rows.filter(
        (row) => ours.has(row.id) && !row.deletedAt && !row.hiddenAt,
      );
      const site = await settings();
      const parentIds = [
        ...new Set(live.flatMap((row) => (row.parentId ? [row.parentId] : []))),
      ];
      const parents = new Map(
        (parentIds.length
          ? await db
              .select({
                id: comments.id,
                authorId: comments.authorId,
                deletedAt: comments.deletedAt,
              })
              .from(comments)
              .where(inArray(comments.id, parentIds))
          : []
        ).map((row) => [row.id, row]),
      );
      const targets = new Map<string, Target | null>();
      const out: {
        commentId: string;
        recipientId: string;
        kind: "reply" | "comment";
        commenterId: string;
        body: string;
        target: {
          kind: CommentTargetKind;
          id: string;
          title: string;
          href: string;
        };
      }[] = [];
      for (const row of live) {
        const where = targetOfRow(row);
        const key = `${where.kind}:${where.id}`;
        if (!targets.has(key))
          targets.set(
            key,
            await (where.kind === "lesson"
              ? lessonTarget(where.id, false, site.enabled)
              : postTarget(where.id, site.enabled)
            ).catch(() => null),
          );
        const target = targets.get(key);
        if (!target?.open) continue;
        const told = new Set<string>([row.authorId]);
        const parent = row.parentId ? parents.get(row.parentId) : undefined;
        if (parent && !parent.deletedAt && !told.has(parent.authorId)) {
          told.add(parent.authorId);
          out.push({
            commentId: row.id,
            recipientId: parent.authorId,
            kind: "reply",
            commenterId: row.authorId,
            body: row.body,
            target,
          });
        }
        for (const writer of target.writers)
          if (!told.has(writer)) {
            told.add(writer);
            out.push({
              commentId: row.id,
              recipientId: writer,
              kind: "comment",
              commenterId: row.authorId,
              body: row.body,
              target,
            });
          }
      }
      return out;
    },

    /** Gives a comment back to the next run (its provider was busy). */
    async unmark(commentId: string) {
      await db
        .update(comments)
        .set({ emailedAt: null })
        .where(eq(comments.id, commentId));
    },

    /** Whether someone may still read a lesson's or post's comments: for an email. */
    async reads(
      kind: CommentTargetKind,
      id: string,
      person: NonNullable<CommentPerson>,
    ) {
      return access(kind, id, person).then(
        () => true,
        () => false,
      );
    },

    /* Agents ------------------------------------------------------------- */

    /**
     * What members said on one lesson or post, for an agent drafting an
     * update: published comments as plain text, most helpful first, with
     * which ones ask something.
     */
    async feedback(kind: CommentTargetKind, id: string, days: number) {
      const site = await settings();
      const target =
        kind === "lesson"
          ? await lessonTarget(id, true, site.enabled)
          : await postTarget(id, site.enabled);
      const since = new Date(now().getTime() - days * day);
      const hearts = sql<number>`(select count(*)::int from ${commentReactions} where ${commentReactions.commentId} = ${comments.id})`;
      const rows = await db
        .select({
          id: comments.id,
          parentId: comments.parentId,
          authorId: comments.authorId,
          body: comments.body,
          createdAt: comments.createdAt,
          hearts,
        })
        .from(comments)
        .where(
          and(
            targetWhere(kind, target.id),
            isNotNull(comments.publishedAt),
            isNull(comments.hiddenAt),
            isNull(comments.deletedAt),
            gt(comments.createdAt, since),
          ),
        )
        .orderBy(desc(hearts), asc(comments.createdAt))
        .limit(200);
      const writers = new Set(target.writers);
      return {
        target: { kind, id: target.id, title: target.title, href: target.href },
        comments: rows
          .map((row) => ({
            id: row.id,
            authorId: row.authorId,
            reply: !!row.parentId,
            fromTeacher: writers.has(row.authorId),
            text: communityExcerpt(row.body, 600),
            asks: /\?/.test(row.body),
            hearts: Number(row.hearts),
            createdAt: row.createdAt.toISOString(),
          }))
          .sort((a, b) => b.hearts - a.hearts),
      };
    },
  };
}

export type CommentsService = ReturnType<typeof createComments>;
