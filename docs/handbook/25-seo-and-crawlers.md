---
title: Search engines and assistants
summary: Server-rendered public pages, true 404s, head tags and JSON-LD, and the robots, sitemap and llms files that let search engines and AI assistants read the site.
area: Product
order: 25
---

## What it does

Every public page answers with finished HTML in the first response: its words, its styles, its
title, description, canonical address, Open Graph and Twitter tags, and structured data
(JSON-LD). Crawlers that don't run JavaScript (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot)
read the same page a visitor sees, and visitors see it painted before the JavaScript arrives.
An address with no page answers 404 with the not-found page and `noindex`. The app's own paths
(`/admin`, `/account`, sign-in and the rest of `appPaths` in `packages/contracts/src/seo.ts`) answer the plain app shell with
`noindex`.

Around the pages, the server answers four files built from published content only:

| File | What it holds |
| --- | --- |
| `/robots.txt` | Allows every crawler, names the search and assistant bots it welcomes, disallows the app paths, points at the sitemap. |
| `/sitemap.xml` | Every published page with the day it was last published. |
| `/llms.txt` | The site's name and summary (the home page's title and description), then each page as a linked line with its description ([llmstxt.org](https://llmstxt.org)). |
| `/llms-full.txt` | Every published page's words in reading order, for assistants that read a site in one go. |

Structured data by page:

- the home page: `Organization` and `WebSite`;
- every other page: `BreadcrumbList`;
- a page with an FAQ block (`FaqList`): `FAQPage` with its questions and answers;
- a page with the pricing block (`PricingPlans`): `SoftwareApplication` with an `Offer` per plan
  from `packages/contracts/src/billing.ts`.

## How it works

**One head, two places.** `headFor` in `packages/contracts/src/seo.ts` builds a page's head
entries in TanStack Router's `head` format, and `sitePageStructuredData` its JSON-LD. The site
routes in `apps/web/src/app/router.tsx` return them from their `head` option (through
`features/site/head.ts`), so the server's first response and the head the browser keeps after
navigating come from the same function. In the browser, `<HeadContent />` in the root route
manages the tags.

**The render bundle.** `pnpm --filter @repo/web build` also runs
`vite build --ssr src/entry-server.tsx --outDir dist-ssr`. `entry-server.tsx` exports `render`:
it builds the app's own router (`createAppRouter`) on a memory history, loads the route, and
renders it with `react-dom/server`, so Craft trees, primitives and section blocks render exactly
as in the browser. During a render:

- `lib/ssr.ts` holds the request's context (its query client, an in-process fetch, the origin and
  a style map) in `AsyncLocalStorage`. The exported `queryClient` resolves to the request's own
  client, so no data crosses requests.
- `api()` sends `/api/...` through the in-process fetch (`app.request`) with no cookies, so a
  rendered page never holds anyone's data.
- `useStyleClass` records each primitive's `lp-<hash>` rules, which the page inlines in the head.
- Experiments aren't assigned. The page renders the control and marks `#root` with
  `data-ssr-hold`, and an inline style hides `main` until the browser has drawn the visitor's arm.
  Without JavaScript the control shows.

`render` returns the status (404 when the route or the site page is missing), the HTML, the head,
the styles and the dehydrated query cache.

**The server** (`apps/server/src/modules/seo`):

- `renderer.ts` loads the bundle (`apps/web/dist-ssr/entry-server.js`, found above the server's
  own folder, or `WEB_SSR_ENTRY`) and fetches the built `index.html` and `.vite/manifest.json`
  from `WEB_TEMPLATE_URL`, so asset names always match what the web service serves. It writes the
  head, styles, HTML and `<script id="__SSR__">` into the template. Templates are cached for 10
  seconds and rendered pages for 60 (up to 300 addresses). A render that throws answers the plain
  shell and logs the error.
- `routes.ts` serves the four files and a catch-all for page requests. The catch-all only answers
  requests carrying `X-Render-Request` (Caddy adds it), marks everything it answers with
  `X-Render: on`, and answers `X-Render: off` when `WEB_TEMPLATE_URL` is unset.
- `files.ts` builds the files from `SeoSource`s; `sources.ts` has the pages source and the site
  identity.

**Caddy** serves files that exist in `/srv` (assets, `index.html`, the manifest) and sends every
other path to the server. It serves the shell itself when the server answers `X-Render: off`,
answers without `X-Render`, or is down (502–504), so the site never depends on the render.

**The browser** (`main.tsx`) reads `__SSR__` into the query cache, removes the server's head
tags (HeadContent takes over), waits for `router.load()` and then mounts with `createRoot`. The
server HTML is replaced on the first commit, which already has its data, so there is no fetch
and no blank frame. Hydrating instead of replacing is in the backlog's parking lot.

Development is unchanged: Vite serves the SPA and the browser renders everything.

## Where it lives

- `packages/contracts/src/seo.ts`: `headFor`, `sitePageStructuredData`, `pageText`,
  `faqItems`, `headHtml`, `welcomedBots`, `siteDefaults`.
- `apps/web/src/entry-server.tsx`: the render.
- `apps/web/src/lib/ssr.ts`, `lib/head.ts`, `lib/query-client.ts`, `lib/api.ts`: request
  context, head typing, the per-request client, the in-process fetch.
- `apps/web/src/features/site/head.ts`: a site page's head.
- `apps/server/src/modules/seo/`: renderer, routes, files, sources.
- `apps/server/src/modules/pages/service.ts`: `publishedPages()`.
- `deploy/Caddyfile`, `deploy/server.Dockerfile` (builds and copies `apps/web/dist-ssr`).
- `apps/server/tests/unit/seo.test.ts`.

## Change it

### Add a content type to the sitemap and llms files

Write a source that returns its published entries and pass it to `seoRoutes` in
`apps/server/src/app.ts`:

```ts
export function answersSource(answers: Answers): SeoSource {
  return {
    name: "answers",
    async entries() {
      return (await answers.published()).map((answer) => ({
        path: `/answers/${answer.slug}`,
        title: answer.title,
        description: answer.summary,
        lastmod: answer.updatedAt,
        text: answer.body,
      }));
    },
  };
}
```

Entries are de-duplicated by path; earlier sources win.

### Give a new public route its head

Return `routeHead(headFor({...}))` from the route's `head` option, with its own structured data
(`structuredData: [...]`). Load its data in the route's `loader` through TanStack Query
(`queryClient.ensureQueryData`) so the server render has it and the browser reuses it. Use
`lazyRouteComponent` for its component so the server bundle can render it.

### Change what the robots file welcomes

Edit `welcomedBots` in `packages/contracts/src/seo.ts` (the comment line) or `robotsTxt` in
`files.ts` (the rules).

## Rules

- Never forward cookies or a session into a render. Public pages are the same for everyone and
  are cached.
- Code that runs during a render must not touch `window`, `document` or `localStorage` at import
  or during render. Guard browser-only work with `isBrowser` from `lib/ssr.ts` or put it in an
  effect.
- Unpublished pages never appear in the files: sources return published content only.
- A signed-in screen goes in `appPaths` (shell, `noindex`, disallowed in robots). A public section
  that only needs its slug kept from site pages goes in `reservedPaths` alone, so it still renders
  and gets crawled.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/seo.test.ts
```

In production, without JavaScript:

```bash
curl -s https://starter.withseismic.com/pricing | grep -o '<title[^<]*</title>'
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://starter.withseismic.com/no-such-page
```
