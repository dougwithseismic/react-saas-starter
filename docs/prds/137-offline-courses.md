# PRD 137: Save a course for offline

## Goal

The backlog row: "Save a module or a whole course for offline on a phone (after 128; PRD 102 D
saves one lesson). M–L."

Where things stand on 2026-12-09:

- **The installed app** (PRD 102 part D, [Community](../handbook/45-community.md)) has a service
  worker (`apps/web/public/sw.js`) and a static offline page:
  - it keeps public pages as they're opened, never a members-only render;
  - offline, it shows **You're offline** with the member's last lesson, kept in `localStorage`
    as text only.
- **The player** (PRD 99 and 128, [Courses](../handbook/40-courses.md)) needs a connection for
  every lesson, every tick and every quiz try.

Done means a member can save a module or a whole course to their phone before a flight or a
commute, and then:
- open its lessons with no connection, in the same player;
- tick them off and take their quizzes;
- find it all counted when they're back online, once.

## Locked decisions

### Saving
- **Where:** the player's syllabus (the rail on a computer, the sheet on a phone).
  - **Save course for offline** sits under the course's title.
  - Each module has a save button.
  - Both show only to a signed-in member the course is open to, in a browser with a service
    worker, the Cache API and IndexedDB. The read-only demo gets neither.
- **First, a size.** Tapping it opens a sheet that works out what will be saved before anything
  is stored:
  - "6 lessons · about 4.2 MB";
  - what's left out and why: lessons not open yet (with when they open), and videos that play
    from YouTube, Vimeo or Loom;
  - the space free on the device, when the browser says.
- **Then progress.** **Save** shows a bar and "Saving 12 of 30 files". **Cancel** stops and
  removes what it stored. A failure says what failed and offers **Try again**.
- **Storage:**
  - files and copies go in the Cache API, in one cache, `offline-courses`;
  - the list of saves and the queue of offline progress go in IndexedDB (`offline-courses`);
  - **Save** asks the browser for persistent storage (`navigator.storage.persist()`);
  - it refuses, in words, when `navigator.storage.estimate()` says the save won't fit in 90% of
    the space left.
- **Who writes, who answers:** the page writes a save, so its progress shows and closing the tab
  stops it cleanly. The service worker answers from the save while the network can't.

### What a save holds
- **Only lessons the member may open now.** The server's plan,
  `GET /api/courses/{slug}/offline?module=`, lists them:
  - it is answered only to a signed-in member the course is open to: 401 signed out, 403
    otherwise, including the demo, and 404 for a course that isn't published;
  - it lists every published lesson in the course or module whose timer has opened for them,
    with a version (when its page was last published);
  - lessons still on a timer are listed apart, with when they open, and never saved;
  - each lesson is then fetched through the pages API, which seals what they can't open as it
    always does. A page that comes back sealed isn't saved.
- **For each lesson:**
  - its page as the pages API gave it, with the course's outline;
  - every file it points at on the site itself: library images (one size, the largest), PDFs
    and other documents, captions, posters, and the site's own pictures under `/site/`;
  - its quiz's form, when it's completed by a quiz.
- **Also saved:**
  - the course page;
  - the member's progress as it was;
  - the app's own files that the page has loaded, so the saved lessons open even when the
    browser has let the build's files go.
- **Never saved:** files on another site, including third-party embeds, and anything the
  server marks private to someone else.

### Video
- **Library videos are saved only when the member ticks "Include videos".** It's off by
  default, and the sheet shows what the videos add ("Include videos · 3 videos, 84 MB").
  - Only videos the site serves itself (the media library) are saved: one file each, the MP4
    where there's a choice, with its poster and captions.
  - At most **500 MB of video per save**. Videos past that aren't saved, and the sheet says how
    many and suggests saving module by module.
  - From **100 MB of video** up, the sheet warns "That's a lot of data. Save on Wi-Fi."
- **YouTube, Vimeo and Loom are never saved.** Offline, their place in the lesson says "This
  video needs a connection."
- Offline, a saved video plays, seeks, and plays as audio with the screen off, from the saved
  file: the worker answers range requests from it.

### Offline
- **The same player.** Opening a saved lesson with no connection (from the home screen, a link or
  the syllabus) loads the app from the save and shows the lesson in the same player.
  - A **Saved** mark sits beside where it is in the course.
  - A note says "You're offline. This lesson is saved on this phone; your progress is sent
    when you're back online."
  - Lessons that aren't saved are marked **Not saved** in the syllabus.
  - Comments are hidden.
