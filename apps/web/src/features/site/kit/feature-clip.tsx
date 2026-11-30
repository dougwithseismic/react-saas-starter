/*
 * A feature's demo clip by its key (PRD 91), for the blocks that sell the
 * features (FeatureClip, FeatureBand, FeatureSections, the home hero) and
 * the Video block's "Demo clip" source. The key gives the clip's library id
 * (demoClipId), and the page's media manifest carries the clip once it's
 * published, so a page names a clip before it's recorded:
 *
 * - Published, it plays as a clip (muted, looping while it's on screen,
 *   with a pause button) and a Watch button opens it full screen with
 *   sound, captions and the browser's controls. The full-screen video is
 *   made and started inside the press itself, as iOS only lets a video
 *   with sound start there (the dialog's code may still be loading), and
 *   the clip in the page pauses while it's open.
 * - Not published, visitors see nothing: no box, no gap. The manifest is
 *   known on the server, so the server render and hydration agree and
 *   nothing moves. In the editor a hint holds its place, naming the key
 *   and the command that records it.
 */
import {
  clipName,
  demoClipId,
  demoRecordCommand,
  type MediaManifestEntry,
} from "@repo/contracts";
import { Expand, Film, Play } from "lucide-react";
import {
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useMediaImage } from "./media";
import { prefersReducedMotion } from "./motion";
import { LibraryVideo, useLibraryVideo, videoShape } from "./video";
import "./feature-clip.css";

const loadDialog = () => import("./clip-dialog");
const ClipDialog = lazy(loadDialog);

/** A clip's library entry, by its key: `published` once it's in the manifest. */
export function useDemoClip(key: string | undefined) {
  const id = key ? demoClipId(key) : null;
  const { entry, poster } = useLibraryVideo(id);
  return {
    id,
    entry,
    poster,
    published: Boolean(id && entry?.video),
  };
}

/**
 * The editor's stand-in for a clip that isn't published: its name, its key
 * and the command that records it. Visitors never see it.
 */
export function ClipHint({
  demo,
  compact = false,
  until = "Visitors see nothing here until it's published.",
}: {
  demo: string;
  compact?: boolean;
  /** What visitors see until it's published. */
  until?: string;
}) {
  const name = clipName(demo);
  if (compact)
    return (
      <span
        className="fc-hint-chip"
        title={`Record it with ${demoRecordCommand(demo)}, then publish it. Visitors see nothing until then.`}
      >
        <Film aria-hidden="true" />
        No clip yet
      </span>
    );
  return (
    <div className="fc-hint" data-editor-only>
      <Film aria-hidden="true" className="fc-hint-icon" />
      <p className="fc-hint-title">
        {name ? `${name} clip` : "Demo clip"} · not recorded yet
      </p>
      <p className="fc-hint-text">
        {until} Record it with <code>{demoRecordCommand(demo)}</code>, then{" "}
        <code>pnpm demos:publish</code>.
      </p>
    </div>
  );
}

/**
 * The full-screen player's video, made and started in the press that opens
 * it: iOS refuses play() with sound anywhere else, such as an effect after
 * the dialog's code loads. The dialog puts it on screen.
 */
function startedVideo(
  player: NonNullable<MediaManifestEntry["video"]>,
  name: string,
) {
  const video = document.createElement("video");
  video.className = "fc-dialog-video";
  video.controls = true;
  video.playsInline = true;
  video.preload = "auto";
  if (player.poster) video.poster = player.poster;
  video.setAttribute("aria-label", name);
  for (const each of player.sources) {
    const source = document.createElement("source");
    source.src = each.src;
    source.type = each.type;
    video.append(source);
  }
  if (player.captions) {
    const track = document.createElement("track");
    track.kind = "captions";
    track.src = player.captions;
    track.label = "Captions";
    track.default = true;
    video.append(track);
  }
  video.play().catch(() => {});
  return video;
}

/** Opens a clip full screen, with sound and controls, from its trigger's props. */
export function useClipDialog(demo: string, title: string) {
  const clip = useDemoClip(demo);
  const name = title || clipName(demo) || "Demo";
  // The full-screen player's video while it's open.
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const dialog = video
    ? createPortal(
        <Suspense fallback={null}>
          <ClipDialog
            video={video}
            title={name}
            onClosed={() => {
              setVideo(null);
              opener.current?.focus();
            }}
          />
        </Suspense>,
        document.body,
      )
    : null;
  return {
    dialog,
    /** The full-screen player is open, so the page's own clip should rest. */
    open: video !== null,
    triggerProps: {
      "aria-haspopup": "dialog" as const,
      // Fetched as the pointer arrives, so the first press opens at once.
      onPointerEnter: () => void loadDialog(),
      onFocus: () => void loadDialog(),
      onClick: (event: { currentTarget: HTMLElement }) => {
        const player = clip.entry?.video;
        if (!player) return;
        opener.current = event.currentTarget;
        setVideo(startedVideo(player, name));
      },
    },
  };
}

