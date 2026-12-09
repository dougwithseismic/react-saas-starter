/*
 * Saving a course or module for offline (PRD 137). First a size: the
 * server's plan names the lessons open to the member now, each is fetched
 * through the pages API (which seals what they can't open), and every file
 * the copies point at is measured. Then the save: copies, files, the app's
 * own files and the shell go in the cache, and the save in IndexedDB.
 * Updating a save does the same again, keeping files already stored.
 */
import {
  type OfflinePlan,
  offlineCacheName,
  offlinePlanSchema,
  offlineSpaceShare,
  offlineVideoCap,
} from "@repo/contracts";
import { z } from "zod";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { LessonPlayer } from "../courses/lesson-player";
import { preloadBlocks } from "../site/block-files";
import {
  appFilesIn,
  buildOf,
  offlineCopyOf,
  pageCopyKey,
  sealedPage,
} from "./files";
import {
  deleteFiles,
  load,
  type OfflineSave,
  progressCopyKey,
  putSave,
  removeSave,
  savedFiles,
  saveIdOf,
} from "./store";

export type Prepared = {
  plan: OfflinePlan;
  /** The copies to keep: the course page first, then each lesson's. */
  pages: { path: string; copy: Record<string, unknown> }[];
  /** Lessons the pages API sealed after all: never saved. */
  sealed: string[];
  /** Pictures, documents and captions, with their sizes. */
  files: { url: string; bytes: number }[];
  /** The library's videos; `kept` while within the cap. */
  videos: { url: string; bytes: number; kept: boolean }[];
  /** What the kept videos weigh. */
  videoBytes: number;
  /** Videos that play from YouTube, Vimeo or Loom. */
  elsewhere: number;
  /** The app's own files, and what they weigh. */
  app: string[];
  appBytes: number;
  /** Space left on the device, when the browser says. */
  free: number | null;
};

/** What a save of this preparation stores, in bytes. */
export function bytesOf(prepared: Prepared, videos: boolean) {
  return (
    prepared.files.reduce((total, item) => total + item.bytes, 0) +
    prepared.appBytes +
    (videos ? prepared.videoBytes : 0)
  );
}

export class OfflineSaveError extends Error {}

/** What to tell the member when a save, or an update of one, fails. */
export function problemOf(error: unknown, updating = false) {
  if (error instanceof OfflineSaveError) return error.message;
  if (error instanceof ApiError) {
    if (error.status === 401)
      return `Sign in again to ${updating ? "update" : "save"} this.`;
    if (error.status === 403) return "This course isn't open to your account.";
    if (error.status === 404) return "This course isn't available any more.";
  }
  if (error instanceof DOMException && error.name === "QuotaExceededError")
    return "There isn't enough space on this phone. Free some up, or save one module at a time.";
  return `It couldn't be ${updating ? "updated" : "saved"}. Check your connection and try again.`;
}

const planUrl = (slug: string, moduleId?: string | null) =>
  `/api/courses/${encodeURIComponent(slug)}/offline${
    moduleId ? `?module=${encodeURIComponent(moduleId)}` : ""
  }`;

/**
 * Runs `work` over `items`, at most `limit` at once, in order of results.
 * The first failure stops new work (and aborts `stop`, for the fetches in
 * flight), and is thrown once every lane has finished, so nothing lands
 * after the caller cleans up.
 */
async function eachLimit<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
  stop?: AbortController,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  let failure: { error: unknown } | null = null;
  const lane = async () => {
    while (!failure && next < items.length) {
      const index = next++;
      try {
        signal?.throwIfAborted();
        out[index] = await work(items[index] as T, index);
      } catch (error) {
        failure ??= { error };
        stop?.abort();
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, lane),
  );
  if (failure) throw (failure as { error: unknown }).error;
  return out;
}

/** A signal that aborts with `signal` or with `stop`. */
function linked(stop: AbortController, signal?: AbortSignal) {
  if (!signal) return stop.signal;
  if (signal.aborted) stop.abort();
  else signal.addEventListener("abort", () => stop.abort(), { once: true });
  return stop.signal;
}

/** A file's size, by a HEAD request; 0 when the server doesn't say. */
async function sizeOf(url: string, signal?: AbortSignal) {
  try {
    const response = await fetch(url, { method: "HEAD", signal });
    return Number(response.headers.get("Content-Length")) || 0;
  } catch {
    signal?.throwIfAborted();
    return 0;
  }
}

/** The build this page runs (its entry script), or "dev". */
export function currentBuild() {
  const script = document.querySelector<HTMLScriptElement>(
    'script[type="module"][src*="/assets/index-"]',
  );
  return script ? buildOf(script.outerHTML) : "dev";
}

/**
 * What a save would hold, measured before anything is stored. `known`
 * sizes (an update's) aren't asked again.
 */
