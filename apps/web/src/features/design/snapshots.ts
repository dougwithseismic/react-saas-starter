/*
 * Snapshots of workshop states, for the cards and maps that show many at a
 * time. A live frame boots the whole app for one component; a snapshot is
 * the same state drawn by a renderer frame that boots once and draws one
 * state after another (snapshot-renderer.tsx), captured as WebP. Kept in
 * memory and in IndexedDB under the app's build, so a component is drawn
 * once per build per browser: a new deploy draws them again, and old
 * builds' snapshots are cleared. While a canvas moves, nothing is drawn
 * (frames.ts). One that can't be taken is null, and the view draws the
 * live frame instead.
 */
import { sessionFromParent } from "../../lib/frame-session";
import { isMoving, onStill, tooLong, turns } from "./frames";
import {
  type FrameMessage,
  frameSrc,
  isWorkshopMessage,
  type RendererMessage,
  type SnapshotJob,
} from "./workshop";

export type Snapshot = {
  /** An object URL for the WebP. */
  url: string;
  /** The height drawn, as a live frame would report it. */
  height: number;
  /** The height the image covers, in the frame's CSS pixels. */
  captured: number;
};

/** How many renderer frames draw at once: they share the page's main thread. */
const rendererCount = 2;

function hash(text: string) {
  let h = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    h ^= text.charCodeAt(at);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * The app's build: its hashed scripts and stylesheets, which change with
 * any change to the code a snapshot draws. In development, this page load.
 */
let buildNow: string | undefined;
export function buildId() {
  if (buildNow) return buildNow;
  const assets =
    typeof document === "undefined"
      ? []
      : [
          ...document.querySelectorAll<HTMLScriptElement>(
            'script[type="module"][src]',
          ),
        ]
          .map((script) => script.src)
          .concat(
            [
              ...document.querySelectorAll<HTMLLinkElement>(
                'link[rel="stylesheet"][href]',
              ),
            ].map((link) => link.href),
          );
  const hashed = assets.some((src) => /\/assets\/[^/]+-[\w-]{8,}\./.test(src));
  buildNow = hashed
    ? `b${hash(assets.sort().join("|"))}`
    : `dev${Date.now().toString(36)}`;
  return buildNow;
}

/** The key a snapshot is kept under: the job, its build, and `extra` (a site block's styles). */
export function snapshotKey(job: SnapshotJob, extra = "") {
  return [
    buildId(),
    job.id,
    job.state,
    job.theme,
    job.width,
    job.height,
    job.crop,
    job.scale,
    extra,
  ].join("|");
}

/** The scale to capture at for a frame shown at `shown` of its size: crisp at 2x, and zoomed in a little. */
export function captureScale(shown: number) {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const wanted = shown * Math.max(1, dpr) * 1.5;
  return wanted <= 0.5 ? 0.5 : wanted <= 1 ? 1 : 2;
}

// Memory: the snapshots taken or read this session.
const memory = new Map<string, Snapshot>();
export const snapshotNow = (key: string) => memory.get(key);

function remember(
  key: string,
  stored: { image: Blob; height: number; captured: number },
) {
  const snapshot: Snapshot = {
    url: URL.createObjectURL(stored.image),
    height: stored.height,
    captured: stored.captured,
  };
  memory.set(key, snapshot);
  return snapshot;
}

/* IndexedDB: kept between visits, for this build only. */
type Stored = {
  key: string;
  build: string;
  image: Blob;
  height: number;
  captured: number;
};
const storeName = "snapshots";
let database: Promise<IDBDatabase | null> | undefined;

function openDatabase() {
  database ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const request = indexedDB.open("design-snapshots", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore(storeName, { keyPath: "key" });
      request.onsuccess = () => {
        resolve(request.result);
        prune(request.result);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return database;
}

/** Clears snapshots from other builds, once the page has a moment. */
function prune(db: IDBDatabase) {
  const run = () => {
    try {
      const cursor = db
        .transaction(storeName, "readwrite")
        .objectStore(storeName)
        .openCursor();
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return;
        if ((at.value as Stored).build !== buildId()) at.delete();
        at.continue();
      };
    } catch {
      // Nothing kept is worth an error.
    }
  };
  if ("requestIdleCallback" in window)
    requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}

async function read(key: string): Promise<Stored | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db
        .transaction(storeName, "readonly")
        .objectStore(storeName)
        .get(key);
      request.onsuccess = () => resolve((request.result as Stored) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function write(record: Stored) {
  const db = await openDatabase();
  if (!db) return;
  try {
    db.transaction(storeName, "readwrite").objectStore(storeName).put(record);
  } catch {
    // Out of room, or private browsing: the snapshot lives in memory only.
  }
}

/* The renderer frames. */
type Renderer = { frame: HTMLIFrameElement; ready: Promise<boolean> };
const renderers: Renderer[] = [];
const idle: Renderer[] = [];
let broken = false;

function startRenderer(): Renderer {
  const frame = document.createElement("iframe");
  frame.src = frameSrc({ id: "", render: "1" });
  frame.title = "Snapshot renderer";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute(sessionFromParent, "");
  frame.dataset.snapshotRenderer = "";
  // On the screen, so it paints, but never seen or reached.
  Object.assign(frame.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: "390px",
    height: "400px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "-1",
  });
  const ready = new Promise<boolean>((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), tooLong);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow) return;
      if (!isWorkshopMessage<RendererMessage>(event.data)) return;
      if (event.data.type === "renderer-ready") done(true);
    };
    window.addEventListener("message", onMessage);
  });
  document.body.append(frame);
  return { frame, ready };
}