/**
 * A clip in its own shape, playing while it's on screen, with a Watch
 * button for the full-screen player. Nothing on a public page until it's
 * published; the hint in the editor.
 */
export function ClipPlayer({
  demo,
  title,
  editing = false,
  sizes,
  className,
  until,
  children,
}: {
  demo: string;
  title?: string;
  editing?: boolean;
  sizes?: string;
  className?: string;
  /** The editor hint's word on what visitors see until it's published. */
  until?: string;
  /** Under the player, only when it shows (a caption, say). */
  children?: ReactNode;
}) {
  const clip = useDemoClip(demo);
  const name = title?.trim() || clipName(demo) || "Demo";
  const { dialog, open, triggerProps } = useClipDialog(demo, name);
  if (!clip.published || !clip.id) {
    if (!editing) return null;
    return (
      <div className={className} data-clip-slot={demo}>
        <div className="fc-frame" data-empty>
          <ClipHint demo={demo} until={until} />
        </div>
      </div>
    );
  }
  return (
    <div className={className} data-clip-slot={demo}>
      <div
        className="fc-frame lp-embed lp-video"
        data-provider="library"
        style={{ "--embed-ratio": videoShape(clip.poster) } as CSSProperties}
      >
        <LibraryVideo
          id={clip.id}
          title={name}
          clip
          paused={open}
          editing={editing}
          sizes={sizes}
        />
        {!editing && (
          <button
            type="button"
            className="fc-watch"
            aria-label={`Watch with sound: ${name}`}
            {...triggerProps}
          >
            <Expand aria-hidden="true" />
            <span>Watch</span>
          </button>
        )}
      </div>
      {children}
      {dialog}
    </div>
  );
}

/**
 * A tile's clip: its poster in the clip's own shape, which plays muted in
 * place while the pointer rests on the tile (with a mouse, unless motion is
 * reduced; its sources load on the first hover), and a Watch button that
 * opens it full screen. Nothing until it's published; a chip in the editor.
 */
export function ClipPeek({
  demo,
  title,
  editing = false,
  sizes = "(min-width: 992px) 400px, 100vw",
}: {
  demo: string;
  title: string;
  editing?: boolean;
  sizes?: string;
}) {
  const clip = useDemoClip(demo);
  const { dialog, open, triggerProps } = useClipDialog(demo, title);
  const [hovering, setHovering] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const player = clip.entry?.video;
  const posterImage = useMediaImage(player?.poster ?? "", "", { sizes });

  // The tile around it is what the pointer rests on.
  useEffect(() => {
    const tile = root.current?.closest<HTMLElement>("[data-peek-tile]");
    if (!tile || editing || !player) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const enter = () => {
      if (!fine.matches || prefersReducedMotion()) return;
      setLoaded(true);
      setHovering(true);
    };
    const leave = () => setHovering(false);
    tile.addEventListener("pointerenter", enter);
    tile.addEventListener("pointerleave", leave);
    return () => {
      tile.removeEventListener("pointerenter", enter);
      tile.removeEventListener("pointerleave", leave);
    };
  }, [editing, player]);

  // Resting while the full-screen player is open.
  const peeking = hovering && !open;
  useEffect(() => {
    const element = video.current;
    if (!element || !loaded) return;
    if (peeking) {
      element.muted = true;
      element.play().catch(() => {});
    } else element.pause();
  }, [peeking, loaded]);

  if (!clip.published || !player) {
    if (!editing) return null;
    return <ClipHint demo={demo} compact />;
  }
  return (
    <div
      ref={root}
      className="fc-peek"
      data-clip-slot={demo}
      data-playing={peeking || undefined}
      style={{ "--embed-ratio": videoShape(clip.poster) } as CSSProperties}
    >
      <div className="fc-peek-media" aria-hidden="true">
        {posterImage.src && <img {...posterImage} alt="" />}
        {!editing && (
          <video ref={video} muted loop playsInline preload="none">
            {loaded &&
              player.sources.map((source) => (
                <source key={source.src} src={source.src} type={source.type} />
              ))}
          </video>
        )}
      </div>
      <button
        type="button"
        className="fc-peek-button"
        aria-label={`Watch: ${title}`}
        disabled={editing}
        {...triggerProps}
      >
        <Play aria-hidden="true" />
        Watch
      </button>
      {dialog}
    </div>
  );
}
