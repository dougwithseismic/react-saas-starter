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

**Part A, built 2026-11-30 (branch `autopilot/91a-marketing-features`, no migration).**

**In production (2026-11-30):** merged as #100 (2fab052), server and web deployed 22:15Z. `site-patch` dry run then `--apply` over `railway ssh`: 0 added, 34 replaced, 3 drafted (home: Build/Grow/Run bands; pricing: billing clip; integrations/slack: webhooks clip; each had been edited by an admin, so they wait for a person to publish), 4 up to date, 0 left alone; the re-run found 38 up to date and 3 left alone (unpublished changes). `/features` serves all 34 features; every checked page answers 200.

The user then chose the template's copy over their edits ("we can ditch my changes completely"): `site-patch --replace home --replace pricing --replace integrations/slack` (#101, 60c0b3d), dry run then `--apply`, replaced those three; their old copies stay in page history. The re-run finds all 41 template pages up to date. Home serves the new hero ("Everything around your SaaS / in one repo / you own"), the 20 feature chips and the Build, Grow and Run bands.

- **Catalogue:** 34 features in `feature-catalogue.ts`, plus the montage (35 clip keys). Leads
  are marked *.
  - Build (14): Page editor*, Forms*, Overlays, Media library, Videos, maps, tabs and
    slideshows, Hover, press and scroll effects, Page history, Preview links and scheduled
    publishing, Comments and presence, Site search, Languages, Redirects and custom code, Cookie
    banner, Response headers and files.
  - Grow (9): A/B and bandit tests*, Audiences and personalisation, Analytics and speed,
    Audience, Search engines and assistants, Answers, Comparisons and case studies, Free tools,
    Affiliate programme*.
  - Run (11): Sign-in and accounts, Organisations and roles, Organisation settings (PRD 90,
    added once it merged), Single sign-on and audit log, Stripe billing*, Admin panel, Agents and
    the API*, Automations, Webhooks and alerts, Email, Deploy to Railway.
  - Left out while building: overlay triggers and targeting (88 B/C).
- **Tests:** `apps/web/tests/feature-catalogue.test.ts` fails a feature without a docs page that
  plays its clip or without a recipe, a recipe without a feature, a page in a feature's `pages`
  without its clip, and internal names or American spellings in the copy. Each feature has its
  own icon. The reverse checks fail a public docs page, or a solutions, use-case, integration,
  compare, alternatives or guide page, that's neither some feature's nor on the test's short
  list of pages that sell no one feature (each check was broken once to see it fail). Every recipe is a stub
  for now (`stub()` in `recipes.ts`), with its title and description.
- **Clip slots:** blocks and docs name a clip by key. `demoClipId` works out the library id in
  the browser, the same as `demoMediaId` on the server, and `/api/pages` adds named clips to the
  page's media manifest. An unpublished clip renders nothing publicly, so there's no frame, gap or
  layout shift. The editor shows a hint with `pnpm demos:record <key>` and `pnpm demos:publish`.
  The Video block gains a Demo clip source. The docs check accepts any catalogue clip and leaves
  an unpublished one out.
- **Watching with sound:** the press makes the dialog's video and calls `play()` there, before the
  dialog's lazy chunk loads, since iOS refuses sound started later from an effect. The dialog only
  puts the video on screen. The inline clip pauses while the dialog is open (`data-paused`).
- **Pages:**
  - The hero: "Everything around your SaaS in one repo you own", with the line "A site builder
    and growth tools on top of accounts, billing and admin." (70 characters, the hero-writer
    limit, so the agent tools stay in the badges and the FAQ), twenty badges from the catalogue,
    each with its own icon, the feature count as its first counter, and the montage under the
    counters.
  - The home page names the product's parts, not its libraries: Better Auth, Drizzle and Craft.js
    stay on `/about` and in the docs.
  - The home page has three bands (`FeatureBand`).
  - `/features` is rebuilt from the catalogue (`FeatureSections`), with an index of chips and an
    anchor per feature.
  - `FeatureClip` sections are on 29 of the 41 template pages (98 slots, home and `/features`
    included).
  - Pricing lines that name a feature link to its `/features` card at render.
  - New public docs: 13 (SSO and the audit log), 47 (media library), 48 (languages) and 53
    (webhooks and alerts). 30 docs pages carry `::video` lines.
- **Changelog SSR:** `loadSite` prefetches the changelog for a page with a `ChangelogFeed`, so
  `/changelog`'s entries are in the server's HTML. The nav's New marker waits for hydration.
  `tests/ssr-changelog.test.tsx` checks it.
