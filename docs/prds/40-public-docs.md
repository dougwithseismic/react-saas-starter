# PRD 40: Public product docs

## Goal

Buyers and customers can read how the product works without signing in: a public docs section on
the site, searchable, server-rendered and in the sitemap and `llms.txt`. Today the handbook is admin
only and `/docs` on the API host is the API reference.

## Locked decisions

- Thin until reached. Docs are Markdown files in the repo (a `docs/public/` folder), so they ship and
  version with the code; the handbook stays internal.
- Served at `/docs` on the site, with a sidebar, search, previous/next and "edit this page" left out.
- Rendered with the same Markdown renderer as answers and articles (PRD 39).

## Acceptance criteria

- WHEN a visitor opens `/docs` THEN the system SHALL list every public doc by section, as HTML in
  the first response, with no sign-in.
- WHEN a visitor searches the docs THEN matching pages SHALL be listed with the matching line.
- WHEN docs change THEN the sitemap and `llms-full.txt` SHALL include them.

## Implementation Notes

Filled in after shipping.
