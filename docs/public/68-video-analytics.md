---
title: Video analytics
summary: Videos on your pages play through your site's own player, which measures every view (plays, pauses, seeks and skips, time watched, how far people get and the parts they watch again), so you see under each video how it performs, with YouTube-style most-replayed curves and markers on the timeline.
section: Growth
covers-api: Video analytics
sources: apps/server/src/modules/videos/**, packages/contracts/src/video-analytics.ts, packages/db/src/schema/videos.ts, apps/web/src/features/video/**, apps/web/src/features/docs/doc-video.tsx, apps/web/src/features/admin/videos-report.tsx
---

Every Video block on your site that plays a video from your media library, YouTube or Vimeo plays through your site's own player and is measured, and so does every video in your docs, your answers and an Article block. You see how many people watch each video, for how long, how far they get, where they skip and which parts they watch again, under the video itself and in Admin → Analytics → Videos.

## The player

Once a visitor presses play, the video gets your site's controls instead of YouTube's or Vimeo's: play and pause, the time, a timeline, mute, captions for a library video that has them, and full screen. Clicking the video plays or pauses it, double-clicking goes full screen, and the keyboard works too: Space or K plays and pauses, ← and → move 5 seconds, M mutes, F goes full screen and C turns captions on and off. The controls fade while the video plays and come back when the pointer moves.

Vimeo hides its own controls only on a paid Vimeo plan, so on a free one both show. Loom videos keep Loom's player and aren't measured. Muted, looping clips aren't measured either.

## What's measured

Each view records:

- **Starts and completions.** A view completes at 95% or the end.
- **Time watched.** The seconds actually played, rewatches included.
- **Depth.** The furthest point reached by playing. Jumping to the end doesn't count, and going back never lowers it. Milestones at 25, 50, 75 and 90% count once each.
- **Seeks and skips.** Each jump, from where to where. A jump forward is a skip.
- **The parts watched.** Which hundredths of the video were played, and how many times.

Views count under your cookie banner's answer, like the rest of your analytics. Bots and admins aren't counted, so your own plays never skew the numbers.

## Under each video

When you're signed in as an admin, each video on a page has a **Stats** switch in its top corner. Visitors never see it, and it fades with the controls while the video plays. Turn it on and a panel opens under the video with a line of numbers for the last 30 days: views, viewers, average time watched and depth, how many finish, and how many skip ahead. Under it:

- **Where they watch.** The share of viewers still watching at each point, the parts people go back and watch again (the curve YouTube shows over its timeline) and the parts skipped, with your markers. Click anywhere on it to play from there.
- **How far they get.** How many reach 25, 50, 75 and 90% and finish, where most viewers stop (a skip ahead isn't a stop), the most replayed part and, when it's common, how many skip part of the opening.
- **Live.** Your own tab's events as they happen, so you can see the tracking work.
- **Markers.** Notes pinned to points on the timeline. Add one at the current time or a time you type, choose whether visitors see it, and delete it. Markers show as ticks on the player's timeline with their label when the pointer is near.

The numbers count this page's views. When the same video plays on other pages too, switch between **This page** and **All pages** at the top of the panel. Markers belong to the video, so they show wherever it plays. Close the panel with its × or the Stats switch.

While you play a video, its timeline also shows the most-replayed curve above it, from this page's views.

## Admin → Analytics → Videos

Lists every video played in the last 7, 30 or 90 days, most viewed first, with views, viewers, average time watched, depth, completion and skip rate. Choose one to watch it above its curves: the curves follow the video as it plays, and clicking anywhere on them, or on a marker's or a note's time, plays from there. Beside it are how far people get (where most viewers stop, the most replayed part and, when it's common, how many skip part of the opening), and under it the pages it played on and its markers. Choose a page under **Played on** to see that page's views only, or **Every page** to go back.

## Send it to other tools

The three milestones that matter most go into your analytics as events: **Started a video**, **Watched part of a video** (with the milestone) and **Finished a video**. So they show in Admin → Analytics, can be an A/B test's goal, and reach PostHog when it's on.

The full stream is also a browser event your own code can listen for: `lp:video` on `window`, with the event (`video.started`, `video.play`, `video.pause`, `video.buffering`, `video.seek`, `video.progress`, `video.completed` or `video.replay`), the video, the position, the length, the depth and the seconds played. See [Redirects and custom code](/docs/redirects-and-custom-code) for adding a script to your site.
