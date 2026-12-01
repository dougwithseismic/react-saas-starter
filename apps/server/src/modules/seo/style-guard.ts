/*
 * The stylesheet guard (PRD 69). On 2026-11-29 every server-rendered site
 * page linked only the app's stylesheet, painted unstyled, and snapped to
 * its styles half a second later when the site's CSS arrived from script.
 * This composes a page exactly as the renderer does, from the real build's
 * index.html and manifest, and lists every stylesheet a site page could need
 * that the page doesn't link. `pnpm verify` runs it after the build
 * (`scripts/check-site-styles.ts`), so a build that would ship a site page
 * without its styles fails CI.
 */
import { headFor } from "@repo/contracts";
import { composePage, type Manifest, stylesFor } from "./renderer.js";

/**
 * The site's server-rendered route modules, as the router lazy-loads them.
 * The site page itself (`src/features/site/page.tsx`) is merged into the
 * entry's chunks by the bundler, so it's reached from `index.html`.
 */
export const siteRouteModules = [
  "src/features/tools/index-page.tsx",
  "src/features/tools/page.tsx",
  "src/features/answers/library.tsx",
  "src/features/answers/answer.tsx",
  "src/features/answers/topic.tsx",
  "src/features/answers/author.tsx",
  "src/features/answers/not-found.tsx",
  "src/features/docs/index-page.tsx",
  "src/features/docs/doc-page.tsx",
  "src/features/docs/not-found.tsx",
  "src/features/audience/landing.tsx",
  // The glossary (PRD 96)
  "src/features/glossary/index-page.tsx",
  "src/features/glossary/term-page.tsx",
  "src/features/glossary/not-found.tsx",
];

/** Every stylesheet the chunks load, statically or on demand, from these. */
export function stylesReachable(manifest: Manifest, from: string[]) {
  const seen = new Set<string>();
  const css = new Set<string>();
  const queue = [...from];
  for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) continue;
    for (const file of chunk.css ?? []) css.add(`/${file}`);
    queue.push(...(chunk.imports ?? []), ...(chunk.dynamicImports ?? []));
  }
  return css;
}

/** The stylesheets a page's HTML links, in order. */
export function linkedStyles(html: string) {
  return [...html.matchAll(/<link\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => /\brel="stylesheet"/.test(tag))
    .map((tag) => /\bhref="([^"]+)"/.exec(tag)?.[1])
    .filter((href): href is string => Boolean(href));
}

/**
 * What a server-rendered site page would be missing: route modules gone
 * from the manifest (the list above is stale), and stylesheets it needs
 * but doesn't link. `written` is every stylesheet the build wrote; one no
 * chunk claims is needed too, since nothing else would link it.
 */
export function checkSiteStyles(input: {
  manifest: Manifest;
  html: string;
  written: string[];
  routes?: string[];
  link?: (manifest: Manifest) => string[];
}) {
  const routes = input.routes ?? siteRouteModules;
  const link = input.link ?? stylesFor;
  const missingRoutes = routes.filter((route) => !input.manifest[route]);
  const needed = stylesReachable(input.manifest, ["index.html", ...routes]);
  for (const file of input.written) needed.add(file);
  const page = composePage(
    { html: input.html, css: link(input.manifest) },
    {
      status: 200,
      html: "<main></main>",
      head: headFor({
        origin: "https://example.com",
        path: "/",
        title: "Home",
        description: "",
      }),
      css: "",
      state: null,
      holdMain: false,
    },
  );
  const linked = new Set(linkedStyles(page));
  return {
    missingRoutes,
    unlinked: [...needed].filter((href) => !linked.has(href)),
    linked: [...linked],
  };
}
