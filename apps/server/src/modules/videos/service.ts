/*
 * Video analytics (PRD 132). The site's player sends each view's state as
 * it goes (`recordView`); a view is one row, rewritten with the fullest
 * copy, by the first-party visitor cookie alone. Admins read a summary per
 * video (`list`) and one video's curves (`detail`): who watched each
 * hundredth (retention), how often (replays) and who skipped over it.
 * Markers pin notes to points on a video's timeline; only the public ones
 * go to visitors' players (`timeline`): the curves stay with admins.
 */
import {
  coverageOf,
  emptyBuckets,
  exitDrops,
  replayPeak,
  type VideoDetail,
  type VideoKey,
  type VideoList,
  type VideoMarker,
  type VideoMarkerInput,
  type VideoMarkerPatch,
  type VideoMilestone,
  type VideoSummary,
  type VideoTimeline,
  type VideoViewIngest,
  videoAnalyticsLimits,
  videoKeyParts,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  lt,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { windowDays } from "../analytics/metrics.js";

const { buckets: sliceCount } = videoAnalyticsLimits;

export class VideoMarkersFull extends Error {
  constructor() {
    super(
      `A video can have up to ${videoAnalyticsLimits.markers} markers. Delete one to add another.`,
    );
  }
}

type SummaryRow = {
  video: string;
  title: string | null;
  path: string | null;
  duration: number | null;
  views: number;
  viewers: number;
  averageWatched: number;
  averageCoverage: number;
  averageDepth: number;
  completion: number;
  skipRate: number;
  lastViewedAt: Date | string | null;
};

const iso = (value: Date | string | null) =>
  value === null ? null : new Date(value).toISOString();

const round = (value: number, places = 4) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

function summaryOf(row: SummaryRow): VideoSummary {
  const key = row.video as VideoKey;
  return {
    video: key,
    provider: videoKeyParts(key).provider,
    title: row.title,
    path: row.path,
    duration: row.duration === null ? null : Number(row.duration),
    views: Number(row.views),
    viewers: Number(row.viewers),
    averageWatched: round(Number(row.averageWatched ?? 0), 2),
    averageCoverage: round(Number(row.averageCoverage ?? 0)),
    averageDepth: round(Number(row.averageDepth ?? 0)),
    completion: round(Number(row.completion ?? 0)),
    skipRate: round(Number(row.skipRate ?? 0)),
    lastViewedAt: iso(row.lastViewedAt),
  };
}

function markerOf(row: typeof schema.videoMarkers.$inferSelect): VideoMarker {
  return {
    id: row.id,
    video: row.videoKey as VideoKey,
    at: row.at,
    label: row.label,
    public: row.public,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// The per-view aggregates every summary shares, over `v` (video_views).
const aggregates = sql`
  count(*)::int as "views",
  count(distinct v.visitor_id)::int as "viewers",
  coalesce(avg(v.watched), 0)::float8 as "averageWatched",
  coalesce(avg(v.coverage), 0)::float8 as "averageCoverage",
  coalesce(avg(v.deepest) / 100, 0)::float8 as "averageDepth",
  coalesce(avg(v.completed::int), 0)::float8 as "completion",
  coalesce(avg((v.skips > 0)::int), 0)::float8 as "skipRate",
  max(v.updated_at) as "lastViewedAt"`;

// The views that reached each depth milestone, as m25, m50 and so on.
const reached = sql.join(
  videoAnalyticsLimits.milestones.map(
    (percent) =>
      sql`count(*) filter (where v.deepest >= ${percent})::int as ${sql.identifier(`m${percent}`)}`,
  ),
  sql`, `,
);
type Reached = { [K in VideoMilestone as `m${K}`]: number };

// The hundredth a time in a view (seconds, as SQL) falls in, as
// `bucketAt` reads it.
const sliceOf = (seconds: SQL) =>
  sql`least(greatest(floor(${seconds} / v.duration * ${sliceCount})::int, 0), ${sliceCount - 1})`;

export function createVideos(db: Database, options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date());

  async function rows<T extends Record<string, unknown>>(query: SQL) {
    return (await db.execute<T>(query)).rows;
  }

  /** The start of the window's first UTC day. */
  const since = (days: number) =>
    new Date(`${windowDays(days, now())[0]}T00:00:00Z`);

  /** The video's row, made when it's missing (a marker before any view). */
  async function ensureVideo(key: VideoKey) {
    await db
      .insert(schema.videos)
      .values({ key, firstSeenAt: now(), lastSeenAt: now() })
      .onConflictDoNothing();
  }

  /**
   * Per hundredth, over the views in `scope`: the views that watched it,
   * its plays, the views that skipped over it (a forward seek jumps the
   * slices between the one it left and the one it landed in), and the
   * views that stopped there without finishing (their furthest point).
   */
  async function curves(scope: SQL) {
    const [slices, skipRows, stopRows] = await Promise.all([
      rows<{ slice: number; watched: number; plays: number }>(sql`
        select (u.ordinality - 1)::int as "slice",
          count(*) filter (where u.count > 0)::int as "watched",
          coalesce(sum(u.count), 0)::int as "plays"
        from video_views v, unnest(v.buckets) with ordinality as u(count, ordinality)
        where ${scope}
        group by u.ordinality`),
      rows<{ slice: number; views: number }>(sql`
        select s.slice::int as "slice", count(distinct v.id)::int as "views"
        from video_views v
          cross join lateral jsonb_array_elements(v.seeks) as e(seek)
          cross join lateral generate_series(
            ${sliceOf(sql`(e.seek->>'from')::float8`)} + 1,
            ${sliceOf(sql`(e.seek->>'to')::float8`)} - 1
          ) as s(slice)
        where ${scope} and v.skips > 0 and v.duration > 0
          and (e.seek->>'to')::float8 > (e.seek->>'from')::float8
        group by s.slice`),
      rows<{ slice: number; views: number }>(sql`
        select least(floor(v.deepest)::int, ${sliceCount - 1}) as "slice",
          count(*)::int as "views"
        from video_views v
        where ${scope} and not v.completed
        group by 1`),
    ]);
    const watched = emptyBuckets();
    const plays = emptyBuckets();
    for (const row of slices) {
      if (row.slice < 0 || row.slice >= sliceCount) continue;
      watched[row.slice] = Number(row.watched);
      plays[row.slice] = Number(row.plays);
    }
    const perSlice = (found: { slice: number; views: number }[]) => {
      const counts = emptyBuckets();
      for (const row of found)
        if (row.slice >= 0 && row.slice < sliceCount)
          counts[row.slice] = Number(row.views);
      return counts;
    };
    return {
      watched,
      plays,
      skippedViews: perSlice(skipRows),
      stops: perSlice(stopRows),
    };
  }

  async function markersOf(key: VideoKey) {
    const found = await db
      .select()
      .from(schema.videoMarkers)
      .where(eq(schema.videoMarkers.videoKey, key))
      .orderBy(asc(schema.videoMarkers.at), asc(schema.videoMarkers.createdAt));
    return found.map(markerOf);
  }

  return {
    /**
     * Keeps a view's latest state. A view is written only by the visitor
     * who started it, for the video it started on; the fullest copy wins,
     * so a late or repeated send never takes anything back.
     */
    async recordView(
      input: VideoViewIngest,
      who: { visitorId: string; device: string },
    ) {
      const at = now();
      const duration = input.duration;
      const watched = Math.min(
        input.watched,
        duration * videoAnalyticsLimits.slicePlays,
      );
      const buckets = input.buckets.slice(0, sliceCount);
      const coverage = coverageOf(buckets);
      const title = input.title?.trim() || null;
      await db
        .insert(schema.videos)
        .values({
          key: input.video,
          title,
          duration,
          path: input.path,
          firstSeenAt: at,
          lastSeenAt: at,
        })
        .onConflictDoUpdate({
          target: schema.videos.key,
          set: {
            title: sql`coalesce(excluded.title, ${schema.videos.title})`,
            duration: sql`excluded.duration`,
            path: sql`excluded.path`,
            lastSeenAt: sql`excluded.last_seen_at`,
          },
          // Every send would rewrite the one row each video has: only a
          // change, or an hour gone by, does.
          setWhere: sql`coalesce(excluded.title, ${schema.videos.title}) is distinct from ${schema.videos.title}
            or excluded.duration is distinct from ${schema.videos.duration}
            or excluded.path is distinct from ${schema.videos.path}
            or ${schema.videos.lastSeenAt} < excluded.last_seen_at - interval '1 hour'`,
        });
      const stored = schema.videoViews;
      const fuller = sql`excluded.watched >= ${stored.watched}`;
      await db
        .insert(stored)
        .values({
          id: input.id,
          videoKey: input.video,
          visitorId: who.visitorId,
          path: input.path,
          device: who.device,
          duration,
          watched,
          deepest: input.deepest,
          coverage,
          buckets,
          seeks: input.seeks,
          skips: input.skips,
          completed: input.completed,
          startedAt: new Date(at.getTime() - input.age),
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: stored.id,
          set: {
            watched: sql`greatest(${stored.watched}, excluded.watched)`,
            deepest: sql`greatest(${stored.deepest}, excluded.deepest)`,
            buckets: sql`case when ${fuller} then excluded.buckets else ${stored.buckets} end`,
            seeks: sql`case when ${fuller} then excluded.seeks else ${stored.seeks} end`,
            coverage: sql`case when ${fuller} then excluded.coverage else ${stored.coverage} end`,
            skips: sql`greatest(${stored.skips}, excluded.skips)`,
            completed: sql`${stored.completed} or excluded.completed`,
            duration: sql`excluded.duration`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql`${stored.visitorId} = excluded.visitor_id and ${stored.videoKey} = excluded.video_key`,
        });
    },

    /** Every video viewed in the window, most viewed first. */
    async list(days: number): Promise<VideoList> {
      const from = since(days);
      const found = await rows<SummaryRow>(sql`
        select v.video_key as "video", vd.title, vd.path, vd.duration,
          ${aggregates}
        from video_views v join videos vd on vd.key = v.video_key
        where v.started_at >= ${from}
        group by v.video_key, vd.title, vd.path, vd.duration
        order by "views" desc, v.video_key
        limit 200`);
      return { days, videos: found.map(summaryOf) };
    },

    /**
     * One video over the window: its summary, curves, milestones, where
     * views stop most, the most-replayed stretch, pages and markers. With a
     * `path`, the numbers and curves are that page's views only; the pages
     * and markers are always the video's. A video with no views
     * (or none yet measured) answers with zeros, so markers can go on first.
     */
    async detail(
      key: VideoKey,
      days: number,
      path: string | null = null,
    ): Promise<VideoDetail> {
      const from = since(days);
      const scope = sql`v.video_key = ${key} and v.started_at >= ${from}${path ? sql` and v.path = ${path}` : sql``}`;
      // An aggregate with no grouping is always one row, with or without
      // views; the video's own row may not exist yet.
      const [[counted], curve, pages, markers] = await Promise.all([
        rows<Omit<SummaryRow, "video"> & Reached>(sql`
          select vd.title, vd.path, vd.duration, c.*
          from (
            select ${aggregates}, ${reached} from video_views v where ${scope}
          ) c
          left join videos vd on vd.key = ${key}`),
        curves(scope),
        rows<{ path: string; views: number }>(sql`
          select v.path, count(*)::int as "views" from video_views v
          where v.video_key = ${key} and v.started_at >= ${from}
          group by v.path order by "views" desc, v.path limit 10`),
        markersOf(key),
      ]);
      if (!counted) throw new Error("The video's numbers didn't load");
      const head = summaryOf({ ...counted, video: key });
      const views = head.views;
      const share = (count: number) => (views ? round(count / views) : 0);
      const retention = curve.watched.map(share);
      // Plays beyond each view's first: what was watched again.
      const replays = curve.plays.map((plays, slice) =>
        views
          ? round(Math.max(0, plays - (curve.watched[slice] ?? 0)) / views)
          : 0,
      );
      const skipped = curve.skippedViews.map(share);
      const milestones = [
        ...videoAnalyticsLimits.milestones.map((percent) => ({
          percent,
          share: share(Number(counted[`m${percent}`])),
        })),
        // Finishing is the completion rate.
        { percent: 100, share: head.completion },
      ];
      const duration = head.duration ?? 0;
      return {
        days,
        path,
        summary: head,
        retention,
        replays,
        skipped,
        milestones,
        drops: views ? exitDrops(curve.stops.map(share), duration) : [],
        peak: views ? replayPeak(replays, duration) : null,
        pages: pages.map((page) => ({
          path: page.path,
          views: Number(page.views),
        })),
        markers,
      };
    },

    /** What a visitor's player draws: the video's public markers. */
    async timeline(key: VideoKey): Promise<VideoTimeline> {
      const markers = await db
        .select({
          id: schema.videoMarkers.id,
          at: schema.videoMarkers.at,
          label: schema.videoMarkers.label,
        })
        .from(schema.videoMarkers)
        .where(
          and(
            eq(schema.videoMarkers.videoKey, key),
            eq(schema.videoMarkers.public, true),
          ),
        )
        .orderBy(asc(schema.videoMarkers.at));
      return { markers };
    },

    markers: {
      /** Adds a marker; refused past the cap with VideoMarkersFull. */
      async create(
        key: VideoKey,
        input: VideoMarkerInput,
        userId: string | null,
      ): Promise<VideoMarker> {
        await ensureVideo(key);
        return db.transaction(async (tx) => {
          // One writer at a time per video, so the cap holds.
          await tx.execute(
            sql`select key from videos where key = ${key} for update`,
          );
          const [counted] = (
            await tx.execute<{ total: number }>(sql`
              select count(*)::int as "total" from video_markers
              where video_key = ${key}`)
          ).rows;
          if (Number(counted?.total ?? 0) >= videoAnalyticsLimits.markers)
            throw new VideoMarkersFull();
          const at = now();
          const [row] = await tx
            .insert(schema.videoMarkers)
            .values({
              id: crypto.randomUUID(),
              videoKey: key,
              at: input.at,
              label: input.label.trim(),
              public: input.public ?? false,
              createdBy: userId,
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (!row) throw new Error("The marker wasn't saved");
          return markerOf(row);
        });
      },

      /** Changes a marker; null when there's no such marker. */
      async update(
        id: string,
        patch: VideoMarkerPatch,
      ): Promise<VideoMarker | null> {
        const set: Partial<typeof schema.videoMarkers.$inferInsert> = {
          updatedAt: now(),
        };
        if (patch.at !== undefined) set.at = patch.at;
        if (patch.label !== undefined) set.label = patch.label.trim();
        if (patch.public !== undefined) set.public = patch.public;
        const [row] = await db
          .update(schema.videoMarkers)
          .set(set)
          .where(eq(schema.videoMarkers.id, id))
          .returning();
        return row ? markerOf(row) : null;
      },

      /** Deletes a marker; false when there was none. */
      async remove(id: string) {
        const gone = await db
          .delete(schema.videoMarkers)
          .where(eq(schema.videoMarkers.id, id))
          .returning({ id: schema.videoMarkers.id });
        return gone.length > 0;
      },
    },

    /** Deletes views that started before `before`. */
    async prune(
      before = new Date(
        now().getTime() - videoAnalyticsLimits.retentionDays * 86_400_000,
      ),
    ) {
      await db
        .delete(schema.videoViews)
        .where(lt(schema.videoViews.startedAt, before));
    },
  };
}

export type Videos = ReturnType<typeof createVideos>;
