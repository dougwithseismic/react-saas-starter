---
title: Video analytics
summary: The site's own player over library, YouTube and Vimeo videos, which measures each view (starts, pauses, seeks and skips, seconds played, depth, milestones, completion and the parts watched again) under the cookie banner's answer; admins turn on each video's numbers, most-replayed curve and markers with a Stats switch on the video, for that page or every page, and see them all in Admin → Analytics → Videos.
area: Product
order: 48
---

## What it does

Every Video block on a live site page that plays a library video, YouTube or Vimeo (not a
muted clip) plays through the site's own controls and is measured (PRD 132), and so does every
`::video` line (a library video, not a clip) in a public doc, an answer or an Article block.

- **One player.** The controls show once the video first plays: play and pause, the time, a
  timeline with the markers as ticks, mute, captions (a library video with a track) and full
  screen. A click on the video plays or pauses it, a double click goes full screen, and the
  keys are Space or K, ← and → (5 seconds), M, F and C. They hide while it plays and the
  pointer rests. YouTube and Vimeo load with their message API on and their own controls off;
  Vimeo hides its own only on a paid Vimeo plan. Loom keeps Loom's player and isn't measured.
- **One event stream.** Whatever the player, the tracker emits `video.started`, `video.play`,
  `video.pause`, `video.buffering`, `video.seek` (from → to), `video.progress` (25, 50, 75 and
  90%, once each), `video.completed` (95% or the end) and `video.replay`, each with the
  position, length, depth and seconds played.
- **Depth that can't be gamed.** Depth is the furthest point reached by playing. Seeking to
  the end reaches no milestone, and going back never lowers it.
- **The parts watched again.** Each view keeps a count per hundredth of the video, so a part
  played twice counts twice and a part skipped never counts. Across views, the plays beyond
  each view's first are YouTube's most-replayed curve.
- **Admins see it on the page.** An admin gets a **Stats** switch in the video's top corner
  (it fades with the controls while the video plays). Off by default; on, the panel under the
  video shows the last 30 days' views, viewers, average time watched and depth, completion and
  skip rate, the retention, replayed and skipped curves with the markers and the playhead (a
  click plays from there), the milestone funnel, where most views stop and the most-replayed
  part in words, this tab's events as they happen, and the markers to add, show to visitors or
  not, and delete. It counts this page's views; once the video has played on another page too,
  **This page / All pages** switches to every page's. Markers are the video's, on every page.
- **Admin → Analytics → Videos** lists every video played in the window, most viewed first,
  and one video's curves, pages and markers. The chosen video plays above its curves
  (`admin/video-preview.tsx`): a library video with the browser's controls, YouTube and Vimeo
  with theirs once pressed. The curves follow its playhead, and a click on them, a marker's
  time or a note's time plays from there. Choosing a page under **Played on** narrows the
  numbers and curves to that page's views (`videoPage` in the URL); the panel's link opens it
  there.

## How it works

### In the browser

`features/video/view-state.ts` is one view as a state machine with no DOM: `play`, `pause`,
`time(position, rate)`, `buffering`, `finish`. A playhead that moves further than the wall
clock times the speed allows (plus 1.5 s of slack) while playing, or more than 0.35 s while
paused, is a seek; the stretch played so far closes where the playhead was. A forward seek is
a skip. A play after the end is a replay from the start, not a seek back. `snapshot()` turns
the stretches into the 100 slice counts (`addStretch` in contracts: a slice counts when a
stretch covers half of it, or two seconds of a long one).

`features/video/track.ts` (`trackMedia`) feeds a `ViewState` from anything that reads like a
media element: the `<video>`, or `EmbedMedia` (`site/kit/lesson-media.ts`), which drives
YouTube's and Vimeo's iframe APIs by message and now also mutes and reports buffering. It
sends the view to `POST /api/videos/views` on play, pause and end, every 15 s while playing,
and as a beacon when the tab hides or the page goes, only when something changed and only when
analytics may send (`analytics.sending()`: consent given, not paused for an admin), through
the app's one beacon sender (`lib/beacon.ts`, which page events and web vitals use too). Each event
goes to three places:

- a `lp:video` window event with the event as `detail`, which the admin's live feed reads, as
  can any other tool;
- `analytics.track` for `video_started`, `video_progress` and `video_completed`, so the
  first-party store, PostHog and experiments' goals get them.

`features/video/chrome.tsx` draws the controls. It renders nothing on the server or before the
first play, so hydration never moves and the editor needs no query client. The timeline's
markers come from `GET /api/videos/{key}/timeline` for visitors; for an admin they come from
the admin detail for this page, private ones included, with the most-replayed curve above the
timeline. It's the same query the insights panel opens on, so the two share one request.
`features/video/media-state.ts` (`useMediaState`) reads the player's state for the controls,
the insights and the report alike, and renders only when something changed.

`site/primitives/embeds.tsx` (`VideoEmbed`) wires it up: a video's key is `media:<id>`,
`youtube:<id>` or `vimeo:<id>` (`videoKeyOf`), and it builds an `EmbedMedia` for every measured
YouTube or Vimeo video (not only a lesson's). What a measured player shares lives in
`features/video/measured.tsx`: `useMeasuredVideo` starts the tracker on the player once it's
there and, when `VideoInsightsContext` holds a component, draws the Stats switch
(`.lp-video-stats`) in the video's box and renders the insights while it's on;
`VideoInsightsFor` provides `features/video/insights.tsx`, loaded on demand, so nothing is
fetched until the switch is turned on. `site/page.tsx` turns it on for a hydrated admin who
isn't editing, and `answers/site-frame.tsx` (`AnswersFrame`, around the docs, answers and
glossary pages) for a hydrated admin.

A `::video` line's `DocVideo` (`features/docs/doc-video.tsx`) is the same: the site's controls
(`PlayerChrome`), the tracker and the Stats switch, under its key `media:<id>`. It's measured
through `docVideoMarkdown`, which the docs, a published answer and an Article block on a live
page render with; an editor's preview renders with `docVideoPreview` (the Article block while
editing, an answer's preview in its editor) or `DocVideo measured={false}` (the Markdown
editor's own video), which play with the browser's controls and measure nothing. The panel asks for `?path=` with the page's own path unless All pages is chosen,
and keeps the last numbers, dimmed, while the next load. The timeline's most-replayed curve
is this page's too. The insights' styles live in `player.css` with the player's: the
server-rendered page links every stylesheet a site route can load (the style guard), so a
stylesheet of the lazy chunk's own would save visitors nothing.

### On the server

`apps/server/src/modules/videos`:

