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

(Filled in as each part ships.)
