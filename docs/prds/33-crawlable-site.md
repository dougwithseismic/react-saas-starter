# PRD 33: A site crawlers and assistants can read

## Goal

`docs/content-roadmap.md` says a business sells what it knows when strangers, search engines and
assistants can find and read it. Today `apps/web` is a client-only SPA: every public address answers
with an empty `#root`, so GPTBot, OAI-SearchBot and anything else that doesn't run JavaScript sees no
words, Google sees them only after rendering, unknown addresses answer 200, and titles are set in the
browser after an API fetch. This is the blocker in `docs/content-roadmap-checklist.md`.

Serve every public page as finished HTML in the first response, with the head a search engine and
a share card need, plus the machine-readable files around it: `robots.txt`, `sitemap.xml`,
`llms.txt` and `llms-full.txt`. Visitors see the page painted before the JavaScript arrives, so the
largest paint stops waiting on the bundle and an API fetch.

## Locked decisions

- **Real server rendering, not a text dump.** The web build produces a second, server bundle
  (`apps/web/src/entry-server.tsx`, `vite build --ssr`) that renders the same router and the same
  Craft trees the browser renders, through `react-dom/server`. The server image builds the web app
  and loads that bundle plus the built `index.html`. Craft's `Frame` deserialises during render, so
  page trees render on the server unchanged.
- **The server answers page requests.** Caddy sends every GET/HEAD for a path that isn't a file
  in `/srv` to the server, which renders it. Static assets stay on Caddy. If the server can't
  render (no bundle, an error), it answers with the plain shell, so a render bug never takes the
  site down. Development (Vite on :4300) is unchanged: the SPA renders in the browser.
- **Public paths only.** Paths under `reservedPaths` (account, admin, sign-in and the rest) get the
  plain shell with `noindex`. Everything else renders the route it matches, signed out: the server
  never forwards cookies into a render, so a rendered page can't contain anyone's data.
- **Data travels with the HTML.** The render fills a fresh TanStack Query client per request
  through the same `/api/...` URLs the browser uses, served in-process by `app.request`. Its cache
  is dehydrated into the page (`<script id="__SSR__" type="application/json">`), and the browser
  hydrates it before the router's first load, so the first client render needs no fetch and swaps
  in without a blank frame.
- **Mount, don't hydrate (for now).** The browser keeps `createRoot`. The server HTML is replaced
  on the first client commit, which already has its data. Hydration can come later once render
  parity is proven; it would also need styles collected identically.
- **Styles render too.** Primitive styles (`lp-<hash>` classes from `useStyleClass`) are collected
  during the server render and inlined in the head, so the server HTML looks like the page.
- **Experiments don't flicker.** Bots and the server render the control. Split-test regions carry
  `data-split`, and an inline script hides them (`visibility: hidden`) until the client has rendered
  the visitor's arm, so a human never sees the control flash. Without JavaScript the control shows.
- **Status codes are true.** An address with no page answers 404 with the not-found page's HTML
  and `noindex`.
- **The head is built in one place** (`packages/contracts/src/seo.ts`, `headFor`): title,
  description, canonical (`APP_ORIGIN` + path, no query), Open Graph and Twitter tags, and JSON-LD.
  The browser uses the same function to update the head on client navigation.
- **Structured data**: Organization and WebSite on the home page; BreadcrumbList on every inner
  page; FAQPage on any page with a `FaqList`; SoftwareApplication with Offers (from
  `packages/contracts/src/billing.ts`) on the pricing page. Other content types add their own
  (answers add Article; PRD 34).
