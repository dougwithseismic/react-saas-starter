/*
 * Belonging (PRD 102, part C): the member directory, the levels page with
 * the leaderboard, and Admin's levels, points and reaction-ring flags.
 * Points are counted (and what posts earned kept) in points.ts.
 *
 * The directory lists members whose profile shows to members (PRD 101):
 * saved, not hidden, and not banned from the site or the community. A
 * read-only account reads real people masked, as everywhere (PRD 114), and
 * its searches match only the demo's own people.
 */
import { randomUUID } from "node:crypto";
import {
  type AdminMemberPoints,
  type AdminPointsSearch,
  type CommunityDirectory,
  type CommunityDirectoryQuery,
  type CommunityLevels,
  type CommunityLevelsView,
  communityHref,
  communityLevelsSchema,
  courseAccessSchema,
  coursePath,
  directoryFieldFilterPairs,
  directoryJoinedDays,
  directoryPageSize,
  directoryRecentPosts,
  joinLockText,
  type LeaderboardWindow,
  type LevelUnlock,
  leaderboardSize,
  leaderboardWindowDays,
  levelFor,
  type PointAdjustmentInput,
  type PointFlags,
  pointRingDays,
  pointRingMin,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Profiles } from "../members/profiles.js";
import {
  countedAllTime,
  countedSql,
  keepLevels,
  pointsSql,
  readLevels,
  type Standing,
  settingsId,
  standingOf,
  standingsOf,
} from "./points.js";
import { isSamplePost } from "./privacy.js";
import {
  bannedText,
  type Community,
  type CommunityScope,
  letIn,
  titleOf,
} from "./service.js";

const {
  communityModerators,
  communityPointAdjustments: adjustments,
  communityPointReviews: reviews,
  communitySettings,
  courses,
  user: users,
} = schema;

const day = 24 * 60 * 60_000;
const fail = (status: 401 | 403 | 404, message: string) =>
  new HTTPException(status, { message });
