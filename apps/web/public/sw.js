/*
 * The site's service worker (PRD 102, part D): the installed app keeps
 * working offline, and shows the community's notifications pushed to it.
 *
 * - Pages: from the network first; a page the server let be stored
 *   (never one marked private or no-store, like a members-only lesson
 *   rendered for someone) is kept, the 30 most recent. Offline, a kept
 *   page shows, or else the offline page with the member's last lesson,
 *   which the app keeps in this browser (features/install/device.ts).
 * - The build's files (/assets/, named by their contents): kept once
 *   fetched, served from here after, the 200 most recent.
 * - Courses saved for offline (PRD 137, features/offline): the app keeps
 *   their copies, files and its own shell in the `offline-courses` cache
 *   and lists them in IndexedDB. Each still goes to the network first;
 *   offline (or on a server error) the saved copy answers, a video's
 *   byte range too, and a saved lesson opens in the app's shell.
 * - Nothing else is touched: the API, redirects, media, feeds and the
 *   rest the server answers always go to the network, navigations too.
 * - Signing out clears the kept pages (the app posts "signed-out"); the
 *   app forgets saved courses itself and posts "offline-saved".
 * - A push shows its notification; tapping it opens its address here.
 */
const version = "v1";
const pagesCache = `pages-${version}`;
const filesCache = `files-${version}`;
const recentPages = 30;
const recentFiles = 200;
const offlinePage = "/offline.html";
// Must match packages/contracts/src/offline-courses.ts.
const offlineCache = "offline-courses";
const offlineDb = "offline-courses";
const precached = [
  offlinePage,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];
// What the server answers (deploy/Caddyfile's @backend, and the MCP and
// preview routes): never a page this worker keeps or stands in for.
const serverPaths =
  /^\/(api|r|media|feeds|l|mcp|preview|health|docs\/api)(\/|$)|^\/openapi\.json$|\/rss\.xml$/;

