/*
 * Points and levels (PRD 102, part C), counted from what happened rather
 * than kept as a total, so taking something back takes its points with it:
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

/**
 * A `counted` CTE body: one row per person with anything counted, by kind
 * (`user_id, reaction, answer, course, event, adjustment`).
 */
export function countedSql(levels: CommunityLevels, window: Window): SQL {
  const { ids, since, now } = window;
  const among = (column: SQL) =>
    ids ? sql`and ${column} = any(${sql.param([...ids])}::text[])` : sql``;
  const after = (column: SQL) =>
    since ? sql`and ${column} >= ${since.toISOString()}::timestamptz` : sql``;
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
        ${among(sql`p.author_id`)}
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
      where n <= ${levels.reactionCap} ${after(sql`created_at`)}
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
    ),
    courses as (
      select e.user_id, count(*)::int as n
      from course_enrolments e
      where e.first_completed_at is not null
        ${among(sql`e.user_id`)} ${after(sql`e.first_completed_at`)}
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
        ${among(sql`v.user_id`)} ${after(sql`ev.ends_at`)}
      group by 1
    ),
    adjustments as (
      select a.user_id, sum(a.points)::int as n
      from community_point_adjustments a
      where true ${among(sql`a.user_id`)} ${after(sql`a.created_at`)}
      group by 1
    ),
    counted as (
      select k.user_id,
        coalesce(r.n, 0) as reaction, coalesce(an.n, 0) as answer,
        coalesce(c.n, 0) as course, coalesce(ev.n, 0) as event,
        coalesce(ad.n, 0) as adjustment
      from (
        select user_id from reactions union select user_id from answers
        union select user_id from courses union select user_id from events
        union select user_id from adjustments
      ) k
      left join reactions r on r.user_id = k.user_id
      left join answers an on an.user_id = k.user_id
      left join courses c on c.user_id = k.user_id
      left join events ev on ev.user_id = k.user_id
      left join adjustments ad on ad.user_id = k.user_id
    )`;
}

/** The points expression over a `counted` row, with the owner's values. */
export function pointsSql(levels: CommunityLevels, row = sql`counted`): SQL {
  const { reaction, answer, course, event } = levels.points;
  return sql`(${row}.reaction * ${reaction}::int + ${row}.answer * ${answer}::int + ${row}.course * ${course}::int + ${row}.event * ${event}::int + ${row}.adjustment)`;
}

type CountedRow = PointBreakdown & { user_id: string };

/** Each person's counts, by kind; nobody counted is absent. */
async function countsOf(
  db: Database,
  levels: CommunityLevels,
  window: Window,
): Promise<Map<string, PointBreakdown>> {
  if (window.ids && !window.ids.length) return new Map();
  const { rows } = await db.execute<CountedRow>(
    sql`with ${countedSql(levels, window)} select * from counted`,
  );
  return new Map(rows.map(({ user_id, ...counts }) => [user_id, counts]));
}

/** Points, what they came from, the level, its name and the next one. */
export type Standing = ReturnType<typeof levelProgress> & {
  points: number;
  breakdown: PointBreakdown;
};

/** Where these people stand, all time; everyone asked for is present. */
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
  const counts = await countsOf(db, levels, { ids: wanted, now });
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
