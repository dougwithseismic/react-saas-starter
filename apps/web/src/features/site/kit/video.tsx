/*
 * A media-library video (PRD 89), for the Video block and the docs' ::video
 * lines. The page's media manifest carries its player: its files (WebM
 * first), its poster's address (with an entry of its own, for srcset) and
 * its captions. Nothing loads before it's near the screen: the poster is a
 * lazy <img>, and the <video preload="none"> has no sources. Within 200px
 * of the screen its sources and captions are added (a clip's captions show
 * only in its Watch player); the file itself loads when it plays.
 *
 * Normally it waits on its poster with a play button, then plays with the
 * browser's own controls (captions, fullscreen, picture in picture). As a
 * clip it plays muted and looping while a quarter of it is on screen and
 * pauses off it, with a small pause button; with reduced motion, or when
 * the browser won't autoplay, it waits on its poster with a play button
 * instead. In the editor it's the poster alone, so clicks select the
 * layer. The server and hydration render the poster, so nothing moves
 * when the page hydrates.
 *
 * In a lesson (PRD 128) it hands the lesson player its <video> and how to
 * start it (`onPlayer`), for the controls under it; played from there or
 * the lock screen, it shows its own controls as if pressed.
 *
 * In a Video block (PRD 132, `chrome`) the site's own player draws the
 * controls over it instead of the browser's, and measures what's watched.
 */
import { isSafeUrl, type MediaManifestEntry, mediaIdOf } from "@repo/contracts";
import { useContext, useEffect, useRef, useState } from "react";
import { useOnline } from "../../../lib/online";
import { MediaContext, useMediaImage } from "./media";
import { prefersReducedMotion } from "./motion";
import "../primitives/interactive.css";

/** A library video's entry and its poster's, asking the editor for them. */
export function useLibraryVideo(id: string | null) {
  const { entries, want } = useContext(MediaContext);
  const entry = id ? entries[id] : undefined;
  useEffect(() => {
    if (id && !entry) want?.(id);
  }, [id, entry, want]);
  const posterId = mediaIdOf(entry?.video?.poster);
  return { entry, poster: posterId ? entries[posterId] : undefined };
}

/** The video's own shape, from its poster's size: 16 / 9 until it's known. */
export function videoShape(poster: MediaManifestEntry | undefined) {
  return poster?.width && poster.height
    ? `${poster.width} / ${poster.height}`
    : "16 / 9";
}

const reducedMotion = "(prefers-reduced-motion: reduce)";

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(reducedMotion);
    const update = () => setReduced(prefersReducedMotion());
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

function PlayGlyph() {
  return (
    <span className="lp-video-play" aria-hidden="true">
      <svg viewBox="0 0 24 24" role="presentation">
        <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
      </svg>
    </span>
  );
}

export type LibraryVideoProps = {
  /** The video's library id. */
  id: string;
  /** What it shows, for the play button and screen readers. */
  title?: string;
  /** Muted and looping while it's on screen. */
  clip?: boolean;
  /** Another image to show before it plays, instead of its own poster. */
  poster?: string;
  /** In the editor: the poster alone, loading nothing. */
  editing?: boolean;
  /** As a clip: resting while something else plays it (a full-screen player). */
  paused?: boolean;
  /** How wide it shows, for picking the poster's size. */
  sizes?: string;
  /**
   * A lesson's video (PRD 128): its <video> and how to start it, for the
   * lesson player's controls; null when it goes.
   */
  onPlayer?: (
    player: { element: HTMLVideoElement; start: () => void } | null,
  ) => void;
  /**
   * The site's own controls draw over it (PRD 132, video/chrome.tsx), not
   * the browser's; they take the focus once it plays.
   */
  chrome?: boolean;
};

/**
 * Fills its box (the caller's, which sets the shape). Renders nothing on a
 * public page when the video isn't in the manifest (deleted, or private).
 */
