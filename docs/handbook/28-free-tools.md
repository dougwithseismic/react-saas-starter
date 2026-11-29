---
title: Free tools and booking
summary: Calculators at /tools whose inputs live in the URL, so nothing is stored and a link is the result, and the Book a call block that carries a tool's result into the booking.
area: Product
order: 28
---

## What it does

A free tool is the strongest step before payment: a visitor puts in their own numbers, gets an
answer at once, and is shown a next step that depends on that answer. The starter ships two:

- **A/B test duration** (`/tools/ab-test-sample-size`): how many visitors a test needs to find a
  given lift, how many weeks the page's traffic takes to bring them, and what a bolder change
  would buy. It uses the experiments' own estimate, so it agrees with Admin → Experiments.
- **SaaS revenue** (`/tools/saas-revenue-calculator`): price, visitors, conversion and churn
  turned into twelve months of MRR, the ceiling churn levels it off at, and which lever moves
  month twelve the most.

`/tools` lists them, each card already showing an answer worked out from the tool's defaults.
Nothing a visitor enters is stored: the inputs are the page's search params, so "Copy link"
shares the exact result. "Email me this" beside it opens one field in place and emails that link
(see [Audience](audience)); an optional box also signs the address up. Under every tool sits a **Book a call** section whose Cal.com booking
opens in the page with the tool's one-sentence result and the page address as booking notes.

## How it works

**Registry.** `features/tools/registry.ts` holds every tool as data: `slug`, `title` and
`description` (from `toolPages` in `packages/contracts/src/tools.ts`, which the server lists for
crawlers), `name`, `question` (for its card), `search` (a zod schema for the URL), a pure
`compute`, and `headline`, `summary` and `next`, each a function of the inputs and result. Its UI
(the inputs and the detail under the headline) is a `view` the route's loader fetches
(`loadView`) before it renders, so a tool's components download only when it's opened and the
server render has them.

**Routes.** `app/router.tsx` makes `/tools` and one route per tool at `/tools/<slug>`, each with
`lazyRouteComponent` so the server render draws it (a `React.lazy` component would render its
fallback). Every tool route renders `features/tools/page.tsx`, which finds its tool from its own
match's route id. The route keeps only the search keys the address has (`presentSearch`), each
cleaned by the tool's schema (`numberParam` in `params.ts` coerces, clamps into range, rounds, and
falls back to the default for anything unreadable, so a mangled link still opens a working tool);
the page fills in the defaults. Writing defaults into the address would make a bare link differ
from its validated search, and TanStack redirects a server render whose search changed, so the
page would render empty. The head (title, description, absolute canonical, Open Graph and Twitter
tags, WebApplication and BreadcrumbList JSON-LD) comes from `routeHead(headFor(...))` in
`routes.ts`, the same helpers site pages use (see [Search engines and assistants](seo-and-crawlers)).

**The page.** `features/tools/page.tsx` parses the search, runs `compute` on every render, and
lays out: the inputs panel, the headline (the biggest thing on the page) with its sentence, the
tool's details, and a next-step card chosen from the result. Every control calls `set(patch)`,
which navigates to the same route with the merged search and `replace: true`, so typing never adds
history entries and Back leaves the tool. The first change sends `tool_used` with the slug. On
phones a bar with the headline follows the visitor down the inputs.

**Controls.** `kit.tsx` has `SliderField` (a slider paired with a number field; log scale for
ranges over decades, snapping to two significant figures; the field keeps your text until it reads
as a number in range; arrow keys step, Shift steps by ten), `Segmented`, `CopyLink` and `Stat`.

