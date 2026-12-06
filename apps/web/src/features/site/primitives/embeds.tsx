/*
 * Embeds (PRD 79): a video from YouTube, Vimeo or Loom, a Google map, and an
 * admin's own HTML. Addresses are parsed with the allowlist in
 * packages/contracts (embeds.ts) and the iframes' addresses are built from
 * what it parsed, never from the pasted text. A video shows a poster until
 * the visitor presses play; only then does the player load (YouTube's
 * privacy-enhanced host, Vimeo with tracking off). HTML runs in a sandboxed
 * iframe of its own origin and never touches the page's DOM.
 *
 * Maps and HTML load other sites' code, so they wait for the cookie banner's
 * consent (lib/consent) or a click on their own button; until then they show
 * a placeholder the same size. The server render and hydration always show
 * it: consent is only known in the browser. A video's press of play is its
 * click, and until consent its poster is the site's own or a plain card, not
 * YouTube's thumbnail. In the editor none of them load: each shows its
 * poster or a placeholder, so clicks select the layer.
 *
 * A Video block can instead play a media-library video (PRD 89, `src`),
 * from the site's own storage with its poster and captions (kit/video.tsx):
 * no other site is involved, so it needs no consent. Or a feature's demo
 * clip by its key (PRD 91, `demo`), the library video `pnpm demos:publish`
 * gives that key: visitors see nothing until it's published, the editor a
 * hint naming the command that records it.
 *
 * In a lesson (PRD 128) the first Video block that plays a library video,
 * YouTube or Vimeo, and isn't a clip, has the lesson player's controls and
 * chapters under it (kit/lesson-media.ts). Its YouTube or Vimeo player
 * loads with their message API on and starts where the lesson player says.
 *
 * Every Video block on a live page that plays a library video, YouTube or
 * Vimeo (not a muted clip) plays through the site's own controls and is
 * measured (PRD 132, features/video): starts, pauses, seeks, depth and the
 * parts watched again. YouTube and Vimeo load with their message API on and
 * their own controls off. An admin gets a Stats switch on the video, which
 * shows its insights under it.
 */
import type { UserComponent } from "@craftjs/core";
import {
  demoClipId,
  embedLimits,
  embedRatios,
  htmlEmbedSandbox,
  isLibraryVideo,
  isSafeUrl,
  type MapSource,
  type Motion,
  mapEmbedSrc,
  mapOpenHref,
  mediaIdOf,
  numberIn,
  parseMapPlace,
  parseVideoUrl,
  type Styles,
  type VideoSource,
  videoEmbedSrc,
  videoKeyOf,
  videoOwnRatio,
  videoPoster,
  videoProviders,
} from "@repo/contracts";
import { ChartNoAxesColumn, CodeXml, MapPin, SquarePlay } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useConsent } from "../../../lib/consent";
import { PlayerChrome } from "../../video/chrome";
import { VideoInsightsContext } from "../../video/context";
import { trackMedia } from "../../video/track";
import { cookieSettingsHref } from "../consent/banner";
import { useBlockRoot, useEditing } from "../kit/editable";
import { ClipHint } from "../kit/feature-clip";
import {
  EmbedMedia,
  type LessonMediaLike,
  useLessonVideo,
} from "../kit/lesson-media";
import { useMediaImage } from "../kit/media";
import { mergeRefs } from "../kit/refs";
import { LibraryVideo, useLibraryVideo, videoShape } from "../kit/video";
import { cx, textOf, useMotion } from "./layer";
import { useStyleClass } from "./style";
import "./interactive.css";

const ratioOf = (ratio: unknown) =>
  typeof ratio === "string" && embedRatios.includes(ratio) ? ratio : "16 / 9";

/**
 * Whether an embed may load: the visitor allowed it in the cookie banner
 * (or the site doesn't ask), or pressed this embed's own button. The
 * server and hydration never know, so they always show the placeholder.
 */
function useEmbedConsent() {
  const { allowed } = useConsent();
  const [clicked, setClicked] = useState(false);
  return {
    show: allowed || clicked,
    clicked: clicked && !allowed,
    load: () => setClicked(true),
  };
}

/**
 * The embed's frame, which takes focus when it replaces the button the
 * visitor pressed, so keyboard users carry on inside it.
 */
