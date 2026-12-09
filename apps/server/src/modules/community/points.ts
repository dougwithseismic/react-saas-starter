/*
 * Points and levels (PRD 102, part C), counted from what happened rather
 * than kept as a running total, so taking something back takes its points
 * with it:
 *
 * - a reaction from someone else on a live post or reply, up to the owner's
 *   cap of one giver's reactions to one member in a UTC day;
 * - a live reply marked as the answer to someone else's live question,
 *   dated when it was marked;
 * - a course finished, once (`first_completed_at`);
 * - an event said "going" to, once it has ended (published, not cancelled);
 * - an admin's corrections.
 *
 * A post or reply counts while it's up: not hidden, deleted or held, and
 * neither is its thread. Free functions over the database, so the course
 * viewer and the paywall viewer can ask for a level too.
 *
 * What posts earned (reactions and answers, the costly part to count) is
 * counted once per member and kept in `community_point_totals`, as counts:
 * the owner's values multiply them when read, so a new value applies to
 * everything already earned without a recount. The community's own writes
 * mark the people they touch stale (`markStale`, `markPostsStale`): a
 * reaction given or taken back, a post or reply hidden, deleted, restored,
 * approved or declined (with its thread's replies), an answer marked or
 * unmarked, and an account deleted (whoever it had reacted to). A row
 * counted with another reaction cap is recounted too, so changing the cap
 * needs no mark. Courses, events and corrections are counted when read:
 * three small indexed counts over rows other modules own, and an event
 * earns once it ends, which no write marks. The 7- and 30-day leaderboards
 * count everything in their window on each request (`countedSql`).
 */
import {
  type CommunityLevels,
  levelProgress,
  type PointBreakdown,
  readCommunityLevels,
} from "@repo/contracts";
import { type Database, eq, type SQL, schema, sql } from "@repo/db";

/** The community's one settings row. */
export const settingsId = "community";

/**
 * A stored row older than this is recounted on its next read, so a change
 * made outside the community's own writes (a script, a sample's removal)
 * can't stay wrong for longer: at most one full count a day.
 */
export const recountAfterMs = 24 * 60 * 60_000;

const noCounts: PointBreakdown = {
  reaction: 0,
  answer: 0,
  course: 0,
  event: 0,
  adjustment: 0,
};

/*
 * The levels are read on most community requests (the viewer's level, each
 * author's badge) and change rarely, so each process keeps them a few
 * seconds; saving them here writes through. Another server sees a change
 * within `keepLevelsMs`.
 */
const keepLevelsMs = 10_000;
const kept = new WeakMap<Database, { at: number; levels: CommunityLevels }>();

/** The owner's levels, or the defaults. */
export async function readLevels(db: Database): Promise<CommunityLevels> {
  const hit = kept.get(db);
  if (hit && Date.now() - hit.at < keepLevelsMs) return hit.levels;
  const [row] = await db
    .select({ levels: schema.communitySettings.levels })
    .from(schema.communitySettings)
    .where(eq(schema.communitySettings.id, settingsId));
  const levels = readCommunityLevels(row?.levels);
  kept.set(db, { at: Date.now(), levels });
  return levels;
}

/** Levels just saved, so this process reads them straight away. */
export function keepLevels(db: Database, levels: CommunityLevels) {
  kept.set(db, { at: Date.now(), levels });
}

/** What each kind earns, as points (counts × the owner's values). */
function breakdownOf(
  counts: PointBreakdown,
  levels: CommunityLevels,
): PointBreakdown {
  return {
    reaction: counts.reaction * levels.points.reaction,
    answer: counts.answer * levels.points.answer,
    course: counts.course * levels.points.course,
    event: counts.event * levels.points.event,
    adjustment: counts.adjustment,
  };
}

const totalOf = (breakdown: PointBreakdown) =>
  breakdown.reaction +
  breakdown.answer +
  breakdown.course +
  breakdown.event +
  breakdown.adjustment;

type Window = {
  /** Only these people (all of them when absent). */
  ids?: readonly string[];
  /** Only what happened since then (all time when absent). */
  since?: Date | null;
  now: Date;
};

/** Whose points: these ids, the ids a subquery picks, or everyone (null). */
type Among = { ids: readonly string[] } | { sub: SQL } | null;

function amongSql(among: Among, column: SQL) {
  if (!among) return sql``;
  return "ids" in among
    ? sql`and ${column} = any(${sql.param([...among.ids])}::text[])`
    : sql`and ${column} in (${among.sub})`;
}

const afterSql = (since: Date | null | undefined) => (column: SQL) =>
  since ? sql`and ${column} >= ${since.toISOString()}::timestamptz` : sql``;

/**
 * CTEs `live`, `reacted`, `reactions` and `answers`: what posts earned, by
 * the member who wrote them (`user_id, n`).
 */
