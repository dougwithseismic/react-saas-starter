/*
 * What a saved lesson holds (PRD 137), worked out from its page as the
 * pages API gave it: the copy the service worker answers with offline, and
 * every file on the site itself the copy points at. Pure, so it's tested
 * without a browser.
 */
import { mediaIdOf } from "@repo/contracts";

// The files a save keeps besides videos: pictures, documents, captions
// and audio, by their extension.
const keptFile =
  /\.(png|jpe?g|gif|webp|avif|svg|ico|pdf|docx?|xlsx?|pptx?|odt|ods|odp|key|numbers|pages|csv|txt|rtf|md|zip|epub|vtt|srt|mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;
// What the server answers (as the service worker's serverPaths): never a
// file a save keeps. /media is the library, kept through the manifest.
const serverOnly =
  /^\/(api|r|feeds|l|mcp|preview|health|docs\/api)(\/|$)|^\/openapi\.json$|\/rss\.xml$/;
// Videos played from another service: never saved.
const elsewhereVideo =
  /^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|loom\.com)\//i;
// Addresses inside text (markdown, HTML, a srcset): absolute, or a path.
const addressIn =
  /https?:\/\/[^\s"'()<>[\]{}\\]+|(?<![\w./-])\/[\w@.~%+-][^\s"'()<>[\]{}\\]*/g;

/** An address on this site (absolute, without its fragment), or null. */
export function onSite(value: string, origin: string): string | null {
  if (value.startsWith("//")) return null;
  if (!value.startsWith("/") && !/^https?:\/\//i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || serverOnly.test(url.pathname)) return null;
  url.hash = "";
  return url.href;
}

/**
 * A library file's address on this site, wherever the page points at it
 * (a storage bucket's address included): the server answers
 * `/media/<id>/<file>` itself.
 */
export function libraryFile(src: string, origin: string): string | null {
  const id = mediaIdOf(src);
  if (!id) return onSite(src, origin);
  let url: URL;
  try {
    url = new URL(src, origin);
  } catch {
    return null;
  }
  const file = url.pathname.split("/").pop() ?? "";
  return `${origin}/media/${id}/${file}${url.search}`;
}

/** An address as a page shows it: the path alone for this site. */
const shown = (href: string, origin: string) =>
  href.startsWith(`${origin}/`) ? href.slice(origin.length) : href;

type Entry = {
  src: string;
  srcset: string;
  video?: {
    sources: { src: string; type: string }[];
    poster: string | null;
    captions: string | null;
    uploadedAt: string;
  };
};

export type SavedVideo = { id: string; url: string };

export type OfflineCopy = {
  /** The page as the save answers it offline. */
  copy: Record<string, unknown>;
  /** Every file on the site the copy points at, absolute, videos apart. */
  files: string[];
  /** The library's videos, one file each (the MP4 where there's a choice). */
  videos: SavedVideo[];
  /** How many videos play from YouTube, Vimeo or Loom. */
  elsewhere: number;
};

/**
 * A page as the pages API gave it, made into what a save keeps: each
 * library image at one size (its largest), each library video as one file
 * on this site with its poster and captions, and what can't run offline
 * (experiments, audiences, overlays, custom code) left out. Lists the files
 * it points at.
 */
export function offlineCopyOf(raw: unknown, origin: string): OfflineCopy {
  const page = { ...(raw as Record<string, unknown>) };
  const videos: SavedVideo[] = [];
  const media = page.media as Record<string, Entry> | undefined;
  if (media) {
    const next: Record<string, Entry> = {};
    for (const [id, entry] of Object.entries(media)) {
      const src = libraryFile(entry.src, origin);
      const kept: Entry = {
        ...entry,
        src: src ? shown(src, origin) : entry.src,
        srcset: "",
      };
      if (entry.video) {
        const { sources, poster, captions } = entry.video;
        const pick =
          sources.find(
            (one) => /mp4/i.test(one.type) || /\.mp4(\?|$)/i.test(one.src),
          ) ?? sources[0];
        const url = pick ? libraryFile(pick.src, origin) : null;
        const posterUrl = poster ? libraryFile(poster, origin) : null;
        const captionsUrl = captions ? libraryFile(captions, origin) : null;
        kept.video = {
          ...entry.video,
          sources:
            pick && url ? [{ src: shown(url, origin), type: pick.type }] : [],
          poster: posterUrl ? shown(posterUrl, origin) : poster,
          captions: captionsUrl ? shown(captionsUrl, origin) : captions,
        };
        if (url) videos.push({ id, url });
      }
      next[id] = kept;
    }
    page.media = next;
  }
  page.experiments = [];
  page.personalised = false;
  for (const left of ["overlays", "overlayRules", "inPlace", "code"])
    delete page[left];

  const files = new Set<string>();
  const elsewhere = new Set<string>();
  // The library's files the copy shows (each image at its one size, a
  // video's poster and captions): any other address of the same asset in
  // the content is its original, which the page never loads.
  const libraryIds = new Set<string>();
  const libraryShown = new Set<string>();
  for (const [id, entry] of Object.entries(
    (page.media ?? {}) as Record<string, Entry>,
  )) {
    libraryIds.add(id);
    for (const one of [entry.src, entry.video?.poster, entry.video?.captions]) {
      const href = one ? onSite(one, origin) : null;
      if (href) libraryShown.add(href);
    }
  }
  const videoFiles = new Set(videos.map((one) => one.url));
  const consider = (value: string) => {
    if (elsewhereVideo.test(value)) {
      elsewhere.add(value);
      return;
    }
    const href = onSite(value, origin);
    if (!href || videoFiles.has(href)) return;
    if (!keptFile.test(new URL(href).pathname)) return;
    const id = mediaIdOf(href);
    if (id && libraryIds.has(id) && !libraryShown.has(href)) return;
    files.add(href);
  };
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      for (const match of value.matchAll(addressIn)) consider(match[0]);
      return;
    }
    if (Array.isArray(value)) for (const item of value) walk(item);
    else if (value && typeof value === "object")
      for (const item of Object.values(value)) walk(item);
  };
  walk(page);
  return {
    copy: page,
    files: [...files],
    videos,
    elsewhere: elsewhere.size,
  };
}