self.addEventListener("install", (event) => {
  // The offline page must be there; the rest is kept when it can be (the
  // manifest comes from the API, which may be down).
  event.waitUntil(
    (async () => {
      const cache = await caches.open(filesCache);
      await cache.add(offlinePage);
      await Promise.all(
        precached
          .filter((path) => path !== offlinePage)
          .map((path) => cache.add(path).catch(() => undefined)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name !== pagesCache &&
                name !== filesCache &&
                name !== offlineCache,
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Whether a response may be kept: the server didn't say it's personal. */
function storable(response) {
  if (!response.ok || response.type !== "basic") return false;
  const control = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (/(^|[\s,])(private|no-store)([\s,]|$)/.test(control)) return false;
  return (response.headers.get("Content-Type") || "").includes("text/html");
}

async function keepPage(request, response) {
  const cache = await caches.open(pagesCache);
  // Newest last: a page kept again moves to the end.
  await cache.delete(request);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .slice(0, Math.max(0, keys.length - recentPages))
      .map((key) => cache.delete(key)),
  );
}

/** Keeps a build file; the oldest go past the limit, never the precached. */
async function keepFile(request, response) {
  const cache = await caches.open(filesCache);
  await cache.put(request, response);
  const kept = (await cache.keys()).filter(
    (key) => !precached.includes(new URL(key.url).pathname),
  );
  await Promise.all(
    kept
      .slice(0, Math.max(0, kept.length - recentFiles))
      .map((key) => cache.delete(key)),
  );
}

/* Courses saved for offline ---------------------------------------------- */

// What the app saved: every cached address, and the pages they open. Read
// from IndexedDB when the worker starts and again when the app says.
let saved = null;
let reading = null;
const nothingSaved = () => ({ files: new Set(), paths: new Set() });

function readSaves() {
  reading ??= new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open(offlineDb);
    } catch {
      resolve(nothingSaved());
      return;
    }
    // Never made here: no database means nothing is saved.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => resolve(nothingSaved());
    request.onblocked = () => resolve(nothingSaved());
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("saves")) {
        db.close();
        resolve(nothingSaved());
        return;
      }
      const all = db.transaction("saves").objectStore("saves").getAll();
      all.onsuccess = () => {
        db.close();
        const index = nothingSaved();
        for (const save of all.result || []) {
          for (const file of save.files || []) index.files.add(file);
          for (const path of save.paths || []) index.paths.add(path);
        }
        resolve(index);
      };
      all.onerror = () => {
        db.close();
        resolve(nothingSaved());
      };
    };
  }).then((index) => {
    saved = index;
    return index;
  });
  return reading;
}
readSaves();

/**
 * The address a request's saved copy is kept under, or null for what's
 * never saved: a page's copy by its path alone, a course's progress, a
 * quiz, the library's files, and the app's own files (its modules, in
 * development; the build's /assets/ go through file() instead).
 */
function savedKey(url) {
  const path = url.pathname;
  if (path === "/api/pages") {
    const page = url.searchParams.get("path");
    return page === null
      ? null
      : `${url.origin}/api/pages?path=${encodeURIComponent(page)}`;
  }
  if (
    /^\/api\/courses\/[^/]+\/progress$/.test(path) ||
    /^\/api\/forms\/[^/]+(\/quiz)?$/.test(path)
  )
    return url.origin + path;
  if (path.startsWith("/media/")) return url.href.split("#")[0];
  if (
    !serverPaths.test(path) &&
    !path.startsWith("/assets/") &&
    !precached.includes(path)
  )
    return url.href.split("#")[0];
  return null;
}

/** A saved file's bytes in the range asked for (a video seeking). */
async function partial(request, response) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
  // No bound at all isn't a range: the whole copy.
  if (range && !range[1] && !range[2]) return response;
  const blob = await response.blob();
  const size = blob.size;
  let start = range?.[1] ? Number(range[1]) : null;
  let end = range?.[2] ? Number(range[2]) : null;
  if (start === null && end !== null) {
    start = Math.max(0, size - end);
    end = size - 1;
  }
  start ??= 0;
  end = Math.min(end ?? size - 1, size - 1);
  if (!range || start > end || start >= size)
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}` },
    });
  const headers = new Headers(response.headers);
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  headers.set("Accept-Ranges", "bytes");
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers,
  });
}

/** The network first; offline, or on a server error, the saved copy. */
async function fromSave(event, key) {
  const { request } = event;
  let failure = null;
  try {
    const response = await fetch(request);
    if (response.status < 500) return response;
    failure = response;
  } catch (error) {
    failure = error;
  }
  const copy = await caches.match(key, { cacheName: offlineCache });
  if (copy) return request.headers.has("Range") ? partial(request, copy) : copy;
  if (failure instanceof Response) return failure;
  throw failure;
}

/** Answered from a save when it holds this address; else left alone. */
async function maybeSaved(event, key) {
  const index = saved || (await readSaves());
  if (index.files.has(key)) return fromSave(event, key);
  return fetch(event.request);
}

/** The app's shell, saved with a course, for a saved lesson offline. */
async function savedShell(pathname) {
  const index = saved || (await readSaves());
  if (
    !index.paths.has(pathname) &&
    !(pathname === "/account/offline" && index.paths.size > 0)
  )
    return null;
  return caches.match(`${self.location.origin}/index.html`, {
    cacheName: offlineCache,
  });
}

async function page(event) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (storable(response))
      event.waitUntil(keepPage(request, response.clone()));
    return response;
  } catch (error) {
    const shell = await savedShell(new URL(request.url).pathname);
    if (shell) return shell;
    const kept = await caches.match(request, {
      cacheName: pagesCache,
      ignoreVary: true,
    });
    if (kept) return kept;
    const offline = await caches.match(offlinePage, { cacheName: filesCache });
    if (offline) return offline;
    throw error;
  }
}

async function file(event) {
  // Named by their contents: a copy in any of this worker's caches will do
  // (a saved course keeps the app's files in its own).
  const kept =
    (await caches.match(event.request, { cacheName: filesCache })) ||
    (await caches.match(event.request, { cacheName: offlineCache }));
  if (kept) return kept;
  const response = await fetch(event.request);
  if (response.ok && response.type === "basic")
    event.waitUntil(keepFile(event.request, response.clone()));
  return response;
}

async function fresh(event) {
  try {
    const response = await fetch(event.request);
    if (response.ok && response.type === "basic")
      event.waitUntil(keepFile(event.request, response.clone()));
    return response;
  } catch (error) {
    const kept = await caches.match(event.request, { cacheName: filesCache });
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode !== "navigate") {
    const key = savedKey(url);
    // The saves known: only what they hold is answered here. Not read
    // yet: read first (once, as the worker starts), for what the server
    // answers; the app's own files come after a navigation, which reads
    // them, so they're left alone until then.
    const early =
      serverPaths.test(url.pathname) || url.pathname.startsWith("/media/");
    if (key && (saved ? saved.files.has(key) : early)) {
      event.respondWith(saved ? fromSave(event, key) : maybeSaved(event, key));
      return;
    }
  }
  if (serverPaths.test(url.pathname)) return;
  if (request.mode === "navigate") {
    event.respondWith(page(event));
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(file(event));
    return;
  }
  if (precached.includes(url.pathname)) event.respondWith(fresh(event));
});

self.addEventListener("message", (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  if (event.data?.type === "signed-out")
    event.waitUntil(caches.delete(pagesCache));
  if (event.data?.type === "offline-saved") {
    reading = null;
    event.waitUntil(readSaves());
  }
});

/* Web push ---------------------------------------------------------------- */

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title =
    typeof message.title === "string" ? message.title : "New notification";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === "string" ? message.body : "",
      tag: typeof message.tag === "string" ? message.tag : undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: typeof message.url === "string" ? message.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only an address on this site opens.
  let target = new URL("/", self.location.origin);
  try {
    const url = new URL(
      event.notification.data?.url || "/",
      self.location.origin,
    );
    if (url.origin === self.location.origin) target = url;
  } catch {
    // The site's home, then.
  }
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const open = windows.find((each) => each.url === target.href);
        if (open) return open.focus();
        const any = windows.find((each) => "navigate" in each);
        if (any)
          return any.navigate(target.href).then((client) => client?.focus());
        return self.clients.openWindow(target.href);
      }),
  );
});
