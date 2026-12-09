# PRD 99: Courses

## Goal

The user, 2026-12-01: "The starter becomes the platform a founder or expert uses to publish,
teach, sell and build a community. It runs on code and a Stripe account they own, and no platform
takes a cut."

Courses are the step of the ladder that makes the most money for a creator, and the one Kajabi,
Teachable and Podia charge most for. A course here is built from the things the starter already
does well:
- each lesson is a page made in the editor, with every block, the Video block and forms;
- access uses the paywall's server-side locks, so nothing leaks to HTML, search or crawlers;
- sales go through the store's checkout and Stripe account;
- analytics are measured to real revenue, with A/B tests, affiliates, translations and agent tools.

The bar is classy:
- The course looks like the site, not a bolted-on course theme.
- On a phone, the player feels at least as good as the best course player.
- There is never fake social proof: no invented enrolment counts, ratings or "students love it".

## Market gaps this aims at

(From the creator platforms section of `docs/MARKET.md`, 2026-12-01.)

- **Lessons are fixed templates everywhere.** Every Skool community looks alike. Lessons built as
  pages, in the site's own styles, are our clearest difference.
- **No completion funnel is tied to revenue.** No platform links where students drop off to
  refunds or renewals. Ours does: drop-off lesson, refunds and plan cancellations side by side.
- **Credentials are thin or paywalled.**
  - Skool has no quizzes or certificates.
  - Circle has no native certificates.
  - Podia's quizzes are multiple choice only.
  - Teachable keeps certificates for its $139 plan.
  Ours come with the product.
- **Drip is rigid.** Skool can't start a cohort on a date, and Kajabi only added drip by date in
  2026. We release by days after enrolment, on a date, or from a cohort's start date.
- **Offline viewing** only works on Udemy and Teachable. The installed app (PRD 102 part D) aims to
  match it.
- **The mobile bar to match:** resume at the same second on any device; mark complete at 90%
  watched; speed, captions, chapters and 10-second skips; one-handed navigation. Udemy is rated
  4.7 on the App Store, the player to beat.

## Locked decisions

### Shape

- A **course** has a title, slug, summary, cover, teacher(s), outcomes ("what you'll be able to
  do"), and an ordered list of **modules**. Each module has an ordered list of **lessons**.
  - The teacher is an author profile from `/authors/<slug>`, the same profiles answers use.
  - Courses are rows, managed in Admin → Courses like store products. They are not CMS
    collections: the course model is typed code in `packages/contracts/src/courses.ts`.
- A **lesson** is a page made in the page editor.
  - It lives in the course's own page folder, `/courses/<course>/<lesson>`.
  - It has a page kind `lesson`, so the editor knows to show lesson settings.
  - It has the full block set, including the Video block (PRD 89A: library source, poster,
    captions), forms, embeds and the Article block with PRD 97's rich text.
  - Lesson settings:
    - a free preview switch;
    - an estimated length, filled from the video's duration where there is one;
    - a release rule (part B);
    - a "complete when" rule: opened, video watched to 90%, or quiz passed (part B).
- The **course page** at `/courses/<course>` is an editor-designed system page, like store/product
  (PRD 93). Its template has:
  - the hero with cover, title and the offer;
  - outcomes;
  - the full syllabus, with each module's lessons, lengths and which are free previews (playable
    from the syllabus);
  - the teacher, with photo, bio and their other courses;
  - what's included: total length, lesson count, downloads, quizzes, access;
  - FAQ;
  - a final call to action.

  Every number on it is computed from the course. It carries `Course` structured data (Google's
  course info) and is in the sitemap. Lessons that aren't free previews are not indexed.
- `/courses` lists the published courses, server-rendered.

### Access

