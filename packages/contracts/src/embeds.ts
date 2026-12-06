// Embeds and interactive primitives (PRD 79, part A): videos from YouTube,
// Vimeo and Loom, Google Maps, an admin's own HTML in a sandbox, tabs, an
// accordion and a slideshow. Embed addresses are checked against a strict
// list per provider (https, the provider's own hosts, the shapes of its
// links), here, so the editor's field and the server's save refuse the same
// things with the same words. The web builds the player and map addresses
// from what these parse, never from the pasted text.

import { demoFeaturePattern, docVideoLimits } from "./doc-video.js";
import { isNumberIn, numberIn, oneOf } from "./layout.js";
import { siteCodeLimits } from "./site-code.js";

export const embedLimits = {
  /** An HTML embed's code, as long as the site's custom code may be. */
  html: siteCodeLimits.code,
  /** A map's place or address. */
  place: 200,
  /** An HTML embed's height in pixels. */
  height: { min: 40, max: 4000 },
  /** A map's zoom (Google's 1, the world, to 21, a building). */
  zoom: { min: 1, max: 21 },
  /** Seconds a slideshow shows each slide when it plays by itself. */
  interval: { min: 2, max: 30 },
  /** Slides a slideshow shows at once on desktop. */
  perView: { min: 1, max: 4 },
} as const;

/** The shapes an embed can take, as CSS aspect ratios. */
export const embedRatios = ["16 / 9", "4 / 3", "1 / 1", "9 / 16", "21 / 9"];
/**
 * A library video can also take its own shape, read from its poster
 * (PRD 89): a 16:10 screen recording shows without bars.
 */
export const videoOwnRatio = "auto";
export const videoRatios = [videoOwnRatio, ...embedRatios];

/**
 * A media-library video as a Video block keeps it: the canonical address
 * of its MP4 or WebM (`/media/<id>/original.mp4`), which stays the same
 * when the file is replaced. Its poster, captions and other format come
 * with it from the library.
 */
const libraryVideo = /^\/media\/[0-9a-f]{32}\/original\.(?:mp4|webm)$/;
export const isLibraryVideo = (value: unknown): value is string =>
  typeof value === "string" && libraryVideo.test(value);

/** The primitives that hold Items: one per tab, question or slide. */
export const itemContainerNames = ["Tabs", "Accordion", "Slideshow"] as const;
export type ItemContainerName = (typeof itemContainerNames)[number];
const itemContainerSet: ReadonlySet<string> = new Set(itemContainerNames);
/** Whether a block is one of the containers that hold Items. */
export const isItemContainer = (
  name: string | undefined,
): name is ItemContainerName => itemContainerSet.has(name ?? "");
/** What one Item is called in each container, in the editor. */
export const itemNames: Record<ItemContainerName, string> = {
  Tabs: "Tab",
  Accordion: "Question",
  Slideshow: "Slide",
};
/** The looks tabs and an accordion come in; the first is the default. */
export const tabLooks = ["pills", "line"] as const;
export const accordionLooks = ["cards", "lines"] as const;

export const videoProviders = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  loom: "Loom",
} as const;

export type VideoSource =
  | { provider: "youtube"; id: string; start?: number }
  | { provider: "vimeo"; id: string; hash?: string }
  | { provider: "loom"; id: string };

export const embedErrors = {
  video: "Paste a YouTube, Vimeo or Loom link, like https://youtu.be/…",
  libraryVideo: "Choose an MP4 or WebM video from the media library.",
  demo: "Choose a demo clip by its key, like forms.",
  map: "Type an address or paste a Google Maps embed link.",
  mapShortLink:
    "Short Google Maps links can't be shown on a page. Type the address instead, or use Share → Embed a map in Google Maps and paste that.",
  html: `Embed code can be up to ${embedLimits.html.toLocaleString("en-GB")} characters.`,
} as const;

