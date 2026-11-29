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

The PRD ships in three parts, each live on its own:

- **Part A: moving a site over.** Custom code (site-wide head and body end, plus each page's own
  head code) and a redirects manager (add, edit, wildcards, 301 or 302, CSV import, hit counts).
  These are what a team needs to switch from Framer or Webflow without losing its old addresses
  or its analytics and chat tags.
- **Part B: page settings.** Per-page social image (from the media library), noindex and
  include-in-search toggles, favicon and app icon, password-protected pages.
- **Part C: the rest.** Cookie consent, custom response headers and fixed-path files, site search
  (a Search block and ⌘K), and page folders and templates in the pages panel.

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

## Implementation Notes

(after shipping)
