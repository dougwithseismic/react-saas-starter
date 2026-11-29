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

## Implementation Notes

- Contracts: `languages.ts` holds the 29 offered languages (`siteLanguages`, each a Stripe
  Checkout locale, with its BCP 47 tag and native name), `languageTag`, `stripeLocale`,
  `localisedPath`, `splitLanguage`, `ogLocale` (`fr_FR`), `pageAlternates` and `hreflangLinks`
  (one builder for the head and the sitemap), the languages and translation DTOs, and the agent
  tool inputs (`pageTextInputSchema`, `pageTranslationSaveSchema`, `translationInstructions`,
  `translationLimits`: 800 fields). `text-fields.ts` is the one text walker (`textFields`,
  `setTextAt`, `linkTargets`, `sameLinks`), shared with the PRD 52 variant writer.
  `sitePageSchema` gains `language`, `path` and `alternates`; `headFor` takes `locale` and
  `alternates` (canonical, `hreflang` links, `og:locale`); `checkoutInputSchema` takes an
  optional `language`.
- Database: migration `0029_localised-pages.sql` adds `page_translations` (page id and language
  as the key, cascade on page delete; title, description, draft `content`, `published` copy,
  timestamps) and `site_settings.default_language` / `languages`.
- Server: `GET`/`PUT /api/admin/site/languages` (409 when a page, or a page or answer redirect's
  old address, lives at a new language's code; page create and rename refuse a slug under an
  enabled language). `/api/admin/pages/{id}/translations`
  (list, create from the page's draft), `/{lang}` (get, patch, delete),
  `/{lang}/publish`, `/{lang}/unpublish`, all behind `requireAdmin` and each write with an audit
  rule (`site.languages_updated`, `page.translation_*`). `GET /api/pages?path=/fr/...` answers the
  published translation with translated header and footer when they exist, never experiments or
  audience content. The pages source lists translations in the sitemap and llms files with
  `xhtml:link` alternates and `x-default`. `render` returns `lang` and `composePage` sets
  `<html lang>` (keeping the template's own as `data-template-lang`). Checkout passes
  `stripeLocale(language)` as the session's `locale`, `auto` otherwise; the site only sends a
  language from a translated page.
- AI translation comes from agents, not from a model the server calls: no API key, no budget.
  Two admin agent tools: `get_page_text` (reads; by page id or address) returns the page's text
  fields `{key, label, text}`, the translation's current text, status and `baseUpdatedAt`, the
  site languages and short instructions; `save_page_translation` (writes; off by default, or
  Approval) saves the draft only. It refuses unknown keys and fields whose link addresses moved,
  naming them, and answers 409 `CONFLICT` when the translation changed since `baseUpdatedAt`
  (checked under a row lock), so neither an agent nor a person overwrites the other.
- Web: Languages card in Site settings; a Languages section in the page inspector (Translate,
  Edit, Publish, View live, Unpublish, Delete); the full editor opens a translation with
  `?language=fr` (autosave and publish go to the translation, language menu in the top bar,
  Translate with an agent in the Style panel: the save tool's mode, a prompt and the
  `claude mcp add` command; the editor reloads an agent's draft when it has no unsaved edits); the footer's language switcher shows when the page is in
  two or more languages; the public site remembers the visitor's language for checkout on translated pages and forgets
  it on default ones.
- Decisions to check: languages live on the site settings row; removing a language hides its
  translations but keeps them; a missing translation is a 404 (no fallback to the default
  language, and the not-found page isn't localised); translated pages skip experiments, audience
  rules and on-page editing; renamed-page redirects don't cover `/<lang>/old-slug` yet; answers,
  docs and comparisons aren't translated yet; the app, sign-up and the Customer Portal aren't
  localised.
- Tests: `tests/unit/languages.test.ts` and `tests/integration/translations.test.ts` (server),
  the checkout locale in `tests/integration/billing.test.ts`, `tests/ssr-languages.test.tsx`
  (the real render bundle) and `tests/e2e/languages.spec.ts` (web).

### In production (2026-11-29)

- Live as 3d34795 (PR #35); 30 migrations. Default pages unchanged (`lang="en"`, `og:locale` `en_US`, no hreflang while no extra languages are set), `/fr/pricing` 404, `GET /api/admin/site/languages` returns `{defaultLanguage:"en",languages:[]}`, and `tools/list` on `/api/mcp` includes `get_page_text` and `save_page_translation`.
- Found in passing (not from this PRD): trailing-slash addresses serve the app shell with 200; backlog row added.
