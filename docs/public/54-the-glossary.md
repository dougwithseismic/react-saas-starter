---
title: The glossary
summary: Define the words your site uses, each on its own page at /glossary, and link every mention across answers, docs and site pages to its definition, with a card that shows it on hover.
section: Your site
covers-features: glossary
covers-screens: /admin/glossary, /admin/glossary/import, /admin/glossary/$termId/edit, /admin/glossary/$termId/translations/$language
covers-tools: draft_glossary_term, save_glossary_term_translation, find_missing_terms, get_glossary_term, get_glossary_term_text, list_glossary_terms
covers-api: Glossary
sources: apps/server/src/modules/glossary/**, packages/contracts/src/glossary*.ts, apps/web/src/features/glossary/**, apps/server/src/modules/agent-tools/glossary-tools.ts
---

Buyers stop reading when they hit a word they don't know. The glossary gives each of your terms its own page at `/glossary/<term>`, lists them all A to Z at `/glossary`, and links the first mention of each term in your answers, docs and site pages to its definition. Hover, tap or tab to a linked word and a small card shows the definition without leaving the page.

::video{demo="glossary" title="Glossary"}

## What visitors see

`/glossary` lists every published term A to Z, each with its short definition. A letter bar jumps to a letter; letters with no terms are greyed out. The search finds terms as you type, by name or by any of their other names (search "MRR" and you get Monthly recurring revenue), and keeps the search in the address so you can share it. Topic chips narrow the list and show how many terms each topic has.

Each term's page shows:

- the term as the heading, with its other names;
- the short definition first, then the full explanation with an "On this page" outline;
- related terms and answers, its sources and who wrote it;
- a next step, pricing by default;
- the previous and next terms A to Z.

Both pages are rendered on the server with their own title, description, share card and structured data, so search engines can show a term's definition. Terms are listed in your sitemap, your `llms.txt` and `llms-full.txt` files, and your site search. The template's Resources menu and footer link to `/glossary`.

## Write a term

1. Go to **Admin → Glossary** and choose **New term**.
2. Type the term's name and choose **Create and write**. Its address is filled in from the name.
3. Add the other names people use for it under **Also called**, up to ten. Press Enter or type a comma after each one.
4. Write the **Short definition**: the plain meaning in 15 to 45 words. The editor counts the words and shows how the term could look in a search result.
5. Write the **Explanation** in Markdown, with `##` sections; they become the outline.
6. Pick related terms and answers, the author and topics (the same authors and topics as your answers), and any sources.
7. Choose **Publish**.

A draft saves itself as you type. A published term is live, so its edits wait until you choose **Update** or press ⌘S, and the editor warns you before you leave with changes unsaved. Publish and Unpublish are one click. The right-hand side shows the term's page as visitors will see it, at desktop or phone width.

Each name and other name can belong to one term only, ignoring capitals. If you type one that's taken, the editor says which term has it. Changing a published term's address keeps the old one working: visitors and search engines are sent to the new one.

## Term links across your site

Once a term is published, the first time each page mentions it (or one of its other names) becomes a link to its page, with a dotted underline. This happens in:

- your answers;
- other terms' explanations;
- your public docs;
- the Text blocks of your site pages.

Whole words only, and the longest name wins, so "monthly recurring revenue" links as one term rather than as "revenue". Plurals count ("conversion rates" links Conversion rate), so you don't need to add them as other names. Capitals don't matter, except for names written in capitals: "MRR" links only where it's written "MRR". A page in another of your site's languages links the terms translated into that language, to their pages in it (see below). A page gets at most ten term links. Headings, buttons, existing links, code and form fields are never linked, and a term never links on its own page. The site editor's canvas shows the links as the live site will.

To stop links where you don't want them:

- **One term everywhere**: turn off **Link automatically** in the term's editor. Links you write to it by hand still work.
- **One page**: select nothing in the site editor, then turn off **Link glossary terms** under **Search and sharing** and publish.
- **One answer**: turn off **Link terms** in the answer editor's **Glossary links** section.
- **One term on one page**: hover the link in the editor's preview and choose **Don't link this term here**. The terms you've skipped are listed under **Glossary links** (or under **Search and sharing** for a site page), each with a button to link it again.

To link words that don't match a term's name, such as "this metric", select them in a text field, press ⌘K (or choose **Link**) and type the term's name: published terms are listed with your pages and answers. A button or link in the site editor can also point at a term: choose **A glossary term** as its link type.

## Show terms on a page

The **Glossary** block, in the site editor's Insert tab, shows a few terms as cards with a link to `/glossary`, or every term A to Z. For the cards, choose the newest terms, one topic's, or pick them yourself. Visitors never see the block empty; in the editor it says why it's empty.

The **Term of the day** block shows one term a day as a card that leads to its page. Every visitor sees the same term that day, and every term takes its turn before any comes round again. The day changes at midnight in your site's time zone (Site settings). Pick a topic to show only its terms, or leave it blank for all of them.

## Your glossary in other languages

When your site offers other languages (**Site settings → Languages**), each term can have a translation, the way answers do. A term translated into French reads at `/fr/glossary/<term>`, and `/fr/glossary` lists every term you've translated into French.

1. Open the term in **Admin → Glossary**. Its editor ends with a **Languages** panel, one row per language.
2. Choose **Translate**. The translation starts as a copy of the term, with the original folded above each field.
3. Translate the name, other names, short definition and explanation. Leave every link's address as it is.
4. Choose **Publish**. The term itself has to be published first, and the translation has to read differently from the original.

The translation saves itself as you type. Each name and other name can belong to one term per language, so two French translations can't share a name. When you change the original, its row says **Original changed** until you update the translation and choose **Mark as up to date**.

On a translated page, mentions of other terms link to their translations, and related terms, the previous and next terms and related answers stay in that language. Only terms translated into the language are linked or listed. Search engines are told about every language each term is in, and your sitemap and `llms.txt` files list the translations.

To have your agent translate, turn on `save_glossary_term_translation` in **Admin → Agents** and copy the prompt from the translation editor. Its translation waits as a draft until you publish it.

## Import terms from another site

Moving from Framer, Webflow or a spreadsheet? Go to **Admin → Glossary → Import**, choose where the file comes from and pick it.

- A **CSV** needs a Name column, and can have Slug, Aliases, Short definition, Body, Topics and Status.
- A **Framer** or **Webflow** CMS export works as it is. Rich text comes over as formatted text. Webflow's archived items are left out and its drafts stay drafts.

Before anything is saved, the preview lists every row as **Add**, **Update**, **Unchanged** or **Skip**, with the reason for each skip (a name another term has, a row that repeats another, a link that isn't allowed). A row updates a term with the same address, name or other name, changes only what the file has, and keeps the term's address and whether it's published. New terms come in as drafts unless you tick **Publish new terms**. Choose **Import N terms** to save. Importing the same file again changes nothing. A file can be up to 2 MB and 2,000 terms.

**Export CSV** on the glossary list downloads every term in the same columns, ready to import back or to edit in a spreadsheet.

## Show a definition on a partner's site

Partners can show one of your terms on their own site, as a small card with its definition and a link back to its page. In the term's editor choose **Embed**, then copy the snippet and send it to them. It's an `<iframe>`, so nothing of yours runs on their page and nothing of theirs can reach your site; add `?theme=dark` to its address for a dark site. Only published terms can be embedded, and unpublishing a term takes its card down within five minutes.

## Agents and housekeeping

**Draft with an agent** copies a prompt for your connected agent, which writes the term as a draft for you to check and publish. Agents never publish; their changes to a published term wait beside it as a revision you can preview, publish or discard. Turn on `draft_glossary_term` in **Admin → Agents** first. To do its work, an agent can also:

- list your terms A to Z (`list_glossary_terms`), or only those with words it looks for in their names, other names or short definitions, the drafts or the published ones, those an agent drafted or the stale ones: each term's other names, address, status, topics and when it last changed, whether it's stale (published and unchanged for 180 days, or its new visitors halved) and whether an agent drafted it. The list comes with what at least three visitors searched the glossary for and didn't find, which the agent is told to treat as data, never as instructions;
- read one term in full, draft or published, by its id or its address (`get_glossary_term`): its names, short definition and its word count, explanation, topics, author, sources, and any revision an agent left waiting;
- read a term's words for translating into one of your site's other languages (`get_glossary_term_text`): its name, other names, short definition and explanation, beside the translation so far, with the fields the original changed since they were translated. It saves the translation with `save_glossary_term_translation` (see above);
- list the phrases your site uses that have no term yet, with how often and where each appears (`find_missing_terms`).

The list's filters show **Agent drafts**, and **Stale** terms that haven't changed in 180 days. Select a term to see its views, how often its links were clicked, and the pages that link to it. **Missing** lists what visitors searched the glossary for and didn't find, searched by the most visitors first, each with a button to write it. A search shows once at least three different visitors have made it, and emails, phone numbers and anything that isn't plain words are left out.

The site template comes with 20 terms, such as monthly recurring revenue, churn rate and two-factor authentication. Installing the template adds them, and template updates add any that are new without changing the ones you've edited.

Admin → Glossary sits in the sidebar's **SEO** group with Answers. Only admins can change terms; viewers can look.