- `POST /api/videos/views` (public, 60 a minute per address) stores a view by the visitor
  cookie (`exp_vid`, set under the cookie banner's answer). Bots, admins, impersonations and
  paths outside the site answer 204 and store nothing; a read-only account counts as a
  signed-out visitor. A view is one row, rewritten only by the visitor who started it: the
  fullest copy wins and numbers only grow, so a late or repeated send never takes anything
  back.
- `GET /api/videos/{key}/timeline` (public, cached five minutes): the public markers.
- `GET /api/admin/videos?days=` and `GET /api/admin/videos/{key}?days=&path=`: the list and
  one video's detail over 7, 30 or 90 UTC days, from every page or, with `path`, one page's
  views (its pages and markers are the video's either way). Retention is the share of views
  that played each hundredth; replays the rewatches per view (each hundredth's plays beyond
  each view's first, so a part nobody went back to is 0); skipped the share of views that
  jumped over it (counted in SQL from each view's seeks: the hundredths between the one a
  forward seek left and the one it landed in, once per view). The drops (`exitDrops`) are where the views that didn't finish stopped,
  by their furthest point, so a skip isn't a stop; the most-replayed stretch (`replayPeak`)
  needs at least 0.02 rewatches per view. Curves are drawn against a floor (`replayFloor`,
  0.1) so a few rewatches don't fill the chart.
- `POST /api/admin/videos/{key}/markers`, `PATCH` and `DELETE /api/admin/videos/markers/{id}`:
  up to 50 markers a video, audited (`video.marker_added`, `_updated`, `_deleted`).
- Views older than 400 days are pruned with the daily prune.

## Where it lives

- `packages/contracts/src/video-analytics.ts`: limits, keys, the event type, the ingest and
  admin schemas, and the shared arithmetic (`addStretch`, `coverageOf`, `exitDrops`,
  `replayPeak`, `normaliseCurve`, `milestonesReached`; `videoClock` is the podcast player's
  `playerTime`).
- `packages/contracts/src/analytics.ts`: the three registry events.
- `packages/contracts/src/embeds.ts`: `videoEmbedSrc(…, { bare })` hides the provider's controls.
- `packages/db/src/schema/videos.ts`, `packages/db/drizzle/0138_video-analytics.sql`: `videos`,
  `video_views`, `video_markers`.
- `apps/server/src/modules/videos/service.ts`, `routes.ts`.
- `apps/web/src/features/video/`: `view-state.ts`, `track.ts`, `chrome.tsx`, `insights.tsx`,
  `measured.tsx` (what the Video block and a `::video` line share), `player.css`, `queries.ts`, `context.ts`, `media-state.ts`, `clock.ts`, and `curve.ts` (the
  paths, pointer maths, milestone names and notes both chart surfaces draw from).
- `apps/web/src/features/site/primitives/embeds.tsx`, `site/kit/video.tsx` (`chrome` turns off
  the browser's controls), `site/kit/lesson-media.ts` (`EmbedMedia`).
- `apps/web/src/features/docs/doc-video.tsx` (a `::video` line's player), and
  `answers/site-frame.tsx`, which gives the docs and answers pages the insights for an admin.
- `apps/web/src/features/admin/videos-report.tsx`: Admin → Analytics → Videos, with
  `video-preview.tsx` for the video above the curves (a library video plays from its
  manifest entry, as the site does). `features/video/media-state.ts` (`useMediaState`,
  `playFrom`) and `curve.ts` are shared with the inline insights; the report's colours are the
  admin chart series (`seriesColor`, `ChartLegend`, `ChanceMeter`).

## Change it

### Send the stream to another tool

Listen for `lp:video` on `window` (custom code, a tag manager, or the app: `videoEventName`). To
make another event a registry event, add it to `analyticsEvents` and to `toSinks` in
`track.ts`.

### Measure another player

Give it an object that reads like a media element (`currentTime`, `duration`, `paused`,
`playbackRate`, `muted`, `play()`, `pause()` and the events `play`, `pause`, `timeupdate`,
`ended`, `waiting`, `durationchange`), the way `EmbedMedia` does, add its provider to
`videoKeyProviders`, and call `trackMedia`.

### Change the rules

`videoAnalyticsLimits`: the milestones, completion, slices, seeks kept per view, markers per
video and retention. The seek slack and jitter are at the top of `view-state.ts`.

## Rules

- Never count a view without the analytics gate: the browser checks `analytics.sending()`,
  the server the visitor cookie the consent middleware allows.
- Admins' and impersonated plays are never stored; the live feed is where an admin sees the
  tracker work.
- Visitors get public markers only. The curves and numbers are admin routes, and the Stats
  switch exists only where the page provides the insights (an admin, not editing).
- Depth only grows by playing; a seek is never depth.
- The player and the insights render nothing on the server; styles stay in `player.css`.

## Check it

```sh
pnpm --filter @repo/web exec vitest run tests/video-view-state.test.ts tests/lesson-media.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/video-analytics.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/videos.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/video.spec.ts tests/e2e/embeds.spec.ts tests/e2e/lesson-player.spec.ts
```
