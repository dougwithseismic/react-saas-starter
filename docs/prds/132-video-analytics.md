# PRD 132: Video analytics

## Goal

The user's brief (2026-12-06): "a native video player that emits analytics events for start
stop, duration watched etc… wrap anything like youtube embeds, vimeo… watch depth signals so
we should be able to even see in-line as admin how many watch, what average duration is, any
skips… how youtube shows the popular parts too… timeline annotation markers… a real UX CRO
thing", with @hogsend/video as the reference: one event stream for any player
(`video.started`, `play`, `pause`, `buffering`, `seek` from → to, `progress` at 25/50/75/90
once each, `completed`, `replay`), a depth that never goes back, and emitters rather than
lock-in.

## Locked decisions

- One player for every Video block on a live page that plays a library video, YouTube or
  Vimeo (not a muted clip): the site draws the controls, the provider's are hidden (Vimeo's
  only on a paid Vimeo plan). Loom stays Loom's player and isn't measured.
- A view is measured in the browser as stretches played. Depth is the furthest point reached
  by playing, never by seeking. A jump the wall clock and the speed can't explain is a seek;
  a forward one is a skip.
- The server keeps one row per view, by the first-party visitor cookie, under the cookie
  banner's answer. Bots, admins, impersonations and the app's own screens aren't counted.
- The most-replayed curve and every number stay with admins. Visitors' timelines get only the
  markers an admin made public.
- Three registry events (`video_started`, `video_progress`, `video_completed`) go through
  `analytics.track`, so PostHog and experiments' goals get them; the full stream is a window
  event (`lp:video`) for any other tool.

## Acceptance criteria

1. WHEN a visitor plays a library, YouTube or Vimeo video on a site page THE SYSTEM SHALL play
   it with the site's controls (play, time, timeline, mute, captions, full screen, keys) and
   record the view: seconds played, depth, each hundredth played and how often, seeks, skips
   and completion.
2. WHEN a view passes 25, 50, 75 or 90% THE SYSTEM SHALL fire `video.progress` once for each,
   and `video.completed` at 95% or the end, whatever seeking happened.
3. WHEN an admin opens a page with a video THE SYSTEM SHALL show a Stats switch on it (never
   to visitors), and when it's on, under the video, this page's last 30 days of views,
   viewers, average time and depth, completion and skip rate, the retention, rewatched and
   skipped curves, the milestone funnel, where most views stop, the most-replayed part, this
   tab's live events and the markers, with a switch to every page's views when the video
   plays on more than one page.
4. WHEN an admin adds a marker THE SYSTEM SHALL show it as a tick on the admin's timeline, and
   on visitors' timelines when it's public.
5. Admin → Analytics → Videos SHALL list every video played in the window with the same numbers
   and one video's curves, pages and markers, narrowed to one page's views when one is chosen.

## Parts

- **Part A**: the player, the tracker, the server module, the inline insights, markers and
  Analytics → Videos. The analytics feature gets a fourth point on videos, so /features and
  /features/analytics change (template point 73, numbered at merge); the public docs page is
  the analytics feature's second page.

## Status

- Part A LIVE 2026-12-06, 1d8efb32 (#259): migration 0138, template point 73 (site-patched on
  production), verified on starter.withseismic.com.
- Demo page live 2026-12-06: `/growth-tactics`, made in the editor on production only (it
  isn't in the template), plays Elena Verna's "10 growth tactics that never work" from Lenny's
  Podcast (`youtube:IHwS2By9UKM`) through the site's own player, with 10 public markers, one
  where each tactic starts. Checked there: the site's controls and captions, the ticks on the
  timeline, the markers in the Stats panel and the public timeline. The first counted view
  waits for a visitor who accepts the cookie banner (admins' plays aren't counted).

- `::video` lines measured, LIVE 2026-12-06, 79f17bee (#264): a library video in a public doc, an answer or
  an Article block plays through the site's own player, is measured under its `media:<id>`
  key and has the admin's Stats switch, sharing `features/video/measured.tsx` with the Video
  block. The docs and answers pages give admins the insights (`AnswersFrame`); an editor's
  preview stays the browser's player and measures nothing. Verified on production: both
  deploys run 79f17bee; the updated docs pages show; on /docs/forms an admin gets the Stats
  switch on the doc's video, and it opens the panel ("Stats: Forms").

## Open

- Nothing.
