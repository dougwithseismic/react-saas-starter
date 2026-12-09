/*
 * Where saves live on the device (PRD 137): the list of saves and the
 * queue of offline progress in IndexedDB, every file and copy in the Cache
 * API's `offline-courses` cache. Read once into memory, so the player asks
 * "is this saved?" without waiting; every change is written through and
 * told to the service worker, which answers from the cache offline.
 */
import {
  type CourseProgress,
  type OfflinePlan,
  offlineCacheName,
  offlineDbName,
} from "@repo/contracts";
import { joined, type QueueEntry } from "./queue";

/** One saved course, or one module of it. */
export type OfflineSave = {
  /** The course's address, with `/<module id>` for a module. */
  id: string;
  /** Who saved it; another member signing in forgets it. */
  userId: string;
  course: OfflinePlan["course"];
  module: OfflinePlan["module"];
  outline: string;
  lessons: OfflinePlan["lessons"];
  /** The addresses it opens offline (its lessons and the course page). */
  paths: string[];
  /** Every address it keeps in the cache, absolute. */
  files: string[];
  /** Each file's size in bytes, as it was saved. */
  sizes: Record<string, number>;
  bytes: number;
  /** Whether its library videos were saved. */
  videos: boolean;
  /** The build its app files are from. */
  build: string;
  savedAt: number;
  /** When it was last checked against the server's plan. */
  checkedAt: number;
};

export const saveIdOf = (slug: string, moduleId?: string | null) =>
  moduleId ? `${slug}/${moduleId}` : slug;

export const supported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "caches" in window &&
  "indexedDB" in window;

/* IndexedDB --------------------------------------------------------------- */

let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(offlineDbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("saves"))
        db.createObjectStore("saves", { keyPath: "id" });
      if (!db.objectStoreNames.contains("queue"))
        db.createObjectStore("queue", { keyPath: "key", autoIncrement: true });
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab deleting the database (signing out) closes this one.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

function run<T>(
  store: "saves" | "queue",
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return database().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const request = work(transaction.objectStore(store));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      }),
  );
}

/* In memory --------------------------------------------------------------- */

type State = { saves: OfflineSave[]; queue: QueueEntry[]; ready: boolean };
let state: State = { saves: [], queue: [], ready: false };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Reads the saves and the queue, once (again after `reload`). */
export function load(): Promise<void> {
  if (!supported()) {
    if (!state.ready) set({ ready: true });
    return Promise.resolve();
  }
  channel();
  loading ??= Promise.all([
    run<OfflineSave[]>("saves", "readonly", (store) => store.getAll()),
    run<QueueEntry[]>("queue", "readonly", (store) => store.getAll()),
  ])
    .then(([saves, queue]) => set({ saves, queue, ready: true }))
    .catch(() => set({ ready: true }));
  return loading;
}

/** Reads them again: another tab changed them. */
export function reload() {
  loading = null;
  return load();
}

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const snapshot = () => state;
const serverSnapshot: State = { saves: [], queue: [], ready: false };
export const serverState = () => serverSnapshot;

/** Tells the service worker and other tabs that saves changed. */
function announce() {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "offline-saved" });
    void navigator.serviceWorker?.ready.then((registration) =>
      registration.active?.postMessage({ type: "offline-saved" }),
    );
  } catch {
    // The worker reads them when it next starts.
  }
  channel()?.postMessage("changed");
}

let broadcast: BroadcastChannel | null | undefined;
function channel() {
  if (broadcast !== undefined) return broadcast;
  broadcast =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("offline-courses");
  if (broadcast) broadcast.onmessage = () => void reload();
  return broadcast;
}

/* Saves ------------------------------------------------------------------- */

/** Every address a save holds, for "is this file saved?". */
export function savedFiles(saves: readonly OfflineSave[] = state.saves) {
  return new Set(saves.flatMap((save) => save.files));
}

/** The save that holds a page, if any. */
export const saveHolding = (path: string) =>
  state.saves.find((save) => save.paths.includes(path)) ?? null;

export async function putSave(save: OfflineSave) {
  await run("saves", "readwrite", (store) => store.put(save));
  set({
    saves: [...state.saves.filter((one) => one.id !== save.id), save],
  });
  announce();
}

/**
 * Forgets a save and deletes its files that no other save holds. `keep`
 * are addresses a save about to be written holds.
 */
export async function removeSave(id: string, keep: readonly string[] = []) {
  const gone = state.saves.find((one) => one.id === id);
  await run("saves", "readwrite", (store) => store.delete(id));
  const rest = state.saves.filter((one) => one.id !== id);
  set({ saves: rest });
  if (gone) await deleteFiles(gone.files, [...savedFiles(rest), ...keep]);
  announce();
}

/** Deletes cached files, except those still held. */
export async function deleteFiles(
  files: readonly string[],
  held: Iterable<string> = savedFiles(),
) {
  const keep = new Set(held);
  const cache = await caches.open(offlineCacheName);
  await Promise.all(
    files.filter((url) => !keep.has(url)).map((url) => cache.delete(url)),
  );
}

/**
 * Every save and the queue, gone: on signing out, or another member
 * signing in on this device.
 */
export async function forgetAll() {
  set({ saves: [], queue: [] });
  if (!supported()) return;
  await Promise.all([
    caches.delete(offlineCacheName).catch(() => false),
    run("saves", "readwrite", (store) => store.clear()).catch(() => undefined),
    run("queue", "readwrite", (store) => store.clear()).catch(() => undefined),
  ]);
  announce();
}

/**
 * Forgets every save unless the one member they belong to is still the one
 * signed in: after signing out, or in as someone else (forgetThisDevice).
 */
export async function forgetUnlessOwner(
  stillOwner: (userId: string) => Promise<boolean>,
) {
  if (!supported()) return;
  await load();
  const owners = new Set([
    ...state.saves.map((save) => save.userId),
    ...state.queue.map((entry) => entry.userId),
  ]);
  if (owners.size === 0) return;
  const [only] = owners;
  if (owners.size === 1 && only && (await stillOwner(only).catch(() => false)))
    return;
  await forgetAll();
}

/**
 * Keeps a saved course's progress current in its copy, so it opens
 * offline as it was last seen online.
 */
export async function rememberProgress(slug: string, progress: CourseProgress) {
  if (!state.saves.some((save) => save.course.slug === slug)) return;
  try {
    const cache = await caches.open(offlineCacheName);
    await cache.put(
      progressCopyKey(slug, location.origin),
      new Response(JSON.stringify(progress), {
        headers: { "Content-Type": "application/json" },
      }),
    );
  } catch {
    // The copy from the last save stands.
  }
}

export const progressCopyKey = (slug: string, origin: string) =>
  `${origin}/api/courses/${encodeURIComponent(slug)}/progress`;

/* The queue --------------------------------------------------------------- */

/** Keeps an entry to send later; a lesson's progress joins its waiting one. */
export async function enqueue(entry: QueueEntry) {
  await load();
  const kept = joined(state.queue, entry);
  const key = await run<IDBValidKey>("queue", "readwrite", (store) =>
    store.put(kept),
  );
  const stored = { ...kept, key: Number(key) };
  set({
    queue: [...state.queue.filter((one) => one.key !== stored.key), stored],
  });
  channel()?.postMessage("changed");
}

export async function dequeue(key: number) {
  await run("queue", "readwrite", (store) => store.delete(key));
  set({ queue: state.queue.filter((one) => one.key !== key) });
  channel()?.postMessage("changed");
}

/** What's waiting, oldest first. */
export const waiting = () =>
  [...state.queue].sort((a, b) => (a.key ?? 0) - (b.key ?? 0));
