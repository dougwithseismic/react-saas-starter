/*
 * Measuring a player (PRD 132). `trackMedia` listens to anything that reads
 * like a media element (a <video>, or EmbedMedia for YouTube and Vimeo),
 * feeds a ViewState, and hands what it emits to three places:
 *
 * - an `lp:video` event on `window`, which the admin's live feed reads and
 *   the site's own code (or a tag manager) can listen to:
 *   `addEventListener("lp:video", (e) => e.detail)`;
 * - first-party analytics (and PostHog when it's set up): `video_started`,
 *   `video_progress` at each milestone and `video_completed`, which tests
 *   and automations can use as goals;
 * - `POST /api/videos/views`: the view's state, on the first play, every 15
 *   seconds while it plays, on pause and end, and as a beacon when the page
 *   is hidden. Only what changed since the last send goes again.
 *
 * Nothing is sent while the cookie banner hasn't allowed tracking, or while
 * analytics is paused (an admin acting as someone, a preview link).
 */
import type { VideoEvent, VideoKey, VideoViewIngest } from "@repo/contracts";
import { analytics } from "../../lib/analytics";
import { postJson } from "../../lib/beacon";
import type { LessonMediaLike } from "../site/kit/lesson-media";
import { ViewState } from "./view-state";

/** Every player's events, on `window`. */
export const videoEventName = "lp:video";

const endpoint = "/api/videos/views";
const heartbeatMs = 15_000;

const sendView = (view: VideoViewIngest, beacon: boolean) =>
  postJson(endpoint, view, beacon);

function toSinks(event: VideoEvent) {
  window.dispatchEvent(new CustomEvent(videoEventName, { detail: event }));
  if (event.type === "video.started")
    analytics.track("video_started", { video: event.video });
  else if (event.type === "video.progress" && event.milestone)
    analytics.track("video_progress", {
      video: event.video,
      milestone: event.milestone,
    });
  else if (event.type === "video.completed")
    analytics.track("video_completed", { video: event.video });
}

export type TrackOptions = {
  video: VideoKey;
  title?: string;
  /** Where the view is sent; the network by default (tests pass their own). */
  send?: (view: VideoViewIngest, beacon: boolean) => void;
  /** Whether sending is allowed now; analytics' own gate by default. */
  sending?: () => boolean;
};

/** Starts measuring a player; the returned function stops (and sends). */
export function trackMedia(media: LessonMediaLike, options: TrackOptions) {
  const send = options.send ?? sendView;
  const sending = options.sending ?? (() => analytics.sending());
  const view = new ViewState({ video: options.video, emit: toSinks });
  let last = "";
  let timer: ReturnType<typeof setInterval> | undefined;

  const flush = (beacon = false) => {
    if (!sending()) return;
    // What changed is read off the view before a snapshot is built.
    const mark = view.mark();
    if (mark === last) return;
    const snapshot = view.snapshot(window.location.pathname, options.title);
    if (!snapshot) return;
    last = mark;
    send(snapshot, beacon);
  };
  const beat = (on: boolean) => {
    clearInterval(timer);
    timer = on ? setInterval(() => flush(), heartbeatMs) : undefined;
  };

  const length = () => view.setDuration(media.duration);
  const handlers: Record<string, () => void> = {
    loadedmetadata: length,
    durationchange: length,
    timeupdate: () => view.time(media.currentTime, media.playbackRate),
    play: () => {
      length();
      view.play(media.currentTime);
      flush();
      beat(true);
    },
    pause: () => {
      view.pause(media.currentTime);
      flush();
      beat(false);
    },
    ended: () => {
      view.finish(media.currentTime);
      flush();
      beat(false);
    },
    waiting: () => view.buffering(),
  };
  for (const [kind, handler] of Object.entries(handlers))
    media.addEventListener(kind, handler);
  const hidden = () => {
    if (document.visibilityState === "hidden") flush(true);
  };
  const leave = () => flush(true);
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", leave);

  return () => {
    for (const [kind, handler] of Object.entries(handlers))
      media.removeEventListener(kind, handler);
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", leave);
    beat(false);
    flush(true);
  };
}
