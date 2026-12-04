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
 * - Nothing else is touched: the API, redirects, media, feeds and the
 *   rest the server answers always go to the network, navigations too.
 * - Signing out clears the kept pages (the app posts "signed-out").
 * - A push shows its notification; tapping it opens its address here.
 */
const version = "v1";
const pagesCache = `pages-${version}`;
const filesCache = `files-${version}`;
const recentPages = 30;
const recentFiles = 200;
const offlinePage = "/offline.html";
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
            .filter((name) => name !== pagesCache && name !== filesCache)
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

async function page(event) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (storable(response))
      event.waitUntil(keepPage(request, response.clone()));
    return response;
  } catch (error) {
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
  const kept = await caches.match(event.request, { cacheName: filesCache });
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
  if (url.origin !== self.location.origin || serverPaths.test(url.pathname))
    return;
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
