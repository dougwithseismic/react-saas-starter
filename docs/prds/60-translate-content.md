# PRD 60: Translate answers, docs and comparisons

## Goal

PRD 54 translates site pages only; answers, public docs and comparison data stay in the default
language (its known limit). Extend translation to them, done by agents through the same tools.

## Locked decisions

- Answers: per-language drafts beside the original, served at `/<code>/answers/...` with
  hreflang and the sitemap, through PRD 54's machinery where it fits.
- Public docs (`docs/public/`) are files in the repo. Translations live beside them
  (`docs/public/<code>/...`), are written by an agent in the repo, and are served when present.
- `get_answer_text` / `save_answer_translation` tools mirror the page tools: draft only, the
  link guard, and concurrency.
- Untranslated content keeps its 404 under a language prefix, as pages do.

## Acceptance criteria

- WHEN an answer has a published French translation THEN `/fr/answers/<slug>` SHALL render it
  with hreflang alternates and appear in the sitemap.
- WHEN no translation exists THEN the language address SHALL return a 404.

## Implementation Notes

(after shipping)