export function LibraryVideo({
  id,
  title = "",
  clip = false,
  poster: posterOverride,
  editing = false,
  paused = false,
  sizes = "(max-width: 810px) 100vw, 60vw",
  onPlayer,
  chrome = false,
}: LibraryVideoProps) {
  const { entry } = useLibraryVideo(id);
  const player = entry?.video;
  const ownPoster =
    posterOverride && isSafeUrl(posterOverride) ? posterOverride : "";
  const posterSrc = ownPoster || player?.poster || "";
  const posterImage = useMediaImage(posterSrc, "", { sizes, fit: "contain" });
  const name = title.trim() || entry?.alt || "Video";
  const root = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const reduced = useReducedMotion();
  // Within 200px of the screen: the sources and captions go in.
  const [near, setNear] = useState(false);
  // A quarter of it on screen, for a clip.
  const [inView, setInView] = useState(false);
  // Pressed play (or, as a clip, pressed it after reduced motion held it).
  const [started, setStarted] = useState(false);
  // A clip the visitor paused stays paused when it comes back on screen.
  const [held, setHeld] = useState(false);
  // The browser refused to autoplay (iOS Low Power Mode, say).
  const [blocked, setBlocked] = useState(false);
  const [playing, setPlaying] = useState(false);
  // It has shown a frame, so the poster can go.
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  const online = useOnline();

  useEffect(() => {
    const element = root.current;
    if (editing || !element || !player) return;
    const nearby = new IntersectionObserver(
      ([seen]) => {
        if (seen?.isIntersecting) setNear(true);
      },
      { rootMargin: "200px 0px" },
    );
    nearby.observe(element);
    const visible = clip
      ? new IntersectionObserver(
          ([seen]) =>
            setInView(Boolean(seen && seen.intersectionRatio >= 0.25)),
          { threshold: [0, 0.25, 0.5] },
        )
      : null;
    visible?.observe(element);
    return () => {
      nearby.disconnect();
      visible?.disconnect();
    };
  }, [editing, player, clip]);

  // A clip plays itself while it's on screen, unless motion is reduced (it
  // waits for a press then), the browser refused, the visitor paused it, or
  // it's open full screen.
  const autoplay =
    clip && !held && !blocked && !paused && (!reduced || started);
  useEffect(() => {
    const element = video.current;
    if (!clip || !element || !near || editing) return;
    if (autoplay && inView) {
      element.muted = true;
      element.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "NotAllowedError")
          setBlocked(true);
      });
    } else if (!element.paused) element.pause();
  }, [clip, autoplay, inView, near, editing]);

  // Pressed play: a normal video gets the browser's controls and focus,
  // and plays if the press itself couldn't start it (its sources weren't
  // in yet).
  useEffect(() => {
    const element = video.current;
    if (!started || !element) return;
    if (clip) setBlocked(false);
    else if (!chrome) element.focus({ preventScroll: true });
    if (element.paused) element.play().catch(() => {});
  }, [started, clip, chrome]);

  // Played from the press itself where it can be, as some browsers only
  // allow play() inside the click.
  const start = () => {
    const element = video.current;
    setNear(true);
    setHeld(false);
    setStarted(true);
    if (!element?.querySelector("source")) return;
    if (clip) element.muted = true;
    element.play().catch(() => {});
  };
  const startRef = useRef(start);
  startRef.current = start;
  // A lesson's player gets the <video> once it's there.
  const rendered = !!player && !editing;
  useEffect(() => {
    const element = video.current;
    if (!onPlayer || !element || !rendered) return;
    onPlayer({ element, start: () => startRef.current() });
    return () => onPlayer(null);
  }, [onPlayer, rendered]);
  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused) {
      setHeld(false);
      setBlocked(false);
      setStarted(true);
      element.play().catch(() => {});
    } else {
      setHeld(true);
      element.pause();
    }
  };

  if (!player) {
    if (!editing) return null;
    return (
      <div className="lp-libvideo" data-editor-poster>
        <span className="lp-video-card">
          <span className="lp-video-provider">Media library</span>
          <span className="lp-video-title">{name}</span>
        </span>
      </div>
    );
  }

  const image = posterSrc ? (
    <img {...posterImage} alt="" className="lp-libvideo-poster" />
  ) : (
    <span className="lp-video-card lp-libvideo-poster">
      {name !== "Video" && <span className="lp-video-title">{name}</span>}
    </span>
  );

  if (editing)
    return (
      <div
        className="lp-libvideo"
        data-editor-poster
        data-clip={clip || undefined}
      >
        {image}
        <span className="lp-libvideo-start" aria-hidden="true">
          <PlayGlyph />
        </span>
      </div>
    );

  const fallback = player.sources.find((each) => each.type === "video/mp4");
  return (
    <div
      ref={root}
      className="lp-libvideo"
      data-clip={clip || undefined}
      data-started={started || undefined}
      data-blocked={blocked || undefined}
      data-paused={(clip && paused) || undefined}
      data-shown={shown || undefined}
    >
      <video
        ref={video}
        className="lp-libvideo-media"
        preload="none"
        playsInline
        muted={clip}
        loop={clip}
        controls={!clip && !chrome && started}
        aria-label={name}
        tabIndex={!clip && !chrome && started ? 0 : -1}
        onPlaying={() => {
          setShown(true);
          setPlaying(true);
        }}
        onPlay={() => {
          setPlaying(true);
          // Played from a lesson's controls or the lock screen.
          if (!clip) setStarted(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      >
        {near &&
          player.sources.map((source, index) => (
            <source
              key={source.src}
              src={source.src}
              type={source.type}
              onError={
                index === player.sources.length - 1
                  ? () => setFailed(true)
                  : undefined
              }
            />
          ))}
        {/* Not on a clip: it has no controls to turn them off, and the
            cues would cover its buttons on a small card. Its Watch player
            shows them. */}
        {near && player.captions && !clip && (
          <track
            kind="captions"
            src={player.captions}
            label="Captions"
            default
          />
        )}
      </video>
      {image}
      {!started && !failed && (
        <button
          type="button"
          className="lp-libvideo-start"
          aria-label={`Play video: ${name}`}
          onClick={start}
        >
          <PlayGlyph />
        </button>
      )}
      {clip && !failed && (
        <button
          type="button"
          className="lp-libvideo-toggle"
          aria-label={`${playing ? "Pause" : "Play"} video: ${name}`}
          onClick={toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {playing ? (
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
            ) : (
              <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
            )}
          </svg>
        </button>
      )}
      {failed && !online && (
        <p className="lp-libvideo-error" role="status">
          This video needs a connection.
        </p>
      )}
      {failed && online && (
        <p className="lp-libvideo-error" role="status">
          This video can't play in this browser.
          {fallback && (
            <>
              {" "}
              <a href={fallback.src} download>
                Download it
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