- **The offline page** (any page that isn't saved) lists **Saved on this phone** with a link to
  each saved course or module, above the last lesson it already shows.

### Progress made offline
- **What's queued:**
  - ticks, and where each video was left: one entry per lesson, the latest winning;
  - quiz tries: each one kept, with its own `attempt` id.
- **Not queued:** a quiz on a site with the bot check on (Turnstile can't run offline), or one
  with a file to upload. Offline, such a quiz says it needs a connection.
- **Sending:** when the connection returns, or the app opens online, the queue is sent in order:
  - only while the same member is signed in;
  - one tab at a time (a Web Lock where the browser has one).
  A refusal (the lesson closed, the quiz out of tries) drops that entry and says so in a toast.
  A network failure stops and tries later.
- **Never twice:**
  - a tick sent again changes nothing on the server, which counts a lesson's first completion
    once;
  - a quiz try sent again with the same `attempt` id returns the first try's mark instead of
    a second try (PRD 87's rule, kept for quizzes).
- While entries wait, the player shows the ticks they made, and **Saved on this phone** says
  "2 changes waiting to send".

### Saved on this phone
- **Where:** `/account/offline`. It opens without a connection and without a session, so it's
  outside the signed-in app.
- **What it lists:** each saved course or module, with:
  - its lessons and size;
  - when it was saved;
  - **Open**, **Update** and **Remove**.
  It also shows the space all saves take, and changes waiting to send.
- **Links:** from the player's syllabus and from the offline page.

### Keeping saves right
- **Refresh:** online, each save is checked against the server's plan when the app opens, at
  most every six hours, and at once with **Update**:
  - a lesson whose version changed is fetched again;
  - a lesson added to a saved course or module is saved;
  - a lesson removed, or no longer open, is dropped;
  - files nothing points at any more go.
- **Removed when access ends:**
  - a plan that answers 403 or 404 (a refund, an ended plan or enrolment, a course
    unpublished) removes that save;
  - signing out, or another member signing in on the device, forgets every save and the queue
    (`forgetThisDevice`).
- **Locked and timed lessons** are never saved: the plan leaves them out and the pages API seals
  them.

## Acceptance criteria

- WHEN a member the course is open to taps Save course for offline, THEN they SHALL see the
  lessons and size before anything is stored, then progress, then "Saved".
- WHEN the device is offline and they open a saved lesson, THEN it SHALL show in the player with
  the Saved mark, and a lesson that isn't saved SHALL say Not saved in the syllabus.
- WHEN they tick a lesson or pass a quiz offline and the connection returns, THEN the server
  SHALL count it once, and the player SHALL show it ticked throughout.
- WHEN the plan answers 403 or 404, or the member signs out, THEN the save SHALL be removed.
- WHEN a lesson is locked or not open yet, THEN neither the plan nor the save SHALL include it.
- The service worker's rules for every other page SHALL stay as PRD 102 D set them.

## Tasks

1. The spec (this file).
2. The plan route and its rules; a server integration test of what a save may fetch.
3. The client: the save sheet, the saves and queue, the offline fallbacks, the Saved mark and
   `/account/offline`.
4. The worker: saved lessons' shell, saved files offline with ranges, and the offline page's
   list.
5. Tests: unit (queue, files, rules), e2e (save, go offline, open and finish a lesson, come
   back, see it synced; Chromium).
6. The handbook, the public doc and the changelog.

## Implementation Notes

Built on 2026-12-09 on `claude/fervent-brattain-4f35ae`. No migration: a save lives on the
device, and the server only answers what may be saved.

- **The plan route** (`GET /api/courses/{slug}/offline?module=`, `service.offlinePlan`): the
  same `progressOf` the player uses decides, so it never names more than the member could open
  online. 401 signed out, 403 when the course isn't open to them or for the read-only demo
  account, 404 for an unknown course or module, always `private, no-store`. Lessons in
  `opensAt` (timed, or waiting on a cohort) are listed apart and never saved; each saved lesson
  carries its page's `publishedAt` as its version, and the plan an `outlineVersion` hash.
- **Decided: video.** Saving library videos is opt-in per save (**Include videos**, off by
  default), the MP4 where a video has more than one source, with its poster and captions;
  500 MB of video per save at most (`offlineVideoCap`), the rest left online and the sheet saying
  so; a "Save on Wi-Fi" warning from 100 MB (`offlineVideoWarning`). YouTube, Vimeo and Loom
  are never saved: they can't be stored under their terms or played without their player, so the
  sheet counts them and, offline, their block says "This video needs a connection." The worker
  answers a saved video's range requests (206 with `Content-Range`, 416 past the end), so it
  seeks and plays as audio with the screen off.
- **Storage.** The page writes; the worker only reads. Copies, files, the app's own files and
  `/index.html` go in the `offline-courses` cache, and the saves and queue in the
  `offline-courses` IndexedDB (`saves`, `queue`). The size comes from HEAD requests;
  `navigator.storage.estimate()` refuses a save over 90% of what's free, and saving calls
  `navigator.storage.persist()`.
- **The worker** answers a saved request network first, then from the save on a failure or a
  5xx, so a live server always wins. A navigation to a saved lesson gets the saved shell. The
  PRD 102 D rules for everything else are unchanged (the install spec still passes).
- **Progress made offline** is queued only for a course with a save, when the request failed for
  want of a connection; sent in order under a Web Lock, only for the member who made it. A page
  opened offline never loaded the session, and TanStack Query starts out assuming a connection,
  so its own reconnect never comes; `OfflineHost` asks for the session again on `online`.
- **Signal lost mid-lesson.** The query client's queries use `networkMode: "offlineFirst"`, and
  the form renderer's send too: once the browser says it's offline, a query is still asked once
  (the worker answers from the save) and a quiz send fails at once (and is queued) instead of
  both waiting for a connection. Nothing opens the IndexedDB database until something is saved.
- **Quizzes** with a file field or Turnstile need a connection and say so; others queue their
  try with its `attempt` id, which the server already counts once.
- **Ending access.** A refresh that gets 403 or 404 removes the save. Sign-out, sign-in and
  switching account call `forgetUnlessOwner`, which keeps saves and the queue only when they're
  all the member's who's signed in now.
- **Deferred.** Downloading in the background after the tab closes (Background Fetch) and
  saving a single lesson on its own.
