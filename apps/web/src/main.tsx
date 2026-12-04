import { hydrate, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { router } from "./app/router";
import { registerServiceWorker } from "./features/install/device";
import { queryClient } from "./lib/query-client";
import { reloadOntoNewBuild } from "./lib/stale-build";
import { watchVitals } from "./lib/web-vitals";
import "./app/styles.css";

// A tab opened before a deploy still runs the old build, whose code-split
// files the new build has replaced: the next page it lazy-loads 404s and
// draws nothing. Reload once instead, onto the new build.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOntoNewBuild()) event.preventDefault();
});

// A sample of visits to site pages report their Core Web Vitals (PRD 69).
watchVitals();

// The service worker (PRD 102, part D): the site installs as an app, keeps
// working offline and shows the community's notifications.
registerServiceWorker();

const element = document.getElementById("root");
if (!element) throw new Error("Root element is missing");

// A page the server rendered (PRD 33) brings its data along: put it in the
// cache, so the first render needs no fetch.
const state = document.getElementById("__SSR__");
if (state?.textContent) {
  hydrate(queryClient, JSON.parse(state.textContent));
  state.remove();
}
// The router keeps the head from here on. The shell's own title and
// description go now; a rendered page's head stays until the app has drawn
// its own (see RouterHead), so the tab never goes without a title.
for (const tag of document.head.querySelectorAll(
  'title:not([data-ssr-head]), meta[name="description"]:not([data-ssr-head])',
))
  tag.remove();

const app = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
);

// Over a page the server rendered, load the route first (its data is already
// in the cache), then hydrate: React adopts the server's HTML instead of
// drawing it again (PRD 50). A page whose main content waits for the visitor's
// variant or audience (`data-ssr-hold`) differs from what the server drew, so
// it is replaced instead, once, already drawn. Should hydration still find a
// difference, React logs it and draws that page afresh, as before.
if (element.hasAttribute("data-ssr")) {
  const held = element.hasAttribute("data-ssr-hold");
  // As TanStack's own hydration does: the server drew the root route without
  // its Suspense wrappers, so the client must too.
  if (!held) router.ssr = { manifest: undefined };
  // No view transition for the first load: the page is already on screen,
  // and a cross-fade over it reads as a flash. Navigations keep theirs.
  router.shouldViewTransition = false;
  void router.load().finally(() => {
    if (held) createRoot(element).render(app);
    else hydrateRoot(element, app);
  });
} else createRoot(element).render(app);