function postKindsSql(cap: number, among: Among, since?: Date | null): SQL {
  const after = afterSql(since);
  // A day's cap is counted over the whole day, so a window starting
  // mid-day ranks that day's reactions from its start.
  const dayStart = since
    ? sql`and r.created_at >= date_trunc('day', ${since.toISOString()}::timestamptz at time zone 'UTC') at time zone 'UTC'`
    : sql``;
  return sql`
    live as (
      select p.id, p.author_id, p.parent_id, p.created_at
      from community_posts p
      left join community_posts t on t.id = p.parent_id
      where p.author_id is not null
        and p.hidden_at is null and p.deleted_at is null and p.held_at is null
        and (p.parent_id is null or (t.hidden_at is null and t.deleted_at is null and t.held_at is null))
        ${amongSql(among, sql`p.author_id`)}
    ),
    reacted as (
      select l.author_id as user_id, r.created_at,
        row_number() over (
          partition by l.author_id, r.user_id, (r.created_at at time zone 'UTC')::date
          order by r.created_at, r.post_id, r.reaction
        ) as n
      from community_reactions r
      join live l on l.id = r.post_id
      where r.user_id <> l.author_id ${dayStart}
    ),
    reactions as (
      select user_id, count(*)::int as n from reacted
      where n <= ${cap} ${after(sql`created_at`)}
      group by user_id
    ),
    answers as (
      select l.author_id as user_id, count(*)::int as n
      from community_posts t
      join live l on l.id = t.answer_id and l.parent_id = t.id
      where t.parent_id is null
        and t.hidden_at is null and t.deleted_at is null and t.held_at is null
        and t.author_id is distinct from l.author_id
        ${after(sql`coalesce(t.answered_at, l.created_at)`)}
      group by 1
    )`;
}

/**
 * CTEs `courses`, `events` and `adjustments` (`user_id, n`): counted from
 * rows the courses and events own, and admins' corrections, on every read.
 */
function otherKindsSql(
  among: Among,
  since: Date | null | undefined,
  now: Date,
) {
  const after = afterSql(since);
  return sql`
    courses as (
      select e.user_id, count(*)::int as n
      from course_enrolments e
      where e.first_completed_at is not null
        ${amongSql(among, sql`e.user_id`)} ${after(sql`e.first_completed_at`)}
      group by 1
    ),
    events as (
      -- A member's answer, or (PRD 147) a registration with their email.
      select v.user_id, count(*)::int as n
      from (
        select r.user_id, r.event_id from community_event_rsvps r
          where r.status = 'going'
        union
        select g.user_id, g.event_id from event_registrations g
          where g.status = 'going' and g.user_id is not null
      ) v
      join community_events ev on ev.id = v.event_id
      where ev.published_at is not null
        and ev.cancelled_at is null
        and ev.ends_at <= ${now.toISOString()}::timestamptz
        ${amongSql(among, sql`v.user_id`)} ${after(sql`ev.ends_at`)}
      group by 1
    ),
    adjustments as (
      select a.user_id, sum(a.points)::int as n
      from community_point_adjustments a
      where true ${amongSql(among, sql`a.user_id`)} ${after(sql`a.created_at`)}
      group by 1
    )`;
}

/** The `counted` CTE over `posted` (`user_id, reaction, answer`) and the other kinds. */
const countedOf = (posted: SQL) => sql`
    counted as (
      select k.user_id,
        coalesce(ps.reaction, 0) as reaction, coalesce(ps.answer, 0) as answer,
        coalesce(c.n, 0) as course, coalesce(ev.n, 0) as event,
        coalesce(ad.n, 0) as adjustment
      from (
        select user_id from ${posted} union select user_id from courses
        union select user_id from events union select user_id from adjustments
      ) k
      left join ${posted} ps on ps.user_id = k.user_id
      left join courses c on c.user_id = k.user_id
      left join events ev on ev.user_id = k.user_id
      left join adjustments ad on ad.user_id = k.user_id
    )`;

/**
 * A `counted` CTE body counted from scratch: one row per person with
 * anything counted, by kind (`user_id, reaction, answer, course, event,
 * adjustment`). For a window (`since`); all-time reads use the stored
 * counts (`countedAllTime`, `standingsOf`).
 */
export function countedSql(levels: CommunityLevels, window: Window): SQL {
  const { ids, since, now } = window;
  const among: Among = ids ? { ids } : null;
  return sql`
    ${postKindsSql(levels.reactionCap, among, since)},
    ${otherKindsSql(among, since, now)},
    posted as (
      select coalesce(r.user_id, an.user_id) as user_id,
        coalesce(r.n, 0) as reaction, coalesce(an.n, 0) as answer
      from reactions r full join answers an on an.user_id = r.user_id
    ),
    ${countedOf(sql`posted`)}`;
}