function useFocusOnLoad({ clicked }: { clicked: boolean }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    if (clicked) frame.current?.focus();
  }, [clicked]);
  return frame;
}

/**
 * What a map or HTML embed shows until it may load: what it is, one button
 * that loads it, one line on where it loads from, and the cookie settings
 * (a link the cookie banner opens itself on, wherever it is on the page).
 */
function ConsentPlaceholder({
  className,
  icon,
  name,
  action,
  note,
  onLoad,
  links,
}: {
  className?: string;
  icon: ReactNode;
  name: string;
  action: string;
  note: string;
  onLoad: () => void;
  links?: ReactNode;
}) {
  const noteId = useId();
  return (
    <div className={cx("lp-embed-placeholder", "lp-embed-consent", className)}>
      {icon}
      <strong>{name}</strong>
      <button
        type="button"
        className="site-btn lp-embed-load"
        data-variant="light"
        aria-describedby={noteId}
        onClick={onLoad}
      >
        {action}
      </button>
      <span id={noteId} className="lp-embed-note">
        {note}
      </span>
      <span className="lp-embed-links">
        {links}
        <a href={cookieSettingsHref}>Cookie settings</a>
      </span>
    </div>
  );
}

/* Video ------------------------------------------------------------- */

export type VideoEmbedProps = {
  /** A YouTube, Vimeo or Loom link, as pasted. */
  url?: string;
  /**
   * A media-library video's address (PRD 89), `/media/<id>/original.mp4`,
   * which plays instead of the link.
   */
  src?: string;
  /**
   * A feature's demo clip by its key (PRD 91), like "forms": the library
   * video published for it, which plays instead of `src` or the link.
   */
  demo?: string;
  /** Muted and looping while it's on screen, like a GIF (library videos). */
  clip?: boolean;
  /** A ratio, or "auto": a library video's own shape. */
  ratio?: string;
  /** What the video is, for the play button and the player's title. */
  title?: string;
  /**
   * An image of the site's own to show before play; a demo's only until
   * its clip is published, which has its own.
   */
  poster?: { src?: string; alt?: string };
  style?: Styles;
  motion?: Motion;
};