- A course's access is one or more of:
  - **free** (sign in to enrol);
  - **free with email** (the audience's double opt-in, then enrol);
  - **these plans** or **this feature**, PRD 94's lock rules, so a membership includes it;
  - **bought** (part C, with PRD 93's checkout: the course is sold as a store product of kind
    `course`, alone or in a PRD 93D bundle).
- Access is checked on the server for the course page's offer state and for every lesson. The
  page-access sealing from PRD 94 keeps locked lesson content out of HTML, the API, search, llms
  files and crawlers.
- Free preview lessons open for anyone, signed in or not. They show a quiet "Enrol to keep going"
  bar, not a pop-up.
- **Enrolment** is a row (member, course, source: free, plan, purchase, bundle, admin, and when).
  - It's written when a member first opens a course they have access to, or when a purchase
    grants it.
  - Losing a plan keeps the progress but closes the lessons until access returns.
  - Admins can enrol or remove someone by hand. Both are audited.

### The player

- **Desktop:**
  - The lesson is on the left. The syllabus is a right-hand rail with module progress, ticks,
    the current lesson and locked or upcoming lessons (with "Opens on 4 Dec" in part B).
  - The lesson's own page is rendered in the site's styles, inside a quiet player frame: course
    title, progress, previous and next, Mark complete.
  - Keyboard: ← and → for previous and next, M for mark complete, S for the syllabus, and the
    Video block's own keys.
- **Phone:**
  - The lesson is full width. A sticky bottom bar has previous, Mark complete or Next, and a
    syllabus button that opens a full-height sheet.
  - The video plays inline and goes landscape full screen, with speed, captions, chapters (from
    the lesson's headings or set by hand), 10-second skips and lock-screen controls where the
    browser allows.
  - The bar hides while scrolling down and comes back on scrolling up.
  - Tap targets are 44px or more, safe areas are respected, and nothing overflows at 360px.
- **Resume:**
  - The course page and members' home (PRD 101) say "Continue: Lesson 4, Pricing for value".
  - Resume returns to the lesson and the video position (saved every 10 seconds and on leave,
    to the second).
  - Progress shows as "6 of 18 lessons". There are no fake streaks.
- **Completion:** finishing the last lesson shows a classy completion screen with what's next. It
  offers the course's chosen follow-up (another course, a product such as Fit for Business, or a
  community space), and part B adds a certificate.
- Lessons load as fast as site pages:
  - the next lesson is prefetched on hover or idle;
  - moving between lessons is a client navigation;
  - progress writes are optimistic and retried.

### Admin

- Admin → Courses lists courses with enrolments, completion rate and revenue (part C). Each
  course has:
  - **Outline:** modules and lessons in a tree. Drag to reorder, add a lesson (it creates the
    page and opens it in the editor), and rename and set free preview inline.
  - **Details:** title, slug, summary, cover, teacher, outcomes, FAQ, follow-up and SEO.
  - **Access:** the rules above.
  - **Students** (part B): who's enrolled, their progress, last active, and a manual enrol or
    remove.
- The editor shows lesson settings in the page's settings when the page kind is `lesson`. A
  breadcrumb leads back to the course outline.
- Every write is audited. Admin routes check `role` on the server.

### Agents

MCP tools:
- `create_course` from an outline;
- `add_lesson`, which creates the page as a draft with blocks;
- `get_course` (outline and settings);
- `course_funnel` (part B).

Agents draft. Publishing a lesson is the admin's choice in the editor, as with pages.

### The sample course: Zero to One Growth for Challenger Brands

- It installs with the template like PRD 98's sample products:
  - `sample_` ids;
  - the site patch adds it to existing sites only when there are no courses;
  - the Remove sample content action covers it.
- It has three modules of three to four lessons each, written for real in the house voice. Each
  lesson is a short, useful page:
  - a lesson video placeholder (the Video block with an original poster, and a short narrated
    clip in part B);
  - the main points;
  - a worksheet download where it fits;
  - a "Try this" exercise.
- Modules:
  1. Find the customer you can win.
  2. A price and an offer worth switching for.
  3. Growth loops a small team can run.
- The first module is a free preview. The rest is included in the Pro plan, and sold alone at £79
  once part C ships.
- The completion screen and two lessons lead into **Fit for Business** (PRD 98's flagship guide),
  as the honest next step: "Go deeper: the full guide".
- Its teacher is the template's sample author.

## Acceptance criteria

- WHEN an admin adds a module and a lesson in Admin → Courses THEN a lesson page SHALL be created
  in the course's folder and open in the editor. Reordering in the outline SHALL change the
  syllabus everywhere.
- WHEN a visitor opens `/courses/<course>` THEN they SHALL see the full syllabus with lengths and
  free previews, the teacher, and what's included. Every count SHALL come from the course, AND
  the page SHALL carry `Course` structured data.
- WHEN a signed-out visitor opens a free preview lesson THEN it SHALL play in full with the enrol
  bar. WHEN they open a locked lesson THEN its content SHALL be absent from the HTML and the API
  response, AND they SHALL see the course's offer.
- WHEN a member with access opens a lesson THEN they SHALL be enrolled once. Marking it complete
  SHALL update the syllabus ticks and progress without a reload.
- WHEN a member leaves a video at 3:12 and comes back from the course page's Continue THEN the
  same lesson SHALL open at 3:12.
- WHEN the player is used on a 390px phone THEN the bottom bar, syllabus sheet and video SHALL
  work one-handed, AND nothing SHALL overflow.
- WHEN a plan that granted access ends THEN the member's lessons SHALL lock, AND their progress
  SHALL remain for when access returns.
- WHEN the template installs, or the site patch runs on a site with no courses THEN the sample
  course SHALL appear, AND a second run SHALL add nothing.
- WHEN the copy and pages are checked THEN they SHALL contain no invented enrolment counts, ratings
  or testimonials.

## Parts

- **Part A: courses you can take.**
  - The model and migration.
  - Admin → Courses with outline, details and access.
  - Lessons as pages.
  - The course page template and `/courses`.
  - The player on desktop and phone, with enrolment, progress, resume and completion.
  - Free previews.
  - Access by free, free with email, plan and feature.
  - The sample course.
  - Agent tools.
  - Docs and changelog.
- **Part B: a course that runs itself.**
  - **Timed release:**
    - "N days after enrolment", "on a date", or "N days after the cohort starts";
    - cohorts with their own start date, so a course can run as a class;
    - an "Opens on" state in the syllabus;
    - an email when a lesson opens.
  - **Quizzes built with forms (PRD 73):**
    - a form's quiz mode with correct answers per question, a score, a pass mark, retakes and
      explanations shown after submitting;
    - "complete when quiz passed".
  - **Certificates of completion:** a designed page and a PDF with a verifiable link.
  - **Students tab.**
  - **The completion funnel in Analytics:**
    - enrolled → started → each lesson → completed, with the lesson where most people drop off
      highlighted;
    - revenue per course;
    - the course page as an A/B test target.
  - **Emails:** welcome to the course, a nudge after 7 days inactive, and completion.
  - The sample course's short narrated clips.
- Part B ships in two PRs (2026-12-02):
  - **B1:** timed release with cohorts and the "Opens on" state, quizzes built with forms and
    "complete when quiz passed", the Students tab, and the course emails (welcome, lesson opens,
    a nudge after 7 days inactive, completion).
  - **B2:** certificates, the completion funnel and revenue per course in Analytics, the course
    page as an A/B test target, and the sample course's narrated clips.
- **Part C: sell it** (after PRD 93 parts B and D).
  - A course as a store product of kind `course`, through checkout.
  - The order grants enrolment, and a refund revokes it.
  - Course in bundles.
  - Affiliate commissions on course sales through billing's invoice and order listeners.
  - Translations of the course page and player chrome (PRD 54).
  - Event replays from PRD 102 become lessons.
  - Import from Kajabi and Teachable: courses from video URLs, and students from CSV with their
    access and progress.
- Part C ships in two PRs (2026-12-02):
  - **C1:** a course sold alone as a store product of kind `course`, through checkout; the
    order grants enrolment and a refund revokes it; courses in bundles kept consistent with it;
    affiliate commissions on course sales.
  - **C2:** translations, event replays as lessons, and the Kajabi and Teachable import.

Part A can start before checkout: plans already sell memberships, and free courses need no
payment.

## Implementation Notes

### Part A (2026-12-01)

Where things live:

- **Contracts**: `packages/contracts/src/courses.ts` (the course, outline, lesson and access
  shapes, `opensCourse`, `courseAccessSentence`, progress, the agent tool shapes); the sample
  course in `site-template/course.ts` and `course-copy.ts`, the Course and Course list pages in
  `site-template/pages/courses.ts`; events in `analytics.ts`, audit actions in `audit.ts`.
- **Database**: migration `0070_courses.sql`: `courses`, `course_modules`, `course_lessons`,
  `course_enrolments`, `course_progress`.
- **Server**: `apps/server/src/modules/courses/` (`service.ts`, `routes.ts`, `locks.ts` for
  sealed lessons through PRD 94's page locks, `sources.ts` for the sitemap, llms and search);
  agent tools in `modules/agent-tools/course-tools.ts`; the sample course in the template patch,
  the site patch and `site-reset`.
- **Web**: `apps/web/src/features/courses/` (the player, the sealed lesson, the offer, the
  course blocks, Admin → Courses and the editor's Lesson section).
- **Docs**: handbook page 40, with notes in 00, 23 and 32.

Decisions made while building:

- A lesson is any page at `courses/<course>/<lesson>`; there's no page kind column. The editor
  shows Lesson settings by the address.
- The sample lessons show their poster as an image: the Video block's clips come with part B.
- `create_course` takes the outline's module titles; the agent adds the lessons one by one
  with `add_lesson`, then writes each with the page tools.
- A course save changes only the fields it sends (the details have no defaults), so the Access
  tab can't blank them.
- The sample course's removal (`removeSampleCourse`) is ready for PRD 98's Remove sample content
  action; until then an admin deletes it from its page, which also stops the site patch adding
  it again.

**In production (2026-12-01).** Merged as 1fbae15 (#120) after an access review. The fixes:
- free-with-email needs a verified address;
- unknown lesson pages are sealed to staff;
- outline saves hold the course row;
- draft lessons stay out of search;
- completion events fire once.

Migration 0070_courses ran on the server deploy (web and server live 20:51Z). The site patch dry run, then `--apply`:
- added `/courses/course` and `/courses/list`;
- replaced `/` and `/customers/this-site` (untouched template pages);
- added the published sample course at `/courses/zero-to-one-growth`: 3 modules, 11 lessons, 1 h 29 min, Sam Rivera, Included with Pro.

Checked signed out:
- the course page answers 200 with `Course` JSON-LD and the syllabus;
- the 4 first-module lessons are free previews, served whole (5 headings);
- the Pro lessons (`price-on-value`, `check-each-loop-pays`) answer 200 with the sealed card, "Included with Pro" and `noindex`;
- none of the lesson body text is in the HTML, only its title.

Open: wiring `removeSampleCourse` into an admin action like the store's Remove sample products.

### Part B1 (2026-12-02)

Where things live:

- **Contracts**: `packages/contracts/src/course-release.ts` (release rules, `releaseAt`,
  `isReleased`, `opensOn`, `lessonRelease`, `releaseWords`, the course clock and the cohort
  shapes); `form-quiz.ts` (the quiz, its public half, scoring, the mark and the standing);
  the Students and lesson completion shapes in `courses.ts`; `quiz` on the form shapes in
  `forms.ts`; the viewer's `courseClocks` in `paywalls.ts`; six `course.*` audit actions.
- **Database**: migration `0077_courses-run-themselves.sql`: `release` on modules and lessons,
  `complete_when` and `quiz_form_id` on lessons, `course_cohorts`, `cohort_id` and
  `reminders_off_at` on enrolments with indexes for each email window, `course_emails` (the
  written message, tries and the next try), `quiz` and `published_quiz` on forms, and
  `form_quiz_attempts`.
- **Server**: the timer in `modules/courses/locks.ts` (`releasedFor`); cohorts, students,
  `opensAt` in progress, quiz completion and the clocks in `service.ts` and `routes.ts`; the
  emails in `modules/courses/mail.ts`, ticked every five minutes from `index.ts`; quiz scoring,
  tries and `onQuizScored` in `modules/forms/service.ts`, and `GET /api/forms/{form}/quiz`; the
  `course` email kind and `LOOPS_COURSE_TEMPLATE_ID`.
- **Web**: `features/courses/admin/timing.tsx` (the When it opens and How it's completed
  dialogs, the outline's badges), `admin/students.tsx` (the Students tab), `release.ts`,
  `lesson-quiz.tsx`, and "Opens on" in the player, the sealed lesson and the Syllabus block;
  `features/forms/admin/quiz.tsx` (Settings → Quiz) and `quiz-result.tsx` (the mark).
- **Docs**: handbook 40, with notes in 00, 12, 23, 32 and 36, and the public Forms and Email pages.

Decisions made while building:

- A timed lesson is sealed by the same page lock as one the person can't open, so the HTML, the
  API, search and the server render all leave it out. The timer counts from each person's
  enrolment and cohort; before they enrol, from now and the cohort they'd join. Staff never wait.
- A lesson's own rule wins over its module's; free previews ignore timers. A cohort rule
  without a cohort counts from enrolment, so nobody waits forever; the When it opens dialog says
  how many students are in no cohort and offers to move them all into one (admin-only, audited
  as `course.students_moved`). A lesson someone completed never locks again, whatever its rule
  becomes.
- "N days after" counts calendar days in the site's time zone (Site settings → General): it
  opens at the start of that day there, so DST shifts don't move it. Dates show in the viewer's
  own zone; `get_course` carries them as ISO strings.
- New enrolments, their own or an admin's, join the course's one enrolling cohort. Moving
  someone between cohorts is the Students tab's, with no email.
- Quiz answers live in `forms.quiz`, outside the definition, so no public read can carry them.
  A quiz needs an account (401 signed out), tries are counted per person under a lock, and a
  mark shows the right answers only after a pass or the last try. A quiz lesson's tick is
  refused (409); a pass completes every opened lesson that uses the form.
- Every question with a right answer is scored; one a show-if rule hid counts as wrong. A form
  in quiz mode with no right answer set isn't a quiz. Signed-in tries skip the daily cap and the
  fill timer but keep the try limit and a per-person rate limit (30 per 10 minutes); a refused
  try is an error in the renderer, never Thank you.
- A lesson can only be completed by a form with Quiz turned on (400 otherwise). If the form is
  later closed, unpublished or loses its answers, the lesson falls back to Mark complete at read
  time and the admin sees why (`quizProblem`) in the outline, the lesson's settings and
  `get_course`.
- A quiz attached to lessons opens only with them: the lesson's `quizFormId` is in progress's
  `quizzes` only once that lesson is open to the person, and the form's fetch and submit answer
  403 ("This quiz opens with its lesson") to anyone none of its lessons is open to. Admins are
  exempt.
- The try count is per form, not per course: a quiz used in two courses shares one count. Kept
  that way so a retake limit can't be dodged by enrolling in a second course.
- Course emails are claimed on a unique row before they're sent, so two servers or two runs
  can't send one twice. A send Loops was too busy for (429, 5xx, no answer), or one a crash cut
  off, is retried with the same words and the idempotency key `course-email-<id>`: three tries
  in all, 5 then 20 minutes apart. A refusal fails at once. Rows are pruned after 180 days.
- Each kind reads only its own window, newest first, by an index: openings in the last two days
  for lessons not yet started or completed, the nudge only for someone last here 7 to 8 days ago
  (so turning emails on doesn't nudge everyone at once). Emails older than that are let go
  rather than sent late. The nudge goes once per quiet spell.
- Nobody suppressed from the newsletter (a bounce or complaint) or unsubscribed from it gets a
  course email. The nudge and lesson openings are reminders, with `unsubscribeUrl`, a signed
  one-click link that turns that course's reminders off (`/email/course-reminders`,
  `course_enrolments.reminders_off_at`); the welcome and completion are transactional. With
  Loops set up but no `LOOPS_COURSE_TEMPLATE_ID`, the server warns at start-up when a course is
  published.
- The public `GET /api/forms/{form}/quiz` answers anyone (signed out, it says so), with no
  answers in it.
- Admin enrolment and the emails raise no analytics events of their own here.

Open:

- The setup checklist (`modules/setup/service.ts`) doesn't name `LOOPS_COURSE_TEMPLATE_ID` yet.
- A form's summary `quiz` flag counts a draft or live quiz, so a form can show as a quiz in
  the picker before its quiz is published. Attaching one is allowed; the lesson falls back and
  shows its `quizProblem` until the quiz is published.

### Part B1 in production (2026-12-02)

- Merged as e199f68 (#125) at 03:41Z; Railway deployed server and web by 03:42Z. Production has
  78 migration rows (0077_courses-run-themselves applied) with `course_cohorts`, `course_emails`
  and `form_quiz_attempts`.
- The site patch had nothing to do (51 up to date; /store/product left alone).
- Signed-in reads: the sample course's lessons carry `release`, `completeWhen` (all `marked`, as
  seeded), `quizFormId` and `quizProblem`; the Students tab lists the one staff enrolment with no
  cohort; the public course list still serves the sample course.
- Course emails stay off in production until Loops is set up: `LOOPS_API_KEY` and
  `LOOPS_COURSE_TEMPLATE_ID` are in Needs you.
- Open: part B2 (certificates, the Analytics funnel and revenue per course, the A/B target,
  narrated clips) and `removeSampleCourse` from part A.


### Part B2 (2026-12-02)

Where things live:

- **Contracts**: `packages/contracts/src/course-results.ts` (the certificate's paths, id,
  issue input, own and public shapes, `certificateSentence`; the funnel's query, steps, revenue,
  `courseFunnelSchema` and `funnelDropOff`); `certificates` on the course shapes and
  `certificate` in `CourseProgress`; `pageIsTestable` in `pages.ts`; "certificates" reserved in
  `site.ts`; `sampleLessonClip` and each sample lesson's `narration` in the site template.
- **Database**: migration `0080_course-certificates.sql`: `courses.certificates` and
  `course_certificates` (one per enrolment, cascading with the enrolment and the course).
- **Server**: `modules/courses/certificates.ts` (ids, the public view, the drawing and the
  hand-written PDF, the file cache); `modules/courses/funnel.ts`; `certificate`,
  `publicCertificate` and `funnel` in `service.ts`; `POST /api/courses/{slug}/certificate`,
  `GET /api/certificates/{id}` with `/pdf` and `/image`, and `GET
  /api/admin/courses/{courseId}/funnel` in `routes.ts`; `course_funnel` in
  `agent-tools/course-tools.ts`; `demos-stage.ts` installs the sample course.
- **Web**: `features/courses/certificate-offer.tsx` (the completion screen's and the offer's
  name and button), `certificate-page.tsx`, `certificate-route.ts` and `certificate.css`
  (`/certificates/$certificateId`, rendered on the server, noindex), `admin/analytics.tsx` (the
  Analytics tab, `?tab=analytics&days=`), the certificates switch in Details, What's included;
  `features/experiments/test-path.ts` (`testPath`, `testPageLabel`, `useTestPath`) used by New
  experiment, the experiment page, the list and Compare; the poster stand-in for an unpublished
  clip in `site/primitives/embeds.tsx`; `lessonRecipes` in `tests/demos/recipes.ts`.
- **Docs**: handbook 40, with notes in 00, 24 and 32; the public A/B tests and Analytics pages.

Decisions made while building:

- A certificate is issued on the student's ask, not automatically, so they choose the name on
  it (their account's to start with). It's once per enrolment: asking again with another name
  renames the same certificate, and the link never changes. What it says (course title,
  teachers, lessons, minutes, the day they finished) is kept as it was issued, so editing the
  course doesn't rewrite certificates already out.
- It needs a first completion (`course_progress.first_completed_at`) of every lesson published
  now (`finishedEvery`), and the day it gives is the latest of those. Unticking a lesson after
  finishing doesn't block it, and a lesson published after they finished does until they've
  done it. The enrolment's `first_completed_at` alone wasn't enough (review): it's never
  cleared, so a student who'd finished three lessons could get a certificate saying eleven
  after eight were added. `CourseProgress.everyLessonDone` carries the same rule to the offer,
  so it no longer disappears when a lesson is unticked.
- Two first asks at once make one certificate, and a name given in the later one renames it
  (`on conflict do update`), as asking again with a name does; before the review the later
  name was dropped while the ask still answered 200.
- Turning certificates off refuses new ones and leaves issued ones working. Removing the
  student (or deleting the account or the course) deletes it, and the link answers 404; the
  Students tab's Remove says so for a student who has one. A refund or a cancelled plan
  doesn't take it away: they finished the course.
- The id is 16 random bytes in base64url. An unknown id and a malformed one get the same 404,
  so the route says nothing about what a real link looks like. The public view names the site
  (its name and `APP_ORIGIN`) and never the email, the account or the enrolment.
- The PDF and image reuse the share-card renderer (`seo/og.ts`: satori and resvg) and add no
  dependency: the PDF is a one-page document written by hand around a JPEG of the drawing
  (sharp, already a dependency), with a link over its foot to the certificate's page. Drawn
  files are cached in memory by an ETag of what they say (the last 100). The ETag is worked
  out before drawing, so a 304 draws nothing, and only a file not in memory yet counts against
  the 30 drawings a minute per IP, so a widely shared link doesn't 429 link-preview crawlers.
  The name and the course's title are never cut short: they wrap and get smaller, down to
  three lines for the 120 characters allowed.
- The funnel follows the people who enrolled in the window, so every step is a share of one
  group. A lesson step counts each person's first completion even if they unticked it since.
  Only published lessons are steps. Completed is the certificate's rule (every lesson
  published now), so it's never more than the last lesson's step. The drop-off is the lesson with the biggest absolute drop;
  the earliest wins a tie.
- The team is left out by role as well as by staff enrolment: on a free course an admin is
  enrolled as `free`, so counting sources alone would have counted them (found while testing).
- **What revenue counts.** Only what the product records about the course:
  - subscriptions started from the course's own offer, from the `paywall_converted` events
    Stripe's webhook writes for paywall checkouts, matched by the course's page or a lesson's
    path, with their trials and new monthly revenue by currency. Nothing calls Stripe;
  - how the people enrolled got in (plan, free, email, admin; purchase and bundle for part C).
  - It doesn't split a plan's revenue across the courses it includes. It has no store orders
    (none is tied to a course until part C sells courses). It doesn't subtract refunds or
    cancellations: those are per subscription in Admin → Subscriptions, and a subscription
    isn't linked back to the course that started it beyond that first event.
- The windows (7, 30, 90 days, or all time) start at the first UTC day, as Admin → Analytics
  counts them, and reuse its `windowDays`. Another `days` reads as 30 on the route (as
  Analytics does) and is refused by the agent tool. The route declares `days` as a string for
  the API reference, since the coercing window schema can't be described in OpenAPI.
- The Course page is a system page with no address, so a test on it runs on every course's
  page. The server already listed its tests for `/courses/<course>`; the admin only needed to
  offer it (`pageIsTestable`) and to open it somewhere real: a published course's address
  stands in for it in links, previews, Compare and the baseline, or `/courses` without one.
- Builder 93C owns Admin → Analytics, so the funnel lives on the course's own Analytics tab and
  nothing in Admin → Analytics changed.

Narrated clips: what shipped and what's missing.

- Every sample lesson now opens with a Video block for its own clip (`course-<lesson>`,
  `sampleLessonClip`) with the lesson's poster, and has three to five lines of `narration`. The
  recipes (`lessonRecipes`) open each lesson, scroll through it and caption each line. Until a
  clip is published, the site shows the poster in its place.
- **There's no audio.** No text-to-speech is available here that we can ship with: macOS `say`
  is licensed for personal use only, espeak sounds robotic, and no neural model (Piper or
  similar) is installed. The recorder also has no step to add an audio track. Rather than fake
  a voice, the narration ships as the captions. Adding a voice needs a TTS we're licensed to
  use and an audio step in `tests/demos/record.ts` (or the publish step).
- **The clips aren't recorded or published yet.** That's `pnpm demos:record course-<lesson>`
  for each of the 11, then `pnpm demos:publish`. Neither was run in this PR.
- Sites installed before part B2 keep their sample lessons as installed: the template adds the
  course only where there are none, so existing sites (production included) get neither the
  clip blocks nor `certificates` turned on. An admin can turn certificates on in Details; the
  clip blocks would need the course removed and reinstalled, or a site patch.

Open:

- ~~Refunds and cancellations beside the funnel, which the market gap above calls for: needs the
  subscription that a course's offer started to be linked to it (its id on `paywall_converted`)
  and read from billing.~~ Handled by PRD 135: `paywall_converted` carries the subscription's
  id, the funnel reads billing's record of it for cancellations and renewals, the course's store
  sales count less refunds, and each step says how many stopped there and left.
- ~~Revenue matches the course's current address only: conversions recorded before its slug was
  changed, and ones on a language-prefixed path (`/<lang>/courses/…`), aren't counted, and an
  admin's own test checkouts are. Matching by the course's id on the event (and leaving out the
  team, as the funnel does) would fix all three.~~ Handled by PRD 135: the checkout keeps the
  course's id, older conversions match its current or former address with or without a
  language, and the team's are left out.
- A certificate's name can be changed at any time, and its page still says "Verified
  certificate". Limiting renames (say, within a few days of issue) or showing "Name changed on
  …" would stop a link being passed from one person to another.
- A refund or a cancelled plan keeps the certificate, since the course was finished (handbook
  40). If a site wants otherwise, it's a rule to add, not a bug.
- A voice for the clips, and recording and publishing them (above).
- `removeSampleCourse` from part A still has no admin action.

### Part B2 in production (2026-12-02)

Merged as c2d80bd (#129) and deployed; production has 81 migrations, the last
`0080_course-certificates` (`course_certificates`, `courses.certificates`). No site patch was
needed (51 pages up to date). Read-only checks as an admin: the sample course's funnel answers 200
for all time and for 30 days, with no students yet; an unknown or malformed certificate id answers
404 "There's no certificate at this link"; the course progress answers 200 with the new
completion fields. Certificates stay off on the sample course until an admin turns them on (Needs
you). The lesson clips have recipes and captions, but no voice and no recordings yet. Part C (sold
alone or in bundles, affiliates, translations, replays, imports) is next; bundles come with
PRD 93 part D.

### Part C1 (2026-12-02)

Where things live:

- **Contracts**: `kind: "course"` and `courseId` on products, `ProductCourse` (the course an
  admin product sells), `CourseSale` and `courseSaleInputSchema` in `store.ts`; a course line's
  `courseId` and `revoked` on account orders in `store-checkout.ts`; `order` on admin
  commissions in `affiliates.ts`; `store.course_sale_updated` in `audit.ts`; the sample course's
  product (`courseProducts`) in `site-template/store.ts`.
- **Database**: migration `0088_store-course-products.sql`: `store_products.course_id` (unique,
  cascading with the course), `store_orders.referral`, and `affiliate_commissions.store_order_id`
  and `affiliate_flags.store_order_id` (both indexed).
- **Server**: `modules/store/course-sales.ts` (putting a course on sale, the course a product
  sells, `courseSaleOf` for commissions); `GET /api/store/courses/{courseId}/sale` and `GET`,
  `PUT /api/admin/store/courses/{courseId}/sale` in `store/routes.ts`; the cart's `priceCourse`
  (once per cart, only while published); checkout keeping the referral cookie on the order;
  `grantLine` in `bundles.ts` (a course line opens its course as a bundle line does);
  `courseOrderGrants` adding a `purchase` enrolment; `courseSaleHooks` in
  `affiliates/commissions.ts`, wired as `affiliates.orderHooks` after `storeOrderHooks`;
  `addMissing` in `store/samples.ts` for the site patch.
- **Web**: `features/courses/admin/sale.tsx` (Sold in the store, on the course's Access tab);
  `features/courses/buy.tsx` (Buy in the offer); Enrolled and Continue on the product page
  (`store/blocks/product-details.tsx`); the course link on Admin → Store's product and the
  order's line; the account order's course link; the order column in the commissions table.
- **Docs**: handbook 39, 40, 21 and 20.

Decisions made while building:

- **One price.** It lives on the course's product and nowhere else. Admin → Courses' Sold in the
  store and Admin → Store's product page edit the same row, and each links to the other. A
  course has one product (unique `course_id`); making another product kind `course` is refused
  and points to Admin → Courses. Taking it off sale makes the product a draft and keeps its
  orders and price. Deleting the course deletes its product (cascade); orders keep their lines.
- **Access comes from the order, not the enrolment.** A course sold alone opens through its
  order line (`courseGrants`) exactly as a bundle's course does: while the order is paid or
  partly refunded, isn't cancelled and the line isn't taken back. The paid webhook also adds a
  `purchase` enrolment (once, never over one already there) for progress and the Students
  tab, but `purchase` was taken out of `grantingSources`, so a refund can close the course
  without deleting anyone's progress, and a plan, bundle, other order or admin enrolment still
  opens it.
- **Partial refunds keep access.** A partial refund from Admin → Store → Orders leaves the
  course open unless the admin ticks the course in the refund dialog's "take back" list, as
  for a bundle. A partial refund made in Stripe's dashboard always keeps it. A full refund (or a
  lost chargeback for the full amount) closes it.
- **Signed-out buyers.** The store's checkout already refuses a cart with a course without an
  account (401, "sign in to check out"), from part D1's bundles. The offer's Buy sends a
  signed-out visitor to sign-up with a redirect back to the course, and the product page says
  the course goes on their account with a sign-in link. No guest accounts are made.
- **Buy, or Enrolled.** The course page's offer and the product page show Buy (or Add to cart)
  only when the visitor has no access by any route; otherwise "You're enrolled" and Continue.
- **Bundles.** A bundle can hold the course but never its product (the course is the item), so
  there is one way to own it. Bundle "separately" prices count the course's product price.
- **Commissions** come only from billing's listeners: the store's paid and refund events run
  the order writer, then `courseSaleHooks`, in the same webhook transaction. The affiliate is
  the buyer's sign-up affiliate (months from the sign-up), or else the checkout's referral
  cookie (months from the payment): the first of them that can earn, so a sign-up affiliate
  that is suspended, past its months or voided for the buyer falls back to the cookie. The
  course lines' share of the order earns, less tax (shipping's tax included); shipping, other
  products and bundles don't. One commission per payment intent, so redelivered events write
  nothing.
- **Clawback** (from the money review). What comes back comes off the rest of the order first,
  so refunding a mug or the shipping leaves the commission alone, and once every course line
  sold alone is taken back the whole commission is reversed. Chargebacks count first within
  the courses' part.
- **Fraud controls** (from the money review). Each sale that earns runs the referral checks
  (`flags.checkSale`: email and shared address), with the order as the flag's subject
  (`affiliate_flags.store_order_id`). Reverse on such a flag, or on a referral's flag, reverses
  the person's unpaid course commissions with that affiliate, and their later course sales earn
  nothing from it.
- **Checkout refuses** a course the buyer already has through their own grants (409; a plan
  doesn't count, since it can end) and one in the cart both alone and in a bundle (409). A £0
  price is refused from both editors in favour of Free with an account.
- **A refund racing the payment.** PRD 93's order writer had no lock shared by a payment's paid
  and refund events, so a refund arriving while the paid event was in flight could be missed by
  both (and a refunded course stay open). Both now take `pg_advisory_xact_lock(93,
  hashtext(payment intent))` first.
- **The sample course sold alone** comes from the site patch's store step (`addMissing`), on a
  store that installed the samples before and still has the sample course: on sale at 29.00
  (less than the 39.00 sample bundle that includes it) while the course is the template's, published and unedited, or as a draft when an admin has
  edited it; never when another product already sells the course, the samples were removed or
  that product was deleted before. The dry run lists it as "Adds the sample product Zero to One
  Growth for Challenger Brands." and writes nothing. When the same run adds the sample course
  itself (a site with no courses), the dry run can't list the product, because the course
  doesn't exist yet; applying adds both.
- The course's Analytics revenue doesn't count its store sales yet; the tab says they're in
  Admin → Store → Orders.

Open (C2 and later):

- Translations of the course page and player chrome, event replays as lessons, and the
  Kajabi and Teachable import (part C2).
- Store sales in the course's Analytics revenue, with refunds.
- A fair upgrade price for a buyer who already has the course through a bundle or plan, and
  hiding Buy for a course that a plan the visitor could upgrade to includes.
- Guest checkout for courses (an account made from the checkout's email) if a site wants it.

### Part C1 in production (2026-12-02)

Merged as 165965e1 (#146) and deployed, with migration 0088_store-course-products. The site patch
added the sample course "Zero to One Growth for Challenger Brands" to the store at £29.

A money review before merge found no blockers, and confirmed these were correct:
- enrolment is granted only inside the Stripe webhook transaction;
- idempotent retries;
- a refund that arrives before its payment;
- revoking only when the buyer has no other way in;
- guest refusal;
- admin role checks.

It found two should-fix items, both fixed with tests before merge:
- Refund clawback was spread across the whole order. Refunds now come off the non-course part
  first, and the whole commission is reversed once every course line is revoked.
- Course commissions skipped the fraud checks. `flags.checkSale` now runs on every earning sale,
  a voided referral is skipped, and Reverse covers course commissions (new
  `affiliate_flags.store_order_id`).

Also fixed before merge:
- the cookie affiliate as fallback;
- checkout refuses an owned course or the same course twice;
- a £0 course price is refused;
- an index on `affiliate_commissions.store_order_id`;
- shipping tax taken out of the commission base;
- a per-payment-intent advisory lock on the store's paid and refund writers. That race came from
  PRD 93: a refund arriving with the payment could be lost.

The commission writer (`courseSaleHooks`) runs inside billing's webhook dispatch, registered after
`storeOrderHooks` in the same transaction, so "only billing's listeners write commissions" holds.

Read-only checks as the demo viewer:
- `/api/courses` lists the sample course.
- `/api/store/products` lists `zero-to-one-growth` at 2900 first.
- `/products/zero-to-one-growth` shows £29.00, Add to cart and Buy now, and says it opens on your
  account after sign-in and is included with Pro.
- Production still shows "Preview: payments aren't connected yet", because the store's Stripe
  keys are a Needs you item, so a real purchase can't be tested in production yet.

Open: part C2.

### Part C2 (2026-12-02)

Translations of the course page and the player, and the Kajabi and Teachable import. Event
replays wait for PRD 102's events, which don't exist yet; an imported lesson's `origin` is how a
replay will become a lesson too (`replay:<id>`).

Where things live:

- **Contracts**: `course-import.ts` (the CSV reader, `parseCourseFile`, `parseStudentFile`,
  `htmlToMarkdown`, `completedLessonIndexes`, the readers of lengths, percentages, dates and
  addresses, and the API's schemas) and `course-translations.ts` (`courseTextFields`,
  `translateCourse`, `outdatedCourseKeys`, the fixed words `courseWordDefaults` with
  `courseWords`, `fillWord`, `countWord` and `progressWord`, and the API's and agent tools'
  schemas); `import` in `enrolmentSources` and `grantingSources`, the new `verifiedSources`,
  `SiteCourse.words` and `CourseCard.path` in `courses.ts`; the audit actions in `audit.ts`.
- **Database**: migration `0090_course-import.sql`: `origin` on `courses`, `course_modules`
  and `course_lessons` (unique, partial), `course_imports`, `course_import_rows`,
  `course_translations` and `course_words`. It's numbered 0090 against main at 68d358fb and
  will be regenerated with drizzle-kit at merge if 78A's 0090 lands first.
- **Server**: `modules/courses/imports.ts` (check, apply, the worker and its `tick`, the
  report) and `import-routes.ts`; `modules/courses/translations.ts` and
  `translation-routes.ts`; `coursePages` in `courses/routes.ts` reading the language from the
  address; `orDefault` in `pages.site` for a system page shown in a language it isn't
  translated into; the import's skip of welcomes and reminders in `courses/mail.ts`; the
  verify state for an unverified imported enrolment in `courses/service.ts`; the import's own
  body limit in `app.ts`; the minute tick in `index.ts`; the three agent tools in
  `agent-tools/course-tools.ts`.
- **Web**: `features/courses/admin/import.tsx` (`/admin/courses/import`, linked from the
  courses list), `features/courses/admin/translations.tsx` (the course's Translations tab),
  `features/courses/words.ts` (the words in context), and the player, offer and course blocks
  reading their words from it.
- **Docs**: handbook 40, 32 and 00.

Decisions made while building:

- **A dry run, then the same code applies it.** Check parses the file with the same pure
  parsers and reads the site the same way the import does, and writes nothing (so it's exempt
  from the admin step-up and the audit). Import reads the file again rather than trusting the
  check.
- **Idempotent by origin and unique keys.** A course, module and lesson carry `origin` (the
  platform, then the course's, module's and lesson's titles as slugs, with "-2" for a title a
  module repeats), so a re-run adds only what's missing and never renames or deletes what an
  admin changed since. Students rely on the enrolment's (person, course) and progress's
  (person, lesson) keys; progress is only ever added, never taken back.
- **A new course is a draft** with its lesson pages published, so publishing the course shows
  everything at once; its access starts closed, as `create_course`'s does. A lesson a re-run
  adds to a course already on the site is a draft page, so nothing appears on a live course
  without the owner.
- **Videos.** YouTube, Vimeo and Loom links become the lesson's Video embed, ahead of its text.
  Other hosts (Wistia, Kajabi's own player) can't play in a lesson, so the link is kept in the
  lesson's text and the row says so. Nothing is downloaded or re-hosted.
- **Lesson text** comes over as Markdown from the export's HTML, with scripts, styles, iframes
  and unsafe links dropped.
- **Accounts only through Better Auth.** A student without an account gets one from
  `auth.api.createUser` with a name and address and no password: no hand-written users row,
  no password or cookie handling here. They get in with a sign-in link, or set a password with
  Forgot password.
- **An imported enrolment opens the course only once the address is verified**, as an email
  grant does: anyone could sign up with an address from someone else's file. Until then the
  offer shows the verify step.
- **No emails unless the owner chooses.** Imported enrolments get no welcome, and no reminder
  or opening until they've opened a lesson here. Invite them by email is off by default; ticked,
  each imported enrolment that hasn't started gets one invitation through the course emails'
  queue (`course_emails`, kind `invite`), with the suppression list and unsubscribes, once (its
  unique key). It needs course emails set up and the course published; otherwise 400. An owner
  can import first and invite later: a re-run with Invite ticked invites those not yet invited.
- **Large files never hold a request.** Up to 200 student rows run in the request; more answer
  at once as `queued` and the worker carries on (started by the request, and by the server's
  minute tick), a hundred rows at a time, held with `for update skip locked` so two servers
  never run the same import. The report polls and fills in.
- **Personal data.** A row's name and address are kept only until the row is done (then
  `data` is null); the report names problem rows by line, never by address; the audit entry
  holds counts, not the file; nothing logs a row. The read-only demo viewer is refused the
  check and the import by the app's read-only rule (403, tested), and the agent dry run has
  `viewers: false` (tested). Student addresses leave the import module in one place,
  `studentLabel` (the dry run's sample), the place to wrap with PRD 114 part A's masking.
- **Translations.** A course's words are a draft and a published copy per language, by stable
  field keys, with the original each was translated from, so "Original changed" marks only the
  fields that changed. A course is served at `/<language>/courses/<slug>` only once its
  translation is published (404 before). The Course and Course list system pages show in the
  language where they're translated and in the default where not, so a course can be
  translated before its page is. The player's and course pages' fixed words are one set per
  language for the whole site (`course_words`), live when saved, English for any word left
  empty. Lesson bodies stay page translations (PRD 54), and the syllabus links a lesson to its
  language's address only once its page is published there.
- **Agents** translate through `get_course_text` and `save_course_translation` (draft only, off
  by default) and dry-run an import through `check_course_import`. There's no import tool:
  importing, and choosing to invite, stays a person's.

Column formats (the source of the fixtures). Nothing was downloaded: the fixtures in
`apps/server/tests/fixtures/course-import/` were written by hand, matching the platforms'
export columns as their help centres describe them, from memory, and not checked against a
real export. Each field takes several names (`courseColumns` and `studentColumns`), so a sheet
laid out by hand, or a column renamed since, still reads.

- **Kajabi people export** (People → Export, as Kajabi's help centre describes exporting
  people): Name, Email, Phone Number, Products, Tags, Created At (UTC), Last Activity (UTC),
  Sign In Count. Products lists the products a person has, so a file can name several courses
  and the owner picks which one is this. A product's progress report is read through Progress
  (or Completion) and Completed At.
- **Teachable student export** (a course's students and its progress report, as Teachable's
  help centre describes them): Name, Email, Course, Enrolled At, Percent Complete, Completed At.
- **Courses.** Neither platform exports a course's curriculum as a CSV. The course sheets use
  each platform's own terms for its structure: Kajabi's Product, Category, Subcategory, Post
  Title, Post Body, Video URL, Duration, Preview (a product's categories and posts), and
  Teachable's Course, Section, Lecture, Lecture Text, Video URL, Duration, Free Preview (a
  course's sections and lectures). A plain list of video links, one per line, works for either.

Left in English, for later:

- The access sentence ("Included with Pro.", `courseAccessSentence`), the offer's sign-up and
  verify steps, the join between several teachers' names, and the editor's notes in the
  player. The Course and Course list pages' block headings are page text, translated as pages.

Open:

- Event replays as lessons (after PRD 102).
- PRD 114 part A's masking of student addresses in the dry run's sample: not merged when this
  was built, so `studentLabel` is the single place to wrap.
- `user.signed_up` fires for each account an import makes, so a welcome email hooked to it
  reaches imported people; a source on the event would let it skip them.
- A Kajabi or Teachable export checked against a real file, and their columns adjusted if they
  differ.

### Part C2 in production (2026-12-02)

Merged as 15b312d2 (#153), deployed 22:55Z (server and web SUCCESS), with migration
`0090_course-import` (course_imports, course_import_rows, course_translations, course_words, and
an `origin` column on courses, modules and lessons). No site patch. Gated locally because GitHub
Actions is off: `pnpm verify` green on the rebased head (server 901/901, web 951/951), and the
whole e2e suite had 1189 passed with 0 failures before 108C1 landed. After the rebase, the
course-import, courses and workshop-features specs passed (39 passed, 1 skipped).

Checked read-only in production as the demo viewer:
- `/admin/courses/import` draws the Kajabi/Teachable form (a course or students, a CSV up to
  6 MB or pasted video links) and says importing is off for the demo. `GET
  /api/admin/course-imports` answers `{"imports":[]}`.
- `GET /api/admin/courses/sample_course_zero_to_one/translations` answers the default language
  `en`, no other site languages, and no translations.
- `/courses/zero-to-one-growth` answers 200. `/de/courses/zero-to-one-growth` answers 404,
  because the site has no German and the course has no published translation.

Event replays as lessons shipped with PRD 102 (Admin → Events, **Replay as a lesson**; confirmed 2026-12-09), so nothing in this PRD is open. The import fixtures are made from the
platforms' help-centre descriptions and haven't been checked against a real export. 114A masks
imported student addresses at `studentLabel` in `courses/imports.ts`. `user.signed_up` fires for
each account an import makes. Some offer and access wording is English only.