/** A renderer that's free, started if there's room for another. */
function takeRenderer() {
  const free = idle.pop();
  if (free?.frame.isConnected) return free;
  if (free) renderers.splice(renderers.indexOf(free), 1);
  const renderer = startRenderer();
  renderers.push(renderer);
  return renderer;
}

let jobs = 0;
type Rendered = Extract<RendererMessage, { type: "rendered" }>;

async function render(job: SnapshotJob): Promise<Rendered | null> {
  const renderer = takeRenderer();
  if (!(await renderer.ready)) {
    broken = true;
    renderer.frame.remove();
    return null;
  }
  const win = renderer.frame.contentWindow;
  if (!win) return null;
  Object.assign(renderer.frame.style, {
    width: `${job.width}px`,
    height: `${job.height}px`,
  });
  jobs += 1;
  const key = `job-${jobs}`;
  const done = await new Promise<Rendered | null>((resolve) => {
    const finish = (result: Rendered | null) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), tooLong);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== win) return;
      if (!isWorkshopMessage<RendererMessage | FrameMessage>(event.data))
        return;
      if (event.data.type === "rendered" && event.data.key === key)
        finish(event.data);
      else if (event.data.type === "error") finish(null);
    };
    window.addEventListener("message", onMessage);
    win.postMessage(
      {
        source: "workshop",
        type: "render",
        key,
        job,
      } satisfies RendererMessage,
      window.location.origin,
    );
  });
  idle.push(renderer);
  return done;
}

/** One state drawn at a time per renderer, those on screen first, none while a canvas moves. */
const renderTurns = turns(rendererCount, { paused: isMoving, resume: onStill });

// Renderers no one has needed for a while are let go.
const restAfter = 30_000;
let resting: ReturnType<typeof setTimeout> | undefined;
let drawingNow = 0;
function restLater() {
  clearTimeout(resting);
  resting = setTimeout(() => {
    if (drawingNow > 0 || asked.size > 0) return restLater();
    for (const renderer of renderers.splice(0)) renderer.frame.remove();
    idle.length = 0;
  }, restAfter);
}

type Asked = {
  promise: Promise<Snapshot | null | undefined>;
  wanted: number;
  stop: () => void;
};
const asked = new Map<string, Asked>();

/** Draws the job when a renderer's free; undefined when stopped before that. */
function drawn(job: SnapshotJob, key: string, seen: () => boolean) {
  let stop = () => {};
  const promise = new Promise<Snapshot | null | undefined>((resolve) => {
    let drawing = false;
    const giveBack = renderTurns(() => {
      drawing = true;
      drawingNow += 1;
      void render(job).then((done) => {
        drawingNow -= 1;
        restLater();
        giveBack();
        if (!done?.image) return resolve(null);
        const record = {
          key,
          build: buildId(),
          image: done.image,
          height: done.height,
          captured: done.captured,
        };
        void write(record);
        resolve(remember(key, record));
      });
    }, seen);
    stop = () => {
      if (drawing) return;
      giveBack();
      resolve(undefined);
    };
  });
  return { promise, stop: () => stop() };
}

/**
 * Asks for the snapshot kept under `key`: from memory, from IndexedDB, or
 * drawn when a renderer is free (`seen` ones first). Resolves to null when
 * it can't be taken, undefined when no one wants it any more. `cancel`
 * gives up its place in the queue, unless it's being drawn.
 */
export function requestSnapshot(
  job: SnapshotJob,
  key: string,
  seen: () => boolean,
) {
  const kept = memory.get(key);
  if (kept) return { promise: Promise.resolve(kept), cancel: () => {} };
  const already = asked.get(key);
  if (already) {
    already.wanted += 1;
    return { promise: already.promise, cancel: () => letGo(key) };
  }
  let stopped = false;
  let stopDrawing = () => {};
  const promise = read(key).then((stored) => {
    if (stored) return remember(key, stored);
    if (stopped) return undefined;
    if (broken) return null;
    const drawing = drawn(job, key, seen);
    stopDrawing = drawing.stop;
    return drawing.promise;
  });
  const entry: Asked = {
    promise,
    wanted: 1,
    stop: () => {
      stopped = true;
      stopDrawing();
    },
  };
  asked.set(key, entry);
  void promise.finally(() => {
    if (asked.get(key) === entry) asked.delete(key);
  });
  return { promise, cancel: () => letGo(key) };
}

function letGo(key: string) {
  const entry = asked.get(key);
  if (!entry) return;
  entry.wanted -= 1;
  if (entry.wanted > 0) return;
  asked.delete(key);
  entry.stop();
}
