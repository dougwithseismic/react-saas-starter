import { z } from "zod";
import type { VideoSource } from "./embeds.js";
import { playerTime } from "./podcast.js";

/*
 * Video analytics (PRD 132). Every Video block plays through the site's own
 * player, whatever it wraps (a library video, YouTube or Vimeo), and the
 * player turns what the viewer does into one event shape. Each play of a
 * video on a page is a view: one row, rewritten as it goes, holding how far
 * the viewer got, how long they watched, which parts they watched (and
 * watched again), and where they skipped. Admin → Analytics → Videos and
 * the inline insights on the page read those rows; markers pin notes to
 * points on a video's timeline.
 */

export const videoAnalyticsLimits = {
  /** The timeline's slices: watch counts are kept per hundredth. */
  buckets: 100,
  /** Times one view can count a slice (watching it again and again). */
  slicePlays: 50,
  /** Seeks kept per view; later ones still count towards skips. */
  seeks: 40,
  /** The longest video measured, in seconds (six hours). */
  duration: 6 * 3600,
  /** Markers per video. */
  markers: 50,
  /** A marker's label. */
  label: 80,
  /** A video's title as the page names it. */
  title: 200,
  /** How long a view is kept. */
  retentionDays: 400,
  /** A view's age the server accepts (a tab left open all day). */
  ageMs: 24 * 3600 * 1000,
  /** The depth milestones that fire once per view, in percent. */
  milestones: [25, 50, 75, 90] as const,
  /** Depth at which a view counts as completed, in percent. */
  completedAt: 95,
} as const;

export type VideoMilestone = (typeof videoAnalyticsLimits.milestones)[number];

/** Where a measured video lives: YouTube, Vimeo or the media library. */
export const videoKeyProviders = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  media: "Media library",
} as const;
export type VideoKeyProvider = keyof typeof videoKeyProviders;

const videoKeyPattern =
  /^(?:youtube:[A-Za-z0-9_-]{11}|vimeo:\d{1,12}|media:[0-9a-f]{32})$/;

/** A video's stable key: `youtube:<id>`, `vimeo:<id>` or `media:<id>`. */
export const videoKeySchema = z
  .string()
  .regex(videoKeyPattern, "Not a video key");
export type VideoKey = z.infer<typeof videoKeySchema>;

export const isVideoKey = (value: unknown): value is VideoKey =>
  typeof value === "string" && videoKeyPattern.test(value);

/** The key of a YouTube or Vimeo video, or of a library video by its id. */
export function videoKeyOf(
  video: VideoSource | { provider: "media"; id: string },
): VideoKey | null {
  if (video.provider === "loom") return null;
  const key = `${video.provider}:${video.id}`;
  return isVideoKey(key) ? key : null;
}

/** The provider and id a key names. */
export function videoKeyParts(key: VideoKey) {
  const at = key.indexOf(":");
  return {
    provider: key.slice(0, at) as VideoKeyProvider,
    id: key.slice(at + 1),
  };
}

/** Where a key's video can be watched outside the site, when it can. */
export function videoKeyHref(key: VideoKey) {
  const { provider, id } = videoKeyParts(key);
  if (provider === "youtube") return `https://www.youtube.com/watch?v=${id}`;
  if (provider === "vimeo") return `https://vimeo.com/${id}`;
  return null;
}

/* The event stream --------------------------------------------------- */

/**
 * What the player emits, whatever it wraps. `video.progress` fires once per
 * milestone and `video.completed` once per view; `video.replay` is a play
 * after the video ended.
 */
export const videoEventTypes = [
  "video.started",
  "video.play",
  "video.pause",
  "video.buffering",
  "video.seek",
  "video.progress",
  "video.completed",
  "video.replay",
] as const;
export type VideoEventType = (typeof videoEventTypes)[number];

export type VideoEvent = {
  type: VideoEventType;
  /** The video's key. */
  video: VideoKey;
  /** The view's id: one per play of a video on a page. */
  view: string;
  /** Where the playhead is, in seconds. */
  position: number;
  /** The video's length in seconds; 0 until it's known. */
  duration: number;
  /** The deepest point reached by playing, in percent (never goes back). */
  percentWatched: number;
  /** Seconds of the video played in this view, rewatches included. */
  watchedSeconds: number;
  /** A seek's start and end, in seconds. */
  from?: number;
  to?: number;
  /** A progress event's milestone. */
  milestone?: VideoMilestone;
  /** When it happened, in milliseconds since the epoch. */
  at: number;
};

/* A view, as the browser sends it ------------------------------------ */

export const videoSeekSchema = z.object({
  from: z.number().min(0).max(videoAnalyticsLimits.duration),
  to: z.number().min(0).max(videoAnalyticsLimits.duration),
});
export type VideoSeek = z.infer<typeof videoSeekSchema>;

/**
 * One view's state so far. The browser sends all of it each time (on the
 * first play, every 15 seconds while playing, on pause and end, and when the
 * page is hidden); the server keeps the fullest copy.
 */