/**
 * Whether the pages API sealed the lesson for them (a lock on the whole
 * page, a password, or no page at all): such a page is never saved. A
 * members-only block inside an open lesson stays sealed in the copy.
 */
export function sealedPage(raw: unknown): boolean {
  const page = raw as {
    missing?: boolean;
    locked?: boolean;
    page?: { content?: Record<string, unknown> };
  } | null;
  if (!page?.page?.content || page.missing || page.locked) return true;
  return Object.values(page.page.content).some((node) => {
    const one = node as {
      type?: { resolvedName?: string };
      props?: { sealed?: unknown; page?: unknown };
    };
    return (
      one.type?.resolvedName === "Locked" &&
      one.props?.sealed === true &&
      one.props?.page === true
    );
  });
}

/** The pages API's address for a page: the key its saved copy is kept under. */
export const pageCopyKey = (path: string, origin: string) =>
  `${origin}/api/pages?path=${encodeURIComponent(path)}`;

/**
 * The app's own files this page has loaded (the build's scripts and
 * styles; in development every module), so saved lessons open even when
 * the browser has let them go. Never the API, the library or the worker.
 */
export function appFilesIn(addresses: readonly string[], origin: string) {
  const out = new Set<string>();
  for (const address of addresses) {
    const href = onSite(address, origin);
    if (!href) continue;
    const path = new URL(href).pathname;
    if (
      path.startsWith("/media/") ||
      path === "/sw.js" ||
      path.startsWith("/__vite") ||
      path.includes(".hot-update.")
    )
      continue;
    out.add(href);
  }
  return [...out];
}

/** The build a shell loads (its entry script), or "dev" without one. */
export function buildOf(html: string): string {
  return /\/assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? "dev";
}
