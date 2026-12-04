# Writing a public doc

The public docs are for the person who runs the site: the owner or admin who bought or deployed
the starter, and the developer working with them. Members and visitors come up as "members see"
and "visitors see". A doc tells its reader what something does, where it is, what to click and
what happens.

## Voice

- Plain British English: organisation, colour, licence, cancelled. Short sentences, present
  tense, "you".
- Screen labels in bold, exactly as on screen: **Turn on notifications**. Menu paths with
  arrows: **Admin → Site settings → Community**.
- Addresses, settings, file names and values in backticks: `/community/events`,
  `STRIPE_SECRET_KEY`, `.ics`. Commands go in a `bash` code block, one per block.
- No plan or ticket numbers, no function or module names, no "we". A code path only in a step
  a developer takes (where to edit a template, which file holds a setting), and few of them.
- Say what happens, including when something isn't set up. For example: "Until the keys are
  set, the page says notifications aren't set up."
- No claims you haven't checked. If the code has a limit, give it ("up to 200 characters");
  if you couldn't see a screen work, leave it out and say so in the pull request.

## A page

```md
---
title: Events
summary: One sentence: what the reader can do with it.
section: Growth
covers-features: events
covers-screens: /admin/community
covers-tools: create_community_event
covers-api: Community
sources: apps/server/src/modules/community/event*.ts, apps/web/src/features/community/events.tsx
---

What it is, who it's for and where it lives, in a paragraph.

::video{demo="events" title="Events"}

## What members see
## Set it up
## <The task, as a verb: Run a series, Change what an email says>
## When it isn't set up
## Agents
```

- **Title**: the thing, in sentence case ("The store", "Single sign-on and the audit log").
- **Summary**: one sentence. It shows on `/docs`, in search and as the page's description.
- **Section**: one of `Get started`, `Accounts and teams`, `Billing`, `Your site`, `Growth`,
  `Operate`.
- **Headings**: tasks and views, not internals. Use only the ones the page needs.
- **Agents**: name the tools by what they do ("an agent can draft a post"), with the tool's
  name in backticks once, when the page covers tools.
- **Links**: other docs at `/docs/<slug>`, where the slug is the file name without its number.
  Check that each one exists.

Only the `covers-*` lines a page needs. Keys are the registry's own:

| Kind | Key | Example |
| --- | --- | --- |
| Features | the catalogue key | `events` |
| Screens | the route, from the design manifest | `/admin/store/settings` |
| Settings | the settings schema's name, in kebab case | `event-platform` |
| Agent tools | the tool's name | `create_overlay` |
| API areas | the OpenAPI tag | `Site settings` |
| Server settings | the env var | `S3_BUCKET` |

`pnpm docs:coverage --kind <kind> --limit 200` lists a kind's uncovered keys exactly.

## Numbers and files

A doc is `docs/public/NN-slug.md`. The `section` line puts it in a section on `/docs`, and the
number orders it there. A new page takes the next free number. Renaming or renumbering a doc
starts its history again, so don't renumber existing pages.

A translation lives in `docs/public/<language>/` under the same file name. Coverage counts the
original only. When you change a doc that has translations, say in the pull request which ones
are now behind.

## Before you call it done

- [ ] Every label, path, limit and default was read from code or seen on screen.
- [ ] `covers-*` names what the page explains, and `sources` names what it describes.
- [ ] Every `/docs/...` link opens a doc, and every `::video` key is in `demos/published.json`.
- [ ] The page reads well in the browser at `/docs/<slug>`, on a phone too.
- [ ] `pnpm docs:history` ran, and the checks pass.