/** An https address with no login, port or stray characters, else null. */
function httpsUrl(value: string): URL | null {
  if (!/^https:\/\//i.test(value) || /[\s\p{Cc}\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port !== ""
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

const youtubeHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const vimeoHosts = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const loomHosts = new Set(["loom.com", "www.loom.com"]);

const youtubeId = /^[A-Za-z0-9_-]{11}$/;
const vimeoId = /^\d{1,12}$/;
const vimeoHash = /^[0-9a-f]{6,20}$/i;
const loomId = /^[0-9a-f]{32}$/i;

/** "90", "90s", "1m30s" or "1h2m3s" as seconds; undefined otherwise. */
function seconds(value: string | null) {
  if (!value) return undefined;
  if (/^\d+s?$/.test(value)) return Number.parseInt(value, 10) || undefined;
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!parts || !value) return undefined;
  const [, h = "0", m = "0", s = "0"] = parts;
  return Number(h) * 3600 + Number(m) * 60 + Number(s) || undefined;
}

/**
 * A pasted video link as the video it shows, or null when it isn't a
 * YouTube, Vimeo or Loom link over https.
 */
export function parseVideoUrl(value: string): VideoSource | null {
  const url = httpsUrl(value.trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (youtubeHosts.has(host)) {
    let id: string | undefined;
    if (host === "youtu.be") id = parts.length === 1 ? parts[0] : undefined;
    else if (parts[0] === "watch" && parts.length === 1)
      id = url.searchParams.get("v") ?? undefined;
    else if (
      ["embed", "shorts", "live", "v"].includes(parts[0] ?? "") &&
      parts.length === 2
    )
      id = parts[1];
    if (!id || !youtubeId.test(id)) return null;
    const start = seconds(
      url.searchParams.get("t") ?? url.searchParams.get("start"),
    );
    return start
      ? { provider: "youtube", id, start }
      : { provider: "youtube", id };
  }
  if (vimeoHosts.has(host)) {
    let id: string | undefined;
    let hash: string | undefined;
    if (host === "player.vimeo.com") {
      if (parts[0] === "video" && parts.length === 2) id = parts[1];
      hash = url.searchParams.get("h") ?? undefined;
    } else if (parts.length === 1 || parts.length === 2) {
      // vimeo.com/<id>, or /<id>/<hash> for an unlisted video.
      [id, hash] = parts;
      if (parts.length === 1) hash = url.searchParams.get("h") ?? undefined;
    } else if (parts[0] === "channels" && parts.length === 3) id = parts[2];
    else if (
      parts[0] === "groups" &&
      parts[2] === "videos" &&
      parts.length === 4
    )
      id = parts[3];
    else if (
      (parts[0] === "album" || parts[0] === "showcase") &&
      parts[2] === "video" &&
      parts.length === 4
    )
      id = parts[3];
    if (!id || !vimeoId.test(id)) return null;
    if (hash !== undefined && !vimeoHash.test(hash)) return null;
    return hash ? { provider: "vimeo", id, hash } : { provider: "vimeo", id };
  }
  if (loomHosts.has(host)) {
    const id =
      (parts[0] === "share" || parts[0] === "embed") && parts.length === 2
        ? parts[1]
        : undefined;
    if (!id || !loomId.test(id)) return null;
    return { provider: "loom", id };
  }
  return null;
}

/** The hosts a YouTube or Vimeo player sends its messages from (PRD 128). */
export const videoPlayerOrigins = {
  youtube: "https://www.youtube-nocookie.com",
  vimeo: "https://player.vimeo.com",
} as const;

/**
 * The player's address, loaded only when the visitor presses play: YouTube's
 * privacy-enhanced host, Vimeo with tracking off, Loom's embed.
 *
 * A lesson's player (PRD 128) drives YouTube and Vimeo by message: `api`
 * is the page's origin, which YouTube answers to, and `start` the second
 * to start at (the lesson's saved place, or a chapter).
 */
export function videoEmbedSrc(
  video: VideoSource,
  options: {
    api?: string;
    start?: number;
    /**
     * The site's own player draws the controls (PRD 132): the provider's
     * are hidden. Vimeo hides its own only on a paid Vimeo plan.
     */
    bare?: boolean;
  } = {},
) {
  const own = video.provider === "youtube" ? video.start : undefined;
  const start = Math.max(0, Math.floor(options.start ?? own ?? 0));
  switch (video.provider) {
    case "youtube":
      return `${videoPlayerOrigins.youtube}/embed/${video.id}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ""}${options.api ? `&enablejsapi=1&origin=${encodeURIComponent(options.api)}` : ""}${options.bare ? "&controls=0&disablekb=1&iv_load_policy=3&fs=0" : ""}`;
    case "vimeo":
      return `${videoPlayerOrigins.vimeo}/video/${video.id}?dnt=1&autoplay=1${video.hash ? `&h=${video.hash}` : ""}${options.bare ? "&controls=0&keyboard=0" : ""}${start ? `#t=${start}s` : ""}`;
    case "loom":
      return `https://www.loom.com/embed/${video.id}?autoplay=1`;
  }
}

/**
 * A YouTube video's own poster: the 480px frame every video has, and the
 * 1280px one many have. Vimeo and Loom need a request to their APIs for
 * theirs, so they show the site's own poster instead.
 */
export function videoPoster(video: VideoSource) {
  if (video.provider !== "youtube") return null;
  return {
    src: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
    large: `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`,
  };
}

/**
 * What the editor's video field stores for pasted text: the link with
 * https:// added when it was left off, or an error to show.
 */
export function videoInput(
  text: string,
): { value: string } | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { value: "" };
  const value = withHttps(trimmed);
  return parseVideoUrl(value) ? { value } : { error: embedErrors.video };
}

function withHttps(text: string) {
  if (/^http:\/\//i.test(text)) return `https://${text.slice(7)}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) && !text.startsWith("/"))
    return `https://${text}`;
  return text;
}

/* Maps ------------------------------------------------------------- */

export type MapSource =
  | { kind: "place"; query: string }
  | { kind: "embed"; pb: string };

const mapHosts = new Set(["www.google.com", "google.com", "maps.google.com"]);
const looksLikeLink = (text: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(text) || /^(\/\/|www\.|maps\.)/i.test(text);
/** An embed link's map, as Google writes it: `!`-separated, percent-escaped. */
const mapPb = /^[!A-Za-z0-9._~%*-]+$/;

/** A place name or address the map can search for, else null. */
function mapQuery(text: string): MapSource | null {
  const query = text.trim();
  if (!query || query.length > embedLimits.place) return null;
  if (looksLikeLink(query) || /[<>\p{Cc}]/u.test(query)) return null;
  return { kind: "place", query };
}

/**
 * A map's place as the map it shows: an address or place name, searched on
 * Google Maps, or a Google Maps embed link (Share → Embed a map). An older
 * `output=embed` link becomes the place it searched for. Anything else is
 * null. Only these parts are kept: the iframe's address is always rebuilt
 * from them, never taken from the pasted link.
 */
export function parseMapPlace(value: string): MapSource | null {
  const text = value.trim();
  if (!text) return null;
  if (!looksLikeLink(text)) return mapQuery(text);
  const url = httpsUrl(text);
  if (!url || !mapHosts.has(url.hostname.toLowerCase())) return null;
  if (url.pathname === "/maps/embed") {
    // The raw value: decoding it would turn %3A and %20 into characters
    // the check refuses.
    const pb = url.search
      .slice(1)
      .split("&")
      .find((pair) => pair.startsWith("pb="))
      ?.slice(3);
    return pb && mapPb.test(pb) ? { kind: "embed", pb } : null;
  }
  const onMaps = url.pathname === "/maps" || url.pathname.startsWith("/maps/");
  if (!onMaps || url.searchParams.get("output") !== "embed") return null;
  return mapQuery(url.searchParams.get("q") ?? "");
}

/** The map's address for the iframe. A place needs no API key. */
export function mapEmbedSrc(source: MapSource, zoom?: number) {
  if (source.kind === "embed")
    return `https://www.google.com/maps/embed?pb=${source.pb}`;
  const z = Math.round(numberIn(zoom, embedLimits.zoom, 14));
  return `https://www.google.com/maps?q=${encodeURIComponent(source.query)}&z=${z}&output=embed`;
}

/** The place on Google Maps itself, for a visitor who'd rather go there. */
export function mapOpenHref(source: MapSource) {
  return source.kind === "place"
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(source.query)}`
    : null;
}

/**
 * What the editor's map field stores for pasted text: an address as typed;
 * an embed link, or the src of a pasted `<iframe>` snippet, as Google's own
 * embed address; a Google Maps place, search or `output=embed` link as its
 * place name. Short links can't be followed, so they get their own error.
 */
export function mapInput(text: string): { value: string } | { error: string } {
  let trimmed = text.trim();
  if (!trimmed) return { value: "" };
  const snippet = /^<iframe\b[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(trimmed);
  if (snippet?.[1]) trimmed = snippet[1].replaceAll("&amp;", "&");
  if (/^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(trimmed))
    return { error: embedErrors.mapShortLink };
  if (looksLikeLink(trimmed)) {
    const value = withHttps(trimmed);
    const parsed = parseMapPlace(value);
    if (parsed)
      return {
        value: parsed.kind === "place" ? parsed.query : mapEmbedSrc(parsed),
      };
    const url = httpsUrl(value);
    if (url && mapHosts.has(url.hostname.toLowerCase())) {
      // A place or search page: its name, which the map then searches.
      const parts = url.pathname.split("/").filter(Boolean);
      const onMaps = parts[0] === "maps" || url.hostname === "maps.google.com";
      const named =
        parts[0] === "maps" && (parts[1] === "place" || parts[1] === "search")
          ? parts[2]
          : undefined;
      const query = onMaps
        ? (named ?? url.searchParams.get("q") ?? undefined)
        : undefined;
      if (query) {
        let place = query.replaceAll("+", " ");
        try {
          place = decodeURIComponent(place);
        } catch {
          // Keep it as it came.
        }
        if (parseMapPlace(place)?.kind === "place") return { value: place };
      }
    }
    return { error: embedErrors.map };
  }
  return parseMapPlace(trimmed)
    ? { value: trimmed }
    : { error: embedErrors.map };
}

/* HTML embeds ------------------------------------------------------ */

/**
 * The sandbox an HTML embed runs in: its scripts run and its links may open
 * new windows, but it gets an origin of its own (never `allow-same-origin`),
 * so it can't read the site's cookies, storage or page.
 */
export const htmlEmbedSandbox = "allow-scripts allow-popups";

/* Checks on save --------------------------------------------------- */

type Props = Record<string, unknown>;
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);
const isBoolean = (value: unknown) => typeof value === "boolean";
const isString = (value: unknown): value is string => typeof value === "string";
const titleIssue = "An embed's title must be text.";
const labelIssue = "A label must be text.";

/**
 * What's wrong with an embed's or an interactive primitive's own props, in
 * words for the person saving, or null. Styles, links and lengths are
 * checked with every block's (`layoutIssues`, `pageContentSchema`).
 */
export function embedIssue(name: string, props: Props): string | null {
  switch (name) {
    case "VideoEmbed": {
      if (!optional(props.title, isString)) return titleIssue;
      const url = props.url;
      if (
        url !== undefined &&
        url !== "" &&
        !(isString(url) && parseVideoUrl(url))
      )
        return embedErrors.video;
      // A library video (PRD 89), which plays instead of the link.
      const src = props.src;
      if (src !== undefined && src !== "" && !isLibraryVideo(src))
        return embedErrors.libraryVideo;
      // A feature's demo clip by its key (PRD 91), which plays instead of
      // both, once it's published.
      const demo = props.demo;
      if (
        demo !== undefined &&
        demo !== "" &&
        !(
          isString(demo) &&
          demo.length <= docVideoLimits.feature &&
          demoFeaturePattern.test(demo)
        )
      )
        return embedErrors.demo;
      if (!optional(props.clip, isBoolean))
        return "Whether a video plays as a clip must be true or false.";
      if (!oneOf(videoRatios, props.ratio))
        return "A video's shape must be one of the listed ratios.";
      return null;
    }
    case "MapEmbed": {
      if (!optional(props.title, isString)) return titleIssue;
      const place = props.place;
      if (
        place !== undefined &&
        place !== "" &&
        !(isString(place) && parseMapPlace(place))
      )
        return embedErrors.map;
      if (!optional(props.zoom, (v) => isNumberIn(v, embedLimits.zoom)))
        return "A map's zoom is 1 to 21.";
      if (!oneOf(embedRatios, props.ratio))
        return "A map's shape must be one of the listed ratios.";
      return null;
    }
    case "HtmlEmbed":
      if (!optional(props.title, isString)) return titleIssue;
      if (
        !optional(
          props.html,
          (v) => isString(v) && v.length <= embedLimits.html,
        )
      )
        return embedErrors.html;
      if (!optional(props.height, (v) => isNumberIn(v, embedLimits.height)))
        return `An embed's height is ${embedLimits.height.min} to ${embedLimits.height.max} pixels.`;
      if (!optional(props.fit, isBoolean))
        return "An embed's fit is on or off.";
      return null;
    case "Slideshow":
      if (!optional(props.label, isString)) return labelIssue;
      if (!optional(props.perView, (v) => isNumberIn(v, embedLimits.perView)))
        return "A slideshow shows 1 to 4 slides at once.";
      if (!optional(props.interval, (v) => isNumberIn(v, embedLimits.interval)))
        return "A slideshow shows each slide for 2 to 30 seconds.";
      for (const key of ["autoplay", "loop", "arrows", "dots"])
        if (!optional(props[key], isBoolean))
          return "A slideshow's switches are on or off.";
      return null;
    case "Tabs":
      if (!optional(props.label, isString)) return labelIssue;
      return oneOf(tabLooks, props.look)
        ? null
        : "Tabs look like pills or a line.";
    case "Accordion":
      for (const key of ["multiple", "first"])
        if (!optional(props[key], isBoolean))
          return "An accordion's switches are on or off.";
      return oneOf(accordionLooks, props.look)
        ? null
        : "An accordion looks like cards or lines.";
    case "Item":
      return optional(props.label, isString) ? null : labelIssue;
    case "Image":
      return optional(props.lightbox, isBoolean)
        ? null
        : "An image's full-screen view is on or off.";
    default:
      return null;
  }
}
