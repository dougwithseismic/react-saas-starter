# PRD 54: Localised site pages

## Goal

Framer, Webflow, Pegasus and Supastarter localise the site and checkout. Let an admin add a
language, translate a page (by hand, or with the PRD 52 adapter), and serve it at `/<lang>/…`
with hreflang tags, a language switcher, and the locale passed to Stripe checkout. This
multiplies the SEO pages we already have (answers, comparisons, docs).

## Locked decisions

- Languages are a site setting; the default language keeps today's paths.
- A translation is a copy of the page's content per language, published like a page.
- Server render, sitemap and hreflang include every published translation.
- Checkout passes the visitor's language to Stripe.

## Acceptance criteria

- WHEN a page has a published translation THEN `/<lang>/<path>` SHALL render it on the server
  with `lang`, canonical and hreflang set.
- WHEN a visitor checks out from a translated page THEN Stripe SHALL show that language.