const like = (value: string) =>
  `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

type Shown = { name: string; image: string | null; path: string | null };

export function createCommunityBelonging(
  db: Database,
  {
    community,
    profiles,
    now = () => new Date(),
  }: {
    community: Pick<Community, "settings">;
    profiles?: Pick<Profiles, "cards" | "fields">;
    now?: () => Date;
  },
) {
  /** A member who may read the community: signed in, not banned from it. */
  function member(scope: CommunityScope) {
    if (!scope.person) throw fail(401, "Sign in to continue");
    if (scope.banned) throw fail(403, bannedText);
    // PRD 124: not until they're let in, where the community asks first.
    if (scope.join) throw fail(403, joinLockText(scope.join, "community"));
    return scope.person;
  }

  /** How these people show to this viewer: their profile's name and photo. */
  async function shownAs(
    scope: CommunityScope,
    rows: readonly { id: string; name: string; image: string | null }[],
    privacy: Privacy,
  ) {
    const cards = profiles
      ? await profiles.cards(
          rows.map((row) => row.id),
          scope.person
            ? {
                id: scope.person.id,
                role: scope.person.role,
                member: letIn(scope),
              }
            : null,
        )
      : undefined;
    return new Map(
      rows.map((row): [string, Shown] => {
        const card = cards?.get(row.id);
        return [
          row.id,
          {
            name: privacy.name(card?.name ?? row.name, row.id),
            image: privacy.drop(card ? card.avatar : row.image, row.id),
            path: privacy.drop(card?.path ?? null, row.id),
          },
        ];
      }),
    );
  }

  /** What each level opens that this member can see the name of. */
  async function unlocksOf(scope: CommunityScope, path: string) {
    const out = new Map<number, LevelUnlock[]>();
    const add = (level: number, unlock: LevelUnlock) =>
      out.set(level, [...(out.get(level) ?? []), unlock]);
    for (const space of scope.spaces)
      if (space.access && "level" in space.access)
        add(space.access.level, {
          kind: "space",
          name: space.row.name,
          href: communityHref.space(path, space.row.slug),
        });
    const rows = await db
      .select({
        slug: courses.slug,
        title: courses.title,
        access: courses.access,
      })
      .from(courses)
      .where(
        and(
          eq(courses.status, "published"),
          sql`${courses.access} ->> 'level' is not null`,
        ),
      )
      .orderBy(courses.title);
    for (const row of rows) {
      const level = courseAccessSchema.safeParse(row.access).data?.level;
      if (level)
        add(level, {
          kind: "course",
          name: row.title,
          href: coursePath(row.slug),
        });
    }
    return out;
  }

  /** The window's top members, and this one's place in it. */
  async function leaderboard(
    scope: CommunityScope,
    levels: CommunityLevels,
    window: LeaderboardWindow,
    meId: string,
    privacy: Privacy,
  ): Promise<NonNullable<CommunityLevelsView["leaderboard"]>> {
    const at = now();
    const days = leaderboardWindowDays[window];
    const since = days ? new Date(at.getTime() - days * day) : null;
    // All time reads the stored counts; a window counts what's in it.
    const counted = since
      ? countedSql(levels, { since, now: at })
      : await countedAllTime(db, levels, at);
    const { rows } = await db.execute<{
      user_id: string;
      name: string;
      image: string | null;
      points: number;
      rank: number | null;
      n: number | null;
    }>(sql`
      with ${counted},
      scored as (
        select c.user_id, u.name, u.image, ${pointsSql(levels, sql`c`)} as points
        from counted c
        join "user" u on u.id = c.user_id
        where coalesce(u.banned, false) = false
          and not exists (select 1 from community_bans b where b.user_id = c.user_id)
      ),
      ranked as (
        select user_id, points,
          rank() over (order by points desc)::int as rank,
          row_number() over (order by points desc, user_id)::int as n
        from scored where points > 0
      )
      select s.user_id, s.name, s.image, s.points::int as points, r.rank, r.n
      from scored s
      left join ranked r on r.user_id = s.user_id
      where r.n <= ${leaderboardSize} or s.user_id = ${meId}
      order by r.n nulls last`);
    const top = rows.filter(
      (row) => row.n !== null && row.n <= leaderboardSize,
    );
    const [shown, standings] = await Promise.all([
      shownAs(
        scope,
        top.map((row) => ({
          id: row.user_id,
          name: row.name,
          image: row.image,
        })),
        privacy,
      ),
      standingsOf(
        db,
        top.map((row) => row.user_id),
        { levels, now: at },
      ),
    ]);
    const mine = rows.find((row) => row.user_id === meId);
    return {
      window,
      rows: top.map((row) => {
        const person = shown.get(row.user_id);
        return {
          id: row.user_id,
          name: person?.name ?? row.name,
          image: person?.image ?? null,
          path: person?.path ?? null,
          level: standings.get(row.user_id)?.level ?? 1,
          rank: row.rank ?? 0,
          points: row.points,
        };
      }),
      me: {
        rank: mine?.rank ?? null,
        points: mine && mine.rank !== null ? mine.points : 0,
        listed: top.some((row) => row.user_id === meId),
      },
    };
  }

  /** A member's points as an admin reads them, with every correction. */
  async function memberPoints(
    userId: string,
    privacy: Privacy,
  ): Promise<AdminMemberPoints> {
    const by = schema.user;
    const [[person], standing, rows] = await Promise.all([
      db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, userId)),
      standingOf(db, userId, { now: now() }),
      db
        .select({
          id: adjustments.id,
          points: adjustments.points,
          reason: adjustments.reason,
          byId: adjustments.byId,
          byName: by.name,
          at: adjustments.createdAt,
        })
        .from(adjustments)
        .leftJoin(by, eq(by.id, adjustments.byId))
        .where(eq(adjustments.userId, userId))
        .orderBy(desc(adjustments.createdAt))
        .limit(50),
    ]);
    if (!person) throw fail(404, "That member isn't here any more");
    return {
      person: privacy.person(person),
      points: standing.points,
      level: standing.level,
      name: standing.name,
      breakdown: standing.breakdown,
      adjustments: rows.map((row) => ({
        id: row.id,
        points: row.points,
        reason: privacy.text(row.reason, userId),
        by: row.byName ? privacy.name(row.byName, row.byId) : null,
        at: row.at.toISOString(),
      })),
    };
  }

  return {
    /** The member directory: one page of members, filtered. */
    async directory(
      scope: CommunityScope,
      query: CommunityDirectoryQuery,
      privacy: Privacy,
    ): Promise<CommunityDirectory> {
      const me = member(scope);
      const [levels, { path }, asked] = await Promise.all([
        readLevels(db),
        community.settings(),
        profiles?.fields.list() ?? [],
      ]);
      // PRD 124: only fields that aren't private show, or filter.
      const fields = asked.filter((field) => !field.private);
      const shownIds = new Set(fields.map((field) => field.id));
      const at = now();
      const filters: SQL[] = [];
      const words = query.q.trim();
      const place = query.location.trim();
      const answers = directoryFieldFilterPairs(query.field).filter((each) =>
        shownIds.has(each.fieldId),
      );
      if (words)
        filters.push(
          sql`(coalesce(nullif(mp.display_name, ''), u.name) ilike ${like(words)} or mp.handle ilike ${like(words)} or mp.bio ilike ${like(words)}
            or exists (select 1 from member_profile_values v join member_profile_fields f on f.id = v.field_id
              where v.user_id = u.id and f.private = false and f.kind = 'text' and v.value ilike ${like(words)}))`,
        );
      if (place) filters.push(sql`mp.location ilike ${like(place)}`);
      for (const { fieldId, value } of answers)
        filters.push(
          sql`exists (select 1 from member_profile_values v where v.user_id = u.id and v.field_id = ${fieldId} and v.value = ${value})`,
        );
      // A read-only account's search matches only the demo's people.
      if (
        privacy.limitsSearch(
          `${words}${place}${answers.map((each) => each.value).join("")}`,
        )
      )
        filters.push(sql`(${sampleRow(sql`u.id`)} or u.id = ${me.id})`);
      if (query.level && query.level > 1)
        filters.push(
          sql`coalesce(s.points, 0) >= ${levels.thresholds[query.level - 1] ?? 0}`,
        );
      const joinedDays = directoryJoinedDays[query.joined];
      if (joinedDays)
        filters.push(
          sql`u.created_at >= ${new Date(at.getTime() - joinedDays * day).toISOString()}::timestamptz`,
        );
      const { rows } = await db.execute<{
        id: string;
        name: string;
        image: string | null;
        role: string | null;
        created_at: string | Date;
        location: string;
        bio: string;
        points: number;
        total: number;
      }>(sql`
        with ${await countedAllTime(db, levels, at)},
        scored as (
          select c.user_id, ${pointsSql(levels, sql`c`)} as points from counted c
        )
        select u.id, u.name, u.image, u.role, u.created_at, mp.location, mp.bio,
          coalesce(s.points, 0)::int as points, count(*) over ()::int as total
        from member_profiles mp
        join "user" u on u.id = mp.user_id
        left join scored s on s.user_id = u.id
        where mp.visibility in ('members', 'public')
          and coalesce(u.banned, false) = false
          and not exists (select 1 from community_bans b where b.user_id = u.id)
          ${filters.length ? sql`and ${sql.join(filters, sql` and `)}` : sql``}
        order by coalesce(s.points, 0) desc, u.created_at desc, u.id
        limit ${directoryPageSize} offset ${(query.page - 1) * directoryPageSize}`);
      const total = rows[0]?.total ?? 0;
      const ids = rows.map((row) => row.id);
      const [shown, moderators, posts, filled] = await Promise.all([
        shownAs(scope, rows, privacy),
        ids.length
          ? db
              .selectDistinct({ userId: communityModerators.userId })
              .from(communityModerators)
              .where(inArray(communityModerators.userId, ids))
          : [],
        ids.length && scope.openIds.length
          ? db
              .execute<{
                id: string;
                title: string;
                body: string;
                author_id: string;
                slug: string;
              }>(sql`
                select x.id, x.title, x.body, x.author_id, x.slug from (
                  select p.id, p.title, p.body, p.author_id, sp.slug,
                    row_number() over (partition by p.author_id order by p.created_at desc) as n
                  from community_posts p
                  join community_spaces sp on sp.id = p.space_id
                  where p.author_id = any(${sql.param(ids)}::text[])
                    and p.space_id = any(${sql.param(scope.openIds)}::text[])
                    and sp.type <> 'chat'
                    and p.parent_id is null
                    and p.hidden_at is null and p.deleted_at is null and p.held_at is null
                ) x where x.n <= ${directoryRecentPosts}
                order by x.n`)
              .then((result) => result.rows)
          : [],
        profiles?.fields.valuesOf(ids, { fields }),
      ]);
      const moderating = new Set(moderators.map((row) => row.userId));
      return {
        members: rows.map((row) => {
          const person = shown.get(row.id);
          return {
            id: row.id,
            name: person?.name ?? row.name,
            image: person?.image ?? null,
            path: person?.path ?? null,
            level: levelFor(row.points, levels.thresholds),
            location: privacy.text(row.location, row.id),
            bio: privacy.text(row.bio, row.id),
            joinedAt: new Date(row.created_at).toISOString(),
            role:
              row.role === "admin"
                ? "admin"
                : moderating.has(row.id)
                  ? "moderator"
                  : "member",
            posts: posts
              .filter((post) => post.author_id === row.id)
              .map((post) => ({
                title:
                  isSamplePost(post.id) || privacy.shows(row.id)
                    ? titleOf(post)
                    : privacy.text(titleOf(post)),
                href: communityHref.post(path, post.slug, post.id),
              })),
            // The demo sees which fields there are, not real answers.
            fields: (filled?.get(row.id) ?? []).map(
              ({ private: _private, ...field }) => ({
                ...field,
                value: privacy.text(field.value, row.id),
              }),
            ),
          };
        }),
        fields,
        total,
        page: query.page,
        pages: Math.max(1, Math.ceil(total / directoryPageSize)),
      };
    },

    /** The levels page: what each opens, what earns points, the leaderboard. */
    async levels(
      scope: CommunityScope,
      window: LeaderboardWindow,
      privacy: Privacy,
    ): Promise<CommunityLevelsView> {
      const me = member(scope);
      const [levels, { path }] = await Promise.all([
        readLevels(db),
        community.settings(),
      ]);
      const [unlocks, { points, breakdown, ...progress }, board] =
        await Promise.all([
          unlocksOf(scope, path),
          standingOf(db, me.id, { levels, now: now() }),
          levels.leaderboard
            ? leaderboard(scope, levels, window, me.id, privacy)
            : null,
        ]);
      return {
        levels: levels.names.map((name, i) => ({
          level: i + 1,
          name,
          at: levels.thresholds[i] ?? 0,
          unlocks: unlocks.get(i + 1) ?? [],
        })),
        points: levels.points,
        reactionCap: levels.reactionCap,
        me: { points, breakdown, ...progress },
        leaderboard: board,
      };
    },

    /* Admin ---------------------------------------------------------------- */

    adminLevels: () => readLevels(db),

    async saveLevels(input: CommunityLevels): Promise<CommunityLevels> {
      const levels = communityLevelsSchema.parse(input);
      const { path } = await community.settings();
      const at = now();
      await db
        .insert(communitySettings)
        .values({ id: settingsId, path, levels, updatedAt: at })
        .onConflictDoUpdate({
          target: communitySettings.id,
          set: { levels, updatedAt: at },
        });
      keepLevels(db, levels);
      return levels;
    },

    /** Members by name or email with their points; the top ones without a search. */
    async searchPoints(
      q: string,
      privacy: Privacy,
    ): Promise<AdminPointsSearch> {
      const levels = await readLevels(db);
      const at = now();
      const words = q.trim();
      const { rows } = await db.execute<{
        id: string;
        name: string;
        email: string;
      }>(
        words
          ? sql`
              select u.id, u.name, u.email from "user" u
              where (u.name ilike ${like(words)} or u.email ilike ${like(words)})
                ${privacy.limitsSearch(words) ? sql`and ${sampleRow(sql`u.id`)}` : sql``}
              order by u.name, u.id limit 20`
          : sql`
              with ${await countedAllTime(db, levels, at)}
              select u.id, u.name, u.email from counted c
              join "user" u on u.id = c.user_id
              order by ${pointsSql(levels, sql`c`)} desc, u.id limit 20`,
      );
      const standings = await standingsOf(
        db,
        rows.map((row) => row.id),
        { levels, now: at },
      );
      return {
        people: rows.map((row) => {
          const standing = standings.get(row.id) as Standing;
          return {
            ...privacy.person(row),
            points: standing.points,
            level: standing.level,
          };
        }),
      };
    },

    memberPoints,

    /**
     * A member by user id or exact email (agents' tools), or null. A
     * read-only account finds anyone by id, read masked as above, but by
     * email only the demo's own people and itself, as its searches do.
     */
    async findMember(key: string, privacy: Privacy): Promise<string | null> {
      const value = key.trim();
      const byEmail = value.includes("@");
      const [row] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          byEmail
            ? sql`lower(${users.email}) = lower(${value})`
            : eq(users.id, value),
        )
        .limit(1);
      if (!row) return null;
      if (byEmail && privacy.limitsSearch(value) && !privacy.shows(row.id))
        return null;
      return row.id;
    },

    /** An admin's correction: added to or taken from what they've earned. */
    async adjust(
      actorId: string,
      userId: string,
      input: PointAdjustmentInput,
      privacy: Privacy,
    ) {
      const [person] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId));
      if (!person) throw fail(404, "That member isn't here any more");
      await db.insert(adjustments).values({
        id: randomUUID(),
        userId,
        points: input.points,
        reason: input.reason,
        byId: actorId,
        createdAt: now(),
      });
      return memberPoints(userId, privacy);
    },

    /**
     * Pairs who reacted to each other's posts at least `pointRingMin` times
     * each way in the last week, unless an admin dismissed them this week.
     */
    async flags(privacy: Privacy): Promise<PointFlags> {
      const since = new Date(now().getTime() - pointRingDays * day);
      const { rows } = await db.execute<{
        a: string;
        a_name: string;
        b: string;
        b_name: string;
        a_to_b: number;
        b_to_a: number;
      }>(sql`
        with given as (
          select r.user_id as giver, p.author_id as receiver, count(*)::int as n
          from community_reactions r
          join community_posts p on p.id = r.post_id
          where r.created_at >= ${since.toISOString()}::timestamptz
            and p.author_id is not null and r.user_id <> p.author_id
          group by 1, 2
        )
        select g.giver as a, ua.name as a_name, g.receiver as b, ub.name as b_name,
          g.n as a_to_b, back.n as b_to_a
        from given g
        join given back on back.giver = g.receiver and back.receiver = g.giver
        join "user" ua on ua.id = g.giver
        join "user" ub on ub.id = g.receiver
        -- Byte order, as dismissFlag sorts the pair in JavaScript.
        where g.giver collate "C" < g.receiver collate "C"
          and g.n >= ${pointRingMin} and back.n >= ${pointRingMin}
          and not exists (
            select 1 from community_point_reviews v
            where v.user_a = g.giver and v.user_b = g.receiver
              and v.dismissed_at >= ${since.toISOString()}::timestamptz
          )
        order by least(g.n, back.n) desc, g.giver, g.receiver
        limit 20`);
      return {
        flags: rows.map((row) => ({
          a: { id: row.a, name: privacy.name(row.a_name, row.a) },
          b: { id: row.b, name: privacy.name(row.b_name, row.b) },
          aToB: row.a_to_b,
          bToA: row.b_to_a,
        })),
      };
    },

    /** Looked at and fine: the pair stays off the list for a week. */
    async dismissFlag(actorId: string, pair: { a: string; b: string }) {
      const [userA, userB] = [pair.a, pair.b].sort() as [string, string];
      const found = await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, [userA, userB]));
      if (userA === userB || found.length < 2)
        throw fail(404, "Those members aren't here any more");
      const at = now();
      await db
        .insert(reviews)
        .values({ userA, userB, dismissedAt: at, byId: actorId })
        .onConflictDoUpdate({
          target: [reviews.userA, reviews.userB],
          set: { dismissedAt: at, byId: actorId },
        });
    },
  };
}
export type CommunityBelonging = ReturnType<typeof createCommunityBelonging>;
