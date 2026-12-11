---
title: Courses
summary: Admin → Courses holds courses of modules and lessons, where each lesson is a page made in the editor at /courses/<course>/<lesson>; lessons the visitor can't open, or that haven't opened on their timer, are sealed on the server like a paywalled page, the player keeps each learner's enrolment, progress and place in a video, quizzes complete lessons, cohorts start together, the course emails its students, finishers get a certificate with a public link, each course's page is drawn with the design it chose or the courses' default (PRD 156 part C2), and the Analytics tab shows the completion funnel and what the course brought in, the course page and player speak the site's other languages, courses and their students come over from Kajabi and Teachable, and a lesson's video has speed, 15-second skips, chapters, audio that keeps playing with the screen off, and a place that follows the learner to another device, and a student can save a course or a module on their phone to take offline, their ticks and quiz answers sent when they're back online.
area: Product
order: 40
---

## What it does

A course is modules of lessons, and each lesson is a page written in the page editor, with
every block. Part A of PRD 99 is a course people can take: the admin, the course pages, the
player, free previews, access by account, email list or plan, and the sample course. Part B1
makes it run itself: lessons that open on a timer, cohorts with their own start dates, a lesson
completed by passing a quiz form, the Students tab and the course's emails. Part B2 proves it
works: certificates of completion, the Analytics tab's completion funnel and revenue, the course
page as an A/B test target, and lesson clips for the sample course. Part C1 sells it: a course
goes on sale alone in the store at its own price, paying opens it, a full refund closes it, and
an affiliate earns on the sale. Part C2 brings a course's page and the player into the site's
other languages, and brings courses and their students over from Kajabi and Teachable. Event
replays come later (PRD 102): an imported lesson keeps where it came from in `origin`, and a
replay can be a lesson the same way. PRD 128 makes the player work on a phone: speed from
0.75× to 2×, 15-second skips, the lesson's chapters, Listen (the video's sound, which keeps
playing with the screen off and has lock-screen controls) and a place that follows the learner
to another device. The player wraps the video that's there (a Media upload, YouTube or Vimeo);
nothing is hosted for it.

Admins can, in Admin → Courses (`/admin/courses`):

- see every course with its lessons (published of all), how many people are enrolled, the
  share who finished, and how it opens, and search them by title or address (`?q=`, which
  ⌘K's **See all in Courses** fills in);
- **Export students** (PRD 134): a CSV with a row per enrolment across every course, the
  course, the student's name and email, how they got in, when they enrolled, lessons done of
  the course's published lessons (as the Students tab counts them), the percent, when they were
  last active, finished and were given a certificate. Admins only: the read-only demo's button
  is off, saying why. The demo's sample students are left out (see
  [Admin panel](admin-panel), export what you own);
- add a course with a title and an address. It starts as a draft with one module;
- on **Outline**, rename modules and lessons inline, drag lessons (or use Move up and Move
  down), set a lesson as a free preview, set its length in minutes, and add a module or a
  lesson. Adding a lesson creates its page as a draft in the course's folder and opens it in
  the editor;
- on **Outline**, set when a module or a lesson opens ("When it opens…" in its menu): when they
  enrol, some days after they enrol, some days after their cohort starts, or on a date. A
  lesson can also follow its module. The outline badges each timer ("3 days after
  enrolment"). Days are calendar days in the site's time zone (Site settings → General), so a
  lesson three days after enrolment opens at midnight there. Timing something to the cohort
  while some students are in none says how many, and offers to move them all into a cohort
  at once. A lesson's "How it's completed…" picks its tick or passing a quiz form (a form in
  quiz mode, see [Forms](forms)), and the lesson is badged "Quiz". A quiz that can't be taken
  (its form closed, out of quiz mode, or with no question that has its right answer set) is
  badged "Quiz off" with the reason, in the outline and the editor's Lesson section; until
  it's fixed, students tick that lesson as usual;
- on **Details**, set the summary, introduction (Markdown), cover, teachers (author profiles
  from `/authors/<slug>`), outcomes, FAQ, the follow-up the completion screen offers, and SEO;
  and turn on **Give a certificate of completion** (part B2). Turning it off stops new
  certificates; ones already given keep working;
- on **Details**, turn **Comments on its lessons** off or on (on by default; PRD 101 part B).
  Off hides the Comments section under its lessons from members and deletes nothing. Who
  comments, holds and the queue are in [Members' home](members-home) and Admin → Comments;
- on **Details**, choose the course's **Page design** (PRD 156, part C2; see Several designs
  below), and make and manage the designs in Admin → Courses → **Designs**;
- on **Access**, choose who can open it: anyone with an account, people on the email list,
  members of the plans picked, or plans with a feature. The tab says it back in a sentence
  ("Included with Pro.");
- on **Access**, under **Sold in the store** (part C1), turn on **Sell it in the store** and
  give it a price: "Put it on sale" makes the course's store product (the first time) and puts
  it on sale. "Update the price" changes the price, and "Take it off sale" makes the product a
  draft, keeping its orders and its price for next time. The course has to be published, and
  it needs a cover (the course's, or the product's). £0 isn't a price: the card says to tick
  Free with an account instead, which gives it away with no checkout. The card links to the product in Admin →
  Store and to its page in the shop. Plans and bundles still open the course as before;
- on **Students**, add, rename, re-date and delete cohorts, and choose the one new enrolments
  join ("Taking new enrolments"). The list shows each student's cohort (changed in place),
  how they came in, when they enrolled, lessons done of all, when they were last active and
  their best score on each quiz lesson. Search by name or email, show one cohort or people in
  none, enrol someone by their account's email (into a cohort, or the one taking enrolments)
  and remove someone (removing someone with a certificate says it withdraws it: its page and
  PDF stop working at that link). It lists the newest 200 that match;
- on **Analytics** (part B2), read the completion funnel for everyone who enrolled, or those
  who enrolled in the last 7, 30 or 90 days: enrolled, started, each published lesson and
  finished, each with how many got there, their share and how many fewer than the step before.
  The lesson with the biggest drop is highlighted with "Most people stop at …". Under each step,
  how many stopped there and how many of those left: cancelled a subscription the course started
  or had a course order refunded (PRD 135). Beside it: certificates given, and the revenue the
  course is credited with (below): its subscriptions with how many were cancelled and renewed,
  and its store sales less refunds. **Download CSV** has that revenue row by row for the window,
  for admins and the read-only viewer. The team (admins and viewers) isn't counted;
- on **Translations** (part C2), translate the course page into each of the site's other
  languages (Site settings → Languages): its title, summary, about, outcomes, questions, the
  follow-up, SEO and every module's and lesson's title, each beside the original. Save a draft,
  then publish; a field whose original changed since is marked "Original changed". Below, the
  player's and course pages' buttons and labels in that language (Mark complete, Next lesson,
  "3 of 9 lessons"), shared by every course. Lesson bodies are pages, translated in the page
  editor as any page is. The language is in the address (`?tab=translations&language=fr`);
- **Import** (part C2, `/admin/courses/import`): bring a course, or its students, over from
  Kajabi or Teachable. Pick the platform and what to import, choose the export file (CSV, up to
  6 MB), or paste the lessons' video links one per line, and **Check**: the dry run says what
  importing would add ("1 course · 3 modules · 12 lessons · 1 skipped"), shows the first rows
  and lists every row it can't use, by line and why, and writes nothing. **Import** applies it
  and shows the report. A course arrives as a draft with its modules and lessons (each a page
  with its video and text), lengths and free previews; publishing the course shows them all at
  once. A lesson a re-run adds to a course already on the site is a draft page, published from
  the editor. Students need the course to enrol
  them in (and, for a file listing several courses, which one is this); each gets an account,
  an enrolment and the lessons they'd finished. Running the same file again adds only what's
  missing. Nobody imported is emailed unless **Invite them by email** is ticked, and it can't
  be until course emails are set up. A large student file carries on in the background, and
  the report fills in as it goes. Earlier imports are listed below. The platform and kind are
  in the address (`?platform=teachable&kind=students`);
- publish, unpublish, preview or delete the course. Deleting it deletes its lesson pages. A
  course that's an item in a store bundle can't be deleted (409: take it out of the bundle
  first, or unpublish it). Deleting a course sold alone deletes its store product; its orders
  keep their lines.

The tab is in the address (`?tab=details`), and so are the Students tab's search and cohort
(`?tab=students&q=ada&cohort=none`), and the Analytics tab's window (`?tab=analytics&days=30`). A course page or Course list page missing from the site
shows a warning on the list with a button that adds it.

In the editor, a lesson's page settings have a **Lesson** section: the course and module it's in
(a link back to the outline), the free preview switch, the length, when it opens, how it's
completed and its **Chapters** (PRD 128): lines of a time and a title, the way YouTube
descriptions write them ("2:15 Pricing"), up to 50, which show under the lesson's video, in its
text and in its JSON-LD. The page's own password and access settings are hidden on a lesson: the course
decides who opens it.

Visitors get:

- `/courses`, every published course (the Course list page);
- `/courses/<course>`, the course page: the hero with the offer, outcomes, the full syllabus
  with lengths and free previews, what's included, the teacher, the FAQ and a closing offer.
  Every count comes from the course. It carries `Course` structured data, with
  `aggregateRating` once a student who finished it has reviewed it, and the Reviews block
  ([Verified reviews](reviews));
- `/courses/<course>/<lesson>`, the lesson in the player. A lesson they can't open shows the
  course's offer in its place, with the syllabus beside it. A lesson they have but whose timer
  hasn't run out says "Opens on 4 Dec 2026" in its place, in their own time zone, and so does
  its row in the syllabus, on the course page and in the player. A lesson they've completed
  stays open whatever its timer does next;
- a quiz lesson has its quiz under the lesson in place of Mark complete. They see their mark,
  each question's explanation and a retake while tries remain; passing completes the lesson.
  A try the server refuses (too many at once, every try used) says why in the quiz;
- **Save for offline** (PRD 137), for a student the course is open to, in the player's syllabus
  (the whole course) and on each module's header (that module): a sheet says first how many
  lessons it saves, about how much space, what's left out and why (lessons not open yet, videos
  from YouTube, Vimeo or Loom) and what's free on the phone, with **Include videos** (off; the
  library's videos only, 500 MB at most, "Save on Wi-Fi" from 100 MB). Then "Saving 12 of 40
  files" with Cancel, then "Saved". Offline, a saved lesson opens in the same player marked
  **Saved**, an unsaved one says **Not saved** in the syllabus, and comments are hidden. A tick,
  a video's place or a quiz try made offline waits on the phone ("1 change waiting to send") and
  is sent when the connection's back, counted once; a quiz with a file field or a bot check
  says it needs a connection. `/account/offline`, **Saved on this phone**, lists each save
  with its lessons, size and date, Open, **Update** and **Remove**. Not for the shared demo's
  read-only account;
- each reminder email (a lesson opening, the nudge) has a link that turns that course's
  reminders off in one click, at `/email/course-reminders`, with a button to turn them back
  on;