**Site frame.** Tool pages are code, not stored pages, but they wear the site: the loader ensures
`siteOptions("/contact")`, and `ToolsLayout` (`layout.tsx`) renders the published header and
footer through `Content` from `features/site/page.tsx`, and the contact page's `BookCall` section
(or the template's when the contact page has none) as a one-block page. `BookingContext` gives the
block the tool's slug and summary.

**Crawlers.** The server renders `/tools` and each tool by its bare path, with the default
inputs. `toolsSource()` in `apps/server/src/modules/seo/sources.ts` adds them to `sitemap.xml`,
`llms.txt` and `llms-full.txt` from the contracts list, with `toolsUpdatedAt` as their lastmod. That
also gives each tool a share card at `/og/tools/<slug>.png`. Tool heads carry the site name, share
image and Search Console tag from Admin → Site settings, like site pages.

**Book a call** (`features/site/blocks/book-call.tsx`, an ordinary site block). Settings: label,
heading, text, the Cal.com booking link (`href`), the button text, a fallback link and a note.
With a link, the button opens the booking page in an iframe in the section, with `notes`
prefilled: the tool's sentence, then "Booked from <address>". Cal's `/embed` variant is not used:
it stays invisible until Cal's own script talks to it. With no link, the button is the fallback: a
`mailto:` gets the same notes as its body, a site path navigates without a reload. Either sends
`booking_opened` (with the slug on a tool page).

## Where it lives

- `apps/web/src/features/tools/registry.ts`: the tools, their headlines, sentences and next steps.
- `apps/web/src/features/tools/sample-size.ts`, `revenue.ts`: schemas, limits, defaults, `compute`
  and formatting for each tool. Pure; unit-tested.
- `apps/web/src/features/tools/sample-size-view.tsx`, `revenue-view.tsx`: each tool's inputs and
  details, including the week strip and the MRR chart.
- `apps/web/src/features/tools/page.tsx`, `index-page.tsx`, `layout.tsx`, `kit.tsx`, `params.ts`,
  `routes.ts`, `tools.css`.
- `apps/web/src/features/site/blocks/book-call.tsx`: the `BookCall` block and its URL helpers.
- `apps/web/src/app/router.tsx`: the `/tools` routes.
- `packages/contracts/src/tools.ts`: each tool's slug, title and description, and the index's.
- `apps/server/src/modules/seo/sources.ts`: `toolsSource`, the tools in the sitemap and llms files.
- `packages/contracts/src/site.ts`: `tools` in `reservedPaths`, `BookCall` in `siteBlockNames`.
- `packages/contracts/src/analytics.ts`: `tool_used` and `booking_opened`, both usable as goals.
- `packages/contracts/src/site-template/`: the "Tools" header link and the contact page's Book a call section.

## Change it

### Add a tool

1. Add its slug, title and description to `toolPages` in `packages/contracts/src/tools.ts`, and
   move `toolsUpdatedAt` to the day it ships.
2. Write `features/tools/<name>.ts`: limits, defaults, a `z.object` of `numberParam`s, a pure
   `compute(input)` and a `summary(input, result)` sentence. Add unit tests in
   `apps/web/tests/tools.test.ts`.
3. Write `features/tools/<name>-view.tsx` exporting `view = { Inputs, Details }`. Use `SliderField`
   and `Segmented` from `kit.tsx`, and call `set({ key: value })` to change an input.
4. Add a `define({ ...toolPage("<slug>"), ... })` entry to `tools` in `registry.ts` with
   `view: () => import("./<name>-view").then((m) => m.view)`. The route, the index card, the head,
   the sitemap entry and the booking notes follow from it.
5. Make `next` depend on the result: the step a person with that answer should take.
6. Check it at desktop and phone widths, then add it to `tests/e2e/tools.spec.ts`.

### Set the booking link

Admin → Pages → Contact → the Book a call section → "Cal.com booking link", for example
`https://cal.com/your-team/30min`, then publish. Tool pages pick it up from the contact page.

### Change the copy under a tool

The headline, sentence and next step are in `registry.ts` and the tool's module; the Book a call
copy is the contact page's section, edited in the page editor.

## Rules

- Nothing a visitor enters is stored or sent, unless they ask for the result by email: then
  only the address is kept, and the inputs travel in the emailed link. `compute` is pure.
- The tools page resets bare `input` and `button` styles; `.site-btn` buttons keep theirs.
- Inputs write with `replace: true`. Never push history for a keystroke.
- Every search param goes through `numberParam` (or another schema that never throws), so any link
  opens a working tool. The route keeps only the keys the address has; never write defaults into
  the URL.
- No `window` or `document` at module scope or during render in tool code: the pages are server
  rendered (PRD 33). Read the origin in click handlers and effects only. Load anything a tool page
  draws in its route's loader, never behind `Suspense`, so the server HTML has it.
- Text in charts wears text tokens; bars use `--chart-*` tokens.
- The booking link goes in the `href` setting, so the server's `isSafeUrl` check covers it.

## Check it

```sh
pnpm verify
pnpm --filter @repo/web exec vitest run tests/tools.test.ts
cd apps/web && WEB_PORT=4800 npx playwright test tests/e2e/tools.spec.ts
```

- Unit tests cover both `compute`s against hand-worked numbers, the four-week lift search, the
  impossible-lift case, the levers' order, the summaries, mangled and blank search params, every
  tool's headline and next step from its defaults, and the booking URL helpers.
- The e2e spec opens the index and a card, types into a tool and checks the headline, the URL and
  that history didn't grow, opens an exact and a broken link, copies a link, and books with and
  without a Cal.com link (notes included).
