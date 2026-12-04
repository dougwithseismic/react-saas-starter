---
title: Languages and translations
summary: Add languages in Site settings, translate pages, answers and docs by hand or with a connected agent, and serve each language at its own address with language tags for search engines and a switcher in the footer.
section: Your site
covers-features: languages
covers-screens: /admin/site/languages, /admin/answers/$answerId/translations/$language
covers-tools: save_page_translation, get_answer_text, save_answer_translation
sources: packages/contracts/src/languages.ts, packages/contracts/src/answer-translations.ts, apps/server/src/modules/pages/translation*.ts, apps/server/src/modules/answers/translation*.ts, apps/web/src/features/admin/site-languages.tsx, apps/web/src/features/admin/page-translations.tsx, apps/web/src/features/editor/translate.tsx
---

Your site can speak more than one language. Each language lives at its own address, like `/fr/pricing`, and every translation is a copy of the page that you edit and publish like the page itself. Translate by hand beside the original, or hand the words to a connected agent and review its draft. Search engines are told which page is which language, and visitors get a switcher in the footer.

::video{demo="languages" title="Languages"}

## Add a language

1. Go to **Admin → Site settings → Languages**.
2. Check the **Default language**: the one your pages are written in. Its pages keep the addresses they have now.
3. Under **Other languages**, choose one in **Add a language** and select **Add language**.

You can add up to 20 other languages, regional ones included, like British English, Canadian French, Latin American Spanish and Brazilian Portuguese. Each one is served under its own code: `/fr/…`, `/de/…`, `/pt-br/…`. Adding a language publishes nothing: visitors only see the pages you translate and publish.

## Translate a page

1. In **Admin → Pages**, select the page. Its details have a **Languages** section listing each language as **Not translated**, **Draft** or **Published**.
2. Choose **Translate** next to the language. The editor opens on a copy of the page's draft in that language; the top bar shows its address, like `/fr/pricing`, and a language menu.
3. Double-click any text to translate it. With nothing selected, change the title and description under **Details**: they're what search results and share cards show for that language.
4. Choose **Publish**.

The translation is now live at its address, with the same path as the page. Edit it again any time and publish the changes; until you do, it shows as **Published** and **Edited**. The menu beside it in the page's **Languages** section has **View live**, **Unpublish** and **Delete translation**.

You can also start or switch to a translation from the editor's language menu in the top bar: **Translate into** a language that hasn't got one yet.

The header and footer are pages too. Translate them the same way; until you do, translated pages show the default ones. The home page's translation is served at `/fr`.

Overlays translate the same way, from the language menu at the top of the overlay's editor. A translation changes its words and pictures, its teaser's included, while when it opens, who sees it and whether it's paused stay the original's. A French page carries the French overlay, and the original where it hasn't been translated yet.

## Translate with an agent

A connected agent, such as Claude Code, can translate a page for you. The server doesn't call any AI model itself.

1. In **Admin → Agents**, set `save_page_translation` to **On**, or to **Approval** to check each call first.
2. Open the translation in the editor and select nothing. The Style panel shows **Translate with an agent**: the tool's mode, a prompt to copy and the command to connect Claude Code.
3. Paste the prompt into your agent. It reads the page's words field by field and saves its translation into the draft.
4. Review the draft and publish it yourself. The agent never publishes.

The agent only changes words: never links, images, names, prices or settings, and a translation whose links differ from the original is refused. If you have no unsaved changes, the editor picks up the agent's draft on its own within about 30 seconds. See [Agents and the API](/docs/agents-and-the-api).

## Translate answers

When the site offers other languages, each answer's editor in **Admin → Answers** has a **Languages** panel under its fields. Choose **Translate** to start a copy and open its editor, with the original above each field and the preview beside it. It saves as you go; choose **Publish** when it's ready.

Only the question, short answer and body are translated. Topics, the author, sources and the next step stay the original's. Once you publish the translation, it's live at `/fr/answers/<slug>`, as long as the original is published too.

When the original's question, short answer or body changes later, its row says **Original changed**. Update the translation, then choose **Mark as up to date**.

A connected agent can translate answers too, the way it translates pages:

1. In **Admin → Agents**, set `save_answer_translation` to **On**, or to **Approval** to check each call first.
2. Open the translation from the answer's **Languages** panel. Its editor has a **Translate with an agent** section: the tool's mode, a prompt to copy and the command to connect Claude Code.
3. Paste the prompt into your agent. It reads the answer's question, short answer and body with `get_answer_text`, along with the translation so far and which fields the original has changed since, and saves its translation into the draft with `save_answer_translation`.
4. Review the draft and publish it yourself. The agent never publishes, and the translation is marked **Drafted by an agent** until someone edits or publishes it.

Here too the agent only changes words: a field whose links, images or web addresses differ from the original's is refused. If someone changed the draft after the agent read it, the save is refused as well, and the agent reads it again.

Comparison, alternatives and case-study pages are ordinary site pages, so they translate like any page. See [Answers, comparisons and free tools](/docs/answers-comparisons-and-free-tools).

## Translate these docs

The docs ship with your code, so a translation is a copy of a doc's Markdown file, with the same number and name, in a folder named for the language (`fr` for French) beside the originals. Translate its title, summary and section too, and keep its headings in the same order. It goes live at `/fr/docs/<slug>` with your next deploy, while French is on in Site settings.

## What visitors and search engines see

- Each language at its own address, with the page's `lang` set, so browsers and screen readers read it right.
- Language tags (hreflang) on every copy of a page, naming each language and the default, so search engines show people the right one. Each copy is in the sitemap and the llms files.
- A language switcher in the footer, on any page published in two or more languages.
- Site search covers the language of the page a visitor is on. See [Site search](/docs/site-search).
- A visitor who starts checkout from a translated page gets Stripe Checkout in that language. From a default-language page, Checkout uses the visitor's own.

## Good to know

- A page with no published translation in a language is a 404 at that language's address. There's no fallback to the default language.
- A translation starts as a copy of the page. Changes you make to the page later don't reach it, so update the translation too.
- Removing a language hides its translations but keeps them. Add it back and they return.
- A page's address can't start with a language's code, and a language can't be added while a page or an old redirect lives at its code.
- Translations don't run A/B tests or audience variants, and you edit them in the full editor, not on the live page.
- Overlays, preview links, page history and comments are for the default language only, for now.
