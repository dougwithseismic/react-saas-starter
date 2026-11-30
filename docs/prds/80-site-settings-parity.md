# PRD 80: Site settings parity: code, redirects, passwords, consent, search

## Goal

Framer's Settings has General, Code, Redirects, Headers, Firewall and Files, and per-page
metadata with a social image; its site search is a component. Close the settings gaps the
inventory found.

## Locked decisions

- **Custom code**: head start, head end, body start, body end, site-wide and per page; admin-only,
  audited, shown with a warning; not run in the editor canvas.
- **Favicon and app icon** upload (PRD 75), per-page **social image** upload, per-page **noindex**
  and **include in site search** toggles.
- **Redirects manager**: add, edit, import CSV, wildcard `/old/*` to `/new/*`, 301/302, hit counts.
- **Password-protected pages** and folders (one password per page, cookie after entry, noindex).
- **Cookie consent banner**: off, notice, or opt-in (analytics and custom code wait for consent),
  styled from site styles, region-aware when the country is known.
- **Custom response headers** per path; **Files** served at fixed paths (`/.well-known/...`).
- **Pages panel**: folders, duplicate page, page templates from existing pages.
- **Site search**: a Search block and ⌘K on the site over pages, answers and CMS items (PRD 76),
  server-side index rebuilt on publish.

## Parts

The PRD ships in eight parts, each live on its own:

- **Part A: moving a site over.** Custom code (site-wide head and body end, plus each page's own
  head code) and a redirects manager (add, edit, wildcards, 301 or 302, CSV import, hit counts).
  These are what a team needs to switch from Framer or Webflow without losing its old addresses
  or its analytics and chat tags.
- **Part B: page settings.** Per-page share image (from the media library) and "Show in search
  engines", and the site's favicon and app icon.
- **Part C: password-protected pages.** One password per page, asked for in the site's own look;
  a signed cookie the server reads lets the visitor back in; protected pages are kept out of
  search engines, the sitemap and `llms.txt`.
- **Part D: cookie consent.** The banner (off, notice, or opt-in, where analytics and custom code
  wait for consent), region-aware when the country is known. Split from part C on 2026-11-30:
  both need a cookie the server reads, but consent also touches analytics, experiments and
  custom code, so each ships on its own.
- **Part E: headers and files.** Custom response headers per path and files served at fixed
  paths (`/.well-known/...`, verification files).
- **Part F: site search.** A Search block and ⌘K on the site, with each page's include-in-search
  toggle.
- **Part G: the pages panel.** Pages grouped in folders by address (new, rename, move pages
  in), select many to publish, unpublish, move or delete at once, and duplicate a page. Split
  from part E on 2026-11-30 so each ships on its own.
- **Part H: folder passwords and templates.** A password on a folder covers every page in it, and
  any page can be saved as a template that "New page" starts from. Split from part G on
  2026-11-30: folders ship first, and both of these build on them.

### Part A, locked

- Code lives in `site_settings` (site-wide `headCode`, `bodyEndCode`) and on each page's draft
  (`headCode`), so a page's code publishes with the page. Up to 20,000 characters each.
- Code is added to server-rendered public site pages only: never to app or admin screens, the
  editor canvas or previews. Client-side moves between site pages add the next page's head code
  (scripts re-created so they run) and remove the last page's.
- Only admins change code; every change is audited with the field names, never the code itself in
  the audit row's summary. Admin → Site → Code says plainly that code runs for every visitor.
- Redirects are their own table (`site_redirects`: from, to, status 301 or 302, hits, last hit,
  created by). A `from` ending in `/*` matches everything under it, and a `to` ending in `/*`
  carries the rest across. `to` is a site path or an `https://` address. A redirect never shadows
  an app path or a published page; renamed pages' automatic redirects keep working and show in
  the same list, read-only.
- CSV import takes `from,to[,status]` rows, up to 1,000 at once, and reports each refused line with
  its reason. Hit counts are batched in memory and written every minute.



