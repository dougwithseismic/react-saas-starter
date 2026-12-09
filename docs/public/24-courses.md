---
title: Courses
summary: Build courses of modules and lessons, where every lesson is a page you write in the editor, choose who can take each one, offer free preview lessons, and let learners pick up where they left off.
section: Billing
covers-features: courses
covers-screens: /admin/courses, /admin/courses/$courseId, /admin/courses/import
covers-tools: get_course, create_course, add_lesson, get_course_text, save_course_translation, check_course_import, set_lesson_chapters
covers-api: Courses
sources: apps/server/src/modules/courses/**, apps/server/src/modules/agent-tools/course-tools.ts, packages/contracts/src/courses.ts, packages/contracts/src/course-import.ts, packages/contracts/src/site-template/course.ts, apps/web/src/features/courses/**, apps/web/src/features/site/kit/lesson-media.ts, apps/web/src/features/offline/**, apps/web/public/sw.js
---

A course is modules of lessons, and each lesson is a page you write in the page editor, with every block. You choose who can take it: anyone with an account, the people on your email list, or members of the plans you pick. Free preview lessons open to everyone.

Your server decides who sees each lesson. If a visitor can't open one, its content is cut out before the page leaves your server, as on a [members-only page](/docs/members-only-content). It isn't in their HTML, in site search or in the files assistants read.

::video{demo="courses" title="Courses"}

## Start from the sample course

Your site starts with a sample course, "Zero to One Growth for Challenger Brands", in three modules. The first is a free preview and the rest are included with Pro. Its first lesson is the free lesson your home page links to: it shows how to score the kinds of customer you could serve and pick one, worked through for two made-up businesses. Each lesson has a place at the top for its own video, with its picture until one is added. Add a video to a lesson to try the lesson player: speed, 15-second skips, Listen, and chapters you can link to. Open the course in **Admin → Courses** to see how a course is put together, then change it or delete it. Once deleted, it doesn't come back.

## Make a course

1. Go to **Admin → Courses** and choose **New course**. Give it a title and an address. It starts as a draft with one module.
2. On **Outline**, add modules and lessons with **Add module** and **Add lesson**, rename them in place, and drag lessons into order (or use **Move up** and **Move down**). Mark a lesson as a free preview and set its length in minutes.
3. Adding a lesson creates its page as a draft and opens it in the editor. Write it like any page. Its page settings have a **Lesson** section with its course and module, the free preview switch, its length and its **Chapters**: one a line, a time and a title, like `2:15 Pricing`, the way YouTube descriptions write them, so you can paste them from there. They show under the lesson's video, and search engines can show them as the video's key moments.
4. On **Details**, write the summary and the introduction, and add a cover, who it's taught by, what learners come away with, an FAQ, what the last screen offers next and how the course looks in search results.
5. On **Access**, choose who can take it.
6. Choose **Preview** to see it as a visitor, then **Publish**.

Admin → Courses lists every course with its lessons, how many people are enrolled and the share who finished.

## Who can take it

On **Access**, under **Who can take it**:

- **Free with an account**: anyone who signs up can enrol. A signed-out visitor signs up and comes back to the same lesson;
- **Free when they join your email list**: they confirm their address (double opt-in), then the course opens;
- **Included with these plans**: members on the plans you tick. Everyone else sees those plans, with a button to subscribe. You can also pick **any plan with this feature**.

The tab says your choice back in a sentence, such as "Included with Pro." With nothing ticked, only people you enrol can take it. A course can also be sold on its own as a store product, at a price or in monthly payments ([Payment plans](/docs/the-store#payment-plans)); if a payment is due and Stripe couldn't take it, its lessons lock until it's paid, and for good if Stripe stops the plan.

A draft course's lessons open only to your team. When a member's plan ends, its lessons lock again and their progress is kept, so they pick up where they were if they come back.

## Import from Kajabi or Teachable

Bring a course over, and then its students, with **Import** in **Admin → Courses**.

1. Under **From**, choose **Kajabi** or **Teachable**, then **A course** (its modules and lessons, with their videos and text) or **Students** (their accounts, their place in a course and the lessons they'd finished).
2. Under **The file**, choose the export, a CSV of up to 6 MB. The card says which export to use:
   - **Kajabi**: for a course, a CSV of the product's posts; for students, People → Export, or the product's progress export.
   - **Teachable**: for a course, a CSV of the course's lectures; for students, Users → Export, or the course's progress report.
3. For a course, you can paste the lessons' video links under **Or paste video links** instead, one per line, each becoming a lesson. **Course title** names it, for a list of links or a file without a course column.
4. For students, choose the course under **Enrol them in**. When the file lists several courses, **Only the people in** picks the one that's this course.
5. Choose **Check**. **What importing would do** shows what would be added, the first 50 rows, and the **Rows to look at**: each row skipped or imported with a note, by line, and why. Nothing is written yet.
6. Choose **Import**.

**A course** arrives as a draft, with its modules and lessons. Open it, check its lessons, choose who can take it and publish it, as for any course you make. Only YouTube, Vimeo and Loom videos play in a lesson; any other video link is kept as a link in the lesson's text. A file brings up to five courses, a course up to 30 modules and 200 lessons, and only the first 1,000 rows are read. Importing the same file again adds only the lessons that are new.

**Students** keep their account if they have one with that address, or get a new one with no password. They're enrolled in the course whatever **Who can take it** says, with the lessons they'd finished marked done: the ones the file names, or else the first share of the lessons their percentage covers. A student whose address isn't verified gets in once it is, which signing in with an emailed link does. A file reads up to 50,000 rows. A large one carries on in the background and the page shows how far it's got, so you can leave it. Importing the same file again adds nobody twice.

Nobody imported hears from you unless you tick **Invite them by email**. Each then gets one email saying their place moved here, with a sign-in link, and unsubscribed and bounced addresses get nothing. Invitations need email set up and the course published. Without one, imported students hear nothing from the course until they've opened a lesson here.

**Earlier imports**, at the bottom, lists each import and what it added.

## What learners see

- `/courses` lists every published course.
- `/courses/<course>` is the course page: the offer, what learners come away with, the full syllabus with lengths and free previews, what's included, the teacher, reviews from students who finished it (see [Verified reviews](/docs/verified-reviews)), the FAQ and a closing offer. Its button follows the visitor: **Start the course**, or **Continue** with the lesson and the minute in the video where they stopped.
- `/courses/<course>/<lesson>` opens the lesson in the player. A lesson they can't open shows the course's offer in its place, with the syllabus beside it.

On a computer, the syllabus sits beside the lesson with a tick for each lesson done, and the frame has previous, next and **Mark complete**. The ← and → keys move between lessons, M marks one complete and S opens the syllabus. On a phone, a bar at the bottom holds previous, **Mark complete** or next, and the syllabus. It hides as they scroll down and comes back as they scroll up.

Under the lesson's video are its controls, sized for a thumb: back and forward 15 seconds, play and pause, the speed from 0.75× to 2× (kept for every lesson), and the lesson's chapters, where a press jumps there. On a computer, K plays and pauses, J and L skip 15 seconds, and < and > change the speed. A link to a lesson with `?t=2m15s` or `?t=135` on the end starts it there.

**Listen** plays a video you uploaded to Media as audio, from the same second. It keeps going with the screen off, and the lock screen shows the lesson with play, pause, skips, and the chapters as its tracks. The player wraps the video you added, from Media, YouTube or Vimeo, so there's nothing else to host. YouTube and Vimeo videos get the speed, skips and chapters, but not Listen or the lock screen. The video itself plays with your site's own controls and each view is measured, so you see where students drop off or rewatch. See [Video analytics](/docs/video-analytics).

The player saves the place in a video every ten seconds and when they leave, and watching 90% of it completes the lesson. The place follows them: stop on a phone, open the lesson on a laptop, and it starts where they stopped. Finishing the last lesson shows the completion screen with what you offer next.

A course reminder's link to turn them off works without signing in: the nudge after a quiet week and the emails saying a lesson has opened stop for that course, and the same page, in the card every `/email/` link shows, turns them back on. The welcome and completion emails aren't reminders.

You design the course page and the course list once in the editor, and every course uses them. Course pages are in your sitemap and site search, and enrolments and completions are sent to your [analytics](/docs/analytics-and-the-audience).

## Saved for offline

Students can save a whole course, or one module, on their phone and take the lessons where there's no signal. **Save for offline** is in the course's syllabus, and each module has its own button beside its name.

Before anything is stored, they see how many lessons it saves, roughly how much space that takes and how much is free on the phone. It also says what's left out: lessons that haven't opened for them yet, with when they open, and videos from YouTube, Vimeo or Loom, which always need a connection. Videos you uploaded to Media are saved only if they tick **Include videos**, up to 500 MB in all, with a reminder to use Wi-Fi from 100 MB.

Offline, a saved lesson opens in the same player, marked **Saved**, with its words, pictures, files and any saved video. A lesson that isn't saved says **Not saved** in the syllabus. Comments wait until they're back online. What they do offline is kept on the phone: a tick, where they stopped in a video and their quiz answers. It's sent when the connection comes back, and it counts once, however many times it's sent. A quiz with a file upload or a bot check asks them to take it when they're back online.

**Saved on this phone**, at `/account/offline`, lists what's saved with its size and the date, with **Update** and **Remove**. Saves are checked against the course every few hours when they're online: a lesson you changed is saved again, a new lesson in a saved course or module is added, and one that's closed is dropped.

Your server still decides. A save only ever holds what the student could open online, it's removed when their access ends (a refund, an ended plan or enrolment, the course unpublished), and signing out, or someone else signing in on the same phone, removes every save there. The demo's read-only account can't save.

## Comments under lessons

Each lesson has a **Comments** section under it. Learners who can open the lesson ask questions and say what helped, reply one level deep, and heart the comments that helped them. Your teachers' comments are marked **Teacher**, and you can pin one to the top. A member's first comment waits for your approval, and you see what waits in **Admin → Comments**, with one-key actions to approve, hide or delete and a way to mute someone. Turn comments off for a course in its **Details** tab, or for the whole site in **Admin → Comments → Settings**. Nothing is deleted when you do. See [Comments on lessons and posts](/docs/comments) for who can comment, what waits for approval and how to moderate.

## Agents

An [agent connected to your site](/docs/agents-and-the-api) can work on your courses with you. It never publishes one. It can:

- list your courses, or read one's outline: each lesson's page, when it opens and how it's completed (`get_course`);
- start a draft course with its modules (`create_course`). It stays closed to everyone until you choose who can take it and publish it;
- add a lesson at the end of a module (`add_lesson`). The lesson is a draft page that the agent writes like any page, and you publish it;
- set a lesson's chapters, each a start and a title (`set_lesson_chapters`), from a transcript or the video's description. It's off until you turn it on in **Admin → Agents**;
- translate a course page's words, from its title and FAQ to each module's and lesson's title, into your site's other languages (`get_course_text`, `save_course_translation`). The translation waits in the course's **Translations** tab for you to publish. Lessons are pages, so they're translated as pages;
- check a Kajabi or Teachable export before you import it (`check_course_import`): what importing would create, and each row it can't use and why. It writes nothing. Importing is yours to do, with **Import** in **Admin → Courses** (see [Import from Kajabi or Teachable](#import-from-kajabi-or-teachable)).

How a course is doing, from enrolment to the lesson most people stop at, is in [analytics](/docs/analytics-and-the-audience). Its paid step counts people who subscribed from a paywall on the course's pages. A store product bought through one of those paywalls isn't counted there.
