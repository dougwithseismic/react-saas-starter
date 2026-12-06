/*
 * The site's own player controls (PRD 132), over a library video, YouTube
 * or Vimeo alike: the provider's controls are hidden, and these drive the
 * player through what reads like a media element (the <video>, or
 * EmbedMedia's messages). They show once the video first plays (its
 * poster has the play button before that), hide while it plays and the
 * pointer rests, and come back on a move, a tap or focus.
 *
 * - a layer over the video: a click plays or pauses, a double click goes
 *   full screen;
 * - the bar: play or pause, the time, the timeline, mute, captions (a
 *   library video with them) and full screen;
 * - the timeline: markers as ticks, with the nearest one's label beside
 *   the time under the pointer, and for an admin the most-replayed curve
 *   above it, the way YouTube draws it;
 * - keys while focus is in the player: Space or K, ← and → (5 seconds),
 *   M, F and C.
 *
 * It renders nothing on the server or before the first play, so hydration
 * never moves.
 */
import { normaliseCurve, type VideoKey, videoClock } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  Captions,
  CaptionsOff,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LessonMediaLike } from "../site/kit/lesson-media";
import { VideoInsightsContext } from "./context";
import { areaPath, pointerShare, replayFloor, timeShare } from "./curve";
import { type MediaState, useMediaState } from "./media-state";
import { adminVideoOptions, videoTimelineOptions } from "./queries";
import "./player.css";

const restMs = 2500;
const stepSeconds = 5;

type Marker = { id: string; at: number; label: string; public?: boolean };

function useFullscreen(box: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const update = () =>
      setFull(!!box.current && document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [box]);
  const toggle = (media: LessonMediaLike | null) => {
    const element = box.current;
    if (!element) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (element.requestFullscreen) {
      void element.requestFullscreen().catch(() => {});
      return;
    }
    // iPhone Safari: only the <video> itself goes full screen.
    const video = media as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    video?.webkitEnterFullscreen?.();
  };
  return { full, toggle };
}

/** The captions track's mode, for a library video that has one. */
function useCaptions(media: LessonMediaLike | null) {
  const track =
    media instanceof HTMLVideoElement ? (media.textTracks[0] ?? null) : null;
  const [showing, setShowing] = useState(true);
  useEffect(() => {
    if (!track) return;
    const read = () => setShowing(track.mode === "showing");
    read();
    track.addEventListener("cuechange", read);
    return () => track.removeEventListener("cuechange", read);
  }, [track]);
  const toggle = () => {
    if (!track) return;
    track.mode = track.mode === "showing" ? "hidden" : "showing";
    setShowing(track.mode === "showing");
  };
  return { has: !!track, showing, toggle };
}

export type PlayerChromeProps = {
  media: LessonMediaLike | null;
  /** The block's box: what goes full screen and hears the keys. */
  box: RefObject<HTMLElement | null>;
  video: VideoKey;
  title: string;
};

/**
 * Nothing until the first play, which only a browser can see: the bar (and
 * the requests for its markers) mount then.
 */
export function PlayerChrome(props: PlayerChromeProps) {
  const state = useMediaState(props.media);
  if (!props.media || !state.begun) return null;
  return <Bar {...props} media={props.media} state={state} />;
}