export const videoViewIngestSchema = z.object({
  /** The view's id, made by the browser. */
  id: z.string().uuid(),
  video: videoKeySchema,
  /** The page it plays on. */
  path: z.string().min(1).max(300),
  title: z.string().max(videoAnalyticsLimits.title).optional(),
  /** Milliseconds since the view started. */
  age: z.number().int().min(0).max(videoAnalyticsLimits.ageMs),
  duration: z.number().positive().max(videoAnalyticsLimits.duration),
  /** Seconds of the video played, rewatches included. */
  watched: z
    .number()
    .min(0)
    .max(videoAnalyticsLimits.duration * 50),
  /** The deepest point reached by playing, in percent. */
  deepest: z.number().min(0).max(100),
  /** Times each hundredth of the video was played. */
  buckets: z
    .array(z.number().int().min(0).max(videoAnalyticsLimits.slicePlays))
    .length(videoAnalyticsLimits.buckets),
  /** The view's first seeks, back and forward. */
  seeks: z.array(videoSeekSchema).max(videoAnalyticsLimits.seeks),
  /** Forward seeks (skips), all of them, kept or not. */
  skips: z.number().int().min(0).max(10_000).default(0),
  completed: z.boolean(),
});
export type VideoViewIngest = z.infer<typeof videoViewIngestSchema>;

/* Markers ------------------------------------------------------------ */

