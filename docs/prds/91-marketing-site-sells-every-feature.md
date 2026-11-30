# PRD 91: The marketing site sells every feature, with a video on every page

## Goal

The user's words (2026-11-30): "our homepage or our marketing site in general is missing some of
the new features in the hero and elsewhere. We should be writing about all of them, and we need to
get all of those videos for all of them as well, across all of the pages and stuff like that. If it
has a page, it needs a video."

**Today** the home page sells the starter as it was before the Framer-parity wave. Its hero says
"The hard parts … ship your SaaS". Its module grid covers six areas: auth, organisations, billing,
affiliates, admin and the page editor.

More than a hundred changelog entries have shipped since, and most aren't on the marketing site at
all, including:
- forms built like pages;
- overlays and popups;
- the media library and self-hosted video;
- A/B and multi-armed tests;
- analytics, audience and personalisation;
- answers, translations and the site audit;
- comments, versions, preview links and scheduling;
- automations, webhooks and Slack alerts;
- SSO, seats and the audit log;
- agent tools over MCP.

A buyer reading the site can't tell what the product does.

**What good looks like:**
- Every feature that has shipped is named on the site where a buyer would look for it, in plain
  words that say what it lets them do.
- Every page that is about a feature shows that feature working, as a short captioned clip.
- The hero says what the whole product is in one breath and shows it moving.

## Locked decisions

### One feature catalogue

- **`packages/contracts/src/feature-catalogue.ts`** is the one list of features. Each entry has:
  - a stable key (`forms`, `overlays`, …), a name and a one-line pitch;
  - its group: Build, Grow or Run;
  - its docs slug and its demo clip key (the recipe name `pnpm demos:record` uses);
  - the marketing pages that sell it.
- The home module grid, `/features`, the `/demos` page (PRD 89 part B) and the docs videos all read
  from it, so a new feature is added in one place.
- **Tests make the catalogue complete:**
  - every catalogue entry has a docs page and a clip recipe;
  - every recipe has a catalogue entry;
  - every template page that names a catalogue feature carries its clip.
- **Building the first catalogue:** list every user-visible feature from `CHANGELOG.md` and the
  handbook. Group small entries under the feature they improve: "Enter finishes a heading" isn't a
  feature, the page editor is.

### Clips on pages

- A template page refers to a clip by its demo key, not by a media id. Production's library rows
  come from `pnpm demos:publish`, and `demos/published.json` records which key is which file.
- A key with no published clip renders nothing on the public site, never a broken player. In the
  editor it shows a hint naming the key and the command that records it. A fresh clone can run
  `pnpm demos:record` and `pnpm demos:publish` to fill its own.
- **Where each clip goes:**

  | Page | Clip |
  | --- | --- |
  | Marketing pages | clip mode: muted, looping while on screen, with a pause button; full controls in the lightbox |
  | Docs | the `::video` line with controls and captions |

  Each clip's poster is the frame the recipe marks.
- **"If it has a page, it needs a video" covers:**
  - home;
  - `/features`;
  - each solutions and use-case page;
  - each integration page;
  - each comparison page;
  - each guide about a feature;
  - each public docs page about a feature;
  - `/pricing` (the plan table's features link to their clips).

  Pages that aren't about a feature (about, contact, legal, blog index, changelog) don't get one.

### The words

- The hero is rewritten with the `hero-writer` skill. It sells the whole product: a site builder,
  growth tools and the SaaS plumbing in one repo you own and that your agent can drive.
- The hero's visual is the main demo video (PRD 89 part C) once it exists. Until then it's a
  looping montage of the clips.
- Body copy is drafted with the `house-voice` skill, then fact-checked line by line against the
  handbook and the changelog.
  - Nothing is claimed that the product doesn't do.
  - British spelling.
  - No internal names.
- **The home page has three bands, one per group (Build, Grow, Run).** Each feature gets:
  - a name;
  - one line on what it lets you do;
  - its clip, on hover or tap, with the lead features' clips shown inline;
  - a link to its docs.
- **`/features`** becomes the full catalogue. Each feature has a section with its clip, three or
  four plain bullets and a "Read the docs" link. Anchors (`/features#forms`) are linkable from
  anywhere.

### Production content

- Template changes go in `packages/contracts/src/site-template/`, as before.
- Production pages change through the established dry-run-first patch:
  - it inserts what's missing;
  - it replaces a page only when it still matches a known untouched version and its draft equals
    its published copy;
  - a page someone has edited is never overwritten. The patch lists it, and its new sections are
    offered as a draft only if the draft equals the published copy.
- The lead runs the patch; builders only write and test it.

## Parts

- **Part A, now:**
  - the feature catalogue and its tests;
  - the new hero copy;
  - the home bands;
  - `/features` rebuilt from the catalogue;
  - clip slots on every page, empty until the clips are published;
  - copy for every live feature;
  - the production patch, written and dry-run.
- **Part B, after PRD 89 part B publishes the clips:**
  - every page shows its clip;
  - the coverage test is strict (a missing published clip fails);
  - the production patch is applied and checked page by page.
- **Features still building (88, 90):** each joins the catalogue, and gets its copy and clip, as it
  ships.

## Acceptance criteria

- WHEN a visitor opens the home page THEN the hero SHALL name what the whole product does, and the
  page SHALL list every feature group with each live feature in it.
- WHEN a visitor opens `/features` THEN every catalogue feature SHALL have a section with its clip,
  bullets and a docs link.
- WHEN a visitor opens any marketing or docs page about a feature THEN they SHALL see that
  feature's clip with a poster and captions, loaded only as it nears the viewport, and the page
  SHALL stay within its speed budget.
- WHEN a feature ships without a catalogue entry, docs page or clip recipe THEN `pnpm verify` SHALL
  fail and name what's missing.
- WHEN the production patch runs THEN it SHALL change no page someone edited, and SHALL say which
  pages it left.

## Implementation Notes

(Filled in as each part ships.)