/** The points expression over a `counted` row, with the owner's values. */
export function pointsSql(levels: CommunityLevels, row = sql`counted`): SQL {
  const { reaction, answer, course, event } = levels.points;
  return sql`(${row}.reaction * ${reaction}::int + ${row}.answer * ${answer}::int + ${row}.course * ${course}::int + ${row}.event * ${event}::int + ${row}.adjustment)`;
}

/* Stored counts ---------------------------------------------------------- */

/**
 * Whether a stored row (`t`) is counted again before it's read: marked,
 * counted with another cap, never counted or older than `recountAfterMs`.
 */
const dueOf = (cap: number, now: Date) => sql`(t.stale
  or t.reaction_cap <> ${cap}::int or t.counted_at is null
  or t.counted_at < ${new Date(now.getTime() - recountAfterMs).toISOString()}::timestamptz)`;

/** The rows an all-members read recounts first. */
const dueSql = (cap: number, now: Date) =>
  sql`select t.user_id from community_point_totals t where ${dueOf(cap, now)}`;

type Earned = { reaction: number; answer: number };

/**
 * Counts what these people's posts earned and keeps it, in one statement.
 * The counts and each row's `version` come from the same snapshot, and the
 * upsert compares that version with the row's latest: a mark that landed
 * while this counted leaves the row stale for the next read. Rows go in id
 * order, so two recounts lock them in the same order. Ids that aren't
 * accounts are skipped. Returns what it counted.
 */
async function recount(
  db: Pick<Database, "execute">,
  cap: number,
  among: { ids: readonly string[] } | { sub: SQL },
  now: Date,
): Promise<Map<string, Earned>> {
  const wanted =
    "ids" in among
      ? sql`select unnest(${sql.param([...among.ids])}::text[])`
      : among.sub;
  const { rows } = await db.execute<Earned & { user_id: string }>(sql`
    with ${postKindsSql(cap, among)},
    wanted as (
      select distinct w.user_id from (${wanted}) as w(user_id)
      join "user" u on u.id = w.user_id
    ),
    seen as (
      select t.user_id, t.version from community_point_totals t
      join wanted w on w.user_id = t.user_id
    )
    insert into community_point_totals as t
      (user_id, reaction, answer, reaction_cap, stale, version, counted_at)
    select w.user_id, coalesce(r.n, 0), coalesce(an.n, 0), ${cap}::int, false,
      coalesce(s.version, 0), ${now.toISOString()}::timestamptz
    from wanted w
    left join reactions r on r.user_id = w.user_id
    left join answers an on an.user_id = w.user_id
    left join seen s on s.user_id = w.user_id
    order by w.user_id
    on conflict (user_id) do update set
      reaction = excluded.reaction, answer = excluded.answer,
      reaction_cap = excluded.reaction_cap, counted_at = excluded.counted_at,
      stale = t.version <> excluded.version
    returning user_id, reaction, answer`);
  return new Map(rows.map(({ user_id, ...earned }) => [user_id, earned]));
}

/**
 * Recounts every row that's due before an all-members read: after the
 * backfill or a change of cap that's everyone, once; after a write, the
 * few it marked; otherwise rows a day old. One process at a time: a second
 * read waits for the first, then finds nothing due.
 */
