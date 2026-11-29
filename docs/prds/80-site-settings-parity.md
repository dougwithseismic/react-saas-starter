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

## Acceptance criteria

- WHEN an admin adds a head script and publishes THEN the live page SHALL include it and the editor
  canvas SHALL not run it.
- WHEN a page is password protected THEN the server SHALL return the password form without the
  page's content until the right password is entered.
- WHEN opt-in consent is set THEN analytics SHALL not record a visitor until they accept.

## Implementation Notes

(after shipping)
