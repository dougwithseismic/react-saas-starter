/**
 * Community settings cache, per-request access scopes (`scopeFor`), space
 * readability checks (`readsSpace`), and address resolution (`pageAt`).
 */
import {
  type AccessViewer,
  type CommunitySettings,
  type CommunityView,
  communityAddress,
  communityMuteNote,
  communityPageSlug,
  communitySettingsSchema,
  defaultCommunitySettings,
  everyoneViewer,
  isReadOnly,
  opensCourse,
  readCourseAccess,
  readJoinSettings,
  readSpaceAccess,
  type SpaceAccess,
  type SpaceCourse,
  spaceOpens,
} from "@repo/contracts";
import { and, asc, desc, eq, gt, inArray, isNull, or, schema } from "@repo/db";
import { viewerOf } from "../courses/service.js";
import {
  type CommunityPerson,
  type CommunityRuntime,
  type CommunityScope,
  type CourseRow,
  iso,
  joinGate,
  moderatesIn,
  type SpaceState,
  settingsId,
  settingsTtl,
} from "./shared.js";

const {
  communitySettings,
  communityGroups,
  communitySpaces,
  communityModerators,
  communityMutes,
  communityBans,
  communityJoinRequests,
  courses,
} = schema;

export function createCommunityScope(runtime: CommunityRuntime) {
  const { db, now } = runtime;

  let settingsCache: { at: number; read: Promise<CommunitySettings> } | null =
    null;

  function settings({ fresh = false } = {}): Promise<CommunitySettings> {
    if (!fresh && settingsCache && Date.now() - settingsCache.at < settingsTtl)
      return settingsCache.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({
          path: communitySettings.path,
          escalateHours: communitySettings.escalateHours,
          holdFirstPosts: communitySettings.holdFirstPosts,
          join: communitySettings.join,
        })
        .from(communitySettings)
        .where(eq(communitySettings.id, settingsId))
        .then(([row]) => {
          const { join, ...rest } = row ?? { join: null };
          const read =
            communitySettingsSchema.safeParse(rest).data ??
            defaultCommunitySettings;
          // PRD 124: read apart, so one that can't be read still asks.
          return { ...read, join: readJoinSettings(join) };
        }),
    };
    settingsCache = entry;
    entry.read.catch(() => {
      if (settingsCache === entry) settingsCache = null;
    });
    return entry.read;
  }

  function clearSettingsCache() {
    settingsCache = null;
  }

  function courseFor(
    access: SpaceAccess | null,
    viewer: AccessViewer,
    known: Map<string, CourseRow>,
  ): SpaceCourse | null {
    if (!access || !("course" in access)) return null;
    const row = known.get(access.course);
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      opens: opensCourse(
        { id: row.id, access: readCourseAccess(row.access) },
        viewer,
      ),
    };
  }

  /** PRD 124: someone's requests to join, newest first. */
  function joinRowsOf(userId: string) {
    return db
      .select({
        spaceId: communityJoinRequests.spaceId,
        status: communityJoinRequests.status,
        createdAt: communityJoinRequests.createdAt,
        decidedAt: communityJoinRequests.decidedAt,
      })
      .from(communityJoinRequests)
      .where(eq(communityJoinRequests.userId, userId))
      .orderBy(desc(communityJoinRequests.createdAt));
  }

  async function scopeFor(
    person: CommunityPerson | null,
  ): Promise<CommunityScope> {
    const [found, spaceRows, moderators, groups, bans, mutes, joins, saved] =
      await Promise.all([
        person ? viewerOf(db, person.id) : null,
        db
          .select()
          .from(communitySpaces)
          .orderBy(asc(communitySpaces.position), asc(communitySpaces.name)),
        db.select().from(communityModerators),
        db
          .select({
            id: communityGroups.id,
            position: communityGroups.position,
          })
          .from(communityGroups),
        person
          ? db
              .select({ userId: communityBans.userId })
              .from(communityBans)
              .where(eq(communityBans.userId, person.id))
          : [],
        person
          ? db
              .select()
              .from(communityMutes)
              .where(
                and(
                  eq(communityMutes.userId, person.id),
                  or(
                    isNull(communityMutes.until),
                    gt(communityMutes.until, now()),
                  ),
                ),
              )
          : [],
        person ? joinRowsOf(person.id) : [],
        settings(),
      ]);
    const viewer = found?.viewer ?? everyoneViewer;
    const readOnly = isReadOnly(person?.role);
    // Staff can't be banned or muted; a row left from before they were
    // made an admin counts for nothing.
    const banned = !viewer.staff && bans.length > 0;
    // PRD 124: where they stand with approval (a banned member is told
    // that instead).
    const gate =
      person && !banned
        ? joinGate(
            {
              staff: viewer.staff,
              readOnly,
              moderatesAny: moderators.some((row) => row.userId === person.id),
            },
            saved.join,
            joins,
            now(),
          )
        : null;
    const communityJoin = gate?.community ?? null;
    const courseIds = [
      ...new Set(
        spaceRows.flatMap((row) => {
          const access = readSpaceAccess(row.access);
          return access && "course" in access ? [access.course] : [];
        }),
      ),
    ];
    const courseRows = courseIds.length
      ? await db
          .select({
            id: courses.id,
            title: courses.title,
            access: courses.access,
          })
          .from(courses)
          .where(inArray(courses.id, courseIds))
      : [];
    const known = new Map(courseRows.map((row) => [row.id, row]));
    // Spaces in the order Admin → Community sets: by group, then position.
    const groupOrder = new Map(groups.map((g) => [g.id, g.position]));
    const ordered = [...spaceRows].sort(
      (a, b) =>
        (a.groupId ? (groupOrder.get(a.groupId) ?? 0) + 1 : 0) -
          (b.groupId ? (groupOrder.get(b.groupId) ?? 0) + 1 : 0) ||
        a.position - b.position,
    );
    const spaces = ordered.map((row): SpaceState => {
      const access = readSpaceAccess(row.access);
      const moderator =
        !!person &&
        (viewer.staff || moderatesIn(moderators, person.id, row.id));
      const course = courseFor(access, viewer, known);
      const passes =
        !banned && spaceOpens(access, viewer, { moderator, course });
      // A space's own questions, for someone its rule already lets in.
      const join =
        passes && gate
          ? gate.space(readJoinSettings(row.join), row.id, moderator)
          : null;
      const open = passes && !communityJoin && !join;
      const mute = moderator
        ? undefined
        : mutes.find((each) => !each.spaceId || each.spaceId === row.id);
      return {
        row,
        access,
        courseTitle:
          access && "course" in access
            ? (known.get(access.course)?.title ?? null)
            : null,
        open,
        moderator,
        canPost:
          open &&
          !!person &&
          !readOnly &&
          !mute &&
          (row.type !== "announcements" || moderator),
        muted: mute
          ? communityMuteNote(mute.spaceId ? row.name : null, iso(mute.until))
          : null,
        join,
      };
    });
    return {
      person,
      viewer,
      readOnly,
      spaces,
      byId: new Map(spaces.map((space) => [space.row.id, space])),
      bySlug: new Map(spaces.map((space) => [space.row.slug, space])),
      openIds: spaces
        .filter((space) => space.open)
        .map((space) => space.row.id),
      moderators,
      courses: known,
      banned,
      join: communityJoin,
    };
  }

  /** Whether someone else can read a space now: for whom to notify. */
  async function readsSpace(
    scope: Pick<CommunityScope, "moderators" | "courses">,
    userId: string,
    space: SpaceState,
  ) {
    const [found, [ban], saved] = await Promise.all([
      viewerOf(db, userId),
      db
        .select({ userId: communityBans.userId })
        .from(communityBans)
        .where(eq(communityBans.userId, userId)),
      settings(),
    ]);
    if (!found || (ban && !found.viewer.staff)) return false;
    const moderator =
      found.viewer.staff || moderatesIn(scope.moderators, userId, space.row.id);
    // PRD 124: not yet approved for the community or the space.
    const spaceJoin = readJoinSettings(space.row.join);
    if (saved.join.on || spaceJoin.on) {
      const gate = joinGate(
        {
          staff: found.viewer.staff,
          readOnly: isReadOnly(found.role),
          moderatesAny: scope.moderators.some((row) => row.userId === userId),
        },
        saved.join,
        await joinRowsOf(userId),
        now(),
      );
      if (gate.community || gate.space(spaceJoin, space.row.id, moderator))
        return false;
    }
    return spaceOpens(space.access, found.viewer, {
      moderator,
      course: courseFor(space.access, found.viewer, scope.courses),
    });
  }

  /** What a community address shows, for the site's pages API. */
  async function pageAt(path: string): Promise<{
    slug: string;
    path: string;
    community: { path: string; at: CommunityView };
  } | null> {
    const { path: base } = await settings();
    const at = communityAddress(base, path);
    if (!at) return null;
    const clean = path.replace(/[?#].*$/, "").replace(/\/+$/, "") || "/";
    return {
      slug: communityPageSlug,
      path: clean,
      community: { path: base, at },
    };
  }

  return {
    settings,
    clearSettingsCache,
    scopeFor,
    readsSpace,
    pageAt,
  };
}

export type CommunityScopeHelpers = ReturnType<typeof createCommunityScope>;