export const videoMarkerSchema = z.object({
  id: z.string(),
  video: videoKeySchema,
  /** Where on the timeline, in seconds. */
  at: z.number().min(0),
  label: z.string(),
  /** Shown on visitors' timelines too, not only to admins. */
  public: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VideoMarker = z.infer<typeof videoMarkerSchema>;

export const videoMarkerInputSchema = z.object({
  at: z.number().min(0).max(videoAnalyticsLimits.duration),
  label: z.string().trim().min(1).max(videoAnalyticsLimits.label),
  public: z.boolean().default(false),
});
export type VideoMarkerInput = z.infer<typeof videoMarkerInputSchema>;

export const videoMarkerPatchSchema = videoMarkerInputSchema.partial();
export type VideoMarkerPatch = z.infer<typeof videoMarkerPatchSchema>;

/**
 * What a visitor's player gets: the public markers. The most-replayed curve
 * is for admins only (`VideoDetail.replays`).
 */
export const videoTimelineSchema = z.object({
  markers: z.array(
    z.object({ id: z.string(), at: z.number(), label: z.string() }),
  ),
});
export type VideoTimeline = z.infer<typeof videoTimelineSchema>;

/* What admins read --------------------------------------------------- */

/** The window, 7, 30 or 90 days, as a query string; anything else is 30. */
export const videoQuerySchema = z.object({
  days: z.string().max(3).optional(),
});

/** One video's window, and a page to narrow its numbers to. */
export const videoDetailQuerySchema = videoQuerySchema.extend({
  path: z.string().min(1).max(300).startsWith("/").optional(),
});

export const videoSummarySchema = z.object({
  video: videoKeySchema,
  provider: z.enum(
    Object.keys(videoKeyProviders) as [VideoKeyProvider, ...VideoKeyProvider[]],
  ),
  title: z.string().nullable(),
  /** The page it played on most recently. */
  path: z.string().nullable(),
  /** Its length as the last view measured it, in seconds. */
  duration: z.number().nullable(),
  /** Plays, one per view. */
  views: z.number(),
  /** Distinct visitors. */
  viewers: z.number(),
  /** Mean seconds played per view. */
  averageWatched: z.number(),
  /** Mean share of the video seen at least once per view, 0 to 1. */
  averageCoverage: z.number(),
  /** Mean deepest point reached, 0 to 1. */
  averageDepth: z.number(),
  /** Share of views completed, 0 to 1. */
  completion: z.number(),
  /** Share of views that skipped forward at least once, 0 to 1. */
  skipRate: z.number(),
  lastViewedAt: z.string().nullable(),
});
export type VideoSummary = z.infer<typeof videoSummarySchema>;

export const videoListSchema = z.object({
  days: z.number(),
  videos: z.array(videoSummarySchema),
});
export type VideoList = z.infer<typeof videoListSchema>;

export const videoDetailSchema = z.object({
  days: z.number(),
  /** The page the numbers and curves are for, or null for every page. */
  path: z.string().nullable(),
  summary: videoSummarySchema,
  /** Share of views that watched each hundredth, 0 to 1 (audience retention). */
  retention: z.array(z.number()),
  /**
   * Rewatches of each hundredth per view: its plays beyond each view's
   * first, so a part nobody went back to is 0 (the most-replayed curve).
   */
  replays: z.array(z.number()),
  /** Share of views that skipped over each hundredth, 0 to 1. */
  skipped: z.array(z.number()),
  /** Share of views reaching each milestone, and completing. */
  milestones: z.array(z.object({ percent: z.number(), share: z.number() })),
  /**
   * Where the most views stop, worst first: the share of the views that
   * didn't finish whose furthest point is around there. A skip isn't a stop.
   */
  drops: z.array(
    z.object({ at: z.number(), percent: z.number(), fall: z.number() }),
  ),
  /** The most-replayed stretch: where it starts and ends, in seconds. */
  peak: z.object({ from: z.number(), to: z.number() }).nullable(),
  /** The pages it played on, by views (every page, whatever `path` is). */
  pages: z.array(z.object({ path: z.string(), views: z.number() })),
  markers: z.array(videoMarkerSchema),
});
export type VideoDetail = z.infer<typeof videoDetailSchema>;

/* The arithmetic, shared by the browser and the server ---------------- */

const { buckets: sliceCount } = videoAnalyticsLimits;

/** An empty set of slice counts. */
export const emptyBuckets = () => new Array<number>(sliceCount).fill(0);

/** The slice a position falls in. */
export function bucketAt(position: number, duration: number) {
  if (!(duration > 0)) return 0;
  const index = Math.floor((position / duration) * sliceCount);
  return Math.max(0, Math.min(sliceCount - 1, index));
}

/**
 * Adds one play of the stretch from `from` to `to` seconds: each slice it
 * covers enough of (half the slice, or two seconds of a long one) counts
 * once more, so a playhead that brushes a slice's edge doesn't count it.
 */
export function addStretch(
  buckets: number[],
  from: number,
  to: number,
  duration: number,
) {
  if (!(duration > 0) || !(to > from)) return buckets;
  const width = duration / sliceCount;
  const enough = Math.min(width / 2, 2);
  const first = bucketAt(from, duration);
  const last = bucketAt(Math.min(to, duration) - 1e-9, duration);
  for (let index = first; index <= last; index++) {
    const start = index * width;
    const overlap = Math.min(to, start + width) - Math.max(from, start);
    if (overlap >= enough - 1e-9)
      buckets[index] = Math.min(
        videoAnalyticsLimits.slicePlays,
        (buckets[index] ?? 0) + 1,
      );
  }
  return buckets;
}

/** The share of slices played at least once, 0 to 1. */
export function coverageOf(buckets: readonly number[]) {
  if (!buckets.length) return 0;
  return buckets.filter((count) => count > 0).length / buckets.length;
}

/** The milestones a depth (in percent) has reached. */
export function milestonesReached(depth: number) {
  return videoAnalyticsLimits.milestones.filter((at) => depth >= at);
}

/**
 * Where views stop most, worst first: `exits` is the share of all views
 * that stopped in each hundredth without finishing (their furthest point).
 * A drop is a hundredth with its neighbours, at least 2% of views. A view
 * that skips ahead isn't counted where it jumped from, unlike a dip in
 * retention.
 */
export function exitDrops(
  exits: readonly number[],
  duration: number,
  count = 3,
) {
  // Each hundredth with the ones either side, so stops spread over a
  // few seconds count as one drop.
  const around = (index: number) =>
    (exits[index - 1] ?? 0) + (exits[index] ?? 0) + (exits[index + 1] ?? 0);
  const falls: { index: number; fall: number }[] = [];
  for (let index = 0; index < exits.length; index++) {
    const fall = around(index);
    if ((exits[index] ?? 0) > 0 && fall >= 0.02) falls.push({ index, fall });
  }
  falls.sort((a, b) => b.fall - a.fall || a.index - b.index);
  const picked: typeof falls = [];
  for (const fall of falls) {
    // One per stretch: neighbours of a picked drop share its stops.
    if (picked.some((each) => Math.abs(each.index - fall.index) < 3)) continue;
    picked.push(fall);
    if (picked.length === count) break;
  }
  return picked.map(({ index, fall }) => ({
    at: (index / exits.length) * duration,
    percent: index,
    fall: Math.round(fall * 1000) / 1000,
  }));
}

/**
 * The most-replayed stretch: the run of slices around the rewatch curve's
 * top that stay within 85% of it, or null when under 2% of views went back
 * to any part, or no part stands out.
 */
export function replayPeak(replays: readonly number[], duration: number) {
  if (!replays.length || !(duration > 0)) return null;
  let top = 0;
  for (let index = 1; index < replays.length; index++)
    if ((replays[index] ?? 0) > (replays[top] ?? 0)) top = index;
  const height = replays[top] ?? 0;
  const mean = replays.reduce((sum, each) => sum + each, 0) / replays.length;
  if (height < 0.02 || height < mean * 1.25) return null;
  let start = top;
  let end = top;
  while (start > 0 && (replays[start - 1] ?? 0) >= height * 0.85) start--;
  while (end < replays.length - 1 && (replays[end + 1] ?? 0) >= height * 0.85)
    end++;
  const width = duration / replays.length;
  return {
    from: Math.round(start * width * 10) / 10,
    to: Math.round((end + 1) * width * 10) / 10,
  };
}

/**
 * A curve scaled so its top is 1, for drawing (all zeros stays zeros). With
 * a `floor`, a top under it is drawn at its share of the floor, so a little
 * rewatching doesn't look like a lot.
 */
export function normaliseCurve(curve: readonly number[], floor = 0) {
  const top = Math.max(0, floor, ...curve);
  return top > 0 ? curve.map((each) => each / top) : curve.map(() => 0);
}

/** Seconds as m:ss or h:mm:ss: the podcast player's clock. */
export const videoClock = playerTime;
