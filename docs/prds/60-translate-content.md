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

**Answers.** `answer_translations` (migration `0034_answer-translations.sql`; key answer +
language, cascade on delete) holds a draft question, short answer and body, the published words,
the original's words at translation time (`source`, for the outdated flag) and the agent marker.
Seven admin routes (`apps/server/src/modules/answers/translation-routes.ts`) list, start, read,
save, publish, unpublish and delete a translation, each write with an audit rule
(`answer.translation_*`, target the answer). Saves and publishes take `baseUpdatedAt` and answer
409 when stale (the check is shared with answers' publish in `publish-base.ts`). Publishing waits
for the original to be published. The public `GET /api/answers/{slug}?language=` serves the
published translation or 404s (unknown, untranslated, unpublished, or language turned off);
both copies carry `alternates`, and `answersSource` lists translations with `xhtml:link`
alternates. The web router adds `/$lang/answers/$slug`, which only matches enabled language
codes (`params.parse` returns false otherwise), with hreflang, `og:locale`, `<html lang>` on the
client and in SSR, the translated chrome and the footer switcher.

**Admin.** A Languages panel in the answer editor (status per language, "Original changed",
Agent badge, Translate / Edit / View live / Delete) and a full-window translation editor
(`/admin/answers/<id>/translations/<code>`) with the original beside each field, autosave, the
shared preview, Mark as up to date, Publish and Unpublish, and a "Translate with an agent"
section with the prompt and `claude mcp add` command.

**Agent tools.** `get_answer_text` (read) and `save_answer_translation` (write, off by default,
Off/Approval/On) mirror the page tools: draft only, 409 on a stale `baseUpdatedAt`, and a link
guard (`linkChanges`) that refuses any field whose link, image or bare addresses differ from the
original's, counted per use as rendered (reference links resolved to their definitions, image
references as images). In-page anchors are left out of that comparison and must point at a
heading of the translated body instead. Publishing an agent's draft needs `baseUpdatedAt`, and a
translation that still reads exactly like the original can't be published. The server calls no
model.

**Public docs.** `docs/public/<code>/NN-slug.md` is a translation when `<code>` is an enabled
language and a default-language doc has the same slug. `/api/docs/{slug}?language=` serves it or
404s; the sidebar and pager stay within that language; the original and translation list each
other as alternates and the sitemap and llms files include translations. The web router adds
`/$lang/docs/$slug`. An agent adds a translation with a repo edit (handbook 25).

**Comparisons.** Decided to build nothing: comparison, alternatives and case-study pages are site
pages, translated by PRD 54's page translations and tools. Recorded in handbook 29 and 23, with
the one caveat that an Alternatives option's `name` is a setting key the agent's text fields
skip, so it's edited by hand.

**Known limits.** The answer page's fixed labels (Short answer, Related answers, the date) stay
in the template's language. Topics, author and next step link to default-language pages. There's
no `/<code>/docs` index and no search on translated docs; the docs breadcrumb goes to `/docs`.
Old-slug redirects aren't localised. The chrome falls back to the default header and footer when
the home page isn't translated.

**Migration.** `0034_answer-translations.sql`, regenerated with drizzle-kit after PRD 61's 0032
and PRD 62's 0033 merged (not renamed: drizzle runs only migrations whose `when` is newer than
the last one applied).

**Testing.** Integration `answer-translations.test.ts` (roles, conflicts, publish rules, public
read, sitemap, outdated, agent tools, audit), unit tests for docs translations and `linkChanges`,
and e2e `answer-translations.spec.ts` (desktop and mobile). Run Playwright with `WEB_PORT=6002`:
Chrome refuses port 6000 as unsafe.

**In production (2026-11-29).** Merged as b5746cc (PR #43) and deployed; production has 35
migrations and the `answer_translations` table. Answers and public docs render as before
(`/answers/how-to-ab-test-a-landing-page`, `/docs/whats-in-the-starter`, both 200, `lang="en"`).
Production has no second language enabled, so `/fr/answers/…` correctly 404s and the sitemap
lists no translations yet; enabling a language in Site settings and translating an answer is the
first real check.