export const VideoEmbed: UserComponent<VideoEmbedProps> = ({
  url = "",
  src = "",
  demo = "",
  clip = false,
  ratio,
  title = "",
  poster,
  style,
  motion,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const className = useStyleClass(style);
  const move = useMotion(motion, "video");
  const libraryId = demo
    ? demoClipId(demo)
    : isLibraryVideo(src)
      ? mediaIdOf(src)
      : null;
  const library = useLibraryVideo(libraryId);
  const video = useMemo(() => (url ? parseVideoUrl(url) : null), [url]);
  const source = video ? videoEmbedSrc(video) : "";
  // The player that was pressed: a new video waits for its own press.
  const [played, setPlayed] = useState<string | null>(null);
  const playing = played !== null && played === source;
  const { allowed } = useConsent();
  // A lesson's video (PRD 128): the player's controls go under it.
  const lesson = useLessonVideo(
    !enabled &&
      !clip &&
      (libraryId
        ? !!library.entry?.video
        : !!video && video.provider !== "loom"),
  );
  // Measured, through the site's own controls (PRD 132): a library video,
  // YouTube or Vimeo on a live page, not a muted clip.
  const measured = !enabled && !clip;
  const key = libraryId
    ? videoKeyOf({ provider: "media", id: libraryId })
    : video
      ? videoKeyOf(video)
      : null;
  const label = textOf(title);
  const Insights = useContext(VideoInsightsContext);
  const [startAt, setStartAt] = useState<number>();
  const embed = useMemo(
    () =>
      measured && !libraryId && video && video.provider !== "loom"
        ? new EmbedMedia(
            video.provider,
            (at) => {
              setStartAt(at);
              setPlayed(source);
            },
            video.provider === "youtube" ? (video.start ?? 0) : 0,
          )
        : null,
    [measured, libraryId, video, source],
  );
  // A measured player's own controls take focus once it plays (PRD 132):
  // its frame has the provider's controls and keys off.
  const frame = useFocusOnLoad({ clicked: playing && !embed });
  // The block's element, where the lesson player hears the player's events.
  const nodeRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (embed) embed.node = element;
    },
    [embed],
  );
  const frameRef = useCallback(
    (element: HTMLIFrameElement | null) => {
      frame.current = element;
      embed?.attach(element);
    },
    [frame, embed],
  );
  const [file, setFile] = useState<{
    element: HTMLVideoElement;
    start: () => void;
  } | null>(null);
  const media: LessonMediaLike | null = libraryId
    ? (file?.element ?? null)
    : embed;
  const box = useRef<HTMLDivElement | null>(null);
  // What the video is called: the block's title, else the file's alt text.
  const named = label || library.entry?.alt || "";
  const shown = named || "Video";
  useEffect(() => {
    if (!media || !key || !measured) return;
    return trackMedia(media, { video: key, title: named || undefined });
  }, [media, key, measured, named]);
  // An admin's stats are off until the switch on the video turns them on.
  const [stats, setStats] = useState(false);
  const statsId = useId();
  const statsButton = useRef<HTMLButtonElement | null>(null);
  const canStat = !!Insights && !!key && measured;
  const statsSwitch = canStat ? (
    <button
      ref={statsButton}
      type="button"
      className="lp-video-stats"
      aria-pressed={stats}
      aria-controls={stats ? statsId : undefined}
      title={stats ? "Hide this video's stats" : "Show this video's stats"}
      onClick={() => setStats((on) => !on)}
    >
      <ChartNoAxesColumn aria-hidden="true" size={14} strokeWidth={2.25} />
      Stats
    </button>
  ) : null;
  const insights =
    Insights && key && canStat && stats ? (
      <Suspense fallback={null}>
        <Insights
          id={statsId}
          video={key}
          title={shown}
          media={media}
          box={box}
          onClose={() => {
            setStats(false);
            statsButton.current?.focus();
          }}
        />
      </Suspense>
    ) : null;
  if (libraryId) {
    if (!library.entry?.video && !enabled) {
      // Until its clip is published, a demo's own poster stands in for it
      // (PRD 99, part B2: the sample course's lesson clips); without one
      // there's nothing to show.
      const still =
        demo && typeof poster?.src === "string" && isSafeUrl(poster.src)
          ? poster.src
          : "";
      if (!still) return null;
      return (
        <div
          ref={mergeRefs(connect, move.ref)}
          className={cx("lp-embed", className, move.className)}
          data-clip-poster={demo}
          style={
            { ...move.style, "--embed-ratio": ratioOf(ratio) } as CSSProperties
          }
          {...move.attributes}
        >
          <ClipStill src={still} alt={poster?.alt ?? ""} />
        </div>
      );
    }
    // A clip that isn't published yet: where it goes, and how to record it.
    if (demo && !library.entry?.video)
      return (
        <div
          ref={mergeRefs(connect, move.ref)}
          className={cx("lp-embed", className, move.className)}
          data-clip-slot={demo}
          style={
            { ...move.style, "--embed-ratio": ratioOf(ratio) } as CSSProperties
          }
          {...move.attributes}
        >
          <div className="lp-embed-placeholder">
            <ClipHint demo={demo} />
          </div>
        </div>
      );
    const shape =
      ratio === videoOwnRatio ? videoShape(library.poster) : ratioOf(ratio);
    const player = library.entry?.video;
    // A demo's poster stood in for its clip; the published clip has its own.
    const cover = demo ? undefined : poster?.src;
    const view = (
      <div
        ref={mergeRefs(connect, move.ref, box)}
        className={cx("lp-embed", "lp-video", className, move.className)}
        data-provider="library"
        style={{ ...move.style, "--embed-ratio": shape } as CSSProperties}
        {...move.attributes}
      >
        <LibraryVideo
          id={libraryId}
          title={label}
          clip={clip}
          poster={cover}
          editing={enabled}
          onPlayer={measured ? setFile : undefined}
          chrome={measured}
        />
        {measured && key && (
          <PlayerChrome media={media} box={box} video={key} title={shown} />
        )}
        {statsSwitch}
      </div>
    );
    const deck =
      lesson && player ? (
        <lesson.Deck
          media={file?.element ?? null}
          start={file?.start}
          file={{
            sources: player.sources,
            poster:
              typeof cover === "string" && isSafeUrl(cover)
                ? cover
                : player.poster,
          }}
        />
      ) : null;
    return (
      <>
        {view}
        {deck}
        {insights}
      </>
    );
  }
  if (!video && !enabled) return null;
  const view = (
    <div
      ref={mergeRefs(connect, move.ref, nodeRef, box)}
      className={cx("lp-embed", "lp-video", className, move.className)}
      data-provider={video?.provider}
      style={
        { ...move.style, "--embed-ratio": ratioOf(ratio) } as CSSProperties
      }
      {...move.attributes}
    >
      {!video ? (
        <div className="lp-embed-placeholder">
          <SquarePlay aria-hidden="true" />
          <strong>Video</strong>
          <span>
            {url
              ? "This link isn't a YouTube, Vimeo or Loom video."
              : "Paste a YouTube, Vimeo or Loom link in the panel."}
          </span>
        </div>
      ) : playing && !enabled ? (
        <iframe
          ref={frameRef}
          className="lp-embed-frame"
          src={
            embed && video
              ? videoEmbedSrc(video, {
                  api: window.location.origin,
                  start: startAt,
                  bare: true,
                })
              : source
          }
          title={shown}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <VideoPoster
          video={video}
          name={shown}
          poster={poster}
          allowed={allowed}
          onPlay={
            enabled
              ? undefined
              : () => (embed ? void embed.play() : setPlayed(source))
          }
        />
      )}
      {embed && key && playing && (
        <PlayerChrome media={embed} box={box} video={key} title={shown} />
      )}
      {statsSwitch}
    </div>
  );
  return (
    <>
      {view}
      {lesson && <lesson.Deck media={embed} />}
      {insights}
    </>
  );
};
VideoEmbed.craft = {
  displayName: "Video",
  props: { url: "", ratio: "16 / 9", title: "" },
};

