# PRD 89: A demo of every feature, and one main demo video

## Goal

In the user's words (2026-11-30): "create some demos of every single feature so they can use all
of it, and then have one main demo video that shows off the whole app in a really impressive way.
Then we'll put all those videos on the site as well." This is the last row of the run: once it's
live, autopilot stops.

The product is now large: pages, forms, overlays, tests, analytics, billing, affiliates, agents and
more. A buyer reading the docs can't see most of it working, and the read-only demo only shows
what's already there. Short clips show each feature in use, and one main video sells the whole
thing.

## Locked decisions

### Feature clips

- **One clip per feature, 20 to 60 seconds:** a real screen recording of the feature being used,
  not a mock-up.
- **Recording setup:**
  - recorded with Playwright on a local production build seeded with realistic sample data (the
    demo organisation from PRD 85, plus pages, forms, tests and overlays made for the clip);
  - never against production writes.
- **Format:**
  - 1440×900 at 2× (downscaled to 1080p);
  - a visible, smoothed cursor and click ripple;
  - short captions saying what's happening;
  - no voice-over.
- **Captions** live in a WebVTT file shipped with the clip, so they're accessible, translatable
  and not burned in.
- **Recipes:**
  - each clip is a script under `apps/web/tests/demos/` with its steps and captions;
  - `pnpm demos:record [feature]` re-records one clip or all of them, so the clips stay current as
    the UI changes.
- **Output per clip:**
  - MP4 (H.264);
  - WebM;
  - a poster frame;
  - the VTT file.
  All are uploaded to the media library (Railway Bucket `media`) with alt text.
- **The feature list** follows the public docs (`docs/public/01` to `52`) and the admin areas:
  - sign-in and accounts;
  - organisations and roles;
  - SSO;
  - plans, billing and seats;
  - the affiliate program and commissions;
  - editing pages in place: blocks, styles, breakpoints, history, preview links, scheduling,
    comments and presence;
  - forms, with screens, destinations and the inbox;
  - the media library;
  - embeds, tabs and slideshows;
  - hover and scroll effects;
  - overlays;
  - A/B and bandit tests, personalisation and country targeting;
  - analytics, the audience and real-user speed;
  - answers, comparisons and free tools;
  - translations;
  - redirects and custom code, the cookie banner, headers and site search;
  - automations and the site audit;
  - webhooks and the workspace audit log;
  - agents, the MCP server and the API;
  - the product tour.

  Features that ship later in this run (PRD 87B, 88) are recorded after they ship.

### Main demo video

- **Length:** 90 to 120 seconds. It shows off the whole product: the site editor, forms and
  overlays, tests and results, agents editing the site, billing and affiliates.
- **How it's made:** with the `video-shotcraft` skill (Remotion):
  - real screenshots and screen captures from the clips;
  - 2.5D camera moves;
  - cuts on the beat;
  - sound design;
  - on-screen type in the site's typeface.
- **Music** is cleared for commercial use (licensed or generated), with its source recorded in
  the PRD notes.
- **Versions and renders:**
  - a 16:9 master and a 1:1 cut for social;
  - each rendered to MP4 and WebM with a poster;
  - uploaded to the media library.
- **Source:** the Remotion project lives in the repo (`apps/video` or `tools/video`), so the video
  can be re-rendered when the product changes.

### On the site

- **A self-hosted Video block** plays media-library video (the existing Video embed only handles
  YouTube, Vimeo and Loom):
  - poster first, loading nothing until it is near the viewport;
  - captions from the VTT file;
  - optional muted autoplay loop for clips, honouring reduced motion and pausing off-screen;
  - controls;
  - no third parties.
- **Video in public docs.** Public docs markdown gains a video directive that renders the same
  player, so each docs page shows its feature's clip at the top.
- **A demos page** (e.g. `/demos`) with every clip in a filterable grid by area. Each clip opens in
  the lightbox with captions and links to its docs page.
- **The main video:**
  - leads the home page (a "Watch the demo" button opening it in the lightbox, plus a muted
    preview loop if it doesn't hurt the hero's speed budget);
  - is on `/demos`;
  - is linked from the product tour's welcome step.
