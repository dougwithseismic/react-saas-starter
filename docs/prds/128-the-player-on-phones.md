# PRD 128: The lesson player on phones

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

Lessons play in the browser's own video controls. `docs/MARKET.md`'s mobile bar asks for speed,
skips, chapters and audio with lock-screen controls, and Mighty added lock-screen course audio on
2026-11-02. Most course watching happens on a phone.

## Locked decisions

- No video hosting by us: the player wraps what's there (Media uploads, YouTube, Vimeo).
- Chapters are set by an admin or an agent (MCP tool) as times and titles on the lesson.
- Audio only uses the Media Session API in the browser; no app.

## Acceptance criteria

1. WHEN a lesson plays THE SYSTEM SHALL offer speed (0.75–2×), 15-second skips and the lesson's
   chapters, on touch and keyboard.
2. WHEN a lesson has audio, or its video is played as audio, THE SYSTEM SHALL show lock-screen
   controls and keep playing with the screen off.
3. WHEN a member opens the lesson on another device THE SYSTEM SHALL resume where they stopped.
4. Chapters show in the lesson's text and in its JSON-LD.

## Parts

- **Part A**: the player, chapters and resume.

## Tasks

- Read `apps/web/src/features/courses/player.tsx`, `site/kit/video.tsx`, handbook 46-courses and
  PRD 99's notes on progress.

## Built

### Part A (the player, chapters and resume)

Built 2026-12-05 on `autopilot/128-player-on-phones`. Migration `0133_lesson_chapters`
(numbered at merge): `course_lessons.chapters`, JSON, `[]` by default. The courses feature's
points and its Teach step mention the player, so the template moves a point: 70 (numbered at
merge), touching `features` and `features/courses`.

