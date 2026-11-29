# Content roadmap checklist

`docs/content-roadmap.md` is the method we sell to clients: a business sells what it knows when four
foundations hold, in order (worth finding, the means, being found, value at every step), and the
first weak one is the constraint. This list is what the starter has to give a product so the product
can do all of it without a rebuild. `docs/content-roadmap-playbooks.md` has the week-by-week work.

`[ ]` to do · `[~]` partly there · `[x]` done. Status read from `main` at 8f5b4a3 on 2026-11-29, after PRDs 33–38.

## The blocker: HTML a crawler can read

`apps/web` is a client-only Vite SPA. `apps/web/index.html` is an empty `#root`, and
`deploy/Caddyfile` answers every path with it (`try_files {path} /index.html`). GPTBot, OAI-SearchBot
and anything else that doesn't run JavaScript sees no words, and Google sees them only after
rendering. Most of foundations 2 and 3 depend on this.

- [x] Public site pages served as HTML from the server, by SSR or a prerender on publish, with the
  title, meta, structured data and body in the first response
- [x] Unknown slugs answer 404, not the app shell with a 200

## 1. Worth finding: somewhere for real answers to live

- [x] An answer page type: one buyer question per page, the direct answer at the top, body, author,
  published and updated dates, tags and draft or published status (today `guides` and `blog` are
  seeded template pages in `packages/contracts/src/site-template/pages/`)
- [~] Long-form writing a non-developer can do: markdown or rich text inside the editor, not
  only composed blocks
  → Markdown lives only in the answer editor; pages have no long-form block. Planned as PRD 39.
- [x] A case study type: client, the problem, what was done, the result with numbers, and a
  permission flag that keeps it unpublished until the client agrees
- [x] A comparison page template ("X vs Y", "alternatives to Y")
- [x] A library page: every answer page grouped by topic, with search
- [x] FAQ: the `FaqList` block exists; it needs FAQPage structured data (below)
- [ ] Public product docs (the handbook is admin-only and `/docs` is the API reference)
  → Not started. Planned as PRD 40.
- [x] Public changelog from `CHANGELOG.md`

## 2. The means: on the owned domain, readable by machines

- [x] One owned domain, one unique slug per page (`packages/db/src/schema/pages.ts`)
- [x] A visual publishing flow with drafts, autosave and publish (`features/editor/`)
- [~] Slug rules: lowercase and hyphenated, validated on save, with a 301 kept whenever a published
  slug changes
  → Pages keep a 301; answers, topics and authors don't when a published slug changes. Planned as PRD 41.
- [x] `robots.txt` from the server, letting Googlebot, GPTBot and OAI-SearchBot in by default,
  editable in Admin
- [x] `sitemap.xml` from published pages, with `lastmod`
- [x] Title and meta description per page: stored, but set in the browser after load; they belong
  in the server's HTML
- [x] Open Graph and Twitter tags, with a generated share image per page
- [x] A canonical URL on every page
- [x] Structured data: Organization and WebSite on the home page, Article on answer pages,
  FAQPage, BreadcrumbList, ProfilePage on author pages, SoftwareApplication with Offers on pricing
- [x] `llms.txt`, and `llms-full.txt`, generated from published pages (moves up from the parking
  lot)
- [x] Agent tools over MCP and WebMCP (`apps/server/src/modules/agent-tools/`)

## 3. Being found

- [~] Search Console: a verification field in Admin and a handbook recipe for the DNS route
  → The Admin field exists; the handbook has no DNS recipe. Planned as PRD 41.
- [x] Topic pages: tags become a table, every tag has a page listing its answers, and each answer
  links to its tags (today `tags` is a free-text string)
- [x] Author pages with photo, bio and links, and a byline on every answer page
- [x] Related answers and breadcrumbs at the foot of every answer page
- [~] RSS feeds for answers and the changelog
  → Answers have a feed; the changelog doesn't. Planned as PRD 41.
- [~] Page speed: WebP images and zstd/gzip are in; the largest paint still waits on the bundle
  and an API fetch until the HTML above lands. Add a Lighthouse budget to the checks
- [ ] A handbook recipe for checking whether ChatGPT and other assistants name the product, with a
  prompt list to rerun monthly
  → Not started. Planned as PRD 41.

## 4. Value at every step

- [x] Pricing page (`blocks/pages/pricing.tsx`, plans in `packages/contracts/src/billing.ts`)
- [x] Trials (`trialDays` in `apps/server/src/modules/billing/`)
- [x] An email signup block that writes to a subscribers table, with consent, double opt-in and
  one-click unsubscribe
- [x] A contact form that posts to the server, stores the enquiry and emails the owner (today it
  opens a `mailto:` link)
- [x] A gated download: a file or page behind an email, delivered by a link in the email
- [x] A free tool scaffold: a page type with inputs, a result that lives in its URL so nothing is
  stored, and a next step under it (the shape of withseismic.com/roadmap)
- [~] A follow-up sequence: subscribers synced to a Loops audience, or a scheduled sequence,
  started by whichever download or tool they used
  → Confirmed subscribers sync to Loops with their source; no sequence or trigger yet. Planned as PRD 42.
- [~] A next step on every content page: `ctaCard` is used on features and guides; make it a
  required slot on the answer page type, pointing at the matching tool, download or plan
- [x] A booking block (Cal embed) that carries the page and any tool result into the booking notes

## Measure it

- [x] Event registry and first-party capture with Admin → Analytics (PRD 31)
- [x] A/B tests on measured events (PRDs 22, 32)
- [x] First touch: keep the landing page, referrer and UTM source, medium and campaign on the
  visitor, copy them onto the user at sign-up and onto the organisation at first payment (today only
  affiliate links keep a first touch)
- [x] Paying customers by the first page they read
- [x] Funnels: landing page, tool or download, sign-up, paid, in Admin → Analytics (a two-step
  conversion query exists in `modules/analytics/metrics.ts`)
- [x] A content report: per page, entrances from strangers, next-step clicks, sign-ups and exits
- [~] Stale pages: flag published pages untouched for a set number of months whose traffic is
  falling
  → Age only (180 days); traffic isn't compared. Planned as PRD 41.

## The method in the repo

- [x] `docs/content-roadmap.md` and `docs/content-roadmap-playbooks.md`, generated from
  withseismic.com's roadmap data (regenerate there, don't edit here)
- [ ] A handbook page tying this list to the Admin screens once the pieces exist
  → Not started. Planned as PRD 41.