- WHEN an admin adds a head script and publishes THEN the live page SHALL include it and the editor
  canvas SHALL not run it.
- WHEN a page is password protected THEN the server SHALL return the password form without the
  page's content until the right password is entered.
- WHEN opt-in consent is set THEN analytics SHALL not record a visitor until they accept.
- WHEN an admin adds a redirect from `/blog/*` to `/articles/*` THEN `/blog/hello` SHALL answer
  301 with `Location: /articles/hello`, and its hit count SHALL rise.
- WHEN a CSV with a bad line is imported THEN the good lines SHALL be added and the bad one
  reported with its line number and reason.
- WHEN a visitor moves from one site page to another in the browser THEN the second page's head
  code SHALL run and the first page's SHALL be removed.

### Part H, locked

- A folder password has the page password's rules (`pagePasswordSchema`, Better Auth's scrypt,
  at once without publishing, audited without the password) and lives in its own table,
  `page_folder_passwords`, keyed by folder. A page's own password wins; otherwise the deepest
  folder over it with one applies. Home, the header, the footer and the not-found page are in no
  folder.
- One entry of a folder's password opens every page that asks for it, through its own signed
  cookie (`page_pass_folder.<folder>`, signed apart from page cookies), on the same unlock route,
  rate limit and password screen. It never opens a page with its own password or one under a
  deeper folder with a password.
- Folder-protected pages are treated exactly like protected pages: locked, noindex, out of the
  sitemap, `llms.txt`, site search, personalisation and the agents' page list.
- Renaming a folder carries its password and those of folders inside it in the same
  transaction; a rename that misses a page in the folder is refused. Moving a page out means it
  stops asking, and the move dialog says so first. A folder whose last page goes loses its
  password.
- A template is a snapshot of a page's draft (split tests resolved to their control) and its
  head code, "Show in search engines" and "Show in site search"; never the address, password or
  share image. Named for the page unless named, at most 50, admin only, renamed and deleted from
  New page's "Manage templates". The header, footer and not-found page can't be templates.
- No agent tools for either: agents have no page create, move or password tools to match.

- WHEN an admin asks for a password on /blog/ THEN every page under /blog/ without its own
  password SHALL show the password screen, and one right entry SHALL open all of them.
- WHEN a visitor holds /blog/'s cookie THEN a page outside /blog/ with the same password SHALL
  stay locked.
- WHEN /blog/ is renamed /news/ THEN the pages SHALL still ask for the same password.
- WHEN a page is saved as a template and the page is edited later THEN a page started from the
  template SHALL get the content as it was saved, with no password.

## Implementation Notes

### Part A: custom code and redirects (built 2026-11-30)

**What was built**

- Admin → Site settings has a **Redirects** card (add with live validation and a wildcard
  preview, inline edit, delete with Undo, select several and delete, search, Import CSV with a
  line-by-line preview before sending, Export, hits and last use per row) and a **Custom code**
  card (head and body end, a character counter each, Discard, a warning). Renamed pages' own
  redirects stay in their own "Renamed pages" card.
- The editor's page settings has **Custom code** for the page's head, saved on blur and published
  with the page. Publish waits for a settings save still in flight.
- Server: `site_redirects` (migration 0046) plus `head_code` on `pages` and `head_code`,
  `body_end_code` on `site_settings`. `siteRedirects.resolve(path)` answers both the page
  catch-all and `/api/pages/moved`: an admin's redirect (unless a published page is at that
  address), then a renamed page's. It runs before the missing-file 404, so `/about.html` can
  redirect. Hits are counted in memory and added in one statement each minute.
- The renderer wraps code in `<!--site-code-->`, `<!--page-code-->` and `<!--site-code-end-->`
  comments; the browser swaps the page code between site pages and reloads into the app so site
  code never runs there.
- Public docs: `/docs/redirects-and-custom-code`.

**Decisions**

- Two site-wide slots (head, end of body), not four. Head start versus head end makes no
  practical difference for the tags people paste, and Google Tag Manager's `<noscript>` works at
  the end of the body. A page adds head code only.
