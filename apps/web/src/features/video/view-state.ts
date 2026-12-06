/*
 * One view of a video (PRD 132), as a state machine fed what the media does:
 * plays, pauses, time updates, buffering and its end. It knows nothing of
 * the DOM, so the same rules hold for a library video, YouTube and Vimeo.
 *
 * Seeks are read from the playhead itself: a jump the clock and the speed
 * can't explain is a seek, from where it was to where it is, whether the
 * video was playing or paused. Each stretch played without a jump is kept;
 * the timeline's hundredths count each stretch that covers them, so
 * watching a part again counts it again, and skipping never does.
 *
 * Depth is the furthest point reached by playing, never by seeking alone,
 * and never goes back: milestones (25, 50, 75, 90%) fire once each, and
 * the view completes at 95% or at the end.
 */
import {
  addStretch,
  emptyBuckets,
  milestonesReached,
  type VideoEvent,
  type VideoEventType,
  type VideoKey,
  type VideoMilestone,
  type VideoSeek,
  type VideoViewIngest,
  videoAnalyticsLimits,
} from "@repo/contracts";

/** How far ahead of the clock the playhead may run before it's a seek. */
const slack = 1.5;
/** A backward step this small is the player correcting itself, not a seek. */
const jitter = 0.35;
/** Stretches kept per view; older ones merge into one total. */
const maxStretches = 2000;

export type ViewStateOptions = {
  video: VideoKey;
  /** The view's id; a random one by default. */
  id?: string;
  now?: () => number;
  emit?: (event: VideoEvent) => void;
};

export class ViewState {
  readonly id: string;
  readonly video: VideoKey;
  readonly startedAt: number;
  duration = 0;
  /** Seconds, the furthest point reached by playing. */
  deepest = 0;
  started = false;
  completed = false;
  ended = false;
  seeks: VideoSeek[] = [];
  skips = 0;
  private readonly fired = new Set<VideoMilestone>();
  private stretches: [number, number][] = [];
  /** Seconds played in stretches merged away. */
  private mergedSeconds = 0;
  private mergedBuckets = emptyBuckets();
  /** The playhead as last heard. */
  private here: number | null = null;
  /** Where the stretch playing now began, or null while stopped. */
  private from: number | null = null;
  private heardAt = 0;
  private readonly now: () => number;
  private readonly emit: (event: VideoEvent) => void;

  constructor(options: ViewStateOptions) {
    this.video = options.video;
    this.id = options.id ?? crypto.randomUUID();
    this.now = options.now ?? Date.now;
    this.emit = options.emit ?? (() => {});
    this.startedAt = this.now();
  }

  /** Whether it's playing, as far as this view knows. */
  get playing() {
    return this.from !== null;
  }

  /** The depth in percent, 0 until the length is known. */
  get percentWatched() {
    if (!(this.duration > 0)) return 0;
    return Math.min(100, (this.deepest / this.duration) * 100);
  }

  /** Seconds played so far, the stretch playing now included. */
  get watchedSeconds() {
    let total = this.mergedSeconds;
    for (const [from, to] of this.stretches) total += to - from;
    if (this.from !== null && this.here !== null)
      total += Math.max(0, this.here - this.from);
    return total;
  }

  setDuration(duration: number) {
    if (!(duration > 0) || !Number.isFinite(duration)) return;
    this.duration = Math.min(duration, videoAnalyticsLimits.duration);
    this.check();
  }

  play(position: number) {
    // A play after the end starts it again: not a seek back.
    if (this.ended || this.here === null) this.here = position;
    else if (this.from === null) this.time(position, 1);
    if (!this.started) {
      this.started = true;
      this.send("video.started");
    } else if (this.ended) this.send("video.replay");
    this.ended = false;
    if (this.from === null) this.from = this.here ?? position;
    this.heardAt = this.now();
    this.send("video.play");
  }

  pause(position: number) {
    if (!this.started) return;
    this.time(position, 1);
    this.close();
    this.send("video.pause");
  }

  buffering() {
    if (this.started) this.send("video.buffering");
  }

  finish(position?: number) {
    if (!this.started) return;
    const end = position ?? (this.duration || this.here || 0);
    if (this.from !== null) this.time(end, 1);
    this.close();
    if (this.duration > 0 && end >= this.duration - 1)
      this.deepest = Math.max(this.deepest, this.duration);
    this.ended = true;
    this.check(true);
  }