- **Machine files come from published pages**: `robots.txt` (allows Googlebot, GPTBot,
  OAI-SearchBot, ClaudeBot and PerplexityBot by default, disallows the app paths, points at the
  sitemap), `sitemap.xml` with `lastmod` from `publishedAt`, `llms.txt` (the site's name and
  summary, then each published page as a linked line with its description) and `llms-full.txt`
  (each published page's text). Other content types register a source (`seoSources`) so they join
  the sitemap and the llms files without changing this module.
- **Settings in Admin.** Admin → Site settings: site name, one-line summary, default share image,
  extra `robots.txt` lines, and the Search Console verification token (rendered as
  `<meta name="google-site-verification">`). Stored in a `site_settings` row (migration 0017).
- **Slugs keep their links.** Changing a published page's slug records a redirect
  (`page_redirects`, same migration); the old address answers 301 to the new one.
- **Share images are generated.** `GET /og/<path>.png` draws a 1200×630 card from the page's title,
  description and the site name with `satori` and `@resvg/resvg-js`, cached by content hash. A page
  can set its own image instead.

## Acceptance criteria

- WHEN a client without JavaScript requests `/`, `/pricing` or any published page THE server SHALL
  answer 200 with the page's headings and body text in the HTML, its title, description, canonical,
  Open Graph and Twitter tags in the head, and the JSON-LD for that page type.
- WHEN an address has no published page THE server SHALL answer 404 with the not-found page and
  `noindex`.
- WHEN a browser loads a rendered page THE page SHALL be visible before the JavaScript runs, and the
  first client render SHALL not fetch the page again or flash blank.
- WHEN a page runs an experiment THE visitor SHALL never see the control before their arm.
- WHEN the request is for `/admin/...`, `/account/...` or another reserved path THE server SHALL
  answer the plain shell with `noindex`.
- WHEN the render throws THE server SHALL answer the plain shell with 200 and log the error.
- WHEN anyone requests `/robots.txt`, `/sitemap.xml`, `/llms.txt` or `/llms-full.txt` THE server
  SHALL answer them from published content, and unpublished pages SHALL never appear.
- WHEN an admin changes a published page's slug THE old address SHALL answer 301 to the new one.
- WHEN an admin saves Site settings THE head and `robots.txt` SHALL reflect them within a minute.
- WHEN a share card is requested for a page THE server SHALL answer a 1200×630 PNG.

## Tasks

1. Router factory (`createAppRouter({ history, queryClient })`) and a per-request query client;
   `api()` with a configurable fetch so the server render can serve `/api/*` in-process.
2. `entry-server.tsx`: render a path to `{ status, head, html, styles, state }`; style collection in
   `useStyleClass`; Vite SSR build; client hydrates the dehydrated cache.
3. Server `modules/seo`: load the bundle and template, render, fall back to the shell; head and
   JSON-LD from `headFor`; robots, sitemap, llms files; `seoSources` registry.
4. Caddy: send non-file GET/HEAD to the server; server image builds the web app.
5. Admin → Site settings; `site_settings` and `page_redirects` (migration 0017); 301s.
6. OG share images.
7. Handbook page (`docs/handbook/25-seo-and-crawlers.md`), changelog entry, tests (render, 404,
   reserved paths, machine files, redirect, structured data).

Part A is tasks 1–4 and 7 (crawlable HTML and the machine files). Part B is tasks 5–6.

## Implementation Notes

### Part A (2026-11-28)

- `apps/web/src/entry-server.tsx` renders the real router (`createAppRouter` on a memory
  history) with `renderToString`. The request context (query client, in-process fetch, style map)
  lives in `AsyncLocalStorage` behind `lib/ssr.ts`; the exported `queryClient` is a proxy to the
  request's client on the server. Site routes get `head` from `features/site/head.ts`;
  `<HeadContent />` manages it in the browser. The site page component became
  `lazyRouteComponent`, so the server bundle renders it.
- `apps/server/src/modules/seo`: renderer (template and manifest from `WEB_TEMPLATE_URL`, cached
  10s; pages by path, cached 60s, up to 300, cleared by any admin or MCP write), routes (files plus
  a catch-all that only answers `X-Render-Request` and marks answers `X-Render: on`), files and
  sources (published pages, read once per 10s).
- Caddy serves files in `/srv` and proxies every other path. It falls back to the shell on
  `X-Render: off`, on an unmarked answer (an older server, so web and server deploy in either
  order) and on 502–504.
- `dashboard`, `onboarding` and `two-factor` joined `reservedPaths`, so they get the shell with
  noindex and robots disallows them.
- Experiments: the server renders the control with `data-ssr-hold`. The browser hydrates the cache,
  runs `router.load()` (which assigns the arm), then mounts. Verified locally: `/pricing` with a
  running test showed "Pricing, simply" with no second page fetch.
- Tests: `apps/server/tests/unit/seo.test.ts` (16). The e2e suite still runs on Vite dev. Many of
  its specs mock `/api` in the browser, which a server render can't see, so it doesn't run
  against the Caddy build.
- Live 2026-11-28 22:05 UTC (f692b9a). In production without JavaScript: `/`, `/pricing` and
  `/features` answer 200 with title, canonical and JSON-LD in 0.19–0.26s; `/nope` 404 with
  noindex; `/admin` and `/dashboard` the shell with noindex; sitemap lists 23 pages. In the
  browser: one title, primitive styles inlined, no second page fetch, no console errors.
- App screens now have their own list (`appPaths` in contracts `seo.ts`), separate from
  `reservedPaths`, so a public section that reserves a slug (`/tools`, `/answers`) still renders
  and is crawlable.
- Open: twice (once locally, once in production), the first link click after a cold first load
  left the router `pending`. The content changed, but the title and canonical stayed on the old
  page until the next navigation. Not reproducible on demand. Logged as a UX row.

### Part B (2026-11-28)

- Share cards: `modules/seo/og.ts` draws `/og/<path>.png` with satori and resvg in the
  marketing site's look. Cards are cached by a hash of their words, which is also the ETag.
  Live at da6df6b (PR 8): `/og/pricing.png`, `/og/home.png` and `/og/features.png` answer 200
  `image/png` at 1200×630 in 0.19–0.45s.
- Site settings: Admin → Site settings (`/admin/site`), one `site_settings` row with name,
  summary, share image, Search Console token and extra robots lines. Empty fields fall back to
  the home page, then `siteDefaults` (`siteInfo` in `seo/sources.ts`). The settings feed
  `/api/pages` `site`, the head, robots, llms and the cards.
- Slug redirects: `page_redirects` (old path → page id). `pages.update` records one when a
  published page's slug changes. Creating or renaming a page onto an old path takes the path
  over. The catch-all answers 301 with the query kept, and `GET /api/pages/moved` lets the app
  follow the same redirect on in-app navigation. Audit actions `site.settings_updated` and
  `site.redirect_removed`. Migration `0015_site-settings`.
- Live 2026-11-28 at 55f7009 (PR 9). Production `og:site_name` is "React SaaS Starter" and
  `/api/pages` carries `site`. A temporary redirect row answered
  `301 → /pricing?utm_source=x` and `/api/pages/moved` gave `{"to":"/pricing"}`; the row was
  removed afterwards. The admin screen was checked by Playwright (desktop and mobile), not
  signed in to production, because production admin writes need the owner's passkey.
- Open: the stuck-router UX row from part A.