- **Production patch:** `apps/server/src/site-patch.ts` (`dist/site-patch.mjs` in the image) is a
  dry run unless given `--apply`.
  - It adds missing pages, and replaces a page whose published copy matches a known template
    version and whose draft equals it, keeping its head code and saving the old copy as a
    version.
  - An edited page gets the new sections in its draft only. Busy pages are left alone: those
    with a test (draft and scheduled ones included), audience rules, translations, waiting agent
    edits, a schedule or unpublished changes.
  - After review it also leaves alone, and says why:
    - a page a person published after its first version (a rollback to an older template copy
      stays rolled back);
    - a missing page whose address redirects elsewhere (renamed), or that an earlier release's
      template had (deleted; `template-versions.json` keeps the slugs released before the
      branch);
    - a page named with `--skip <slug>` (repeatable);
    - an edited page that was already offered the same new sections (the audit log remembers
      which), so a section the owner removed isn't offered again.
  - New sections go after the template section before them, wherever it sits on the page, so
    the home bands land build, grow, run.
  - Every add, replace and draft offer writes an audit row as "Site patch" in the same
    transaction (`page.published` for the first two, so they reach the publish notifications).
  - Known versions are fingerprints of every template page in git history
    (`template-versions.json`, refreshed by `site:versions`).
  - Dry run on a copy of a site at the release before (`starter_dev_91`, one page edited, one
    with a pending draft): "0 to add, 27 to replace, 1 with new sections in the draft, 12 up to
    date, 1 left alone".
  - Applied there, then rerun: 39 up to date, 2 left alone.
  - After organisation settings joined, the next dry run there was 3 to replace (home,
    `/features`, `/features/organisations`).
  - After review, on a fresh site installed from main's template with the home hero edited, one
    page deleted, one renamed with a redirect, one restored by a person and a draft test on
    another: "0 to add, 32 to replace, 1 with new sections in the draft, 4 up to date, 4 left
    alone", each left page with its reason, and home's draft offered Build, Grow and Run in that
    order. `--skip pricing --skip /features` left those two as well. Applied, it wrote 33 audit
    rows as "Site patch", and the rerun was 36 up to date and 5 left alone (home now has
    unpublished changes).
  - **A new site (fixed 2026-12-01):** on an empty database the patch added nothing, since
    `earlier` holds every slug a released template had (all 41) and a missing one read as deleted.
    The `earlier` rule now applies only where the template was installed (`templateInstalled`): a
    `page.template_installed` audit entry, any site-patch entry, or a page at a template address
    whose draft, published copy or first version matches a fingerprint on record. "Has no template
    pages" was not used: an owner who installed and then deleted every page has no pages but the
    audit entry. Never installed, the patch adds every page and the template's answers library in
    its transaction, as the Install button does. Tested on throwaway databases
    (`tests/integration/site-patch.test.ts`).
  - **A site that skipped releases (fixed 2026-12-01):** `earlier` is every slug any release had,
    not the slugs this site was installed with, so on a site installed from an older release, a
    page a later (but not the newest) release added read as deleted. `site:versions` now numbers
    main's template states (`point`, 23 today) and records the point each slug (`since`) and each
    fingerprint (`points`) first appeared at. Points, not raw commit counts: a squash merge or a
    commit that doesn't touch the pages would shift a count. The install route and every
    site-patch entry record `details.templatePoint`; for older installs the patch reads the point
    from the fingerprints of the site's pages (draft, published, first version). A missing earlier
    slug is deleted only if it came in at or before that point; later ones are added and reported
    as new since the site's template, unless the audit log has a `page.deleted` entry at that
    address. With no point, the old rule holds and the report says why. Every release since point
    1 that added a page also changed other pages, so an old install's fingerprints place it.
- **Decisions:**
  - Clip ids are deterministic, so pages never store a media id.
  - "Unpublished" means nothing is shown, rather than a placeholder.
  - `withFeatureClips` places every `FeatureClip` from the catalogue's `pages`, so placement has
    one source.
  - Pricing links are added at render, so stored pages need no edit.
  - API access isn't linked from pricing, since it has no single feature card.
  - Fingerprints come from git history, not from a hand-kept list.
  - Edited pages are only ever drafted.
  - The New marker moved behind `useHydrated()`, because the server can't know what a browser
    has seen.
- **Finished before shipping:**
  - The dark band's wrapper no longer draws a grey strip (a stray `data-tone`).
  - `/features` cards fade rather than rise, so an anchor lands where the card stays.
  - Phone tiles are tighter.
  - The editor hint says what visitors see.
  - Organisation settings has its own icon.
  - The fingerprints file is written in the repository's format.
  - Speed, with Lighthouse on the home page, this branch against the base commit:
    - mobile 61 vs 61 (LCP 7.5 s both, CLS 0.014 vs 0.02, TBT 40 vs 70–90 ms, 826 vs 894 KiB);
    - desktop 88 vs 88 (LCP 1.8 s, CLS 0.059 vs 0.065).
- **Copy review:** the catalogue, home and docs were checked against the changelog, handbook and
  backlog. Country claims now say "where your host sends one", overlays list today's five kinds
  and 16 starting points, webhooks send first payments only, "sign-ups" is the one spelling, and
  feature names match their docs titles. The affiliate scheme is the "programme" in marketing
  and docs titles; slugs, links and code names keep `program`.
- **Open (part B):** record and publish the clips (every recipe is a stub), make the coverage
  test strict, and apply the patch in production and check it page by page.
- **Open (later):** the signed-in affiliate and admin screens still say "program".

### Headline put back (2026-12-01)

The owner preferred the earlier headline ("our h1 changed a while back and it isnt great. can you
put it back"): the home hero is "The hard parts / already built / ship your SaaS" again, as it was
from install until this part's template replaced it on 2026-11-30. The line under it ("A site
builder and growth tools on top of accounts, billing and admin."), the chips and the stats stay.