  /** The playhead moved (or was heard again): extends the stretch or reads a seek. */
  time(position: number, rate: number) {
    if (!Number.isFinite(position)) return;
    const now = this.now();
    // Before the first play, wherever it sits is where it starts.
    if (this.here === null || !this.started) {
      this.here = position;
      this.heardAt = now;
      return;
    }
    const delta = position - this.here;
    const allowed =
      this.from !== null
        ? (Math.max(0, now - this.heardAt) / 1000) * Math.max(rate, 0.1) + slack
        : jitter;
    this.heardAt = now;
    if (delta >= -jitter && delta <= allowed) {
      if (this.from !== null && delta > 0) {
        this.here = position;
        if (position > this.deepest) this.deepest = position;
        this.check();
      }
      return;
    }
    // A jump: the stretch so far ends where the playhead was.
    const from = this.here;
    const playing = this.from !== null;
    this.close();
    this.here = position;
    if (playing) this.from = position;
    this.seek(from, position);
  }

  /** What a send would carry that can change, as one string to compare. */
  mark() {
    return JSON.stringify([
      Math.round(this.watchedSeconds * 10) / 10,
      Math.round(this.percentWatched * 10) / 10,
      this.seeks.length,
      this.skips,
      this.completed,
    ]);
  }

  /** The view as the server keeps it; null until the length is known. */
  snapshot(path: string, title?: string): VideoViewIngest | null {
    if (!this.started || !(this.duration > 0)) return null;
    const buckets = [...this.mergedBuckets];
    const stretches = [...this.stretches];
    if (this.from !== null && this.here !== null && this.here > this.from)
      stretches.push([this.from, this.here]);
    for (const [from, to] of stretches)
      addStretch(buckets, from, to, this.duration);
    return {
      id: this.id,
      video: this.video,
      path,
      ...(title ? { title: title.slice(0, videoAnalyticsLimits.title) } : {}),
      age: Math.min(
        videoAnalyticsLimits.ageMs,
        Math.max(0, Math.round(this.now() - this.startedAt)),
      ),
      duration: this.duration,
      watched: Math.round(this.watchedSeconds * 10) / 10,
      deepest: Math.round(this.percentWatched * 10) / 10,
      buckets,
      seeks: this.seeks,
      skips: this.skips,
      completed: this.completed,
    };
  }

  private close() {
    if (this.from !== null && this.here !== null && this.here > this.from) {
      this.stretches.push([this.from, this.here]);
      if (this.stretches.length > maxStretches) this.merge();
    }
    this.from = null;
  }

  private merge() {
    if (!(this.duration > 0)) {
      // Without a length to count them on, the oldest join into one total.
      const [first, second] = this.stretches;
      if (first && second) {
        this.mergedSeconds += first[1] - first[0];
        this.stretches.shift();
      }
      return;
    }
    const half = this.stretches.splice(0, maxStretches / 2);
    for (const [from, to] of half) {
      addStretch(this.mergedBuckets, from, to, this.duration);
      this.mergedSeconds += to - from;
    }
  }

  private seek(from: number, to: number) {
    if (Math.abs(to - from) < 0.5) return;
    if (to > from) this.skips++;
    if (this.seeks.length < videoAnalyticsLimits.seeks)
      this.seeks.push({
        from: Math.round(from * 10) / 10,
        to: Math.round(to * 10) / 10,
      });
    this.send("video.seek", { from, to });
  }

  /** Fires the milestones the depth has reached, then completion. */
  private check(ended = false) {
    const percent = this.percentWatched;
    for (const milestone of milestonesReached(percent))
      if (!this.fired.has(milestone)) {
        this.fired.add(milestone);
        this.send("video.progress", { milestone });
      }
    if (
      !this.completed &&
      this.started &&
      (ended || percent >= videoAnalyticsLimits.completedAt)
    ) {
      this.completed = true;
      this.send("video.completed");
    }
  }

  private send(
    type: VideoEventType,
    extra: { from?: number; to?: number; milestone?: VideoMilestone } = {},
  ) {
    this.emit({
      type,
      video: this.video,
      view: this.id,
      position: Math.round((this.here ?? 0) * 10) / 10,
      duration: Math.round(this.duration * 10) / 10,
      percentWatched: Math.round(this.percentWatched),
      watchedSeconds: Math.round(this.watchedSeconds * 10) / 10,
      ...(extra.from !== undefined
        ? { from: Math.round(extra.from * 10) / 10 }
        : {}),
      ...(extra.to !== undefined ? { to: Math.round(extra.to * 10) / 10 } : {}),
      ...(extra.milestone ? { milestone: extra.milestone } : {}),
      at: this.now(),
    });
  }
}