- Renamed pages' redirects stay in their own card rather than in the same list, because they
  belong to pages (they go when the page is renamed back) and can't be edited.
- An address a published page serves is refused when adding, and a wildcard that covers one
  leaves the page alone. The site's own files (`/robots.txt`, `/sitemap.xml`, `/llms*.txt`,
  `/og/*`, `/assets/*`), app paths and the API are refused.
- Addresses are stored decoded (`/über-uns`), as requests arrive, and `Location` is
  percent-encoded.

**In production (2026-11-30)**: merged as 14386b7 (PR #60), server and web deployed; 47 migrations
applied, no redirects or code set yet, so the live HTML carries no code comments. Admin → Site
settings shows Redirects, Custom code and Renamed pages; a viewer sees them without the add and
import controls.

**Known limits**

- Up to a minute of hit counts can be lost when the server restarts.
- `/api/pages` carries the site code in every page's payload (a few KB at most).

**Open (parts B and C)**: per-page social image, noindex and search toggles, favicon and app
icon, password-protected pages; cookie consent, response headers, fixed-path files, site search,
page folders and templates.

### Part B: page settings and icons (built 2026-11-30)

Branch `autopilot/80b-page-settings`, migration `0047_page-settings`: `pages.share_image`,
`pages.noindex`, `site_settings.favicon`, `site_settings.app_icon`.

- Editor: "Search and sharing" in the page's settings (`features/editor/page-settings.tsx`, with
  "Custom code" moved there and one `usePageSave` hook): a share image (typed, or from the media
  library's picker, which uploads too), shown as a 1200×630 thumbnail with Remove, and a "Show in
  search engines" switch that flips at once and rolls back on failure. Publish waits for both.
- Both are drafts copied into `published` on publish. `/api/pages` sends `page.shareImage` and
  `page.noindex` only when set, from the page itself, so a translation shares them (`pageSeo`).
- Head: the page's image wins over the site's, then the generated card. Noindex adds the robots
  meta and drops canonical and hreflang. `SeoEntry.noindex` keeps the page and its translations
  out of `sitemap.xml`, `llms.txt` and `llms-full.txt` (`listed`), while share cards and redirect
  checks still see the page (`collect`, `pathsOf`).
- Icons: an Icons card in Site settings (favicon, app icon, each with a preview square and
  Choose from library). The renderer adds `<link rel="icon">` and `<link rel="apple-touch-icon">`
  to every HTML response it composes, site pages and the app shell alike, so the admin and app
  get them too. They're optional in the settings input: a save without them leaves them alone.
- Media: page share images and both icons count as uses in "Used on" and the delete guard.

Decisions:
- The include-in-site-search toggle moves to part D, with the search it controls.
- Password-protected pages move to part C with consent: both need a server-read cookie and a
  gate in the renderer, worth designing once.
- The icon is used as given (no resizing to 32/180 px or `.ico` generation); the hints ask for a
  square PNG or SVG and a 180×180 PNG.

Production (2026-11-30): live as 2911f7d (PR #61); 48 migrations applied. `/api/pages?path=/` sends
no `shareImage` or `noindex` (none set), `/pricing` has no `data-site-icon` links (no icons set),
the sitemap lists 72 addresses, and the demo viewer sees the Icons card (favicon, app icon) in
Site settings and "Search and sharing" with "Show in search engines" in the editor.

Open: parts C, D and E.

### Part C: password-protected pages (built 2026-11-30)

Branch `autopilot/80c-page-passwords`, migration `0049_page-passwords` (`pages.password_hash`).

**What was built**

- Editor: "Password" in the page's settings (`PagePassword`): Ask for a password, an inline
  field (4 to 128 characters, shown as typed since it's a shared password), Change password,
  Remove, a status line after each change, and a note on what it does. Admin → Pages shows a
  "Password" badge.
- Server: `PUT /api/admin/pages/{id}/password` (admin, audited as `page.password_changed`, the
  password dropped from the row), `POST /api/pages/unlock` (rate-limited 10 per 10 minutes), and
  `GET /api/pages` answering `locked: true` with an empty "Private page" to anyone without the
  page cookie or an admin-panel session.
- Site: `PasswordGate` in the site's own styles, show/hide toggle, plain errors for a wrong
  password, too many tries and a dropped connection; the page loads in place.
- SSR: the renderer has no cookies, so a protected page's HTML is the gate; a request carrying a
  page cookie or session gets the app shell (`private, no-store`) and loads the page itself.

**Decisions**

- The password is not a draft: it applies the moment it's saved, like unpublishing. Publishing
  a page shouldn't be the step that makes it private.
- One password per page, no folders yet (folders arrive with page folders in part G).
- The cookie is an HMAC over the page id, expiry and stored hash, so no session table and a
  password change signs everyone out. Hashing is Better Auth's scrypt.
- Admins and viewers see protected pages without the password: they can read them in the editor
  anyway.
- A protected page is noindex while it asks, and its share card is the site's own.
- The header, footer and not-found page can't ask for a password: they're shown with every page or
  at every missing address.

**Known limits**

- Experiment assignment (`/api/experiments/assign`) doesn't check the password: it takes
  experiment ids, which locked answers never carry.
- "At once" is per server: another instance's rendered-HTML cache (60 s) and a browser's cached
  `/api/pages` (60 s) can hold the open page briefly after a password is set, as with
  unpublishing.

Production (2026-11-30): live as 0dcb75a (PR #63); 50 migrations applied and `pages.password_hash`
exists. `/api/pages` answers 200, `POST /api/pages/unlock` on a page with no password answers 400
with "That password isn't right", and the editor's password strings ship in the editor chunk. No
page in production has a password yet.

### Part D: cookie consent (built 2026-11-30)

- Settings: `site_settings.consent` (jsonb: `mode` off | notice | opt-in, `regional`, `text` up
  to 300, `policyUrl` a site path or https). Admin → Site settings → Cookie banner with three
  mode cards, "Only where the law expects it", the text, the policy link and a live preview of
  the banner in the site's styles. `GET/PUT /api/admin/site/consent`, audited as
  `site.consent_updated`.
- Server: `consentGate` runs on every `/api/*` request and sets `untracked` when an opt-in
  visitor hasn't said yes (regional: asked in `consentCountries`, and when the country isn't
  known). `ensureVisitor` then gives no id and sets no `exp_vid`, and an `exp_vid` kept from
  before is taken out of the request and deleted. `GET /api/site/consent` gives the mode and
  whether this visitor is asked; `POST` keeps the answer (`yes`, `no`, or `seen` for a notice)
  in `site_consent` for 180 days and a no deletes `exp_vid`.
- HTML: `<meta name="site-consent">` on every composed page and the app shell, `off` included,
  so a page without it is "not known" and allows nothing until the server answers. With opt-in
  the custom code blocks are left out of the HTML (one HTML for everyone, cached) and added in
  the browser after a yes.
- Browser: `lib/consent.ts` (meta or server + cookie + the regional check) gates the analytics
  singleton; PostHog loads on the first allowed event; `page_viewed` waits for `allowed`. A no
  after a yes resets PostHog and opts it out, and reloads the page if site code ran. The banner
  (`features/site/consent/banner.tsx`) sits bottom-left (a bar on phones), Accept and Decline the
  same size, and a link to `#cookie-settings` reopens it with the current answer (Escape closes).

Decisions:
- Under opt-in, signed-in screens follow the answer from the site; someone who reaches the app
  without seeing the banner isn't tracked in the browser. The banner shows only on site pages.
- Only a yes is consent: a notice's OK is kept as `seen`, so a later switch to opt-in asks
  again, and a no stands under a notice.
- Not gated: real-user speed samples (path and timings, no visitor id without a yes), the
  affiliate referral cookie (part of the program's terms) and the server's account events from
  database hooks (`account.created`, `session.created`), which are about accounts, not visitors.
- Events before a yes are dropped, not queued; the page the visitor accepts on counts once.

Production (2026-11-30): live as 1546bb8 (PR #64); 51 migrations applied and
`site_settings.consent` is jsonb. No banner is set yet, so `GET /api/site/consent` answers
`{"mode":"off","regional":false,"required":false}` and pages carry
`<meta name="site-consent" content="off">`; the Cookie banner card shows in the admin.

### Part E: response headers and fixed-path files (built 2026-11-30)

What was built:
- Contracts (`site-files.ts`): header rules `{path, name, value}` (up to 50; `/*`, `/section/*`
  or one site address; one line; names the site sets itself refused) with `headersFor` (the most
  specific rule wins, one value per name), `defaultSiteHeaders`, five presets; files at the top
  level or under `/.well-known/` (up to 50, 100,000 characters each) with `fileContentType`
  (by extension, or JSON-sniffed under `/.well-known/`) and four presets.
- Server: `site_settings.headers` (jsonb) and `site_files` (migration 0051). `siteHeaders` runs
  outside `secureHeaders`, so a rule can replace a default, on `X-Render: on` answers at site
  paths only. The SEO catch-all serves files before redirects with an ETag, every one
  sandboxed (HTML and XML can carry scripts). `GET/PUT /api/admin/site/headers`, `GET/PUT/DELETE /api/admin/site/files` and
  `GET /api/admin/site/files/one`, audited as `site.headers_updated`, `site.file_saved` and
  `site.file_deleted`.
- Admin: Response headers (rows with live validation, presets, a CSP inline-script warning and
  a "Check an address" preview of what an address sends, defaults included) and Files (add,
  edit, move, delete with Undo, presets, choose a file, the type it'll be sent as).

Decisions:
- The app, the admin and the API never get a rule: a strict policy there could keep an admin out
  of the screen that undoes it. Headers belong to the document, so one from a site page stays
  in force through client-side navigation into the app until a reload; the card says so.
- `Cache-Control`, `Vary`, `Set-Cookie` and the rest the server decides stay the server's, and
  so do every `Access-Control-*`, `Clear-Site-Data` (it would sign every visitor out),
  `Refresh`, `Content-Disposition` and the CDN cache headers. `Content-Security-Policy` adds to
  a file's sandbox rather than replacing it.
- Values are printable ASCII: a curly quote pasted into a value would make `Headers.set` throw
  and fail every page. The middleware also skips a rule that throws.
- Rules match addresses whatever their case, because pages do: `/BLOG/post` gets `/blog/*`'s
  rules.
- Files are text only and can't take the place of robots.txt, the sitemap, the llms files or
  a backend path, nor sit under `/.well-known/acme-challenge/` or `pki-validation/` (a file
  there could get a certificate issued for the domain). A file wins over a redirect from the
  same address. Adding a file where one exists is refused (409); an edit names the file it
  edits, so the ads.txt preset can't silently replace a real ads.txt.
- In development Vite serves the site, so files and headers show only behind Caddy (production,
  or `docker compose`).

**In production (2026-11-30)**: merged as 44fe883 (PR #65), server and web deployed; 52
migrations applied, `site_settings.headers` and `site_files` present, no rules or files set yet.
Pages, `/robots.txt` and 404s send the same defaults as before (`Referrer-Policy: no-referrer`,
HSTS, `nosniff`, `SAMEORIGIN`); `/ads.txt` and `/.well-known/security.txt` still answer 404.
Admin → Site settings shows Response headers (with the defaults preview) and Files.

### Part F: site search (built 2026-11-30)

What was built:
- Contracts (`site-search.ts`): `searchDocs` ranks entries that match every word of the query
  (title, then description, then text, then the path; whole words over word starts; the whole
  query at the start of a title highest) and returns the title and a snippet as segments marked
  where they matched; text is folded one character for one, so "cafe" finds "Café" and the
  marks land on the text as written. `pages.in_site_search` (migration 0052), published with
  the page like noindex.
- Server: `createSiteSearch` over the sitemap's `siteSources` (pages and translations, answers,
  public guides, tools), split by language from the address, rebuilt at most every ten seconds
  and cleared by every admin write; `GET /api/site/search` (public, rate-limited, `no-store`).
  Password-protected and left-out pages are never in it. Indexes, topics and author pages are
  searched by name only, and guides as plain words, not markdown.
- Site: a Search toggle on the navigation (a button beside the menu) and a `SiteSearch` section;
  the first on a page draws the dialog and takes ⌘K, Ctrl+K and "/". The dialog searches as you
  type (150 ms pause), in the page's language, with keyboard navigation, highlighted matches,
  kind labels, empty and no-results states, and a full-screen layout on phones. The editor's
  "Search and sharing" has "Show in site search".

Decisions:
- One index in the server's memory, not a search service: a site has hundreds of entries, a
  rebuild reads what the sitemap already reads, and there's nothing to keep in step.
- A site with no search button or block keeps ⌘K and "/" for the browser: the shortcut belongs
  to the site only when the site offers search.
- CMS items (PRD 76) join when collections exist; they'll come in as another source.
- The dialog is transient UI, not an address: results open the page, and the query isn't kept in
  the URL. A change of page (Back included) closes it.
- Results aren't cached by browsers: the index is in memory, so `no-store` costs little, and a
  page that goes behind a password has to drop out at once, not 30 seconds later.
- Matching works across scripts: combining marks belong to words (Hindi), two characters match
  inside unspaced text (Japanese, Chinese, Thai), and a Greek final sigma matches any sigma. Only
  the last part of an address counts, so "fr" or "answers" doesn't match everything.

Production (2026-11-30): live as b6f8896 (PR #66); 53 migrations applied and
`pages.in_site_search` is there (default true, no page left out yet). `GET /api/site/search?q=pricing`
answers 200 with `Cache-Control: no-store` and eight results across pages, answers and guides;
a 101-character query is refused with 400; "café" finds the site search guide. The editor's
"Search and sharing" shows "Show in site search". The live header's Search toggle was left off:
turning it on is the site owner's call. Open: a hub (here the Pricing topic) can still rank above
the page of the same name, since both titles match in full; part G lowers hubs.

### Part G: page folders, bulk actions and duplicates (built 2026-11-30)

What was built:
- No migration. A folder is the start its pages' addresses share (`inFolder`), so it exists
  while it has pages; the header, footer and not-found page (`pageHasAddress`, now shared by the
  server and the panel) never move or get copied.
- `POST /api/admin/pages/move` applies up to 200 moves in one transaction of five statements:
  pages locked, parked at `~<id>`, then given their new slugs in one `case` update, so swaps work
  and any clash refuses the lot (409). Published pages keep a redirect from their old address
  (`keepOldAddresses`, shared with `update`); redirects from the new addresses are dropped.
  Moving onto the header's, footer's or not-found page's address is refused.
- `POST /api/admin/pages/bulk` runs publish, unpublish or delete per page and answers
  `{ done, failed }`. `POST /api/admin/pages/{id}/duplicate` copies the draft, settings and
  password to a draft at `<slug>-copy` (`-copy-2`, …). Audit actions `page.moved`,
  `page.bulk_changed`, `page.duplicated`.
- Admin → Pages draws the tree (`pageRows`): home first, then by name with a page beside the
  folder of the same name, shared parts last; folders close, show their count and how many are
  published, and have a menu (New page here, Rename folder). Ticks with shift-click ranges and
  folder ticks feed a floating bar (Publish, Unpublish, Move to folder, Delete); a failed page
  stays ticked with the reason in a toast. The inspector gains Duplicate and Move to folder.
- Search: entries marked `hub` are scored on title and address only (their descriptions repeat
  their names) and sort after an entry with the same score, so a page ranks above the topic or
  index named like it, and an index still beats an entry that only mentions its name.
- Rows in admin lists (`ClickableRow`, under `SelectableRow`) ignore clicks and keys from
  controls inside them and from menus they open, which retired the per-control
  `stopPropagation` in the pages list and fixed Enter on the forms list's "N new" button opening
  the form instead of its submissions.

Decisions: Move to folder keeps each page's last part (`slugInFolder`); a rename moves the
folder's own page and everything under it (`slugInRenamedFolder`). Bulk actions aren't atomic
(each page stands alone); moves are. Duplicates leave translations, tests and the published
version behind.

Production (live 1788d2a, PR #67, verified 2026-11-30): no migration. Admin → Pages draws the
41 production pages as a tree (blog 3, compare 1, customers 1, features 6, guides, integrations,
legal, use-cases), each page beside its folder; ticking /blog/ ticks its 3 pages and shows the
bar. Checked from the read-only demo account, so nothing was moved or published in production.
The move, bulk and duplicate routes answer 401 signed out. Gates: server 374/374, full local
e2e 424 passed and 16 skipped.

Search follow-up (live 2895320, PR #68): the production check found "pricing" ranking
/use-cases/pricing-page-tests (33) above /pricing (32), because the longer page says the word in
its title, description and text. A title that is exactly the query now scores 24, not 12. Live:
"pricing" → /pricing, /topics/pricing, /use-cases/pricing-page-tests; "answers" → /answers
first; "features" → /features; "blog" → /blog.

Address lock (live 298d116, PR #69, deployed 05:18Z): `update()` now refuses to change the
header's, footer's or not-found page's slug, or to give another page one of theirs (400), and
the editor hides their Address field. Production `/api/pages?path=/` still answers
`site-header`/`site-footer`.

Open: bulk publish and delete still run the single-page methods once per page (two round trips
each, up to 200).

### Part H: folder passwords and page templates (built 2026-11-30)

What was built:
- Migration `0053_folder-passwords-templates.sql`: `page_folder_passwords` (folder, hash, who,
  when) and `page_templates` (name, description, content, sections, settings, who, when).
- The pages service's `gateFor` decides what a page asks for (own, else deepest folder); `site`,
  personalisation and `publishedPages` (`asksForPassword`: sitemap, llms files, search, the shell
  check) all go through it. Each server keeps the folders with a password in memory for up to
  10 seconds; its own writes and `clearRendered` drop the copy.
  `PUT /api/admin/page-folders/password` sets or removes a folder's password (204,
  `page.folder_password_changed`). The pages list and moves answer `{ pages, folderPasswords }`
  with `passwordFolder` per page (`pageProtection` says which password a page asks for); a move
  with `folder: { from, to }` carries passwords across a rename.
- Admin → Pages: the folder menu gains Ask for a password, Change password and Remove password;
  locked folders show a lock; the status badge and inspector name the folder a page asks for;
  the move and rename dialogs say which published pages stop or start asking.
- `/api/admin/page-templates` (list, save from a page, rename, delete; `page.template_saved`,
  `page.template_updated`, `page.template_deleted`). Save as template is in the inspector and
  the editor's page settings; New page has "Start from" (Blank or a template, with its
  description and sections) and "Manage templates".
- Duplicates now resolve split tests to their control too (`withoutSplitTests`), as part G's
  decision said; before, a copy's draft kept the original's split-test blocks.

Decisions: a renamed folder's cookie is named for the old folder, so visitors give the password
again after a rename. The header, footer and not-found page are in no folder, and renaming a
folder never moves the home page. A folder's password goes with its last page inside, opening
the folder's own page too; the move dialog and delete confirmations name the published pages
that stop asking first. A duplicate landing outside its page's folder keeps that password as
its own.

Production (live 36bdfbd, PR #72, verified 2026-11-30): migration 0053 applied, server and
web deployed. From the read-only demo account, New page shows "Start from" and each folder's
menu offers "Ask for a password"; `/about` and `/api/pages?path=/` still answer 200. Nothing
was saved or locked in production. Open: the page summary still carries both
`passwordProtected` and `passwordFolder`; collapsing them into one field was left for later.
