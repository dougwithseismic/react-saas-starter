---
title: Courses
summary: Admin → Courses holds courses of modules and lessons, where each lesson is a page made in the editor at /courses/<course>/<lesson>; lessons the visitor can't open are sealed on the server like a paywalled page, and the player keeps each learner's enrolment, progress and place in a video.
area: Product
order: 40
---

## What it does

A course is modules of lessons, and each lesson is a page written in the page editor, with
every block. Part A of PRD 99 is a course people can take: the admin, the course pages, the
player, free previews, access by account, email list or plan, and the sample course. Timed
release, quizzes, certificates, the Students tab and the completion funnel come in part B, and
selling a course on its own in part C.

Admins can, in Admin → Courses (`/admin/courses`):

- see every course with its lessons (published of all), how many people are enrolled, the
  share who finished, and how it opens;
- add a course with a title and an address. It starts as a draft with one module;
- on **Outline**, rename modules and lessons inline, drag lessons (or use Move up and Move
  down), set a lesson as a free preview, set its length in minutes, and add a module or a
  lesson. Adding a lesson creates its page as a draft in the course's folder and opens it in
  the editor;
- on **Details**, set the summary, introduction (Markdown), cover, teachers (author profiles
  from `/authors/<slug>`), outcomes, FAQ, the follow-up the completion screen offers, and SEO;
- on **Access**, choose who can open it: anyone with an account, people on the email list,
  members of the plans picked, or plans with a feature. The tab says it back in a sentence
  ("Included with Pro.");
- publish, unpublish, preview or delete the course. Deleting it deletes its lesson pages.

The tab is in the address (`?tab=details`). A course page or Course list page missing from the
site shows a warning on the list with a button that adds it.

In the editor, a lesson's page settings have a **Lesson** section: the course and module it's in
(a link back to the outline), the free preview switch and the length. The page's own password
and access settings are hidden on a lesson: the course decides who opens it.

Visitors get:

- `/courses`, every published course (the Course list page);
- `/courses/<course>`, the course page: the hero with the offer, outcomes, the full syllabus
  with lengths and free previews, what's included, the teacher, the FAQ and a closing offer.
  Every count comes from the course. It carries `Course` structured data;
- `/courses/<course>/<lesson>`, the lesson in the player. A lesson they can't open shows the
  course's offer in its place, with the syllabus beside it.

The offer follows the visitor: "Start the course" or "Continue" (with the lesson and the minute
in the video) for a student, "Enrol free" (sign up and come back to the same lesson) when
signed out, "Join free" and the double opt-in email for a free-with-email course, the plans
that include it (through the paywall's checkout) for a plan course, and a note that it's open
to people the team enrols for a closed one.

## How it works

**Storage** (`packages/db/src/schema/courses.ts`, migration `0070_courses.sql`):

- `courses`: one row per course, with its details, `status` (draft or published) and `access`
  (`{ free, email, plans, feature }`, JSON);
- `course_modules`, in `position` order;
- `course_lessons`: one row per lesson, pointing at its page (`page_id`), with its module,
  position, `preview` and `minutes`. Deleting the page deletes the row;
- `course_enrolments`: one per person and course, with how they came in (`source`: free,
  email, plan, staff, or admin, purchase and bundle for the parts to come), the last lesson they opened and when they finished;
- `course_progress`: one per person and lesson, with the video's place in seconds and when
  it was completed.

The shapes are in `packages/contracts/src/courses.ts`: `courseInputSchema` (a save changes only
the fields it sends, so the Access tab never touches the details), `courseOutlineSchema`,
`lessonCreateSchema`, `courseAccessSchema`, `courseAccessSentence`, `opensCourse` and the
public `PublicCourse` and `CourseProgress`.

**Lessons are pages.** A lesson's page lives at `courses/<course>/<lesson>`, and
`lessonAddress(slug)` says whether a slug is one. "courses" is a reserved first segment for
other pages (`pageSlugSchema` refuses it; `anyPageSlugSchema` accepts it). Pages are published,
versioned and translated as any page. The editor shows Lesson settings for any page at a lesson
address; there's no separate page kind column. Changing a course's address saves the course
first (so a save made meanwhile wins), then moves its lessons; if they can't move, the save is
undone. Each published lesson's old address answers 301, and the course's old address follows
from them (`redirectMap`), so a course renamed before any lesson was published gets no redirect.
Deleting a course holds its row, deletes its lesson pages, then the course.

**Sealing.** `modules/courses/locks.ts` reads a lock for every lesson that isn't an open
preview, and the pages service uses it in place of the page's own access (PRD 94). A visitor
the course doesn't open for gets the page with one sealed node (`lockedPageNode`, with the
course's id) and none of the lesson's content: not in the HTML, the API, search, the llms files,
a test's variant or a preview link. A draft course's lessons open to staff only. `opensCourse`
decides: the access rules as a paywall reads them (an account, plans, a feature), or the
person's own grants (an email enrolment, an admin's, a purchase). When a plan ends, the lessons
lock again and the progress rows stay. Locks are cached for ten seconds; this server's own
writes forget them at once.