- **Search and assistants:** pages with video carry `VideoObject` structured data.
- **Production content:** the site pages (home, `/demos`) are changed with the usual dry-run-first
  production patch. Docs pages change in the repo.

## Parts

- **Part A:** the Video block and the docs video directive; the recording harness and seed; the
  first clips.
- **Part B:** every remaining clip, and `/demos`.
- **Part C:** the main demo video, on the home page, `/demos` and the tour.

## Acceptance criteria

- WHEN a visitor opens a feature's docs page THEN they SHALL see its clip with a poster, captions
  and controls, loaded only as it nears the viewport.
- WHEN `pnpm demos:record forms` runs THEN the forms clip SHALL be re-recorded from its recipe
  with no manual steps.
- WHEN a visitor opens the home page THEN "Watch the demo" SHALL play the main video in the
  lightbox, and the page SHALL stay within its speed budget.
- WHEN a visitor opens `/demos` THEN every feature in the list above SHALL have a clip.

## Implementation Notes

**Part A, live 2026-11-30 (#95, migration `0063_video-companions`).**

- **Video block:** gains a Library source, a poster (a frame picked from the video, or any image), WebVTT captions, an alternate format (WebM) and Plays → As a clip. A clip is muted and loops while on screen, and has a pause button. With reduced motion it shows the poster until played.
- **Media library:** `media_assets.poster_id`, `captions_id` and `alternate_id` are self-references that set null on delete, each indexed. Captions are checked as WebVTT at upload, served as `text/vtt; charset=utf-8` and sandboxed by CSP. Used on counts docs videos as well as pages.
- **Docs:** a `::video{id=…}` line plays a library video. A doc still renders, without its videos, if the library can't be read; the failure is logged.
- **SEO:** pages carry VideoObject data (name, description, thumbnailUrl, uploadDate and contentUrl).
- **Recording:** `pnpm demos:record <recipe>` records a captioned clip from a Playwright recipe (`apps/web/tests/demos/recipes.ts`) against a seeded local stack. It records on the clean host `starter.withseismic.com`, using Chromium host resolver rules, so no real request leaves the machine.
- **Publishing:** `pnpm demos:publish` is a dry run by default. With `--apply`, run under `railway run -s server --`, it:
  1. uploads the files from the operator's machine to the bucket;
  2. writes the library rows inside the server container over `railway ssh -s server` (`dist/demos-apply.mjs`), so no TCP proxy is needed;
  3. records audit entries as `demo-publisher`;
  4. writes `demos/published.json`, which you then commit.

  It refuses mismatched targets, such as a Railway database paired with local storage. Re-publishing changes nothing. An old revision's files are removed only after 10 minutes.
- **Checked in production (as the read-only demo viewer):**
  - the docs pages render;
  - the media API reports the captions kind and S3 storage as ready;
  - the new video chunks are served.

  The library is empty until part B publishes the clips.
- **Proof clips:** affiliates (13.3 s) and A/B tests (13.5 s), recorded locally.
- **Open:** part B (every clip, `/demos`, `::video` lines in docs) and part C (the main video).

**Part B** ran as PRD 104 part A (every clip and `/demos`, live 2026-12-02). `::video` lines in
docs, answers and articles have been measured since PRD 132 (2026-12-06).

**Part C, closed 2026-12-06 (the user's call: "Keep the montage").** The main video is the
montage that's already live: `montageClip` in `packages/contracts/src/feature-index.ts`, "A tour
of the Operator Stack", 24 seconds, recorded from `apps/web/tests/demos/recipes/montage.ts` and
published with the clips. It plays in the home page's hero and on the pages about the product as
a whole, and `/demos` has it with every feature's clip. No Remotion video is made. If one is
wanted later, it replaces the montage's key in `montageClip` and nothing else changes.

## Status

- Done: part A live 2026-11-30 (#95), part B as PRD 104 part A (#141), part C closed
  2026-12-06 with the montage as the main video.