async function freshenAll(db: Database, cap: number, now: Date) {
  const [due] = (
    await db.execute<{ due: boolean }>(
      sql`select exists (${dueSql(cap, now)}) as due`,
    )
  ).rows;
  if (!due?.due) return;
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('community_point_totals'))`,
    );
    await recount(tx, cap, { sub: dueSql(cap, now) }, now);
  });
}

/**
 * A `counted` CTE body for everyone, all time, shaped like `countedSql`'s,
 * with what posts earned read from the stored counts (recounting those due
 * first). No row means nothing earned from posts.
 */
export async function countedAllTime(
  db: Database,
  levels: CommunityLevels,
  now: Date,
): Promise<SQL> {
  await freshenAll(db, levels.reactionCap, now);
  return sql`
    ${otherKindsSql(null, null, now)},
    stored as (
      select user_id, reaction, answer from community_point_totals
      where reaction <> 0 or answer <> 0
    ),
    ${countedOf(sql`stored`)}`;
}

/**
 * Marks these people's stored counts stale, adding a row for anyone without
 * one, so the next read counts them again. Call it after the write it's
 * for has committed (or in its transaction), never before: a recount
 * between the two would clear it.
 */
export async function markStale(
  db: Pick<Database, "execute">,
  ids: readonly (string | null | undefined)[],
) {
  await markFrom(
    db,
    ids,
    (wanted) => sql`select u.id from "user" u where u.id = any(${wanted})`,
  );
}

/**
 * Marks the authors of these posts or replies and of the replies under
 * them: a thread hidden, deleted, held or brought back takes its replies'
 * reactions and answer with it. As `markStale`, after the write.
 */
export async function markPostsStale(
  db: Pick<Database, "execute">,
  postIds: readonly (string | null | undefined)[],
) {
  await markFrom(
    db,
    postIds,
    (ids) => sql`
      select distinct p.author_id from community_posts p
      where (p.id = any(${ids}) or p.parent_id = any(${ids}))
        and p.author_id is not null`,
  );
}

/** Marks the people `select` picks from these ids, in a steady order. */
async function markFrom(
  db: Pick<Database, "execute">,
  ids: readonly (string | null | undefined)[],
  select: (ids: SQL) => SQL,
) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  await db.execute(sql`
    insert into community_point_totals as t (user_id)
    select id from (${select(sql`${sql.param(wanted)}::text[]`)}) as picked (id)
    order by 1
    on conflict (user_id) do update set stale = true, version = t.version + 1`);
}

/**
 * Deleting an account takes its reactions with it (they cascade), so the
 * people it reacted to are marked once it's gone: found before the
 * deletion (Better Auth's `user.delete.before`), marked after it.
 */
export function pointsOnAccountDeletion(db: Database) {
  const reactedTo = new Map<string, string[]>();
  return {
    async before(userId: string) {
      const { rows } = await db.execute<{ author_id: string }>(sql`
        select distinct p.author_id from community_reactions r
        join community_posts p on p.id = r.post_id
        where r.user_id = ${userId} and p.author_id is not null
          and p.author_id <> ${userId}`);
      reactedTo.set(
        userId,
        rows.map((row) => row.author_id),
      );
    },
    async after(userId: string) {
      const ids = reactedTo.get(userId);
      reactedTo.delete(userId);
      if (ids) await markStale(db, ids);
    },
  };
}

/* Standings -------------------------------------------------------------- */

/** Points, what they came from, the level, its name and the next one. */
export type Standing = ReturnType<typeof levelProgress> & {
  points: number;
  breakdown: PointBreakdown;
};

type StoredRow = PointBreakdown & { user_id: string; due: boolean };

/**
 * Where these people stand, all time; everyone asked for is present. One
 * read of their stored counts and their courses, events and corrections;
 * anyone whose row is stale, counted with another cap, older than
 * `recountAfterMs` or missing is recounted (and kept) first.
 */
export async function standingsOf(
  db: Database,
  ids: readonly string[],
  {
    levels: given,
    now = new Date(),
  }: { levels?: CommunityLevels; now?: Date } = {},
): Promise<Map<string, Standing>> {
  const wanted = [...new Set(ids)];
  const out = new Map<string, Standing>();
  if (!wanted.length) return out;
  const levels = given ?? (await readLevels(db));
  const cap = levels.reactionCap;
  const { rows } = await db.execute<StoredRow>(sql`
    with ${otherKindsSql({ ids: wanted }, null, now)},
    wanted as (select unnest(${sql.param(wanted)}::text[]) as user_id)
    select w.user_id,
      coalesce(t.reaction, 0) as reaction, coalesce(t.answer, 0) as answer,
      coalesce(c.n, 0) as course, coalesce(ev.n, 0) as event,
      coalesce(ad.n, 0) as adjustment,
      -- An id that isn't an account is never counted (recount skips it),
      -- so it isn't due either: it would be recounted on every read.
      ((t.user_id is null or ${dueOf(cap, now)})
        and exists (select 1 from "user" u where u.id = w.user_id)) as due
    from wanted w
    left join community_point_totals t on t.user_id = w.user_id
    left join courses c on c.user_id = w.user_id
    left join events ev on ev.user_id = w.user_id
    left join adjustments ad on ad.user_id = w.user_id`);
  const due = rows.filter((row) => row.due).map((row) => row.user_id);
  const recounted = due.length
    ? await recount(db, cap, { ids: due }, now)
    : new Map<string, Earned>();
  const counts = new Map(
    rows.map(({ user_id, due: _, ...stored }) => [
      user_id,
      { ...stored, ...recounted.get(user_id) },
    ]),
  );
  for (const id of wanted) {
    const breakdown = breakdownOf(counts.get(id) ?? noCounts, levels);
    const points = totalOf(breakdown);
    out.set(id, { points, breakdown, ...levelProgress(points, levels) });
  }
  return out;
}

/** Where one person stands, all time. */
export async function standingOf(
  db: Database,
  userId: string,
  options: { levels?: CommunityLevels; now?: Date } = {},
): Promise<Standing> {
  const standings = await standingsOf(db, [userId], options);
  return standings.get(userId) as Standing;
}

/** One person's community level, 1 to 9. */
export async function levelOfUser(db: Database, userId: string) {
  return (await standingOf(db, userId)).level;
}