**Learner routes** (`modules/courses/routes.ts`), each answering only the signed-in person:

- `GET /api/courses/{slug}/progress`: the offer's state, completed lessons, video places and
  where to resume;
- `POST /api/courses/lessons/{lessonId}/open`: enrols someone who can take the course, once,
  and keeps the lesson as where they are;
- `PUT /api/courses/lessons/{lessonId}/progress`: `{ seconds }` and/or `{ complete }`.
  Completing the last lesson marks the course completed; unticking a lesson after that clears
  it until every lesson is done again;
- `POST /api/courses/{slug}/join`: free with email. A confirmed address is in; otherwise the
  audience's double opt-in sends the email.

Enrolling, completing a lesson and completing a course send `course.enrolled`,
`course.lesson_completed` and `course.completed` to analytics.

**Admin routes**, all behind `requireAdmin` (a viewer reads and gets 403 on a write), with the
passkey step-up and the audit log (`course.created`, `course.updated`, `course.deleted`,
`course.outline_updated`, `course.lesson_added`, `course.lesson_updated`,
`course.lesson_deleted`, `course.pages_added`): `GET`/`POST /api/admin/courses`,
`GET`/`PUT`/`DELETE /api/admin/courses/{courseId}`, `PUT …/outline`, `POST …/lessons`,
`PUT`/`DELETE …/lessons/{lessonId}`, `GET /api/admin/lesson-pages/{pageId}` (the editor's
Lesson section) and `POST /api/admin/course-pages`. Saves send `baseUpdatedAt` and get 409 when
someone else saved first. The Outline tab sends its own writes one after another, each with the
copy the last one left, so quick moves in a row aren't taken for someone else's change.

**The site.** The site template's Course page (`courses/course`) and Course list page
(`courses/list`) are designed once in the editor. Their blocks are in
`apps/web/src/features/courses/blocks.tsx`: Course hero, Outcomes, Syllabus, What's included,
Teacher, FAQ, Offer and Course list. The renderer passes the course as `SiteContext.course`.
Courses are in the sitemap, llms files and site search (`sources.ts`); a locked lesson is
noindex, and a draft course's lessons are kept out of site search too.

**The player** (`apps/web/src/features/courses/player.tsx`) wraps a lesson's page:

- on a computer, the syllabus is a sticky rail with module progress and ticks, and the frame
  has the course title, "3 of 10 lessons", previous, next and Mark complete. Keys: ← and →, M
  to mark complete, S for the syllabus;
- on a phone, a bottom bar (previous, Mark complete or Next, the syllabus as a full-height
  sheet) hides while scrolling down and comes back on scrolling up;
- a video's place is saved every ten seconds and on leaving, and 90% watched completes the
  lesson. Writes show at once and are retried. The next lesson is prefetched when idle and on
  hover;
- finishing the last lesson shows the completion screen with the course's follow-up.

**The sample course**, "Zero to One Growth for Challenger Brands"
(`packages/contracts/src/site-template/course.ts`): three modules, the first a free preview and
the rest included with Pro. Its ids start with `sample_`. `installSampleCourse` adds it with
the template, and the site patch and `site-reset` add it to a site with no courses; a second
run adds nothing, and nor does a run after an admin deleted it. `removeSampleCourse` deletes it
and its lesson pages.

**Agent tools** (`modules/agent-tools/course-tools.ts`): `get_course` (outline and settings),
`create_course` (a draft course with its modules' titles) and `add_lesson`, which creates the lesson's
page as a draft for the page tools to write.
Agents draft; publishing a lesson is the admin's choice in the editor.

**Tests**: `apps/server/tests/integration/courses.test.ts` (access, sealing, enrolment,
progress, the outline, partial saves, the sample course) and `apps/web/tests/e2e/courses.spec.ts`
(a sealed lesson's offer, marking a lesson complete, the admin's outline and an access-only
save).