- on a course that gives certificates (part B2), the completion screen, and the course's offer
  once they've completed every lesson published now (each the first time, so unticking one
  doesn't hide it, and a lesson added since does until it's done), ask for the name to put on
  it (their account's to start with) and
  issue it: "View your certificate" and "Download the PDF". The course page's What's included
  says a certificate comes with it;
- `/certificates/<id>`, a certificate's own page, for anyone with the link: the certificate
  drawn as on the PDF (the name, the course, its length and teachers, when they finished and
  the site that issued it), "Verified certificate", how to check it, Download the PDF, Copy the
  link and Add it to LinkedIn (LinkedIn's add-a-certification form, filled in). It's rendered
  on the server with the certificate as its share image, and never indexed. An unknown link
  says "There's no certificate at this link".

The offer follows the visitor: "Start the course" or "Continue" (with the lesson and the minute
in the video) for a student, "Enrol free" (sign up and come back to the same lesson) when
signed out, "Join free" and the double opt-in email for a free-with-email course (after a
"confirm your email address" step while the account's own address isn't verified), the plans
that include it (through the paywall's checkout) for a plan course, and a note that it's open
to people the team enrols for a closed one.

A course on sale in the store (part C1) puts **Buy for £49.00** first in its offer, to anyone
it doesn't open for yet, then "Or" and any other way in (the plans, the email list). Signed in,
Buy puts it in the cart and goes to checkout. Signed out, Buy goes to sign-up and comes back to
the same page ("It goes on your account: create one first, or sign in"), since the store's
checkout asks for an account for anything that goes on one. Someone it opens for by any route
sees "Start the course" or "Continue" as before. Its page in the shop does the same: "You're
enrolled." (or "This course is open to you.") with Continue, Start the course or Go to the
course for someone who has it, and the store's buttons with "The course goes on your account:
sign in before you check out" for someone signed out.

In one of the site's other languages (part C2), `/<language>/courses/<course>` is the course
page with its published translation, and `/<language>/courses` the list, with each translated
course's card in the language and linking to its page there. A course with no published
translation in that language is 404 at its address there. The course page's alternates
(hreflang and the language switcher) name the languages it's published in. A lesson page
translated into a language (`/<language>/courses/<course>/<lesson>`) shows the player in it:
the course's titles from its translation, and the buttons and labels from the language's words,
English where a word isn't translated. The syllabus links a lesson to its address in the
language once its page is published there, and to the default's otherwise.

## How it works

**Storage** (`packages/db/src/schema/courses.ts`, migration `0070_courses.sql`):

- `courses`: one row per course, with its details, `status` (draft or published) and `access`
  (`{ free, email, plans, feature }`, JSON);
- `course_modules`, in `position` order;
- `course_lessons`: one row per lesson, pointing at its page (`page_id`), with its module,
  position, `preview` and `minutes`. Deleting the page deletes the row. Its module is keyed
  with its course (`(module_id, course_id)`), so a lesson's module is always its course's, and
  a module that still has lessons can't be deleted (`no action`, checked at the end of the
  statement, so deleting a course still takes its modules and lessons together);
- `course_enrolments`: one per person and course, with how they came in (`source`: free,
  email, plan, staff, admin, bundle (a store bundle's order, PRD 93 part D1), or purchase (the
  course bought alone in the store, part C1)), the last lesson
  they opened, when they finished (`completed_at`, cleared when a lesson is unticked) and when
  they first did (`first_completed_at`, which stays);
- `course_progress`: one per person and lesson, with the video's place in seconds, when it
  was completed and when it first was.

PRD 128 (migration `0133_lesson_chapters.sql`) adds `chapters` (JSON, `[]` by default) on
`course_lessons`: `{ at, title }` in seconds, sorted, no two at the same second
(`lessonChaptersSchema` in `packages/contracts/src/courses.ts`, with `parseChapterLines`,
`chapterLines`, `chapterAt` and `linkStart`).

Part B1 (migration `0077_courses-run-themselves.sql`) adds:

- `release` (JSON) on `course_modules` and `course_lessons`: when it opens, or null (a module
  opens on enrolment; a lesson follows its module);
- `complete_when` (`marked` or `quiz`) and `quiz_form_id` on `course_lessons`. Deleting the
  form clears the id;
- `course_cohorts`: a course's cohorts, each with a name, `starts_at` and `enrolling`. A unique
  partial index allows one enrolling cohort per course;
- `cohort_id` on `course_enrolments`. Deleting a cohort leaves its students in none.
  `reminders_off_at` is when someone turned the course's reminders off from an email;
- `course_emails`: one row per course email, unique on (enrolment, kind, key), with its status
  (claimed, sent, retry, failed or skipped), the words it was sent with (`message`), its
  `tries`, when it was last tried and when it's due again (`next_at`). Rows older than 180
  days are pruned daily. Indexes on enrolments' `created_at`, `completed_at` and
  `last_active_at` (unfinished ones), and on emails due again, let each email read only its
  window.

Part B2 (migration `0080_course-certificates.sql`) adds `certificates` (on or off) to
`courses`, and `course_certificates`: one per enrolment (unique), its id its public link, with
the name on it, the course's title, teachers' names, lessons and minutes as they were when it was
issued, when they first finished and when it was issued. Deleting the enrolment (removing the
student, or the account), or the course, deletes it.

The shapes are in `packages/contracts/src/courses.ts`: `courseInputSchema` (a save changes only
the fields it sends, so the Access tab never touches the details), `courseOutlineSchema`,
`lessonCreateSchema`, `courseAccessSchema`, `courseAccessSentence`, `opensCourse`, the
public `PublicCourse` and `CourseProgress`, and part B1's `courseStudentsSchema`,
`studentEnrolInputSchema` and `studentUpdateInputSchema`. Timed release is in
`packages/contracts/src/course-release.ts`: `releaseRuleSchema`, `releaseAt`, `isReleased`,
`lessonReleasedFor`, `opensOn`, `dayStartAfter`, `lessonRelease`, `releaseWords`,
`releaseDateWords`, `readReleaseRule` and the cohort schemas. Part B2's are in
`packages/contracts/src/course-results.ts`: the certificate's paths, `certificateIdSchema`,
`certificateIssueInputSchema`, `ownCertificateSchema` (in `CourseProgress.certificate`),
`publicCertificateSchema`, `certificateSentence`, and the funnel's `courseFunnelQuerySchema`,
`courseFunnelSchema` and `funnelDropOff`.

Part C2 (migration `0090_course-import.sql`) adds:

- `origin` on `courses`, `course_modules` and `course_lessons`: where an imported one came from
  (`kajabi:<course>`, then `/<module>` and `/<lesson>`, from their titles; a course's unique
  on the site, a module's and a lesson's in their course), so a second run of the same file
  finds what's there. Null for anything made here; an event
  replay can use it later (`replay:<id>`);
- `course_imports`: one per import, with its platform, kind, course, status (queued, running,
  done or failed), whether it invites, its row count, `counts` (JSON), who ran it, `locked_at`
  (the worker holding it) and when it finished;
- `course_import_rows`: a student import's rows (`(import_id, line)`), each with its `data`
  (the name, address, dates and progress read from the file), status and `reason`. `data` is
  cleared once the row is done, so names and addresses don't outlive the import;
- `course_translations`: a course's words in a language (`(course_id, language)`): the draft
  `fields`, the `published` copy, the original each field was translated from (`source`, for
  "Original changed"), `drafted_by_agent`, who saved it and when it was published;
- `course_words`: the player's and course pages' fixed words in a language, one row per
  language for the whole site.

Part C2's shapes are in `packages/contracts/src/course-import.ts` (the CSV reader, `parseCsv`
with `headerKey`, `columns` and `cellOf`, is in `csv.ts`, shared by every import;
`parseCourseFile`, `parseStudentFile`, `htmlToMarkdown`, `completedLessonIndexes`, the readers
of lengths, percentages, dates and addresses (a date with no zone is UTC; the newsletter import
shares these readers), and `courseImportInputSchema`,
`courseImportCheckSchema` and `courseImportSchema`) and
`packages/contracts/src/course-translations.ts` (`courseTextFields`, `translateCourse`,
`outdatedCourseKeys`, `courseWordDefaults`, `courseWords`, `fillWord`, `countWord`,
`progressWord` and the API's schemas). The parsers are pure, so the dry run reads a file exactly
as the import does.

**Lessons are pages.** A lesson's page lives at `courses/<course>/<lesson>`, and
`lessonAddress(slug)` says whether a slug is one. "courses" is a reserved first segment for
other pages (`pageSlugSchema` refuses it; `anyPageSlugSchema` accepts it). Pages are published,
versioned and translated as any page. The editor shows Lesson settings for any page at a lesson
address; there's no separate page kind column. Changing a course's address saves the course
first (so a save made meanwhile wins), then moves its lessons; if they can't move, the save is
undone. Each published lesson's old address answers 301, and the course's old address follows
from them (`redirectMap`), so a course renamed before any lesson was published gets no redirect.
Deleting a course holds its row, deletes its lesson pages, then the course. Saving the outline
and adding a lesson hold the course's row too, and the outline checks `baseUpdatedAt` on the
row it holds: a lesson added into a module an outline is dropping either lands first (and the
outline gets 409) or finds its module gone (404, and its new page is removed).

**Sealing.** `modules/courses/locks.ts` reads a lock for every lesson that isn't an open
preview, and the pages service uses it in place of the page's own access (PRD 94). A visitor
the course doesn't open for gets the page with one sealed node (`lockedPageNode`, with the
course's id) and none of the lesson's content: not in the HTML, the API, search, the llms files,
a test's variant or a preview link. A draft course's lessons open to an admin only (since PRD
156, part C1, not the demo viewer or a content editor). `opensCourse`
decides: the access rules as a paywall reads them (an account, plans, a feature), or the
person's own grants (an email enrolment, an admin's, a store order that stands). When a plan ends, the lessons
lock again and the progress rows stay.

**Bought in a store bundle** (PRD 93, part D1; see [Store](store)). A bundle can include a
course. Its order has a line for the course (`store_order_items.course_id`), and
`courseGrants` opens the course for the buyer while that order is paid (or partly refunded),
isn't cancelled and the line isn't taken back. Stripe's paid webhook adds a `bundle` enrolment
through `courseOrderGrants` (with the enrolling cohort and `course.enrolled`, `how: "bundle"`),
unless the buyer is already enrolled, whose enrolment stays as it was. A `bundle` enrolment
opens nothing on its own (it isn't in `grantingSources`): it's their place in the course
(progress, cohort, emails). So a refund or cancel that takes the course back closes it by
marking the line, leaving the enrolment and any other grant (a plan, an admin's, free) alone. A
bundle with a course needs an account at checkout. Locks are cached for ten seconds; this server's own
writes forget them at once, and a page at a lesson address the cached copy doesn't know (a
lesson another process added, such as the site patch) reads them again before deciding. It
fails closed: a page in an existing course's folder that no lesson owns opens to staff alone.

**Bought alone in the store** (part C1; see [Store](store)). The course's product is a store
product of kind `course`, linked by `store_products.course_id` (one per course, unique). Its
price is the product's and nowhere else: Admin → Courses and Admin → Store edit the same row
(`modules/store/course-sales.ts`). Its order line carries the course (`kind` course,
`course_id`) and opens it exactly as a bundle's line does: `courseGrants` while the order is
paid or partly refunded, isn't cancelled and the line isn't taken back. The paid webhook adds a
`purchase` enrolment through `courseOrderGrants` (`how: "purchase"`), once, however often
Stripe sends it, and never over an enrolment already there. `purchase` was taken out of
`grantingSources`, so the enrolment opens nothing on its own: a refund in full marks the line
and closes the course, leaving a plan, a bundle, another order or an admin's enrolment to open
it still. A partial refund keeps it open unless the admin ticks the course in the refund dialog
(Store). Checkout refuses it to someone it already opens for through their own grants (a plan
doesn't count), and in a cart that also has a bundle holding it. `GET
/api/store/courses/{courseId}/sale` (public) is what the offer reads: the
product's one variant and price, or null when it isn't on sale. Admins put it on sale with `PUT
/api/admin/store/courses/{courseId}/sale` (audited as `store.course_sale_updated`).

An email grant (an `email` enrolment, or a confirmed subscriber with the account's address)
counts only while the account's own address is verified (`emailVerified`): sign-up doesn't
require it, so anyone could register with a subscriber's address. The viewer hook passes it
to `courses.grantsOf`. An imported enrolment (`import`, part C2) waits the same way
(`verifiedSources`): the file's address proves nothing until its owner signs in with it, so
until then the offer asks them to confirm it (`verify`).

**Timed release (part B1).** A rule is `{ after: "enrolment", days }`, `{ after: "cohort",
days }` (0 to 365) or `{ after: "date", at }`. A lesson's own rule wins over its module's
(`lessonRelease`), and free previews have none. Each person's clock in a course is when they
enrolled and when their cohort starts (`CourseClock`); the viewer hook reads it for every
course they're enrolled in (`courses.clocksOf`, the viewer's `courseClocks`), with the lessons
they've completed. Before they enrol, the clock is now and the cohort they'd join. A cohort
rule without a cohort counts from when they enrolled. Days are calendar days in the site's
time zone (`site_settings.time_zone`, read by `siteTimeZone`, UTC by default): N days after a
moment opens at the start of the Nth day after the one it fell on there (`dayStartAfter`); 0
days is the moment itself. A completed lesson never locks again (`lessonReleasedFor`), so
changing a timer or a cohort can't take back what someone has done. The lock adds the timer
to the course's access (`releasedFor` in `locks.ts`), so an unopened lesson is sealed in the
HTML, the API and the server render exactly like one they can't open, and staff never wait.
`CourseProgress.opensAt` lists each lesson that hasn't opened for them, with when (an ISO
time the browser shows in the reader's zone), and writing progress to one answers 403 in
neutral words ("This lesson isn't open to you yet.").

**Quiz lessons (part B1).** A lesson with `completeWhen: "quiz"` needs `quizFormId`, a form
in quiz mode in its draft or where it's live (400 otherwise, from the admin route and
`add_lesson` alike). Whether it can be taken is read each time it's served (`liveQuizzes`,
`quizOf`): the form must be live, in quiz mode and have at least one question with its right
answer set (`liveQuizOf`). Otherwise the lesson is ticked as usual, the learner's outline
says `marked`, and the admin's lesson carries `quizProblem`, the reason. While it can be
taken, its tick is refused (409).

The form is named only to people the lesson is open to: `CourseProgress.quizzes` maps each
open quiz lesson to its form, and the public outline says only `completeWhen`. The forms
service asks courses before it serves or scores a quiz (`forms.gateQuizzes`, answered by
`courses.quizOpenTo`): a form that completes lessons is fetched and taken only by someone one
of them is open to (a free preview, or one they have whose time has come), and staff. Anyone
else gets 403 ("This quiz opens with its lesson."), so a later lesson's quiz can't be passed
early. A form no lesson completes by is ungated.

The forms service scores each try on the server and tells its `onQuizScored` listeners;
`routes/index.ts` passes a pass to `courses.quizPassed`, which completes every quiz lesson
using that form that the person can open and that has opened. When two lessons share a form,
a pass through the open one completes the later one when it opens and they open it. Scoring,
tries and the answers never reaching the browser are in [Forms](forms).

**Cohorts and students (part B1).** New enrolments, whether they enrol themselves or an admin
enrols them, join the course's enrolling cohort. An enrolment's cohort is always one of its
course's: another course's cohort answers 404. Enrolling by email answers 404 when no account
uses the address. Two cohorts made the enrolling one at once: the second gets 409. Moving a
student and deleting a cohort keep their progress. Removing a student deletes their enrolment
(and an admin's grant with it) but keeps their progress rows, so it's there if they come back.
The admin course carries `withoutCohort`, how many students are in none, and `POST
…/cohorts/{cohortId}/cohortless` moves them all into that cohort (audited as
`course.students_moved`, with how many).

**Emails (part B1, `modules/courses/mail.ts`).** The server ticks `createCourseMail` every five
minutes (`apps/server/src/index.ts`), sending through the account sender as the `course` kind
(`packages/emails/src/templates/course.tsx`), with `subject`, `body`, `url` and `name`:

- a welcome, once per enrolment, within two days of enrolling. When some lessons are timed, it
  says an email follows as each one opens;
- "New lesson open", once per enrolment and opening, for timed lessons that opened after they
  enrolled and in the last two days, and that they haven't started or finished. Lessons that
  open together are one email;
- a nudge after seven quiet days, to someone who hasn't finished: "Pick up <course> where you
  left off", or "Your first lesson in <course> is waiting" for someone (an admin enrolled,
  say) who never started. It goes once per quiet spell (a visit starts a new one), and only
  in the day after the week is up, so switching the emails on doesn't nudge everyone who
  ever went quiet;
- a completion, once, within two days of finishing.

Nobody on the newsletter's suppression list (a bounce or complaint) or who unsubscribed from
it gets any of them. The opening and the nudge are reminders: each carries `unsubscribeUrl`,
a link to `/email/course-reminders?token=…` (an HMAC of the enrolment with
`BETTER_AUTH_SECRET`, `courseReminderToken`) that turns that course's reminders off with no
sign-in, through the public `POST /api/courses/reminders` (`{ token, on }`, 404 for a token
that doesn't check out), and back on from the same page. The welcome and completion are
transactional and always go.

Each kind reads only its window of enrolments, newest first, by an index: welcomes by when
people enrolled, nudges by when the unfinished were last here, completions by when they
finished, and openings by the enrolment or cohort dates that put a timed lesson's opening in
the last two days (at most 2,000 candidates per course per run). Each email is written, then
claimed with an insert on `course_emails`' unique key, with its words, before it's sent, so a
second run or a second server finds the claim and sends nothing. A send the provider was too
busy for (429 or 5xx) or that got no answer, and a claim a crash left unsent for 15 minutes, is
tried again with the same words and the same idempotency key (`course-email-<id>`, so Resend
sends it once), 5 and then 20 minutes later, three tries in all; a refusal (a bad address, say)
fails at once. Someone who's lost the course, or has nothing open to pick
up, is skipped. Staff enrolments and draft courses get none. Each kind takes at most 100 per
run. Without email set up (a provider and `EMAIL_FROM`), nothing is claimed or sent and nothing
breaks (see [Email](email)); the server's start-up warning names the missing settings.

**Certificates (part B2, `modules/courses/certificates.ts`).** A student who has completed
every lesson published now asks for theirs with `POST /api/courses/{slug}/certificate`
(`{ name? }`). Each lesson counts by its `course_progress.first_completed_at`, so unticking one
later doesn't take the certificate back, but a lesson published after they finished holds it
back until they've done that one too (`finishedEvery`; the enrolment's own `first_completed_at`
isn't enough, since it's never cleared). `CourseProgress.everyLessonDone` is the same rule, and
the offer shows by it. The first ask issues it, once per enrolment, with their account's name or
the one they give (400 when neither has one), the course's title, teachers, lessons and minutes
as they are then, and the day they finished: the latest of those first completions. Asking again
with another name changes the name on the same certificate and link. It's refused while the
course gives none (403) or they haven't finished (409, "Finish every lesson to get the
certificate"). Two first asks at once make one certificate (unique on the enrolment): a name
given in the second renames it, as asking again does, so no ask answers with a name it didn't
ask for. A refund or a cancelled plan doesn't touch it: they finished the course. The name can
be changed at any time (see the PRD's open notes).

The id is 16 random bytes in base64url (22 characters), so a link can't be guessed, and nothing
in one leads to another. `GET /api/certificates/{id}` (public, `X-Robots-Tag: noindex`) answers
with what the certificate says, as it was issued, the course's page while it's published, and
the site (its name, and `APP_ORIGIN` as its address); never an email, an account or an
enrolment id. An unknown id and one of the wrong shape both get the same 404. The PDF
(`…/pdf`, A4 landscape) and the image (`…/image`, 1200 pixels wide, the page's share image)
are drawn the way share cards are (`seo/og.ts`): satori lays it out and resvg draws it, and the
PDF is a hand-written one-page document around a JPEG of it, with a link over its foot to the
certificate's page, so no PDF library is needed. The name is never cut short: the longer it
is, the smaller it's set (`nameSize`), wrapping to three lines at the 120 characters allowed;
the course's title wraps the same way. Each file carries an ETag of what it says, worked out
before anything's drawn, so a 304 draws nothing; is cached for five minutes; and is drawn once
per content in memory (the last 100). Drawing one that isn't in memory yet is limited to 30 a
minute per IP address; a file drawn already, and a 304, don't count, so a link shared widely
keeps answering link previews. Removing the student deletes it, and its link then answers 404.

**The completion funnel and revenue (part B2, `modules/courses/funnel.ts`).** `GET
/api/admin/courses/{courseId}/funnel?days=7|30|90` (admins and viewers; another `days` reads as
30, all time when left out) follows the people who enrolled in the window, from the start of
its first UTC day (`windowDays`, as Admin → Analytics counts). Staff enrolments and anyone whose
role is admin or viewer are left out: an admin who opens a free course is enrolled as free, so
it's the role that leaves them out. The steps:

- **Enrolled**: everyone followed;
- **Started**: those who opened a lesson (a last lesson, or any progress);
- one step per published lesson, in order: those who completed it, the first time counting even
  if it was unticked since;
- **Completed**: those who completed every lesson published now, by the same rule (what a
  certificate asks for), so it's never more than the last lesson's step and a lesson added
  later counts against everyone until they've done it.

Each step has its share of those enrolled and `dropped`, how many fewer than the step before.
`dropOff` is the lesson with the biggest drop (the earliest on a tie), with its share of those
who reached the step before; null while no lesson loses anyone. `certificates` counts those
issued to the people followed. Each step also has `stopped`, those whose furthest step it is
(the last published lesson in order they've completed, or Started, Enrolled, or Completed for
those who finished), so the steps' `stopped` add up to those enrolled; and `left`, how many of
them cancelled a subscription the course started or had some of a course order refunded
(PRD 135).

Revenue is only what the product records about the course, the team's own (admins and
viewers) left out (PRD 135):

- `subscriptions`, `trials` and `mrr`: the `paywall_converted` events in the window that are the
  course's, leaving out a paywall's store sales (plan `product`). That's a subscription the
  course's own offer started through the paywall's checkout, written by Stripe's webhook with its
  plan and new monthly revenue, so nothing here calls Stripe. `mrr` is by currency, in the
  smallest unit. A trial adds none until it's paid: one that billing's record shows paid since
  (active at a price after its trial ended, or ended more than a day after it with no payment
  failing since) counts its price now as a month (`monthlyAmount`) and isn't in `trials` any
  more; one whose first payment is failing stays a trial. Which are the course's: since PRD 135
  the paywall's checkout finds the course from the page it's on (the course's page or a
  lesson's, with or without a `/<lang>/` prefix: `courseIdAt` in
  `modules/paywalls/attribution.ts`) and keeps its id in Stripe's metadata (`paywallCourse`),
  and the webhook's event carries it as `course`, with the Stripe subscription's id as
  `subscription`. So a conversion belongs to the course by its id, whatever its address
  becomes, and one since then that doesn't name the course isn't its. One recorded before that
  has neither `course` nor `subscription`, and is matched by the page it started on
  (`legacyAddresses`), with or without a language prefix, while the course had that address:
  its address now since
  it last moved, and each former one (the course's lessons keep their old addresses as
  redirects when it moves, made when it moved) from the move before it, or the course's making,
  until it moved on. So a course made later with a former address, or two courses that had the
  same one at different times, each count only what was recorded there in their own time. A
  course that comes back to an address it had before keeps only its latest stay there, and one
  that moved with no published lesson has no trail of its old address;
- `cancelled`, `renewed` and `unlinked`: of those subscriptions, from billing's own record of
  each (`subscriptions`, written only by the webhook): cancelled, or set to end; renewed at least
  once, when its current period, if paid (or else the one before), started after its first paid
  one (from when the site first heard of it, its first `subscription_changes` row, or the end of
  its trial). A switch of billing period (monthly to yearly, which starts a new period) isn't a
  renewal: after one, it's the period running before the switch, or a period started after it,
  that counts. When a workspace is deleted its subscriptions' rows go with it, so a
  subscription whose row is gone is read from `subscription_changes` instead: cancelled when its
  latest recorded status is, never counted as renewed. `unlinked` counts those recorded before
  the subscription's id was kept, for which neither is known;
- `store`: the course sold on its own in the store (part C1; not in a bundle): its paid orders
  in the window (by when they were paid), how many had some of the course's part refunded, and
  by currency what the course's share came to (`paid`: its lines' share of the order, of what
  was paid less shipping), what of that came back (`refunded`) and `net`. A refund or lost
  chargeback comes off the rest of the order first (once every course in it was taken back, off
  the courses first), then off the courses taken back, then off the others by their share
  (`courseSplit` in `modules/courses/funnel.ts`), so the courses in an order add up to what
  `orderSplit` in `modules/analytics/mrr.ts` gives them in Admin → Analytics → Revenue: it
  says what the order's courses were paid and what came back (`coursesPaid`,
  `coursesRefunded`), and `courseSplit` shares that out. The query starts from the course's own
  order lines, so a paywall's store sale doesn't need to name the course;
- `students`: how the people followed got in (plan, free, email, admin, and purchase, which
  counts a store order's enrolments: a bundle's, and the course bought alone).

A plan's revenue isn't split across the courses it includes, and neither is a bundle's. Refunds
of a subscription's invoices aren't tied to the course (an invoice doesn't say which
subscription it paid), so they're not subtracted here; they're in Admin → Analytics → Revenue.
The subscriptions and sales are those started in the window, with their cancellations and
refunds whenever they came; the funnel also reads those of the people who enrolled in the
window, whenever they bought, for who left (a union of the two, so each uses its index). A
payment plan's order (PRD 126) is one sale, on the day it was
first paid, for what its order says was paid so far, less what came back; Admin → Analytics →
Revenue counts each of its payments in its own month instead, so the two differ for payment
plans. The Analytics tab says what's counted under the numbers.

**The revenue CSV (PRD 135).** `GET /api/admin/courses/{courseId}/funnel/export?days=` (admins
and viewers, like the funnel; signed out 401, anyone else 403; listed in `csvExports.content`,
so the read-only demo downloads it) is the same revenue row by row, oldest first:
`date,kind,plan_or_product,amount,currency,lesson_reached`. A row for each subscription started
(`subscription`, or `trial`), each cancellation of one, each store sale and each refund of one;
the date in UTC (a refund's is the order's latest refund); the amount in the currency's units
(19.00) and never negative, the kind saying which way it went: a subscription's and a
cancellation's is its monthly revenue, a sale's the course's share, a refund's what came back
of it. A subscription's plan is named as Admin → Analytics → Revenue names it (`planName`). `lesson_reached` is how far the buyer got in the course (the furthest step's label, `Not
enrolled`, or empty when the conversion names no one). No names, emails or account ids. The
file is `course-revenue-<slug>[-<days>d].csv`.

**Translations (part C2, `modules/courses/translations.ts`).** A course's words are fields
with stable keys (`courseTextFields`: `title`, `outcomes.0`, `faq.1.answer`, `module.<id>`,
`lesson.<id>`), so editing one field of the course leaves the others' translations alone.
Saving writes the draft and the original each field was translated from; publishing copies the
draft to `published`. A field whose original changed since is `outdated` ("Original changed")
and keeps showing its translation until it's redone. `translateCourse` lays a translation over
the `PublicCourse` (an empty field stays in the default language). `coursePages` reads the
language from the address (`splitLanguage`): a course page without a published translation is
404 there, the list shows translated cards in the language, and a lesson page's language (its
page translation, PRD 54) localises its course. The system page (Course or Course list) shows
in the language where it's translated and in the default where it isn't (`orDefault`), so
translating the course doesn't need the page translated first. `SiteCourse.words` carries the
language's `course_words`; the blocks and the player read them through `courseWords`, English
for any word left empty. Agents translate through `get_course_text` and
`save_course_translation` (below); the server calls no model.

**Imports (part C2, `modules/courses/imports.ts`).** `parseCourseFile` and `parseStudentFile`
read a platform's export by its column names (several names per field, so a sheet laid out by
hand works too; see PRD 99's part C2 notes for the columns). A lesson's text is converted from
HTML to Markdown with scripts, styles and unsafe links dropped; a YouTube, Vimeo or Loom link
becomes the lesson's Video embed, and any other video link (Wistia, Kajabi's own) is kept as a
link in its text, since only those three play in a lesson. A course file is applied in one
transaction: the course (new: a draft, closed until its access is set, with "Imported from
Kajabi." as its summary), its modules and lessons, each lesson's page in the course's folder,
published if the course is new and a draft if it's already on the site. Each row's `origin`
makes a re-run add only what's missing, and a row it can't use is skipped and reported.

A student file is checked the same way, then queued: `course_imports` with a row per person in
`course_import_rows`. Up to 200 rows run in the request; a larger file answers at once as
`queued`, and the worker works it a hundred rows at a time, started by the request and by the
server's minute tick (`createCourseImports(...).tick()`, `apps/server/src/index.ts`). A worker
holds an import with `for update skip locked` and `locked_at`, so two servers never run the same
one, and one a restart cut short is picked up after five minutes. Each row: the account, found
by address or made with Better Auth's `auth.api.createUser` (a name and address, no password;
they sign in with a sign-in link or set one with Forgot password); the enrolment (`import`,
with the file's enrolment date); and the lessons they'd finished, by title where the file names
them, else the first share of the course's lessons their percentage covers, with the course
completed when they'd finished it. Unique keys (enrolment per person and course, progress per
person and lesson) make a re-run add nothing twice, and never take progress back. A row that
fails is reported with its line and why; its name and address are cleared either way. The
import's audit entry (`course.imported`) records its counts, never the file, and nothing logs a
row's contents.

Imported students hear nothing on their own: the course emails skip an `import` enrolment's
welcome, and its reminders until they've opened a lesson here. Ticking **Invite them by email**
writes one `invite` row per new enrolment in `course_emails` ("<course> has moved", with a
sign-in link back to the course), sent by the course emails' retries with the same
suppression list and unsubscribes, once per enrolment (its unique key), and only to someone
imported who hasn't opened a lesson yet. Invitations need the course published and email
set up (`RESEND_API_KEY` and `EMAIL_FROM`; 400 otherwise, and the import screen says "Email
isn't set up on the server, so no invitations can go."). Note that Better Auth's
`user.signed_up` event fires for each account an import makes, so a welcome email set up on it
goes to imported people too.

The read-only demo viewer is refused every import (the dry run included: it reads people by
address) by the app's read-only rule (403), and `check_course_import` has `viewers: false`.
Student addresses leave the import module in one place, `studentLabel`, for the dry run's
sample, and it masks them for a read-only account all the same (`check(input, privacy)`, from
`privacyOf` in the route and `privacyFor` in the tool; PRD 114). An import's report never holds
an address: a student's row reads "Line 12", and its name and address are cleared once it's
done.

**Learner routes** (`modules/courses/routes.ts`), each answering only the signed-in person:

- `GET /api/courses/{slug}/progress`: the offer's state, completed lessons, video places,
  where to resume, their certificate and `everyLessonDone`. A read-only account (the shared
  demo, PRD 106) gets what someone signed out gets: it can't keep progress, so the player
  offers no save the read-only rule would refuse;
- `POST /api/courses/lessons/{lessonId}/open`: enrols someone who can take the course, once,
  and keeps the lesson as where they are;
- `PUT /api/courses/lessons/{lessonId}/progress`: `{ seconds }` and/or `{ complete }`.
  Completing the last lesson marks the course completed; unticking a lesson after that clears
  it until every lesson is done again;
- `POST /api/courses/{slug}/join`: free with email. An account whose address isn't verified
  gets `verify` (nothing is sent; the offer sends Better Auth's verification email, whose link
  comes back to the lesson). A confirmed address is in; otherwise the audience's double opt-in
  sends the email.

Enrolling, completing a lesson and completing a course send `course.enrolled`,
`course.lesson_completed` and `course.completed` to analytics, each the first time only:
unticking and ticking again sends nothing new.

**Admin routes**, all behind `requireAdmin` (a viewer reads and gets 403 on a write), with the
passkey step-up and the audit log (`course.created`, `course.updated`, `course.deleted`,
`course.outline_updated`, `course.lesson_added`, `course.lesson_updated`,
`course.lesson_deleted`, `course.pages_added`): `GET`/`POST /api/admin/courses`,
`GET`/`PUT`/`DELETE /api/admin/courses/{courseId}`, `PUT …/outline`, `POST …/lessons`,
`PUT`/`DELETE …/lessons/{lessonId}`, `GET /api/admin/lesson-pages/{pageId}` (the editor's
Lesson section) and `POST /api/admin/course-pages`. Part B1 adds `GET …/students`
(`?q=&cohort=<id>|none`), `POST …/students` (enrol by email), `PUT`/`DELETE
…/students/{enrolmentId}` (move to a cohort, remove), `POST …/cohorts`, `PUT`/`DELETE
…/cohorts/{cohortId}` and `POST …/cohorts/{cohortId}/cohortless` (everyone in no cohort into
this one), audited as `course.student_enrolled`, `course.student_updated`,
`course.student_removed`, `course.cohort_created`, `course.cohort_updated`,
`course.cohort_deleted` and `course.students_moved`. Every course's students download from
`GET /api/admin/exports/students` (PRD 134, `modules/site-export/`, admins only, not audited:
see [Admin panel](admin-panel)). Part B2 adds `GET …/funnel` (above);
turning certificates on or off is a course save, audited as `course.updated`. The outline save carries each module's `release`, and a lesson save
its `release`, `completeWhen`, `quizFormId` and `chapters` (PRD 128). Saves send `baseUpdatedAt` and get 409 when someone else saved first. The Outline tab sends its own writes one after another, each with the
copy the last one left, so quick moves in a row aren't taken for someone else's change. Part C2
adds `GET …/translations` (the site's other languages and each translation's state), `GET`,
`PUT` and `DELETE …/translations/{language}`, `POST …/translations/{language}/publish` and
`…/unpublish`, `GET`/`PUT /api/admin/course-words/{language}`, audited as
`course.translation_saved`, `course.translation_published`, `course.translation_unpublished`,
`course.translation_deleted` and `course.words_saved`; and `POST
/api/admin/course-imports/check` (the dry run, which writes nothing: no step-up, no audit),
`POST /api/admin/course-imports` (audited as `course.imported`), `GET
/api/admin/course-imports` (the last 20) and `GET /api/admin/course-imports/{importId}` (the
report, polled while it runs). The import POSTs take a file of up to 6 MB, past the app's 1 MB
body limit (`isCourseImportUpload`).

**The site.** The site template's Course page (`courses/course`) and Course list page
(`courses/list`) are designed once in the editor. Their blocks are in
`apps/web/src/features/courses/blocks.tsx`: Course hero, Outcomes, Syllabus, What's included,
Teacher, FAQ, Offer and Course list. The renderer passes the course as `SiteContext.course`.
Since PRD 156 (part C1) the Course page's layers can also use the course's fields
(`{course.title}`, `{course.price}`, `{course.lessons}`, `{course.instructor}`, the cover, the
enrol link and so on), and Insert → **Course** has Lessons, Enrol box, Price and Instructor;
the editor's **Previewing** bar draws the page with any course, drafts too for an admin (a
content editor gets the published ones, the demo viewer the sample). A draft course's page
and its lessons fill in only for an admin, and a free course's page carries no sale. The template's Course page is built from them: see
[Site editor](site-editor).
Courses are in the sitemap, llms files and site search (`sources.ts`); a locked lesson is
noindex, and a draft course's lessons are kept out of site search and the public
`list_site_pages` agent tool too. The Course page can be A/B tested (part B2): a test on it runs
on the pages of the courses drawn with it (since part C2 of PRD 156, see Several designs); see
[Experiments](experiments). "certificates" is a reserved first
segment, for `/certificates/<id>`.

### Several designs (PRD 156, part C2)

A site can have several Course page designs, and each course picks one: a big cover for one, a
long sales letter for another. It's the store's mechanism (part A2, see
[Store](store#several-designs-prd-156-part-a2)) with `course` added as a source, not a copy: a
**design is a page** with no address of its own, edited in the page editor with the course's
fields and the Previewing bar. The Course page (`courses/course`) is the first design; the
others live under it (`courses/course/<name>`). `isCoursePageSlug` covers them, so
`pageHasAddress` gives none an address, and `lessonAddress` never reads one as a lesson
(`course` and `list` are reserved course addresses). The editor's fields and Previewing bar
follow `designSourceOf`.

- **Which design a page shows.** `courses.design_id` (null for Default, ON DELETE SET NULL,
  migration `0179_course-designs.sql`) and `site_settings.design_defaults.course`. The pages
  API's hook (`coursePages`) answers `/courses/<slug>` with `courses.designs.pageFor(slug)`:
  the course's own design while it's published, else the courses' default while it's
  published, else the Course page, in one query alongside the course's sale, so the page is
  server-rendered with it. `/courses` and the lessons never read designs. The sitemap and
  search list each course whose page is live as it's drawn (`catalogue`'s `paged`, from the
  shared `withLivePage` in `pages/designs.ts`): one on its own published design is listed
  while the default isn't live, carrying its winning design's `noindex`, password and
  leave-out-of-search settings. A split test of a course page runs on the courses drawn with
  it; unlike a product, a course isn't held to the tested page during one, so the course's
  Page design card says choosing another design, or another default, takes the course out of
  it (`inPageTest` on the admin course: a page test of it running or paused), shown alongside
  the draft-design hint when both apply.
- **Admin → Courses → Designs** (`/admin/courses?tab=designs`, the **Courses** / **Designs**
  switch on the list): the same Designs tab as the store and events, each design drawn live
  with the newest course (`GET /api/admin/course-pages/preview`; the demo viewer gets the
  sample), Default and Draft badges, how many use it, **New design**, **Duplicate**,
  **Rename**, **Set as default** and **Delete**, which names the courses moving to the default
  (a draft course's status beside it). The default and the Course page can't be deleted.
- **The Page design card** on a course's Details tab: the design drawn with this course, a
  select with **Default (<the default's name>)** first, **Edit design** (`?course=<slug>`),
  **Preview** and **All designs**. A choice saves at once, on its own, not with the details,
  and doesn't change the course's `updatedAt`.
- **Locks, copies and deletes** are the store's (`modules/pages/designs.ts`): the courses, then
  the design's page, then `site_settings`. Admin → Pages won't delete or duplicate a design,
  and says to use Courses → Designs; it still won't delete the Course or Course list page.

Routes, for admins; the demo viewer reads them, with the courses' titles masked, and changes
nothing; content editors have none of them: `GET` and `POST /api/admin/course-designs`, `POST
…/{designId}/duplicate`, `PATCH …/{designId}` `{ title }`, `PUT …/{designId}/default`, `DELETE
…/{designId}` (`{ moved }`), and `PUT /api/admin/courses/{courseId}/design` `{ designId |
null }`. Each is audited (`course.design_created`, `…_duplicated`, `…_renamed`,
`…_default_set`, `…_deleted`, `course.design_chosen`). The agent tools `list_course_designs`
(read) and `choose_course_design` (write, by the course's id or address and the design's id or
name, or `default`; off until an admin turns it on) do what the card does.

**The player** (`apps/web/src/features/courses/player.tsx`) wraps a lesson's page:

- on a computer, the syllabus is a sticky rail with module progress and ticks, and the frame
  has the course title, "3 of 10 lessons", previous, next and Mark complete. Keys: ← and →, M
  to mark complete, S for the syllabus;
- on a phone, a bottom bar (previous, Mark complete or Next, the syllabus as a full-height
  sheet) hides while scrolling down and comes back on scrolling up;
- its sides are the site's at each width: 80px, 40px below 1120px and 24px below 700px
  (`courses.css`). The player isn't inside the page container that sets the site's steps,
  and a container there would hold the fixed bottom bar, so it steps `--gutter` with the
  window's width instead;
- a video's place is saved every ten seconds and on leaving, and 90% watched completes the
  lesson (a muted clip, which loops on its own, is never counted). Writes show at once and are retried. The next lesson is prefetched when idle and on
  hover. Coming back to the tab reads the place again: when it moved by five seconds or more on
  another device while this one sat paused, the video goes there and says so ("Picked up where
  you left off, at 6:40.");
- under the lesson's video, the controls (PRD 128, `deck.tsx`): back 15 seconds, play or pause,
  forward 15, the time, the speed (0.75× to 2×, kept in this browser for every lesson,
  `lessonSpeed` in the UI store) and Listen, with the chapters below them, each a link to
  `?t=<seconds>` that jumps there. Keys: K plays or pauses, J and L skip 15 seconds, < and >
  step the speed. A lesson opened with `?t=135` or `?t=2m15s` starts there, for visitors too;
- Listen plays a library video's own files in an `<audio>`, from the same second at the same
  speed, so it keeps going with the screen off. The Media Session API puts the lesson, course
  and poster on the lock screen with play, pause, 15-second skips, seeking, and the previous and
  next chapter as its tracks. A library video playing as video gets the same lock-screen
  controls while it plays;
- finishing the last lesson shows the completion screen with the course's follow-up, and the
  certificate's name field and button on a course that gives them (`certificate-offer.tsx`);
- a lesson that hasn't opened shows a clock and "Opens on …" in the syllabus, and in its place
  (`sealed.tsx`), in the browser's time zone; while progress loads it says it's checking. A
  quiz lesson shows its quiz form under the lesson (`lesson-quiz.tsx`, the form from
  `CourseProgress.quizzes`) and no Mark complete; a pass reads progress again and ticks it.

**The lesson's video** (`apps/web/src/features/site/kit/lesson-media.ts`). The player provides
`LessonMediaContext` around a lesson's page; the page's first Video block that plays a library
video, YouTube or Vimeo (not a muted clip) claims it through `useLessonVideo`, by `useId`, so
the server and the browser pick the same block and the chapters are in the first HTML. The
blocks stay the site's and know nothing of courses. A YouTube or Vimeo video is driven by
messages to its player (`EmbedMedia`, with `enablejsapi=1` and the page's `origin` for
YouTube), with no script of theirs on the page: it reads like a media element and sends the
same events on the block's element, where the player's capture listeners keep the place as for
a library video. A press before the video starts loads it at the right second (the saved place,
a chapter or `?t=`: `start` in the context). YouTube and Vimeo have no Listen and no lock
screen, since their sound can't be played apart from their frame; a Vimeo video whose owner
turned speed off stays at 1×. Loom videos get no controls. The same video also plays through
the site's player and is measured like any other Video block ([Video analytics](video-analytics),
PRD 132): its own controls sit on the video and the lesson's under it, and a key the site's
player takes (K over the video) isn't taken again by the lesson's.

**Saved for offline (PRD 137,** `apps/web/src/features/offline/`**).** The server says what may
be saved: `GET /api/courses/{slug}/offline?module=` (signed in, `private, no-store`, 403 for
the read-only demo account or anyone the course isn't open to, 404 for an unknown module)
answers `offlineLessonsOf` (contracts' `offline-courses.ts`): every lesson in the course or
module except those in `CourseProgress.opensAt` (timed, listed apart in `timed`), each with its
page's `publishedAt` as its version and its quiz's form for a quiz lesson, plus
`outlineVersion`, a hash of the outline. It never lists more than the player could open: the
same `progressOf` decides. `save.ts` then fetches each lesson through the pages API, which
seals what they can't open (`sealedPage` drops a sealed copy), and `files.ts`'s
`offlineCopyOf` makes the copy: experiments, audiences, overlays and custom code left out, each
library image at its one size, each library video as its MP4 with poster and captions, and the
files on the site the copy points at (pictures, documents, captions, audio). Sizes come from
HEAD requests; `navigator.storage.estimate()` gives what's free, and a save over 90% of it
(`offlineSpaceShare`) is refused. Saving calls `navigator.storage.persist()` and puts the
copies (under the pages API's address), the course's progress, quiz forms, files, the app's
own files and `/index.html` in the `offline-courses` cache, and the save (its lessons, files,
size, versions, user id and build) in the `offline-courses` IndexedDB's `saves` store, then
tells the worker (`offline-saved`). A lesson's text is never kept anywhere else. Ticks, places
and quiz tries made offline go in the `queue` store (`queue.ts`: one progress entry per lesson,
the newest values winning; each quiz try its own, with its `attempt` id), shown in the player
with `withWaiting`, and sent by `sync.ts` in order, one tab at a time (a Web Lock), only for
the member who made them: an answer this build can't read counts as sent, 401 stops, 408, 429,
5xx and no connection retry later, and any other refusal drops the entry with a toast. The
server counts a lesson's first completion once and returns a quiz try's first mark for the
same `attempt`, so a resend changes nothing. `host.tsx` (`OfflineHost`, from the router's root)
sends the queue and checks saves due (six hours, `offlineRefreshMs`) whenever the session is
known and the connection is up (it asks for the session again on `online`, since a page opened
offline never loaded it): `refreshSave` re-fetches lessons whose version changed, adds new
ones, drops closed ones, and removes the whole save on a 403 or 404. Signing out or in calls
`forgetUnlessOwner`: saves and the queue stay only when they're all the one member's who's
signed in now.

**JSON-LD** (`packages/contracts/src/seo.ts`). A lesson's page carries its first video as a
`VideoObject` (`embedVideoStructuredData` for YouTube and Vimeo, with the thumbnail, the
lesson's publish date and the player's address; `videoStructuredData` for a library video),
and its chapters as `hasPart` clips, each with its start, end and `?t=` address. Another video
on the page has no clips, and a lesson with no publish date gives no YouTube or Vimeo
`VideoObject`.

**The sample course**, "Zero to One Growth for Challenger Brands"
(`packages/contracts/src/site-template/course.ts`): three modules, the first a free preview and
the rest included with Pro. Its ids start with `sample_`. `installSampleCourse` adds it with
the template, and the site patch and `site-reset` add it to a site with no courses; a second
run adds nothing, and nor does a run after an admin deleted it. `removeSampleCourse` deletes it
and its lesson pages. It gives certificates. The template's home page shows it under the Teach
band (PRD 106) with "Start the free lesson", the first lesson's address (`freeLessonPath`), and a
"Built with" mark; the site header has a Courses link, and the courses' feature page has the
same lesson as its Try it here.

Each sample lesson opens with a Video block for its own clip (part B2), `course-<lesson>`
(`sampleLessonClip`), with the lesson's poster, the free lesson below included;
every lesson has `narration`, three to five short lines in `course-copy.ts`. Until the clip is recorded and published, the site shows the
poster in the clip's place (the editor shows where the clip goes and how to record it). The
recipes are `lessonRecipes` in `apps/web/tests/demos/recipes/lessons.ts`, apart from the feature
catalogue's: each opens the lesson as an admin, scrolls through it and shows its narration as
the captions. The recorder's staging (`scripts/demos-stage.ts`) installs the sample course, so `pnpm demos:record course-<lesson>`
records one and `pnpm demos:publish` publishes it. There's no voice yet: the recorder makes no
sound, so the narration is the captions until a voice is added. Sites installed before part B2
keep their lessons as they were (the template only adds the course where there's none), so
they get neither the clip blocks nor certificates turned on, apart from the free lesson.

**The free lesson**. The first lesson, "Pick the customer you can win first", is the free lesson
visitors land on from "Start the free lesson", so it teaches like the others: its own clip's
place (`course-pick-the-customer-first`, the poster until it's recorded), no chapters, and a
recipe in `lessonRecipes` like every lesson's, so the clip can be recorded with a voice later.
Its text works the scoring exercise through for two made-up businesses: the oat milk brand's
five segments scored and totalled, with why the top total still isn't the answer on its own,
and a shorter table for the booking software team the course meets again in module two. The
oat milk table is also a picture of it in a spreadsheet, `/site/course-scoring-sheet.webp` in
`apps/web/public/site/`, drawn from the copy with Playwright by
`apps/web/tests/demos/scoring-sheet.ts` (`pnpm --filter @repo/web exec tsx
tests/demos/scoring-sheet.ts`): draw it again after changing a score. Each total must be the
sum of its row, which `lesson-clips.test.ts` checks.

From PRD 128 the lesson played the courses feature's clip (`demo: "courses"`) as "A quick tour
of the course", with five chapters about the course page, so a visitor who'd just left the
course page got a 16-second recording of it. The tour now plays only on the courses feature
page, which already showed it. The course page couldn't cheaply take it as a trailer: it's one
layout for every course, with no video of a course's own to put there, and the chapters, `?t=`
links and `VideoObject` parts belong to the lesson player. Any lesson whose Video block plays a
library video gets them, the free lesson's own clip included once it's recorded and given
chapters.

A site that had the sample course before gets the free lesson from the site patch
(`updateSampleFreeLesson` in `modules/courses/samples.ts`), once (an audit entry
`course.sample_free_lesson_updated` by the site patch, "Gave the sample course's free lesson its
worked examples"), and only where the lesson is as the template or PRD 128's step left it: in
the sample course at its address, a free preview with no chapters or the tour's five,
published, never saved since (its updated time is still its created time, or the time of PRD
128's `course.sample_lesson_video_added` entry with nobody as the editor, and no agent draft)
and with nothing waiting on it (a test, audience rules, translations or a scheduled change). It
sets the page's content and published content to the template's, keeping the old copy as a
version, clears the chapters and sets the minutes from 8 to the template's, unless an admin
changed them. A lesson that's the template's already is left alone. The patch prints one line:
what it gives the lesson, or why it left it alone; `--skip free-lesson` leaves it be. A run that
adds the whole course has given it the new lesson already and prints no line for it. PRD 128's
own step (`installSampleLessonVideo`) is gone: this one covers the sites it never reached too.

**Agent tools** (`modules/agent-tools/course-tools.ts`): `get_course` (outline and settings,
with each module's and lesson's timer in words, how each lesson is completed and the course's
cohorts), `create_course` (a draft course with its modules, each a title or `{ title, release
}`) and `add_lesson`, which creates the lesson's page as a draft for the page tools to write,
with an optional `release`, `completeWhen` and `quizFormId` (a form with Quiz on). Agents get
a date rule as its ISO time and each lesson's `quizProblem`. Agents draft; publishing a lesson
is the admin's choice in the editor, and cohorts and students stay in Admin → Courses. Part B2
adds `course_funnel` (read only): the Analytics tab's funnel, revenue and certificates for a
course by id or slug, with `days`, and a link to the tab; since PRD 135 with each step's
`stopped` and `left`, the revenue's `cancelled`, `renewed`, `unlinked` and `store`, and the
revenue CSV's address (`course.csv`). Part C2 adds `get_course_text` (read only: a course's
fields in a language, with the translation so far, what's outdated and `baseUpdatedAt`) and
`save_course_translation` (writes the draft only, off until an admin turns it on; a person
publishes), and `check_course_import`, the import's dry run (reads only, but not for the demo
viewer: `viewers: false`). Importing itself stays a person's step in Admin → Courses → Import.
PRD 128 adds `set_lesson_chapters` (admin, off until turned on): a lesson's chapters by course
and lesson id, each start in seconds or as "2:15" or "1:02:03"; an empty list removes them.
It's audited as `course.lesson_updated` with the number of chapters.

## Where it lives

- `apps/server/src/modules/courses/`:
  - `service.ts`: the courses service coordinator and public re-export barrel composing focused
    sub-modules: `shared.ts` (types, pure helpers, quiz checks and runtime helpers), `access.ts`
    (`courseGrants`, `courseClocks`, `viewerOf` and `courseOrderGrants`), `sample-install.ts`
    (`installSampleCourse` and `removeSampleCourse`), `public.ts` (published outlines, public/site
    views, redirects, catalogue, page editor previews and funnel/revenue CSV wrappers),
    `cohorts.ts` (cohorts CRUD, cohortless migration and the Students tab), `catalog.ts` (admin
    course list/CRUD, outline saves and `installSample`), `lessons.ts` (lesson CRUD, quiz form
    validation and `pageLesson`), `progress.ts` (learner progress, lesson timing/access checks,
    offline plans and certificates), and `learner.ts` (opening lessons, saving progress, quiz pass
    listener/gate, email-gated join and reminder toggles).
  - Sibling feature modules: `locks.ts` (server-side lesson sealing), `designs.ts` (per-course
    designs), `certificates.ts` (certificate public view/PDF/image), `funnel.ts` (completion funnel
    and revenue queries), `mail.ts` (course reminder/opening emails), `imports.ts` and
    `import-routes.ts` (Kajabi/Teachable imports), `translations.ts` and `translation-routes.ts`
    (course translations), `samples.ts` (`updateSampleFreeLesson`), `sources.ts`, and `routes.ts`.
- `apps/server/src/modules/agent-tools/course-tools.ts`, `packages/contracts/src/courses*.ts`,
  `packages/db/src/schema/courses.ts`, and `apps/web/src/features/courses/` (with the admin course
  editor in `admin/course.tsx` composing `course-shared.tsx`, `course-details.tsx`,
  `course-outline.tsx`, and `course-access.tsx`).

**Tests**: `apps/server/tests/integration/courses.test.ts` (access, sealing, enrolment,
progress, the outline, partial saves, the sample course),
`apps/server/tests/integration/courses-run-themselves.test.ts` (part B1: a timed lesson sealed
in the API and the server render and opening on time, cohort-timed lessons opening by cohort
or from enrolment, cohorts and the Students routes with their 403s, a failed and a passed
quiz, and the emails sent once across two servers),
`apps/server/tests/integration/course-quizzes-and-reminders.test.ts` (a hidden question
counted wrong, the daily cap and timer skipped for quiz tries but not their limit, the
per-person rate limit or the bot check, 409 out of tries, two tries at once, answers after a
pass or the last try, a quiz fetched and taken only through an open lesson, a non-quiz form
refused and a broken quiz falling back to the tick, module and date rules, a completed lesson
staying open, moving everyone in no cohort, suppressed, unsubscribed and opted-out addresses,
the reminders link, openings skipping started lessons, retries and pruning),
`apps/server/tests/unit/courses-run-themselves.test.ts` (release rules, calendar days in a
zone, quiz scoring, retryable failures, the reminders token and the course email's template),
`apps/server/tests/integration/course-certificates-funnel.test.ts` (part B2: certificates on
and off, issued once and renamed on the same link, refused unfinished, the public view leaking
nothing private, the PDF, image and ETag, unknown and malformed links, the funnel's steps,
drop-off, window and team left out, revenue by currency and window, `course_funnel` matching
the route and writing nothing, a removed student's certificate gone, and a test on the Course
page converting on enrolment), `apps/server/tests/integration/course-revenue.test.ts` (PRD 135:
the course's id in a paywall checkout's metadata from a lesson in French and none for a
course that doesn't exist, the webhook's stored `paywall_converted` keeping `course`,
`subscription` and `trial`, a paywall's store sale not naming the course, then after the
course moves to a new address: matching by id, and from before the id was kept by its old
address in Spanish and its page with no language, each only while the course had it; the
team's, another course's, a store sale's, another page's and a later one's that didn't name
the course left out; store sales by currency less refunds, the course's share
of an order with a mug and shipping, the team's and a bundle's orders left out; a cancellation
after a renewal, a renewal, a failed renewal and a switch to yearly not counted, a trial paid
since at its price, a deleted workspace's cancellation, a full and a partial refund; each
step's stopped and left; the window; the CSV for an admin and a viewer, 401 signed out, 403 for
anyone else, 404 for no course, with no name, email or account in it; `course_funnel` matching
the route; two courses that had one address at different times each keeping their own; and two
courses in one order sharing its refund, with and without a mug, adding up to Admin's Revenue),
`apps/server/tests/unit/course-revenue.test.ts` (a course's share of an order with other
courses against `orderSplit`, a course taken back, rounding, and renewals with a switch of
billing period),
`apps/server/tests/unit/paywalls.test.ts` (the course found from a page or lesson in any
language, and the address pattern for older conversions),
`apps/web/tests/course-analytics.test.tsx` (the Analytics tab's stopped and left beside each
step, cancellations, renewals, store sales and refunds, and Download CSV for the viewer),
`apps/web/tests/demos/lesson-clips.test.ts` (each sample lesson's clip, narration and recipe,
and the free lesson's worked examples)
and `apps/web/tests/e2e/courses.spec.ts` (a sealed lesson's offer, marking a lesson complete,
the admin's outline and an access-only save, a timed lesson's "Opens on", a quiz lesson's
refused try, fail and pass, and timing a lesson, moving everyone in no cohort and the Students
tab on a phone; part B2: getting a certificate from the completion screen and its page, a
certificate's link on its own and an unknown one, and turning certificates on and reading the
funnel by window). A store bundle's course (opened on payment with a `bundle` enrolment, closed
by a refund or cancel while an admin's enrolment keeps another course open, and a course in a
bundle refused deletion) is covered by `apps/server/tests/integration/store-bundles.test.ts`.
A course sold alone (part C1) is covered by
`apps/server/tests/integration/store-course-sales.test.ts` (putting it on sale, admins only and
audited, the one price edited from either side, a bundle refusing its product, a signed-out
checkout refused, opening on payment once however often Stripe sends it, a partial refund
keeping it unless the admin picks it, a full refund closing it while Pro or a bundle still opens
it, and the affiliate's commission) and `apps/web/tests/e2e/course-sales.spec.ts` (Buy in the
offer signed out and signed in, the product page's Enrolled and Continue and its sign-in note,
and putting it on sale from the Access tab, on a computer and a phone).
Part C2 is covered by `apps/server/tests/unit/course-import.test.ts` (the CSV reader, lengths,
percentages, dates and addresses, HTML to Markdown, both platforms' course and student files
from the hand-made fixtures in `apps/server/tests/fixtures/course-import/` with their bad rows,
a list of video links, a missing column, an imported lesson's content, and the translation and
word helpers), `apps/server/tests/integration/course-import.test.ts` (the demo viewer refused
the dry run, the import and the agent tool, members and visitors refused, a dry run writing
nothing, a course import and its re-run adding nothing, a lesson added to a published course as
a draft, a student import matching its dry run with accounts made without a password, dates and
progress carried and a bad row reported without its address, a re-run adding nothing, a large
file worked by the tick, invitations sent once and to nobody else, and a course served in a
second language with its words, 404 before it's published and after it's unpublished) and
`apps/web/tests/e2e/course-import.spec.ts` (a dry run, import and report; a student file's
course and Invite box; translating and publishing from the Translations tab; a lesson's player
in French; each on a computer and at 390px wide).
PRD 128 is covered by `apps/server/tests/unit/lesson-player.test.ts` (chapter lines read,
written and refused, sorting, the chapter playing, `?t=` starts, the players' addresses with
their message API, and a lesson's YouTube and library videos in JSON-LD with their clips),
`apps/server/tests/integration/courses.test.ts` (chapters saved by an admin and shown on the
public lesson, refused when two share a second, untitled or negative, and by
`set_lesson_chapters`, off until turned on, with its audit; the site patch giving an old site's
untouched free lesson its worked examples once, as the template or PRD 128's step left it, with
its version, cleared chapters, minutes and audit, and leaving one that's edited, no longer a
free preview or has chapters of its own alone) and
`apps/web/tests/e2e/lesson-player.spec.ts` (a library lesson's speed, skips, chapters, keys,
Listen and lock-screen buttons; a place moved on another device; a YouTube lesson at `?t=` and
its commands; the sample course's free lesson playing its own clip once recorded, with the
clip's poster, its controls and the chapters an admin gives it; on a computer and a phone, with
44px targets). The free lesson's own clip, no chapters and no feature clip, its worked examples'
totals and its picture are checked in `apps/web/tests/demos/lesson-clips.test.ts`, and its
JSON-LD before and after its clip is recorded in the unit test.
PRD 137 is covered by `apps/server/tests/integration/course-offline.test.ts` (no plan for a
draft course; 401 signed out, 403 for someone without the course and for the read-only demo
account; for a student, the lessons open now in order, the timed one apart with its date and a
draft lesson in neither, never cached; each lesson's version, and what the pages API then gives
a save: the listed lessons whole, the timed one sealed; one module alone and a 404 for one the
course doesn't have; a republished lesson's version and a renamed one's outline moving; and 403
once their enrolment ends), `apps/web/tests/offline-courses.test.ts` (which lessons may be saved,
the outline's hash, what a copy keeps and leaves out, a sealed page, the app's own files, the
queue's joins, the server's answers, no connection told from an answer, and the progress shown
with what's waiting) and `apps/web/tests/e2e/offline-courses.spec.ts` (Chromium: save a course
with its videos, go offline, open a saved lesson marked Saved, a saved video's byte range from
the worker, finish it offline and see it sent once back online, then remove it from
`/account/offline`).