export async function prepareSave(
  slug: string,
  moduleId: string | null,
  {
    signal,
    known = {},
    plan: given,
  }: {
    signal?: AbortSignal;
    known?: Record<string, number>;
    plan?: OfflinePlan;
  } = {},
): Promise<Prepared> {
  const origin = location.origin;
  const plan =
    given ?? (await api(planUrl(slug, moduleId), offlinePlanSchema, signal));
  const paths = [plan.course.path, ...plan.lessons.map((one) => one.path)];
  const raws = await eachLimit(
    paths,
    4,
    (path) => api(pageCopyKey(path, origin), z.unknown(), signal),
    signal,
  );
  const pages: Prepared["pages"] = [];
  const sealed: string[] = [];
  const files = new Set<string>();
  const videos = new Map<string, number>();
  let elsewhere = 0;
  raws.forEach((raw, index) => {
    const path = paths[index] as string;
    // The course page is public; a lesson sealed for them isn't saved.
    if (index > 0 && sealedPage(raw)) {
      sealed.push(plan.lessons[index - 1]?.title ?? path);
      return;
    }
    const made = offlineCopyOf(raw, origin);
    pages.push({ path, copy: made.copy });
    for (const url of made.files) files.add(url);
    for (const video of made.videos) videos.set(video.url, 0);
    elsewhere += made.elsewhere;
  });
  // The blocks and player the saved lessons draw with, loaded now so the
  // app's files below include them.
  await Promise.all([
    LessonPlayer.preload?.(),
    ...pages.map((one) =>
      preloadBlocks([
        (one.copy.page as { content?: unknown } | undefined)?.content,
        (one.copy.header as { content?: unknown } | null)?.content,
        (one.copy.footer as { content?: unknown } | null)?.content,
      ]),
    ),
  ]).catch(() => undefined);
  const measure = (url: string) =>
    url in known ? Promise.resolve(known[url] ?? 0) : sizeOf(url, signal);
  const fileList = [...files];
  const videoList = [...videos.keys()];
  const [fileSizes, videoSizes, estimate] = await Promise.all([
    eachLimit(fileList, 6, measure, signal),
    eachLimit(videoList, 6, measure, signal),
    navigator.storage?.estimate?.().catch(() => null) ?? null,
  ]);
  let videoBytes = 0;
  const videoItems = videoList.map((url, index) => {
    const bytes = videoSizes[index] ?? 0;
    // A video whose size the server doesn't give can't be held to the
    // cap: it stays online.
    const kept = bytes > 0 && videoBytes + bytes <= offlineVideoCap;
    if (kept) videoBytes += bytes;
    return { url, bytes, kept };
  });
  const entries = performance.getEntriesByType(
    "resource",
  ) as PerformanceResourceTiming[];
  const app = appFilesIn(
    entries.map((entry) => entry.name),
    origin,
  );
  const weights = new Map(
    entries.map((entry) => [entry.name.split("#")[0], entry.decodedBodySize]),
  );
  return {
    plan,
    pages,
    sealed,
    files: fileList.map((url, index) => ({
      url,
      bytes: fileSizes[index] ?? 0,
    })),
    videos: videoItems,
    videoBytes,
    elsewhere,
    app,
    appBytes: app.reduce((total, url) => total + (weights.get(url) ?? 0), 0),
    free:
      estimate?.quota !== undefined
        ? Math.max(0, estimate.quota - (estimate.usage ?? 0))
        : null,
  };
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });

/**
 * Stores a prepared save, telling `onProgress` as each file lands. A
 * failure or `signal` removes what it stored. Files another save (or the
 * one being updated) holds already aren't fetched again.
 */