- **The controls** (`apps/web/src/features/courses/deck.tsx`) sit under the lesson's video:
  back 15 seconds, play or pause, forward 15, the time, the speed (0.75× to 2×, in
  `lessonSpeeds`; this browser keeps it for every lesson as the UI store's `lessonSpeed`) and
  Listen, then the chapters, each a link to `?t=<seconds>` with the playing one marked. Targets
  are 44px; on a phone the speed and Listen take a second row. Keys anywhere on the lesson but a
  field or dialog: K, J and L, < and >. A `?t=135` or `?t=2m15s` link (`linkStart`) starts the
  lesson there, for visitors too.
- **Which video**: the player provides `LessonMediaContext`
  (`apps/web/src/features/site/kit/lesson-media.ts`); the page's first Video block playing a
  library video, YouTube or Vimeo (not a muted clip) claims it by `useId`, so the server and
  the browser agree and the chapters are in the first HTML. The blocks know nothing of courses.
- **YouTube and Vimeo** are driven by `postMessage` (`EmbedMedia`: YouTube's
  `enablejsapi=1` and `origin`, Vimeo's player API), with no script of theirs on the page. It
  reads like a media element and dispatches the same events on the block's element, so the
  player's capture listeners keep the place for all three alike, and 90% completes the lesson.
- **Listen** plays a library video's own files in an `<audio>`, from the same second at the
  same speed, started inside the press as phones require. The Media Session API gives the lock
  screen the lesson, course and poster, play, pause, 15-second skips, seeking and the chapters
  as tracks, with its position. A library video playing as video gets the same while it plays.
- **Resume on another device**: the place was already saved every ten seconds and on leaving
  (PRD 99). Coming back to the tab reads progress again; if this device is paused and the
  saved place moved by five seconds or more since it last saved, the video goes there and says
  "Picked up where you left off, at 6:40."
- **Chapters**: an admin types them in the editor's Lesson section (Chapters, a dialog of
  "2:15 Pricing" lines, as YouTube descriptions write them; `parseChapterLines` says which line
  is wrong and why), or an agent sets them with `set_lesson_chapters` (admin, off until turned
  on, starts as seconds or "m:ss"/"h:mm:ss", audited as `course.lesson_updated` with the
  count). Up to 50, titles up to 80 characters, sorted, no two at the same second, none past a
  day. The public lesson gets them as `course.lesson.chapters` (left out when there are none).
- **JSON-LD**: a lesson's first video is a `VideoObject` with its chapters as `hasPart` clips
  (start, end, a `?t=` address). YouTube and Vimeo videos now get a `VideoObject` on a lesson
  (thumbnail, the lesson's publish date, the player's address); a library video already had
  one.
- **Tests**: `apps/server/tests/unit/lesson-player.test.ts`,
  `apps/server/tests/integration/courses.test.ts` (chapters by an admin and by the tool) and
  `apps/web/tests/e2e/lesson-player.spec.ts` (desktop and mobile; the browser's media and
  Media Session are faked, YouTube is a stand-in page answering its message API).
- **Fixed from review**: a muted clip on a lesson (it loops) took a `?t=` start meant for the
  lesson's video, and, since PRD 99, had its place saved and could complete the lesson at 90%;
  looping media are now left out of the player's tracking. A lesson's YouTube link with its own
  start (`?t=30`) opens there again unless the learner's place, a chapter or a `?t=` link says
  otherwise. The lock screen briefly drove the stopped video after Listen was pressed (what
  plays is now read in the same render as the press).
- Open, from the build:
  - YouTube and Vimeo get no Listen and no lock screen: their sound can't be played apart from
    their frame. A lesson's own audio file (no video) isn't a block yet;
  - a Vimeo video whose owner turned speed off stays at 1× (the speed menu goes back to 1×);
    Loom videos get no controls;
  - chapter titles aren't in a course's translations;
  - the admin lesson save's audit row keeps the request body as it came, so a chapters save
    carries the chapters typed;
  - chapter titles are in the public lesson's data for visitors who can't open the lesson, like
    the syllabus's lesson titles;
  - the structured data takes the page's first library video even before it's published,
    where the player skips to the next video; a lesson with two videos and an unpublished
    first one gets its chapters on neither.

### Production (2026-12-05)

- Merged as 3c69e9c2 (#240). Server and web live 09:13Z.
- 134 migrations; `course_lessons.chapters` is jsonb, NOT NULL, default `[]`. 11 lessons, none with chapters yet.
- Site patch point 70 replaced /features and /features/courses ("made for phones" copy live). A second dry run found nothing to do; /store/product was left alone (unpublished changes).
- The sample course's lessons have no video, so no lesson on production shows the player yet. A demo lesson with a library video and chapters is a follow-up.

### Demo (2026-12-05)

- The sample course's first lesson, "Pick the customer you can win first" (a free preview),
  plays the courses feature's clip from the media library, as "A quick tour of the course",
  with five chapters at the clip's scenes (0:00 the course page, 0:04 the syllabus, 0:08 a
  lesson in the player, 0:10 the lessons beside it, 0:13 the next lesson): `sampleVideoLesson`
  in `packages/contracts/src/site-template/course.ts`. A fresh install gets it with the sample
  course; no migration and no template point.
- Production gets it from the site patch (`installSampleLessonVideo`, the `lessons` hook),
  once, only where the lesson is as it was added (same slug, free, no chapters, published,
  never saved, nothing waiting on it). It replaces the page's copy with the template's (the
  old one kept as a version) and sets the chapters. Otherwise its line says why it left it.
- A published demo clip shows its own poster, not the block's stand-in picture.
- Tests: the patch in `courses.test.ts`, the clip and chapters in `lesson-clips.test.ts`, the
  `VideoObject` and its five clips in `lesson-player.test.ts`, and the lesson's poster,
  controls, Listen and chapter links in `lesson-player.spec.ts` (desktop and mobile).

## Demo lesson in production (2026-12-05)

- Live in e11c9fe4 (#248). The site patch on production gave
  /courses/zero-to-one-growth/pick-the-customer-first the courses clip and 5 chapters
  (`course.sample_lesson_video_added`); a second dry run leaves it, because it was added before.
  The page shows one video, its poster, the controls, Listen and the five chapter links.