function Bar({
  media,
  box,
  video,
  title,
  state,
}: PlayerChromeProps & {
  media: LessonMediaLike;
  state: MediaState;
}) {
  const admin = useContext(VideoInsightsContext) !== null;
  const screen = useFullscreen(box);
  const captions = useCaptions(media);
  const [resting, setResting] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scrub = useRef<HTMLDivElement | null>(null);

  // Visitors see the public markers; an admin every marker and this page's
  // most-replayed curve: the numbers the insights panel opens on, so the
  // two share one request.
  const timeline = useQuery({
    ...videoTimelineOptions(video),
    enabled: !admin,
  });
  const detail = useQuery({
    ...adminVideoOptions(video, 30, window.location.pathname),
    enabled: admin,
  });
  const markers: Marker[] =
    (admin ? detail.data?.markers : timeline.data?.markers) ?? [];
  const heat = useMemo(
    () =>
      admin && detail.data && detail.data.summary.views > 0
        ? areaPath(normaliseCurve(detail.data.replays, replayFloor))
        : null,
    [admin, detail.data],
  );

  const length = Number.isFinite(state.length) ? state.length : 0;
  // The bar only shows once it has begun.
  const playing = !state.paused;

  // While it plays and the pointer rests, the bar hides.
  const wake = useCallback(() => {
    setResting(false);
    clearTimeout(rest.current);
    rest.current = setTimeout(() => setResting(true), restMs);
  }, []);
  useEffect(() => () => clearTimeout(rest.current), []);
  // Playing with no pointer about, it hides on its own too.
  useEffect(() => {
    if (playing) wake();
  }, [playing, wake]);

  const toggle = () => {
    if (media.paused) void media.play().catch(() => {});
    else media.pause();
  };
  const seek = (seconds: number) => {
    const top = length || seconds;
    media.currentTime = Math.max(0, Math.min(seconds, top));
  };
  const mute = () => {
    media.muted = !media.muted;
  };
  // The poster's play button went as the video started: focus comes here.
  const first = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const lost =
      !document.activeElement || document.activeElement === document.body;
    if (lost) first.current?.focus({ preventScroll: true });
  }, []);

  // Keys anywhere in the player but a field. The box hears them before the
  // seek slider does, so ← and → step 5 seconds there too. Listened for
  // once; each key reads this render's handlers.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    const target = event.target as HTMLElement | null;
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      target?.isContentEditable ||
      target?.closest("input:not([type=range]), textarea, select")
    )
      return;
    const key = event.key.toLowerCase();
    const onButton = target?.closest("button");
    if ((key === " " && !onButton) || key === "k") toggle();
    else if (key === "m") mute();
    else if (key === "f") screen.toggle(media);
    else if (key === "c") captions.toggle();
    else if (key === "arrowleft") seek(media.currentTime - stepSeconds);
    else if (key === "arrowright") seek(media.currentTime + stepSeconds);
    else return;
    event.preventDefault();
    wake();
  };
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const listen = (event: KeyboardEvent) => keys.current(event);
    element.addEventListener("keydown", listen);
    return () => element.removeEventListener("keydown", listen);
  }, [box]);

  const hoverAt = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (length) setHover(pointerShare(event) * length);
  };
  const near =
    hover !== null && length
      ? markers.find((marker) => Math.abs(marker.at - hover) <= length * 0.015)
      : undefined;
  const share = (seconds: number) => timeShare(seconds, length);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a pointer that moves only wakes the hidden controls; focus wakes them from the keyboard
    <div
      className="lp-player"
      data-resting={(playing && resting) || undefined}
      data-paused={state.paused || undefined}
      onPointerMove={wake}
      onPointerDown={wake}
      onFocus={wake}
    >
      <button
        type="button"
        className="lp-player-shield"
        aria-label={`${state.paused ? "Play" : "Pause"} video: ${title}`}
        tabIndex={-1}
        onClick={toggle}
        onDoubleClick={() => screen.toggle(media)}
      />
      {state.waiting && (
        <span className="lp-player-waiting" role="status">
          <LoaderCircle aria-hidden="true" />
          <span className="sr-only">Loading</span>
        </span>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a player's controls, not a form's fieldset */}
      <div
        className="lp-player-bar"
        role="group"
        aria-label={`Video controls: ${title}`}
      >
        <div
          ref={scrub}
          className="lp-player-scrub"
          onPointerMove={hoverAt}
          onPointerLeave={() => setHover(null)}
        >
          {heat && (
            <svg
              className="lp-player-heat"
              viewBox="0 0 100 24"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d={heat} />
            </svg>
          )}
          <span className="lp-player-track" aria-hidden="true">
            <span
              className="lp-player-fill"
              style={{ width: share(state.time) }}
            />
            {markers.map((marker) => (
              <span
                key={marker.id}
                className="lp-player-tick"
                data-private={marker.public === false || undefined}
                style={{ left: share(marker.at) }}
              />
            ))}
            <span
              className="lp-player-thumb"
              style={{ left: share(state.time) }}
            />
          </span>
          <input
            type="range"
            className="lp-player-range"
            min={0}
            max={length || 1}
            step="any"
            value={Math.min(state.time, length || 1)}
            aria-label="Seek"
            aria-valuetext={`${videoClock(state.time)} of ${videoClock(length)}`}
            onChange={(event) => seek(Number(event.target.value))}
          />
          {hover !== null && (
            <span
              className="lp-player-hover"
              style={{
                left: `clamp(40px, ${share(hover)}, calc(100% - 40px))`,
              }}
              aria-hidden="true"
            >
              {videoClock(hover)}
              {near && <strong>{near.label}</strong>}
            </span>
          )}
        </div>
        <div className="lp-player-row">
          <button
            ref={first}
            type="button"
            className="lp-player-button"
            aria-label={state.paused ? "Play" : "Pause"}
            onClick={toggle}
          >
            {state.paused ? (
              <Play aria-hidden="true" />
            ) : (
              <Pause aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="lp-player-button"
            aria-label={state.muted ? "Unmute" : "Mute"}
            aria-pressed={state.muted}
            onClick={mute}
          >
            {state.muted ? (
              <VolumeX aria-hidden="true" />
            ) : (
              <Volume2 aria-hidden="true" />
            )}
          </button>
          <span className="lp-player-time">
            {videoClock(state.time)}
            <span aria-hidden="true"> / </span>
            <span className="sr-only"> of </span>
            {videoClock(length)}
          </span>
          <span className="lp-player-gap" />
          {captions.has && (
            <button
              type="button"
              className="lp-player-button"
              aria-label="Captions"
              aria-pressed={captions.showing}
              onClick={captions.toggle}
            >
              {captions.showing ? (
                <Captions aria-hidden="true" />
              ) : (
                <CaptionsOff aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            className="lp-player-button"
            aria-label={screen.full ? "Exit full screen" : "Full screen"}
            onClick={() => screen.toggle(media)}
          >
            {screen.full ? (
              <Minimize aria-hidden="true" />
            ) : (
              <Maximize aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
