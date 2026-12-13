---
title: Search engines and assistants
summary: Server-rendered public pages, true 404s, head tags and JSON-LD, share cards, site settings, redirects (for renamed pages and ones admins add), custom code, and the robots, sitemap and llms files that let search engines and AI assistants read the site.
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
`noindex`. Preview links (`/preview/<token>`, PRD 81 part B) are one of them, and also
answer `X-Robots-Tag: noindex, nofollow`, `Cache-Control: private, no-store` and
`Referrer-Policy: no-referrer`. The catch-all answers them first, before redirects and uploaded
files, so no redirect an admin adds can take a token to another address.

Around the pages, the server answers four files built from published content only:

| File | What it holds |
| --- | --- |
| `/robots.txt` | Allows every crawler, names the search and assistant bots it welcomes, disallows the app paths, points at the sitemap. |
| `/sitemap.xml` | Every published page with the day it was last published, and each published translation at its `/<lang>/…` address, every language listing the others with `xhtml:link` hreflang alternates and `x-default`; the store's active products and categories and `/shop` (PRD 93). |
| `/llms.txt` | The site's name and summary (from site settings, else the home page's title and description), then each page as a linked line with its description ([llmstxt.org](https://llmstxt.org)). |
| `/llms-full.txt` | Every published page's words in reading order, for assistants that read a site in one go. |

Every page also has a share card: `og:image` points at `/og/<path>.png` (`/og/home.png` for the
home page), a 1200×630 image drawn from the page's title and description and the site's name, in
the marketing site's colours and type. Links pasted into Slack, LinkedIn, X or iMessage show it. An
address with no published page gets the site's own card, so a shared link never shows a broken
image.

**Admin → Site settings → General** (`/admin/site`; each other part has its own page at
`/admin/site/<part>`, see 22-admin-panel) holds what the site says about itself, in one
`site_settings` row (`id = 'site'`):

| Setting | Where it shows | Empty means |
| --- | --- | --- |
| Site name | `og:site_name`, JSON-LD, share cards, the top of `llms.txt` | the home page's title |
| Summary | `llms.txt`, the site's own share card | the home page's description |
| Share image | `og:image` and `twitter:image` on every page without its own; a `/path` is made absolute | each page gets its own drawn card |
| Favicon and App icon (the Icons card, PRD 80) | `<link rel="icon">` and `<link rel="apple-touch-icon">` (marked `data-site-icon`) in every page the server sends: site pages and the app's shell | no icon tags |
| Google Search Console | a `google-site-verification` meta tag on every page; a pasted tag is reduced to its token. To verify by DNS instead, see [Running the content roadmap](content-roadmap) | no tag |
| Extra robots.txt lines | appended after the standard rules | the standard rules only |
| Country header (the Countries card, PRD 61) | read by the server on experiment assignment and audience rules, never sent to the browser; see [Turn on country targeting](experiments#turn-on-country-targeting) | visitors' countries aren't recorded |

The screen shows a live link preview as you type, and saving clears the rendered pages so the
change shows at once.

**A page's own share image and search listing (PRD 80).** The editor's page settings have a
"Search and sharing" section: a share image (typed, or from the media library) that wins over
the site's, and "Show in search engines". Off adds `<meta name="robots" content="noindex">`,
drops the canonical and hreflang links, and leaves the page and its translations out of
`sitemap.xml`, `llms.txt` and `llms-full.txt`; the page still answers at its address, keeps its
share card, and still counts as a page for redirects. Both are drafts (`pages.share_image`,
`pages.noindex`) copied into `published` on publish, so they go live with the page, and the
public payload carries them only when set. Translations share their page's.

**Redirects for renamed pages.** Changing a published page's address records its old address in
`page_redirects`, and the old address then answers `301` to the new one, keeping the query string,
so shared links and search results keep working. Renaming twice keeps both old addresses pointing
at the page. A draft that was never published records nothing. A new page created at an old
address takes it over (the redirect is dropped), and deleting a page drops its redirects. The
editor says so under the Address field before you save, and Admin → Site settings lists every
redirect with a button to stop one.
An imported page (PRD 66) adds its old site's path the same way: "Redirect the old address" in
the page's details in Admin → Pages (`POST /api/admin/pages/{pageId}/import-redirect`, `redirectImport`)
writes a `page_redirects` row, which answers once the page is published (see [Agent tools](agent-tools)).

**Redirects admins add (PRD 80).** Admin → Site settings → Redirects sends any old address to a
page on this site or an `https://` address elsewhere, as a permanent `301` or a temporary `302`.
An old address ending in `/*` covers everything under it (`/blog/*` catches `/blog` and
`/blog/a/b`), and a new address ending in `/*` keeps the rest of the path (`/blog/*` →
`/articles/*` sends `/blog/a/b` to `/articles/a/b`). The query string is kept, merged with `&`
when the target has its own. An exact old address wins over a wildcard, and the longest wildcard
wins over a shorter one. Each redirect counts its visits, shown as "12 visits, last 3 hours
ago". The card adds one at a time with errors as you type, edits in place, deletes one with
Undo or several at once after a confirmation, finds by text when there are more than eight,
exports a CSV and imports one (`from,to[,status]` lines, a header row skipped, up to 1,000 lines),
showing which lines can't be used and why before anything is sent. Old file addresses such as
`/about.html` can redirect too, since the web service passes a missing file to the server.

Some addresses can't redirect: `/`, `/*`, the app's own paths (`appPaths`), `/api` and the other
backend paths, and anything with a query, `#`, a space or a `*` other than a final `/*`. A target
must be a site path (one leading `/`) or `https://`; it can't be the old address itself, and it
ends in `/*` only when the old address does. A published page always wins: adding a redirect
from a page's exact address is refused (409, "A published page is at that address"), and a
wildcard that covers a published page is skipped for that page when serving.

**The app's old addresses.** `/login` and `/signup`, where people and password managers look,
answer `301` to `/sign-in` and `/sign-up`, the query kept (`appAliases` in
`packages/contracts/src/seo.ts`), on the server's catch-all after the admins' redirects and with
rendering on or off, and in the site's page loader for a click inside the app (`loadSite` in
`site/queries.ts`, once the page answer says there's no page there). Both are in
`reservedPaths`, so no new page takes them; a page published at either before they were
reserved keeps answering there instead, as `reservedPaths` promises (the server's `published`
dependency in `app.ts`, read through `pages.address` and the cached published list).

**Custom code (PRD 80).** Admin → Site settings → Custom code holds code for every page of the
live site in two boxes, "In the head" and "End of the body" (20,000 characters each), for
analytics, verification tags, fonts and chat widgets. Each page adds its own head code in the
editor's page settings ("Custom code"), which goes live when the page is published. The code
runs on server-rendered public pages (site pages, answers, docs, tools) and never in the app,
the admin, the editor canvas or a preview. Saving is audited without the code itself: the audit
log records `headCode: "(changed)"`.

**Cookie banner (PRD 80, part D).** Admin → Site settings → Cookie banner: off, a notice, or
ask first (opt-in), optionally only where the law expects it. With opt-in, custom code waits
for the visitor's yes: `composePage` leaves the three marked blocks out of the HTML (the same
HTML goes to everyone and is cached) and `useSiteCode(code, allowed)` adds them after a yes; a
no after a yes reloads the page, since code that ran can't be stopped. The
banner (`features/site/consent/banner.tsx`) shows on site pages in the site's styles, a card
in the bottom right corner on wider screens (`banner.css`), clear of a hero's buttons at the
left, and a bar along the foot on phones; a link to `#cookie-settings` opens it again.
Overlays that open by themselves wait for its answer (see [Site editor](site-editor)).
Tracking is covered in [Analytics](analytics).

**Response headers (PRD 80, part E).** Admin → Site settings → Response headers keeps up to 50
rules of `{path, name, value}` in `site_settings.headers`: `path` is `/*`, a section (`/blog/*`,
which also matches `/blog`) or one address, cleaned like a redirect's and never an app or API
path. `siteHeaders` in `apps/server/src/modules/seo/site-files.ts` is registered in `app.ts`
before `secureHeaders`, so it runs after it and a rule replaces a default (`Referrer-Policy:
no-referrer` is the one admins most often change). It only touches answers marked
`X-Render: on` (pages, redirects, the crawler files, share cards and admin files) at a site
path, never the app shell, the admin or the API, so a strict policy can't keep an admin out of
the screen that undoes it after a reload (headers belong to the document, so one loaded on a
site page stays in force through client-side navigation into the app until a reload). `headersFor` picks one value per name, the most specific rule
winning (`/*`, then longer prefixes, then the exact address). `Content-Security-Policy` is
appended rather than set, so a file's `sandbox` stays. `headerNameProblem` refuses what
the site sets itself or that would break an answer (`Set-Cookie`, `Cache-Control`,
`Content-Type`, `Location`, `Vary`, `X-Render`, `Sec-*`, hop-by-hop headers, every
`Access-Control-*`, `Clear-Site-Data`, `Refresh`, `Content-Disposition`, CDN cache headers);
values are one line of printable ASCII, since `Headers.set` throws past 0xFF, and the
middleware skips a rule that still throws rather than failing the answer. Addresses match
whatever their case, as pages do. The card's preview runs the same
`headersFor` over the draft and `defaultSiteHeaders`, which a unit test keeps equal to what
`secureHeaders()` sends. Rules are read with the settings, at most every ten seconds.

**Files at fixed addresses (PRD 80, part E).** Admin → Site settings → Files puts up to 50 text
files (100,000 characters each) where outside services read them: `/ads.txt`, `/app-ads.txt`,
a `googleXXXX.html` verification file, or anything under `/.well-known/` (`security.txt`,
`apple-app-site-association`, `assetlinks.json`). They live in `site_files` (path, content) and
are read once every ten seconds, and at once after a change. The SEO catch-all serves one
before redirects, so a file wins over a redirect from the same address, with an `ETag` (304 on
a match) and five minutes of caching. The type comes from the extension (`.txt`, `.json`,
`.xml`, `.html`, `.webmanifest`); under `/.well-known/` a name without one is JSON when it
parses, text otherwise. Every file is sent with `Content-Security-Policy: sandbox` (HTML and
XML can both carry scripts), so it's read and never runs on the site's origin; services that
fetch it don't read the header. `filePathProblem` keeps files to the top level or
`/.well-known/` (never `acme-challenge/` or `pki-validation/`, which prove domain ownership),
and off `robots.txt`, `sitemap.xml`, the llms files, `index.html` and backend paths. Saving
takes an advisory lock so two saves can't both pass the limit. A new file needs a free address
(409 otherwise); an edit sends its own address as `previousPath`, and a different one moves it.

**Site search (PRD 80, part F).** `GET /api/site/search?q=&language=&limit=` (public, 120 a
minute per address, `Cache-Control: no-store` so a page that goes behind a password or out of
search drops out at once) finds what the site publishes: pages and their
translations, answers, public guides, free tools and the store's products and categories, from the same `siteSources` as the sitemap.
`createSiteSearch` in `apps/server/src/modules/seo/search.ts` builds the index at most every ten
seconds and again after any admin write (`clearRendered` in `app.ts` clears it), split by
language: an address whose first segment is one of the site's other languages is in that
language, everything else in the default. A path listed by two sources counts once. Entries
marked `private` (password-protected pages) or `unsearched` (a page published with "Show in
site search" off, `pages.in_site_search`, carried in `published.inSiteSearch` so it changes on
publish like noindex) are left out. Entries marked `hub` (the docs and answers indexes, answer
topics and authors) are searched by title and address only (their descriptions repeat their
names) and come after an entry with the same score, so they don't crowd out what they list or
the page they're named for; every entry's text goes through `markdownText` first, so guides match and show as
words. Ranking is `searchDocs` in
`packages/contracts/src/site-search.ts`: every word of the query must match the title,
description, text or the last part of the address (not a language or kind prefix), at a
word's start (or inside a word from three letters, or at any length in scripts written without
spaces, like Japanese, Chinese and Thai); a whole
word in the title counts most, then the description, then the text, and the whole query at the
start of the title more again; a title that is exactly the query (punctuation aside) counts
double that, so `/pricing` beats a longer page that says "pricing" everywhere. Text is folded for comparison (`Café` matches `cafe`, a Greek
final sigma any sigma; combining marks such as Hindi vowel signs stay part of the word), one
character for one, so the results come back as segments marked where they matched, in the text
as written. The snippet is the description when a word matched there, otherwise about 160
characters of text around the first match, never cutting an emoji in two.

On the site, `features/site/search/`: the SiteNav's **Search** toggle puts a button beside the
menu, and the `SiteSearch` block shows a field that opens the same dialog. The first of them on a
page draws the dialog (`useSearchEntry`) and listens for ⌘K / Ctrl+K and "/" (when not typing);
a page with neither leaves those keys to the browser, and the editor never opens it. The dialog
sends the query 150 ms after typing pauses, with the page's language, keeps the last results
while the next arrive, moves with the arrow keys (`aria-activedescendant` on a combobox), opens
a result with Enter through the router (not while an input method is composing a word), closes
on Escape, a click beside it or a change of page (Back), and gives focus back to the button that
opened it. It shares a counted scroll lock (`features/site/scroll-lock.ts`) with the phone
menu and the image lightbox, so the page scrolls again only once all have closed, and its Tab
wrapping (`wrapTab` in `features/site/kit/focus.ts`) with the lightbox. Below 600px it fills
the screen.

Structured data by page:

- the home page: `Organization` and `WebSite`, each with `alternateName` from
  `siteDefaults.alternateNames` (the product's former names, "Operator Stack" and "React SaaS
  Starter", PRD 144) while the site's name still starts with `siteDefaults.name`, so a copy
  with its own name says nothing of them;
- every other page: `BreadcrumbList`;
- a page with an FAQ block (`FaqList`): `FAQPage` with its questions and answers;
- a page with the pricing block (`PricingPlans`): `SoftwareApplication` with an `Offer` per plan
  from `packages/contracts/src/billing.ts`;
- a page with demo steps (`DemoSteps`): `HowTo` with a `HowToStep` per step (PRD 55);
- a page with related-page cards (`SolutionCards`): `ItemList` of the cards that link inside the
  site (PRD 55);
- a page that plays published library videos: a `VideoObject` for each that has a poster, with
  its name, description, poster, upload date and file (`pageVideos`, then `videoStructuredData`). That's a
  Video block's library video, a `FeatureClip`, a feature page's opening (`FeatureHero`) and every
  clip on `/demos` (`DemoLibrary`), each named by its block's title or the feature's name, else by
  the clip's description in the media library (PRD 91, PRD 104). `seo.ts` doesn't import the
  feature catalogue, which would make an import loop through the app's events. The home
  bands and `/features` cards aren't counted. A clip that isn't published adds nothing. So a
  feature's page at `/features/<slug>` carries `HowTo` (its steps), `ItemList` (its related
  features) and, once its clip is published, `VideoObject`.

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
  rendered page never holds anyone's data. The one exception is a members-only page for a
  signed-in visitor (below): that render carries their cookie and is never kept.
- `useStyleClass` records each primitive's `lp-<hash>` rules, which the page inlines in the head.
- Experiments aren't assigned. The page renders the control and marks `#root` with
  `data-ssr-hold`, and an inline style hides `main` until the browser has drawn the visitor's arm.
  Without JavaScript the control shows.
- A site page's own data loads before it draws: `loadSite` (`features/site/queries.ts`) fetches
  the page, then the forms its Form blocks name and, when it has a `ChangelogFeed`, the changelog
  (`changelogOptions`), each through `ensureQueryData`. It also loads the code of the blocks the
  page holds (`preloadBlocks`, see [Site editor](site-editor)) and, on a lesson, the lesson
  player; `render` itself loads every block's file and the lesson player once before its first
  page, so a section no loader asked for (a tool page's Book a call) is in the HTML too.
  `renderToString` can't wait for a file: a part still loading draws nothing there, and the
  browser throws that stretch of the server's HTML away. The other parts that load on their own
  (live updates, the impersonation banner, agent tools, the passkey prompt, the admin's search)
  draw only after hydration or for a signed-in admin, never in a server render. A fetch that fails leaves that block in
  its loading state, and the browser fetches it after hydrating. So `/changelog`'s entries are
  in the first response (PRD 91). The nav's "New" marker on Changelog depends on what this
  browser has already seen, so it waits for `useHydrated()`. `tests/ssr-changelog.test.tsx`
  renders `/changelog` from the real `CHANGELOG.md` and checks the newest and oldest entries are
  in the HTML, in order, and that the marker isn't.

`render` returns the status (404 when the route or the site page is missing), the HTML, the head,
the styles and the dehydrated query cache.

**Members-only pages (PRD 94, part A).** What a visitor doesn't pass is cut out on the server
(`sealTrees` in `modules/paywalls/site.ts`) before any answer carries the page: `/api/pages`
(the page, its header and footer, a test's variant, an audience's content and its
translations), preview links, site search, `llms-full.txt` and the HTML render. A sealed Locked
block arrives with no children and the paywall it shows; a locked page keeps its first `visible`
sections. So crawlers and assistants read the open part and the paywall, never the members'
words:

- The HTML for anyone signed out is the locked page everyone shares, rendered without cookies
  and cached like any page (`public, max-age=0, must-revalidate`). A signed-in visitor on a page
  with a lock (`personal` in `app.ts`, given to the catch-all) gets a render made with their
  cookie, showing what they may see, `private, no-store`, never put in the render cache
  (`renderer.page(url, { cookie })` skips it). When the cookie is a session's (`signedIn` in
  `app.ts`), that render's `<html>` gets `data-signed-in` (`markSignedIn`), so the header shows
  "Your account" from the first paint (see [Site editor](site-editor)); a shared render never
  has it, and nobody is asked who they are for one. The render says whether the page has a lock
  (`locks`: a site page with one, a paywalled answer, or a coded page whose loader asked
  `lock-check`), so a coded
  `<Locked>` gets the same treatment, and every answer for such a page carries
  `Vary: Cookie`. Personal renders are limited to 30 a minute for each visitor
  (`personalRenders`); past that they get the shared locked render, and the browser fetches
  their own copy once it sees that.
- `/api/pages` for a page with a lock answers `private, no-store` when signed in and
  `public, max-age=0, must-revalidate` when signed out, with `Vary: Cookie`, so a locked copy
  isn't kept past a sign-in; other pages keep `public, max-age=60`.
- Such a page's JSON-LD adds a `WebPage` with `isAccessibleForFree: false` and a `hasPart`
  `WebPageElement` whose `cssSelector` is `.site-locked` (`lockedPartClass`), the place every
  sealed lock draws its paywall: Google's markup for paywalled content, so showing crawlers less
  than members isn't read as cloaking.
- Locked pages stay in the sitemap and `llms.txt` with their title and description; search and
  `llms-full.txt` only have the open part's words. Access changes are immediate, so an admin
  change clears the rendered pages, search and the published list as a publish does: this
  server's own caches only (`clearSite` in `app.ts`). Another instance catches up when its
  caches expire (60 seconds for a render, 10 for folder access), and a CDN on its next
  revalidation.
- Part B's lead-ins (see [Site editor](site-editor)). Crawlers never use free reads: a bot's
  or crawler's user agent (an empty one included) gets no meter, and the shared render sends no
  user agent, so Googlebot reads the sealed page with its markup like any visitor without
  access. A metered page's or answer's HTML is rendered for every other browser with its own
  reader (`personal` returns `{ cookie }`, and the minted `site_reader` cookie is set on the
  HTML), `private, no-store`. An early-access lock's date is read on the server's clock with no
  publish: the published list carries `lifts` and is read again then, the renderer keeps a
  shared render no later (`until`), site search rebuilds at the earliest `until` of its entries
  (`SeoEntry.until`, set by the pages and answers sources, `current()` in `search.ts`), the
  sitemap and llms files (kept five minutes otherwise) are kept no longer than the seconds to the
  earliest `until` among their entries (`listHeaders` in `routes.ts`), and the members' words
  reach search and `llms-full.txt` from then on. A tab left open asks for the page again just
  after the date when it is within a day. Before the date the page answers
  as any locked page; after it, as an open one (`public, max-age=60` for `/api/pages`). A locked
  answer's explanation is left out of search and `llms-full.txt` the same way, and its JSON-LD
  marks the `.site-locked` part.

**The server** (`apps/server/src/modules/seo`):

- `renderer.ts` loads the bundle (`apps/web/dist-ssr/entry-server.js`, found above the server's
  own folder, or `WEB_SSR_ENTRY`) and fetches the built `index.html` and `.vite/manifest.json`
  from `WEB_TEMPLATE_URL`, so asset names always match what the web service serves. It writes the
  head, styles, HTML and `<script id="__SSR__">` into the template. It links every stylesheet in
  the manifest (`stylesFor`), the app's first: they are small and scoped to the site, and a page
  that only got some of them painted unstyled, then snapped to its styles when its script loaded. Templates are cached for 10
  seconds and rendered pages for 60 (up to 300 addresses). A page renders with its query string
  (a search, a calculator's inputs), minus tracking and referral parameters (`utm_*`, `gclid`,
  `fbclid`, `ref`, `via` and the like, see `pageUrl` in `routes.ts`), so the first response matches
  what the browser hydrates. Only addresses without a query are cached. A render that throws answers
  the plain shell and logs the error.
- `routes.ts` serves the four files and a catch-all for page requests. The catch-all only answers
  requests carrying `X-Render-Request` (Caddy adds it), marks everything it answers with
  `X-Render: on`, and answers `X-Render: off` when `WEB_TEMPLATE_URL` is unset.
- `files.ts` builds the files from `SeoSource`s; `sources.ts` has the pages source, the redirect
  lookup (`publishedRedirects`) and `siteInfo`, which resolves the site's name, summary and share
  image from settings, then the home page, then `siteDefaults`.
- `settings.ts` reads and saves the settings row (memoised for 10 seconds, reset on save);
  `settings-routes.ts` is the admin API: `GET`/`PUT /api/admin/site/settings`,
  `GET /api/admin/site/redirects`, `DELETE /api/admin/site/redirects?from=/old-path`.
- The catch-all looks up a redirect (trailing slash ignored, percent-escapes decoded by `decodedPath`, so `/%C3%BCber-uns` and `/über-uns` match, as does `/api/pages/moved`) before rendering and answers `301`
  with `Cache-Control: max-age=3600`. Then any other public address ending in `/` (not `/` itself,
  not the app's own paths) answers `301` to the same address without it, keeping the query:
  `/pricing/` → `/pricing`, `/fr/` → `/fr` (a language's home), `/nope/` → `/nope`, which is the
  real 404. Each page has one address, and crawlers never get a second copy or the bare app shell.
  Leading slashes collapse to one, so `//host/` can't redirect off the site. Lookups are cached for ten seconds and cleared, with
  rendered pages, by any admin change. A link followed inside the app never reaches the server's
  catch-all, so when a site page comes back missing, `loadSite` asks `GET /api/pages/moved?path=`
  and redirects the same way, keeping the query.
- Redirects admins add live in `site_redirects` (`modules/seo/redirects.ts`, admin API in
  `redirect-routes.ts` under `/api/admin/site/redirect-rules`). The rules are loaded into memory,
  cached for ten seconds and cleared by any admin write (`clearRendered`); matching is
  `matchRedirect` from `packages/contracts/src/redirects.ts` (an exact map, then a map of
  wildcard bases walked from the longest), shared with the admin card's preview.
  `siteRedirects.resolve(path)` is the one lookup both callers use: an admin's redirect unless a
  published source (pages, tools, answers, docs, read only once a rule matches) serves the path,
  then the renamed page's (`fallback`). The catch-all asks it first, before the missing-file `404`
  and the trailing-slash rule, so `/about.html` can redirect. A `301` is cached for an hour; a
  `302` answers `no-cache`; the `Location` carries the query (`withQuery`) and percent-encodes
  anything a header can't hold. `/api/pages/moved` follows the same lookup, so links inside the
  app land the same way (an `https://` target reloads the document). Visits are counted in memory
  and added in one statement at most a minute later, or as soon as the list is read.
- Custom code is wrapped in comments when the renderer composes a page (`composePage`):
  `<!--site-code-->…<!--/site-code-->` and `<!--page-code-->…<!--/page-code-->` at the end of the
  head, `<!--site-code-end-->…<!--/site-code-end-->` after the `__SSR__` data. `/api/pages`
  sends the same code as `code` (only when there is some), and `useSiteCode`
  (`apps/web/src/features/site/code.ts`) keeps it in step as the visitor moves between site
  pages: the site's code is added once if the first page didn't have it and is never removed,
  and the page's head code is swapped. Scripts are added through a contextual fragment so they
  run, as they would on a page load. The pages service adds the code (`site()` reads it with the
  languages from Site settings). Moving from a page that ran it to one of the app's screens
  (`isSitePath` false) loads that screen afresh (`leaveSiteCode`, the root route's `beforeLoad`),
  so it never runs in the app or the admin.
- The site's icons are added by the renderer too (`iconLinks` in `renderer.ts`, from the `site`
  option that also carries the code), in both `composePage` and `composeShell`, so the app's
  screens get them as well. They're plain head tags outside the router's head management, so
  they stay put as the visitor moves around. A page's noindex reaches the head through
  `siteHead` (`page.noindex`), and the files through `SeoEntry.noindex`: `listed(sources)` feeds
  the sitemap and llms files, while `collect` and `pathsOf` (share cards, redirect checks) keep
  every page.
- `og.ts` draws share cards in the site's look (white warming to yellow and cooling to blue at
  the foot, the ink mark and name, the title in Tanker, the line in Geist and a yellow "Read
  more" pill): an element tree rendered to SVG by `satori`, then to PNG by `@resvg/resvg-js`.
  Satori can't read woff2, so it takes `apps/server/assets/fonts/Tanker-Regular.woff` (under
  the FFL beside it) and the woff files of `@fontsource/geist` (Latin, plus Latin Extended
  registered as a fallback family, since satori reads one file per family name); Tanker falls
  back to Geist for letters it doesn't have. Certificates (`courses/certificates.ts`) set the
  student's name in the same Tanker. The admin's link preview
  (`SharePreview` in `features/admin/site-settings.tsx`) draws the same card in CSS; change both
  together. A card's words come from the
  same `SeoSource` entries as the sitemap, so any content type with a source gets cards. Cards are
  cached in memory by a hash of their words (up to 200), which is also the `ETag`; an edit changes
  the words and so the card. The first card takes about a second while the libraries and fonts
  load, later ones under 100 ms. The libraries load on the first card, so a missing native binary
  answers 404 for cards and logs, and never stops the server starting.

**Caddy** serves files that exist in `/srv` (assets, `index.html`, the manifest) and sends every
other path to the server. It serves the shell itself when the server answers `X-Render: off`,
answers without `X-Render`, or is down (502–504), so the site never depends on the render. On
`/preview` and `/preview/*` it sets the preview headers itself (the `preview_headers` snippet,
deferred so they replace the upstream's, and imported into `handle_errors` too), so a preview's
shell is never cached or indexed whichever of them answers.

**The browser** (`main.tsx`) reads `__SSR__` into the query cache, removes the shell's own head
tags, waits for `router.load()` (the data is already cached, so nothing is fetched) and then
hydrates with `hydrateRoot` (PRD 50): React adopts the server's HTML instead of drawing it again.
Before hydrating it sets `router.ssr`, as TanStack's own hydration does, because the server draws
the root route without its Suspense wrappers. What only the browser can draw waits for
`useHydrated()` (`lib/ssr.ts`), which is false on the server and during hydration: the router's
`HeadContent` (its JSON-LD script would otherwise differ) draws after hydration, then the server's
`data-ssr-head` tags go. A held page (`data-ssr-hold`: a running test or an audience rule) differs
from the server's HTML by design, so it is still replaced once with `createRoot`. If hydration
finds a difference anyway, React logs it and draws that page afresh, which is what happened before.

`tests/e2e/hydration.spec.ts` checks it: every template page is rendered with the real server
entry (through Vite's SSR loader, so no build), written into the dev `index.html` the way
`renderer.ts` does, and served to the browser, which must keep the server's `main` and log no
hydration error. It also covers a returning visitor's stored preferences, a held page and
navigating after hydration. A new block that draws differently in the browser (a date in the
visitor's time zone, `window`, stored preferences) fails it: move that output behind
`useHydrated()` or into an effect.

**What the browser downloads.** The modulepreload links in `index.html`, which every rendered
page copies, are the app entry's static imports, so whatever `router.tsx` imports at its top
reaches every visitor. Keep them light: the app's and the admin's shells
(`features/shell/app-shell.tsx`, `features/admin/shell.tsx`), the agent tools, the community's
live updates, the passkey prompt and the impersonation banner are lazy, and their routes start
loading them with the session check; `AdminGate` (`features/admin/gate.tsx`) is apart from the
shell, and the cart's and checkout's queries load with those routes' loaders. Each of those
lazy parts at the root sits in `Optional` (`components/optional.tsx`), so a file that fails to
load (a deploy removed it, and the reload onto the new build declined) draws nothing rather
than the error screen. A `search.ts`
holds only its schema, so the router can read it without the screen's queries or UI. On a site
page the blocks load per file (above) and the lesson player only on a lesson. Every rendered
page still links every stylesheet (`stylesFor`), in the manifest's order, so splitting code
moves rules between files and can change which of two equal rules wins: compare the order
before and after a change that splits a chunk, and give a rule that must win the specificity
to say so. Measured on a throttled phone (1.6 Mbps, 150 ms, 4x CPU, HTTP/2) on 2026-12-09, the
home page went from 181 preloaded files to 111, and from 276 script files (1,043 KB sent) to
255 (808 KB); it painted at 4.0 s rather than 4.8 s.

Development is unchanged: Vite serves the SPA and the browser renders everything.

**Languages (PRD 54).** A page published in more than one language
([Site editor](site-editor)) gets, in every language, a canonical to its own address,
`<link rel="alternate" hreflang>` for each language (BCP 47 tags such as `fr`, `pt-BR`), one
`x-default` pointing at the default language's address, and `og:locale` as `ll_CC` (`fr_FR`,
`pt_BR`, from `ogLocale`). Alternates list the default language first, then the site's order; one
builder (`pageAlternates`, then `hreflangLinks`) feeds both the head and the sitemap. `/api/pages`
sends `language`, `path` and `alternates`; `siteHead` turns them into `headFor`'s `locale` and
`alternates`, and `headHtml` writes `hrefLang` as `hreflang`. `render` returns the page's
language tag as `lang`, and `composePage` sets it on `<html lang>` (anything that isn't a plain
tag is ignored), keeping the template's own as `data-template-lang` for the client to restore.
A language can't be added while an old address that redirects (a page's or an answer's) is
`/<code>` or under it: the redirect would shadow the new language's pages (409). `pagesSource` reads each page's published translations from `publishedPages()`
and lists those in the site's current languages as entries of their own (so llms files and share
cards get them too), each with the same alternates, which `sitemapXml` writes as `xhtml:link`.

**Coming soon and maintenance mode (PRD 92).** While the site isn't live ([Site
editor](site-editor) has the switch and who sees what), the catch-all asks `deps.siteStatus.view`
after preview links, admin files, redirects and the trailing-slash rule, so those, the app paths,
robots.txt and the API answer as they do live. For a site address it then sends:

| Who | Answer |
| --- | --- |
| A legal page or one kept open | the page as usual, with `Cache-Control: no-store` |
| A signed-in admin (not a viewer such as the read-only demo), or a whole-site preview cookie | the app shell (the browser loads the real pages with its cookies), `private, no-store` |
| Anyone else, maintenance | the maintenance page rendered at the address asked for, **503**, `Retry-After` (seconds to the back-by time, else 3600, `retryAfterSeconds`), `X-Robots-Tag: noindex`, `no-store` |
| Anyone else, coming soon | the coming soon page, 200, `no-store`; `X-Robots-Tag: noindex` everywhere but `/` |

A `/.well-known/` address with no admin file answers 404 rather than a mode page. The render is
cached under `<mode>:<url>` (the renderer's `key`), so a change of status on another server never
serves the coming soon page in place of the real one, or the other way round. In coming soon,
`/sitemap.xml`, `/llms.txt` and `/llms-full.txt` list `/` alone, with the home page's title and
description and none of its words or languages; in maintenance they're unchanged, so a crawler
that checks later finds everything. Both are `no-store` until the site is live, so a cache never
holds a list from before the switch. Going live clears the rendered pages, and the next request
gets the real page with its usual cache headers. A render is kept only when it drew the mode the
server decided (`siteMode` from the web bundle against `page(url, { mode })`), so a switch landing
mid-render is never cached. Caddy passes the 503 through as it is: its `handle_errors` only answers
when the server can't be reached. Health checks never reach the server: Caddy answers
`healthcheck.railway.app` and `/healthz` with 200 itself ([Deployment](deployment)), so a deploy
goes through in maintenance.

The other public answers that show the site go through the gate too:

| Address | While closed, to anyone but admins and preview links |
| --- | --- |
| `/og/<path>.png` | 404 for every page but the open ones; `/og/home.png` is the site's own card (its name and summary from Site settings, `siteOnly`), never the home page's words; all `no-store` |
| `/answers/rss.xml`, `/changelog/rss.xml`, `/status/rss.xml`, `/docs/changes/rss.xml` | maintenance 503 with `Retry-After`, coming soon 404; `no-store`, `noindex` (`gate.feed`). Admins and preview links get the feed, `private, no-store` |
| the mode page's `shareImage` | the page's own, else the site's, else `/og/home.png` (`shareCardPath`) |

The live pages API (`/api/pages`) keeps `public, max-age=60`, so a page cached just before a switch
can still show for up to a minute. The 503, `Retry-After` and `noindex` need server rendering
(`WEB_TEMPLATE_URL`): without it the browser still shows the mode page, crawlers get the app shell,
and Admin → Site status warns that search engines won't see the switch.

**The store (PRD 93, part A).** Every active product answers at `/products/<slug>` and every
active category at `/shop/<slug>`, with `/shop` for every product, server-rendered from the
store's Product and Category pages ([Store](store)). Their head describes the product or
category, not the system page: `storeHead` gives the title (SEO title, else the title), the
description (SEO description, else the start of the description) and the share image (the
product's own, else its cover; a category's image). The canonical is the address. The page's own
structured data is replaced by `storeStructuredData`: a `Product` with its images, category and
offers (one `Offer`, or an `AggregateOffer` with `lowPrice`, `highPrice`, `offerCount` and an
offer per combination on sale, each with its SKU, price in the store's currency and
availability: `InStock`, `BackOrder` when it sells while out, `OutOfStock`), and a
`BreadcrumbList` (Home, Shop, the category's parent and the category, the product). A category
page has the BreadcrumbList alone. A draft or archived product, or a draft category, is 404 with
the not-found page. An admin or viewer who opens one gets the app shell (`private, no-store`,
through the renderer's `opened` hook) and sees it with a `noindex` robots tag. `storeSources`
(`modules/store/sources.ts`) lists active products, active categories and `/shop` in the
sitemap and llms files, with share cards, and gives site search each product's description,
tags, option values and SKUs. A store entry is listed only while its system page is published.
In coming soon the lists hold `/` alone, as for every page.

## Public docs

Buyers read how the product works at `/docs` without signing in. Each doc is a Markdown file in
`docs/public/NN-slug.md` with `title`, `summary` and `section` in its frontmatter; the number
orders it, the section groups it. Its date is its last commit on main, and its `covers-…` and
`sources` lines say what it documents (see [Public docs](public-docs)). The docs ship and version with the
code, so a change goes live with the next server deploy (the image copies `docs/public`). The
handbook stays internal.

- `/docs` lists every doc by section, with a search. The search lives in the address (`?q=`), so
  a shared search renders on the server too (with `noindex`); each result links to the heading
  above its first match and shows the matching line.
- `/docs/<slug>` shows the doc with every doc in a sidebar (with its own search; `/` focuses it),
  "On this page" from 1280px, and the docs before and after it. On phones the sidebar and the
  contents fold above the text.
- The body renders with the answers' Markdown renderer, so raw HTML is never shown.
- The index and each doc are in the sitemap, `llms.txt` and `llms-full.txt` (`docsSource`), with
  share cards like any page.
- `/docs/changes` lists every change to the docs, newest first, with an RSS feed at
  `/docs/changes/rss.xml` (see [Public docs](public-docs)).
- The interactive API reference (Scalar) moved to `/docs/api`; the slugs `api`, `search` and
  `changes` are reserved.

**Videos in docs (PRD 89).** A line of its own plays a media-library video with the site's own
player (`LibraryVideo`, the same as a Video block's):

```md
::video{demo="affiliates" title="Refer and earn"}
::video{src="media:<32-character id>" clip}
```

`demo` names a published feature clip (see [Testing](testing), "Record and publish the demos"),
`src` any library video by id; give one, not both. `title` (up to 200 characters) is the
figure's caption and the player's name (the video's description in the library otherwise), and
`clip` plays it muted and looping while it's on screen. Attributes are `name="value"` in double
quotes, `clip` bare, in any order. Lines inside fenced code blocks are left alone, so the syntax
can be shown. `packages/contracts/src/doc-video.ts` parses them (`parseDocVideo`, `docVideosIn`,
`replaceDocVideos`, `withoutDocVideos`).

- The server resolves each line when it serves a doc (`withVideos` in `docs/service.ts`): a
  `demo` becomes its fixed media id (`demoMediaId(feature, "video")`), the doc's `media` carries
  each video's manifest entry and its poster's, and the line comes back as
  `::video{src="media:<id>" …}` on a block of its own. A line that doesn't parse, or a video the
  library doesn't have (or has as private), is left out of the page and logged as an error with
  the doc and the line as written. If the library can't be read at all (`manifestOf` throws),
  the doc still serves, without its videos, and the failure is logged once with the doc.
- `features/docs/doc-page.tsx` renders the doc's Markdown with `docVideoMarkdown`
  (`features/docs/doc-video.tsx`, a remark plugin passed to `AnswerMarkdown` as `extend`), inside
  a `MediaContext` holding the doc's `media`: a `<figure class="doc-video">` with the player and
  the title as its caption. Once pressed, a video that isn't a clip plays with the site's own
  controls and is measured, with a Stats switch for an admin (PRD 132, see
  [Video analytics](video-analytics)).
- `docStructuredData` adds a `VideoObject` for each. Search, `llms.txt` and the sitemap text read
  the title in a video line's place (`withoutDocVideos`). Admin → Media lists the doc under the
  video's Used on (`videoUses()`).
- **The docs check.** `apps/server/tests/unit/public-docs.test.ts` ("the repo's own docs only
  play published demos") runs `checkDocVideos` (`modules/demo/clips.ts`) over every file in
  `docs/public` against `demos/published.json`: a line that doesn't parse, a `demo` that isn't
  published to `starter.withseismic.com` (`demosProductionSite`), or a `src` that isn't such a
  clip's video fails `pnpm verify`, naming the file and line. Each entry records the site it was
  published to, and an entry for any other site fails the check too. Docs ship with the code,
  so they may only play what production has.

**Translated docs (PRD 60).** A doc's translation is a file with the same number and slug in a
folder named for the language: `docs/public/fr/02-run-locally.md`, with its own frontmatter
(translate `title`, `summary` and `section` too). An agent adds one with a repo edit, like any
doc, and it goes live with the next deploy; there's no admin screen and no agent tool for docs.
`/fr/docs/<slug>` serves it while French is on in Site settings; a doc without a French file,
a file without an original of the same slug, or a folder that isn't an offered language is a
404, with no fallback. The page's sidebar lists only the docs translated into that language and
its previous and next links stay inside them; the search is hidden on translations, and
`/fr/docs` (the index) isn't served. Only translated docs get hreflang: the original and each
translation name every copy (`alternates` from `GET /api/docs/<slug>?language=`), and
`docsSource` lists each translation in the sitemap and llms files with `xhtml:link` entries.
Keep the translation's `##` headings in the same order as the original's so the two stay easy to
compare; links stay the original's addresses.

## Where it lives

- `packages/contracts/src/seo.ts`: `headFor`, `sitePageStructuredData`, `pageText`,
  `faqItems`, `headHtml`, `welcomedBots`, `siteDefaults`.
- `apps/web/src/entry-server.tsx`: the render.
- `apps/web/src/lib/ssr.ts`, `lib/head.ts`, `lib/query-client.ts`, `lib/api.ts`: request
  context, head typing, the per-request client, the in-process fetch.
- `apps/web/src/features/site/head.ts`: a site page's head, with hreflang alternates.
- `packages/contracts/src/languages.ts`: `languageTag`, `localisedPath`, `splitLanguage`,
  `ogLocale`, `pageAlternates`, `hreflangLinks`.
- `apps/server/src/modules/seo/`: renderer, routes, files, sources, share cards (`og.ts`).
- `apps/server/src/modules/pages/service.ts`: `publishedPages()`, redirects recorded on rename
  (`update`), `redirectImport()` (PRD 66), `redirects()`, `redirectMap()`, `removeRedirect()`.
- `packages/db/src/schema/pages.ts`: `pageRedirects`, `siteSettings`.
- `packages/contracts/src/seo.ts`: `siteSettingsInputSchema`, `siteSettingsSchema`,
  `pageRedirectSchema`, `publicSiteSchema` (what `/api/pages` sends the site as `site`).
- `apps/web/src/features/admin/site-settings.tsx`: the admin screen (with the Icons card);
  `site-redirects.tsx` (the Redirects and Renamed pages cards), `site-code.tsx` (Custom code)
  and `site-consent.tsx` (Cookie banner), `site-headers.tsx` (Response headers) and
  `site-files.tsx` (Files).
- `apps/web/src/features/editor/page-settings.tsx`: the editor's "Search and sharing" and
  "Custom code" sections for a page.
- `packages/contracts/src/redirects.ts`: redirect rules, `parseRedirectCsv`, `matchRedirect`,
  `withQuery`; `site-code.ts`: custom code limits, schemas and `siteCodeMarkers`. `packages/db/src/schema/pages.ts`: `siteRedirects`, the
  code and icon columns on `site_settings`, and `pages.head_code`, `share_image` and `noindex`.
- `apps/server/src/modules/seo/redirects.ts`, `redirect-routes.ts`; `apps/web/src/features/site/code.ts`.
- `packages/contracts/src/site-files.ts`: header rules (`headersFor`, `headerNameProblem`,
  `headerPresets`, `defaultSiteHeaders`) and files (`filePathProblem`, `fileContentType`,
  `filePresets`); `apps/server/src/modules/seo/site-files.ts` (the store and `siteHeaders`) and
  `site-files-routes.ts`; `packages/db/src/schema/pages.ts`: `siteFiles`, `site_settings.headers`.
- `deploy/Caddyfile`, `deploy/server.Dockerfile` (builds and copies `apps/web/dist-ssr`).
- Public docs: `docs/public/`, `packages/contracts/src/docs.ts`,
  `apps/server/src/modules/docs/service.ts` and `public-routes.ts` (`/api/docs`, the SEO
  source), `apps/web/src/features/docs/`; their videos in `packages/contracts/src/doc-video.ts`,
  `features/docs/doc-video.tsx` and `apps/server/src/modules/demo/clips.ts` (`checkDocVideos`).
- `packages/contracts/src/site-search.ts` (`searchDocs`, `indexEntry`, `searchTerms`, the
  query and result schemas); `apps/server/src/modules/seo/search.ts` and `search-routes.ts`;
  `apps/web/src/features/site/search/` (dialog, store, queries) and `site/blocks/search.tsx`;
  `pages.in_site_search` (migration 0052).
- The store (PRD 93): `storeHead`, `storeStructuredData`, `productStructuredData` and
  `storeTrail` in `packages/contracts/src/store.ts`; `apps/server/src/modules/store/sources.ts`
  (`storeSources`) and `storeOpens` in `store/routes.ts`; the store branch in
  `apps/web/src/features/site/head.ts`.
- `apps/server/tests/unit/seo.test.ts`, `unit/redirects.test.ts`,
  `apps/server/tests/integration/site-settings.test.ts`, `integration/site-code-redirects.test.ts`,
  `apps/web/tests/e2e/site-settings.spec.ts`, `site-code.spec.ts`; `unit/site-files.test.ts`,
  `integration/site-files.test.ts`; `unit/site-search.test.ts`, `integration/site-search.test.ts`,
  `apps/web/tests/e2e/site-search.spec.ts`.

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

### Change the share card's look

Edit `cardTree` in `apps/server/src/modules/seo/og.ts`. Satori supports flexbox only, so every
`div` sets `display: flex`, and it adds padding outside a box's size, so the root's width and
height are the canvas less its padding. To check a change, draw a card to a file:

```bash
pnpm --filter @repo/server exec tsx -e 'import("./src/modules/seo/og.ts").then(async ({ drawCard }) => require("node:fs").writeFileSync("/tmp/card.png", await drawCard({ title: "Pricing", description: "Plans", siteName: "Acme", address: "example.com/pricing" })))'
```

A page that sets its own image (`image` in `headFor`) uses it instead of the card.

### Add a site setting

Add the column to `siteSettings` in `packages/db/src/schema/pages.ts` and run `pnpm db:generate`;
add the field to `siteSettingsInputSchema` (and `publicSiteSchema` if public pages need it); read
it in `siteInfo` or `routes.ts`; add a field to `SettingsForm` in `site-settings.tsx`.

### Change what the robots file welcomes

Edit `welcomedBots` in `packages/contracts/src/seo.ts` (the comment line) or `robotsTxt` in
`files.ts` (the rules).

## Rules

- Never forward cookies or a session into a render. Public pages are the same for everyone and
  are cached. The only exception is the members-only render for a signed-in visitor, which is
  `private, no-store` and never cached; keep it that way.
- Locked content is cut out with `sealTrees` before anything reads it. A new answer, feed or
  file that carries page content seals it as everyone (`everyoneViewer`) unless it's for one
  signed-in visitor and `private, no-store`.
- Code that runs during a render must not touch `window`, `document` or `localStorage` at import
  or during render. Guard browser-only work with `isBrowser` from `lib/ssr.ts` or put it in an
  effect.
- Unpublished pages never appear in the files: sources return published content only. The same
  goes for translations, and for languages the site no longer offers.
- Every language of a page lists every language, itself included, plus one `x-default`; a page
  in one language has no alternates.
- Redirects point at a page id, never a path, so a later rename moves them along. Only published
  pages redirect. Answers, topics and authors keep theirs in `answer_redirects` the same way
  ([Answers library](answers)).
- A published page always beats a redirect an admin added. Custom code only ever reaches
  server-rendered public pages and the site's own pages in the app, never the app shell, the
  editor or a preview, and its text never goes into the audit log. With the cookie banner on
  opt-in it never reaches the HTML; the browser adds it after a yes.
- Header rules and files reach the site only: answers marked `X-Render: on` at a site path. A
  header the site sets itself is never a rule, and an admin file never takes the place of one the
  site makes.
- A signed-in screen goes in `appPaths` (shell, `noindex`, disallowed in robots). A public section
  that only needs its slug kept from site pages goes in `reservedPaths` alone, so it still renders
  and gets crawled.
- While the site isn't live, every site page answer is `no-store` (real views `private,
  no-store`), maintenance is 503 with `Retry-After`, and robots.txt is never changed by the
  status. A new public address that shows the site's content (a card, a feed, a list) answers
  through `siteGate` and is `no-store` while closed.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/seo.test.ts
```

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/redirects.test.ts
```

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/site-files.test.ts
```

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/public-docs.test.ts tests/unit/demo-video.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-video.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/video.spec.ts
```

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/languages.test.ts && cd apps/web && npx vitest run tests/ssr-languages.test.tsx
```

```bash
cd apps/web && npx vitest run tests/public-docs.test.tsx && npx playwright test tests/e2e/public-docs.spec.ts
```

The store's heads, structured data, sitemap and search (the integration test needs
`TEST_DATABASE_URL`):

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/store.test.ts tests/integration/store.test.ts
cd apps/web && npx vitest run tests/ssr-store.test.tsx
```

Coming soon and maintenance mode (the integration test needs `TEST_DATABASE_URL`):

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/site-status.test.ts tests/integration/site-status.test.ts
```

Members-only pages: the server's sealing, caching, search and llms files, and the HTML for
signed-out and signed-in visitors (the integration test needs `TEST_DATABASE_URL`):

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/paywalls.test.ts tests/integration/paywalls.test.ts
cd apps/web && npx vitest run tests/ssr-paywalls.test.tsx && npx playwright test tests/e2e/hydration.spec.ts
```

In production, without JavaScript:

```bash
curl -s https://starter.withseismic.com/pricing | grep -o '<title[^<]*</title>'
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://starter.withseismic.com/no-such-page
```

```bash
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://starter.withseismic.com/og/pricing.png
```

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://starter.withseismic.com/<old-address>
```

```bash
curl -s https://starter.withseismic.com/fr/pricing | grep -oE '<html[^>]*>|<link[^>]*hreflang[^>]*>'
```

While the site is in maintenance, a page answers 503 with when to come back, robots.txt 200, a
page's share card 404 and the health check `ok`:

```bash
curl -s -o /dev/null -D - https://starter.withseismic.com/pricing | grep -iE '^HTTP|retry-after|x-robots|cache-control'
curl -s -o /dev/null -w '%{http_code}\n' https://starter.withseismic.com/robots.txt
curl -s -o /dev/null -w '%{http_code}\n' https://starter.withseismic.com/og/pricing.png
curl -s https://starter.withseismic.com/healthz
```

Custom code between its markers, on any public page:

```bash
curl -s https://starter.withseismic.com/pricing | grep -oE '<!--/?(site|page)-code(-end)?-->'
```

## AI crawler policy presets & visit tracking (PRDs 185 & 186)

By default `robots.txt` welcomes search engines and AI assistants alike (`welcomedBots` in
`packages/contracts/src/seo.ts`). Under **Admin → Site settings → Extra robots.txt lines**, three
one-click presets manage a clean `# AI crawler policy (managed)` block without disturbing your
other custom directives:

- **Welcome all AI** — removes any managed AI block so search, live user fetches, and training
  crawlers can read public pages.
- **Allow AI search, block training** — disallows training crawlers (`GPTBot`, `ClaudeBot`,
  `Google-Extended`, `Meta-ExternalAgent`, `Applebot-Extended`, `Bytespider`, `CCBot`, etc.) while
  keeping live user fetchers (`ChatGPT-User`, `Claude-User`, `Perplexity-User`) and AI search
  indexers (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`) allowed.
- **Block all AI bots** — disallows every known AI crawler in the registry.

Every AI assistant and crawler hit across public HTML pages, `/llms.txt`, `/llms-full.txt`,
`/sitemap.xml`, `/robots.txt`, and RSS feeds is measured server-side in **Admin → Analytics → AI
agents** (`/admin/analytics?view=ai`) alongside each bot's live `robots.txt` status.