/** A clip's poster while the clip isn't published: an image, not a player. */
function ClipStill({ src, alt }: { src: string; alt: string }) {
  const image = useMediaImage(src, alt, {
    sizes: "(max-width: 810px) 100vw, 60vw",
  });
  return <img {...image} alt={alt} className="lp-video-image" />;
}

/**
 * The frame before play: the site's own poster, else (once the visitor
 * allows other sites' content) YouTube's thumbnail, else a dark card with
 * the provider and title. One button, labelled with the title; until
 * consent it also says where the video plays from.
 */
function VideoPoster({
  video,
  name,
  poster,
  allowed,
  onPlay,
}: {
  video: VideoSource;
  name: string;
  poster?: { src?: string; alt?: string };
  allowed: boolean;
  onPlay?: () => void;
}) {
  const own =
    typeof poster?.src === "string" && isSafeUrl(poster.src) ? poster.src : "";
  const thumb = own || !allowed ? null : videoPoster(video);
  const ownImage = useMediaImage(own, "", {
    sizes: "(max-width: 810px) 100vw, 60vw",
  });
  const noteId = useId();
  const root = useRef<HTMLElement | null>(null);
  // YouTube's 1280px frame, when the video has one: a missing one comes
  // back as a 120px placeholder, so it's checked before it's shown, and
  // only once the poster is near the screen and wider than the 480px one.
  const thumbLarge = thumb?.large;
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!thumbLarge || near || !element) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: "200px" },
    );
    io.observe(element);
    return () => io.disconnect();
  }, [thumbLarge, near]);
  const largeSrc = near ? thumbLarge : undefined;
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    if (!largeSrc) return;
    const width = root.current?.clientWidth ?? 0;
    if (width * window.devicePixelRatio <= 480) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => {
      if (live && probe.naturalWidth > 120) setLarge(largeSrc);
    };
    probe.src = largeSrc;
    return () => {
      live = false;
    };
  }, [largeSrc]);
  const image = own ? (
    <img {...ownImage} alt="" className="lp-video-image" />
  ) : thumb ? (
    <img
      src={large && large === largeSrc ? large : thumb.src}
      alt=""
      loading="lazy"
      decoding="async"
      className="lp-video-image"
    />
  ) : null;
  const content = (
    <>
      {image}
      {!image && (
        <span className="lp-video-card">
          {/* Until consent the note below names the provider. */}
          {allowed && (
            <span className="lp-video-provider">
              {videoProviders[video.provider]}
            </span>
          )}
          {name !== "Video" && <span className="lp-video-title">{name}</span>}
        </span>
      )}
      <span className="lp-video-play" aria-hidden="true">
        <svg viewBox="0 0 24 24" role="presentation">
          <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
        </svg>
      </span>
      {!allowed && (
        <span id={noteId} className="lp-video-note">
          {`Plays from ${videoProviders[video.provider]}`}
        </span>
      )}
    </>
  );
  if (!onPlay)
    return (
      <div
        ref={(element) => {
          root.current = element;
        }}
        className="lp-video-poster"
        data-editor-poster
      >
        {content}
      </div>
    );
  return (
    <button
      ref={(element) => {
        root.current = element;
      }}
      type="button"
      className="lp-video-poster"
      aria-label={`Play video: ${name}`}
      aria-describedby={allowed ? undefined : noteId}
      onClick={onPlay}
    >
      {content}
    </button>
  );
}