export async function storeSave(
  prepared: Prepared,
  {
    videos: withVideos,
    userId,
    onProgress,
    signal,
    previous,
  }: {
    videos: boolean;
    userId: string;
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
    previous?: OfflineSave;
  },
): Promise<OfflineSave> {
  await load();
  const origin = location.origin;
  const { plan } = prepared;
  const bytes = bytesOf(prepared, withVideos);
  if (prepared.free !== null && bytes > prepared.free * offlineSpaceShare)
    throw new OfflineSaveError(
      "There isn't enough space on this phone. Free some up, or save one module at a time.",
    );
  await navigator.storage?.persist?.().catch(() => false);
  const cache = await caches.open(offlineCacheName);
  const shellKey = `${origin}/index.html`;
  const shell = await fetch("/index.html", { cache: "no-cache", signal });
  if (!shell.ok)
    throw new OfflineSaveError("The app couldn't be saved. Try again.");
  const shellHtml = await shell.clone().text();
  const build = buildOf(shellHtml);
  if (build !== currentBuild())
    throw new OfflineSaveError(
      "The site was just updated. Reload the page, then save again.",
    );
  const copies: [string, unknown][] = prepared.pages.map((one) => [
    pageCopyKey(one.path, origin),
    one.copy,
  ]);
  const quizzes = [
    ...new Set(plan.lessons.flatMap((one) => (one.quiz ? [one.quiz] : []))),
  ];
  const answers = [
    progressCopyKey(plan.course.slug, origin),
    ...quizzes.flatMap((form) => [
      `${origin}/api/forms/${encodeURIComponent(form)}`,
      `${origin}/api/forms/${encodeURIComponent(form)}/quiz`,
    ]),
  ];
  const items = [
    ...prepared.files,
    ...(withVideos ? prepared.videos.filter((one) => one.kept) : []),
  ];
  const sizes = Object.fromEntries(items.map((one) => [one.url, one.bytes]));
  const files = [...items.map((one) => one.url), ...prepared.app];
  const held = savedFiles();
  const stored: string[] = [];
  // A file that fails stops the rest, in flight too.
  const stop = new AbortController();
  const fetching = linked(stop, signal);
  const total = copies.length + answers.length + files.length + 1;
  let done = 0;
  const tick = () => onProgress?.(++done, total);
  try {
    await cache.put(shellKey, shell);
    stored.push(shellKey);
    tick();
    await Promise.all(
      copies.map(async ([key, body]) => {
        await cache.put(key, json(body));
        stored.push(key);
        tick();
      }),
    );
    await eachLimit(
      answers,
      4,
      async (url) => {
        const response = await fetch(url, {
          credentials: "include",
          signal: fetching,
        });
        // A quiz that can't be read now is left for online.
        if (response.ok) {
          await cache.put(url, response);
          stored.push(url);
        }
        tick();
      },
      signal,
      stop,
    );
    await eachLimit(
      files,
      4,
      async (url) => {
        if (held.has(url) && (await cache.match(url))) return tick();
        const response = await fetch(url, {
          credentials: "include",
          signal: fetching,
        });
        if (!response.ok || response.type !== "basic")
          throw new OfflineSaveError(
            `A file couldn't be saved (${new URL(url).pathname}). Try again.`,
          );
        await cache.put(url, response);
        stored.push(url);
        tick();
      },
      signal,
      stop,
    );
  } catch (error) {
    await deleteFiles(
      stored.filter((url) => !held.has(url)),
      [],
    ).catch(() => undefined);
    throw error;
  }
  const now = Date.now();
  const save: OfflineSave = {
    id: saveIdOf(plan.course.slug, plan.module?.id),
    userId,
    course: plan.course,
    module: plan.module,
    outline: plan.outline,
    lessons: plan.lessons.filter((lesson) =>
      prepared.pages.some((one) => one.path === lesson.path),
    ),
    paths: prepared.pages.map((one) => one.path),
    files: [
      ...new Set([
        shellKey,
        ...stored,
        ...files,
        ...copies.map(([key]) => key),
      ]),
    ],
    sizes,
    bytes,
    videos: withVideos,
    build,
    savedAt: now,
    checkedAt: now,
  };
  await putSave(save);
  // What the old save held and no save (this one included) holds now.
  if (previous) await deleteFiles(previous.files);
  return save;
}

/**
 * Checks a save against the server's plan and brings it up to date: a
 * changed lesson, outline or build is saved again; a 403 or 404 (access
 * ended, course unpublished) removes it.
 */
export async function refreshSave(
  save: OfflineSave,
  { force = false }: { force?: boolean } = {},
): Promise<"fresh" | "updated" | "removed"> {
  let plan: OfflinePlan;
  try {
    plan = await api(
      planUrl(save.course.slug, save.module?.id),
      offlinePlanSchema,
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 403 || error.status === 404)
    ) {
      await removeSave(save.id);
      return "removed";
    }
    throw error;
  }
  const same =
    plan.outline === save.outline &&
    plan.lessons.length === save.lessons.length &&
    plan.lessons.every(
      (lesson, index) =>
        save.lessons[index]?.id === lesson.id &&
        save.lessons[index]?.version === lesson.version,
    ) &&
    save.build === currentBuild();
  if (same && !force) {
    await putSave({ ...save, checkedAt: Date.now() });
    return "fresh";
  }
  const prepared = await prepareSave(
    save.course.slug,
    save.module?.id ?? null,
    {
      known: save.sizes,
      plan,
    },
  );
  await storeSave(prepared, {
    videos: save.videos,
    userId: save.userId,
    previous: save,
  });
  return "updated";
}

/** Update, pressed: null once done, or what to tell the member. */
export async function updateSave(save: OfflineSave): Promise<string | null> {
  try {
    return (await refreshSave(save, { force: true })) === "removed"
      ? "This course isn't open to your account any more, so it was removed from this phone."
      : null;
  } catch (error) {
    return problemOf(error, true);
  }
}
