import { hydrate, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./app/router";
import { queryClient } from "./lib/query-client";
import "./app/styles.css";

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
// its own (see Root), so the tab never goes without a title.
for (const tag of document.head.querySelectorAll(
  'title:not([data-ssr-head]), meta[name="description"]:not([data-ssr-head])',
))
  tag.remove();

function mount() {
  createRoot(element as HTMLElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}
// Over server-rendered HTML, load the route first so the swap happens once,
// already drawn, instead of flashing a loading state.
if (element.hasAttribute("data-ssr")) void router.load().finally(mount);
else mount();