/* Map --------------------------------------------------------------- */

export type MapEmbedProps = {
  /** An address or place, or a Google Maps embed link. */
  place?: string;
  zoom?: number;
  ratio?: string;
  /** What the map shows, for screen readers; "Map of <place>" by default. */
  title?: string;
  style?: Styles;
  motion?: Motion;
};

const mapTitle = (source: MapSource, title: unknown) =>
  textOf(title) || (source.kind === "place" ? `Map of ${source.query}` : "Map");

/**
 * Google's map runs in a sandbox that still lets it work (its scripts, its
 * own origin's storage, "View larger map" in a new tab) but never lets it
 * navigate the page.
 */
const mapSandbox =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";

export const MapEmbed: UserComponent<MapEmbedProps> = ({
  place = "",
  zoom,
  ratio,
  title = "",
  style,
  motion,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const className = useStyleClass(style);
  const move = useMotion(motion, "map");
  const consent = useEmbedConsent();
  const frame = useFocusOnLoad(consent);
  const source = useMemo(
    () => (typeof place === "string" ? parseMapPlace(place) : null),
    [place],
  );
  if (!source && !enabled) return null;
  const name = source ? mapTitle(source, title) : "Map";
  const open = source ? mapOpenHref(source) : null;
  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      className={cx("lp-embed", "lp-map", className, move.className)}
      style={
        { ...move.style, "--embed-ratio": ratioOf(ratio) } as CSSProperties
      }
      data-waiting={source && !enabled && !consent.show ? "" : undefined}
      {...move.attributes}
    >
      {source && !enabled && consent.show ? (
        <iframe
          ref={frame}
          className="lp-embed-frame"
          src={mapEmbedSrc(source, zoom)}
          title={name}
          loading="lazy"
          allowFullScreen
          sandbox={mapSandbox}
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : source && !enabled ? (
        <ConsentPlaceholder
          className="lp-map-placeholder"
          icon={<MapPin aria-hidden="true" />}
          name={source.kind === "place" ? source.query : name}
          action="Show map"
          note="Loads from Google Maps, which may set cookies"
          onLoad={consent.load}
          links={
            open && (
              <a href={open} target="_blank" rel="noopener noreferrer">
                Open in Google Maps
              </a>
            )
          }
        />
      ) : (
        // The map isn't loaded in the editor: it would take the clicks and
        // the scroll that select and move the layer.
        <div className="lp-embed-placeholder lp-map-placeholder">
          <MapPin aria-hidden="true" />
          <strong>
            {source?.kind === "place"
              ? source.query
              : source
                ? "Google Maps embed"
                : "Map"}
          </strong>
          <span>
            {source
              ? "The map loads on the live page."
              : place
                ? "Type an address or paste a Google Maps embed link."
                : "Type an address or place in the panel."}
          </span>
        </div>
      )}
    </div>
  );
};
MapEmbed.craft = {
  displayName: "Map",
  props: { place: "", zoom: 14, ratio: "16 / 9", title: "" },
};

/* HTML -------------------------------------------------------------- */

export type HtmlEmbedProps = {
  html?: string;
  /** Pixels. */
  height?: number;
  /** Grow and shrink to the content's height (up to the most an embed takes). */
  fit?: boolean;
  /** What the embed is, for screen readers. */
  title?: string;
  style?: Styles;
  motion?: Motion;
};

// Runs inside the sandbox: reports the content's height to the page, which
// only takes it from this embed's own frame. It measures the body (a
// flow-root, so floats and margins count), not the document: the document
// is never shorter than the frame, so it could grow but never shrink. The
// page asks again ("measure") once it listens, as a server-rendered frame
// may have reported before the page's script ran.
const reportHeight =
  "<script>(function(){var last=0;function send(force){var b=document.body;if(!b)return;var h=Math.ceil(b.getBoundingClientRect().height);if(force||h!==last){last=h;parent.postMessage({lpEmbedHeight:h},'*')}}function start(){new ResizeObserver(function(){send()}).observe(document.body);send()}if(document.body)start();else addEventListener('DOMContentLoaded',start);addEventListener('load',function(){send()});addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.lpEmbedMeasure===true)send(true)})})()</script>";

/**
 * The embed's document. Links open in a new window (the sandbox lets the
 * frame open popups, not navigate the page). An iframe's srcdoc is never in
 * quirks mode, so the code needn't bring a doctype.
 */
function htmlEmbedDocument(html: string, fit: boolean) {
  return `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html,body{margin:0}body{display:flow-root}</style>${fit ? reportHeight : ""}${html}`;
}

export const HtmlEmbed: UserComponent<HtmlEmbedProps> = ({
  html = "",
  height,
  fit = false,
  title = "",
  style,
  motion,
}) => {
  const connect = useBlockRoot<HTMLElement>();
  const enabled = useEditing();
  const className = useStyleClass(style);
  const move = useMotion(motion, "html");
  const consent = useEmbedConsent();
  const frame = useFocusOnLoad(consent);
  const live = !enabled && consent.show;
  // Whole pixels within the limits (the limits are whole, so rounding up
  // before or after keeping within them is the same).
  const set = Math.ceil(numberIn(height, embedLimits.height, 360));
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (!fit || !live) return;
    // Only this embed's own frame says how tall it is.
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow)
        return;
      const value = numberIn(
        (event.data as { lpEmbedHeight?: unknown } | null)?.lpEmbedHeight,
        embedLimits.height,
        null,
      );
      if (value !== null) setMeasured(Math.ceil(value));
    };
    window.addEventListener("message", onMessage);
    // A frame that already reported, before this listened, says it again.
    frame.current?.contentWindow?.postMessage({ lpEmbedMeasure: true }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [fit, live, frame]);
  const code = typeof html === "string" ? html.slice(0, embedLimits.html) : "";
  const srcDoc = useMemo(() => htmlEmbedDocument(code, fit), [code, fit]);
  if (!code.trim() && !enabled) return null;
  const shown = fit && measured ? measured : set;
  const name = textOf(title) || "Embedded content";
  return (
    <div
      ref={mergeRefs(connect, move.ref)}
      className={cx("lp-embed", "lp-html", className, move.className)}
      style={{ ...move.style, "--embed-height": `${shown}px` } as CSSProperties}
      data-waiting={enabled || live ? undefined : ""}
      {...move.attributes}
    >
      {enabled ? (
        // The code runs only on the live page; here it's shown as text.
        <div className="lp-embed-placeholder lp-html-placeholder">
          <CodeXml aria-hidden="true" />
          <strong>HTML embed</strong>
          <span>
            {code.trim()
              ? `Runs on the live page, in a sandbox. ${code.length.toLocaleString("en-GB")} characters.`
              : "Paste embed code in the panel."}
          </span>
          {code.trim() && <pre>{code.slice(0, 400)}</pre>}
        </div>
      ) : live ? (
        <iframe
          ref={frame}
          className="lp-embed-frame"
          title={name}
          sandbox={htmlEmbedSandbox}
          srcDoc={srcDoc}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <ConsentPlaceholder
          icon={<CodeXml aria-hidden="true" />}
          name={name}
          action="Load content"
          note="Runs code from other sites"
          onLoad={consent.load}
        />
      )}
    </div>
  );
};
HtmlEmbed.craft = {
  displayName: "HTML embed",
  props: { html: "", height: 360, fit: false, title: "" },
};
