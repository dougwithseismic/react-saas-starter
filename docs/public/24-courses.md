---
title: Courses
summary: Build courses of modules and lessons, where every lesson is a page you write in the editor, choose who can take each one, offer free preview lessons, and let learners pick up where they left off.
section: Billing
covers-features: courses
covers-screens: /admin/courses, /admin/courses/$courseId
covers-tools: get_course, create_course, add_lesson, get_course_text, save_course_translation, check_course_import
covers-api: Courses
sources: apps/server/src/modules/courses/**, apps/server/src/modules/agent-tools/course-tools.ts, packages/contracts/src/courses.ts, apps/web/src/features/courses/**
---

A course is modules of lessons, and each lesson is a page you write in the page editor, with every block. You choose who can take it: anyone with an account, the people on your email list, or members of the plans you pick. Free preview lessons open to everyone.

Your server decides who sees each lesson. If a visitor can't open one, its content is cut out before the page leaves your server, as on a [members-only page](/docs/members-only-content). It isn't in their HTML, in site search or in the files assistants read.

::video{demo="courses" title="Courses"}

## Start from the sample course

Your site starts with a sample course, "Zero to One Growth for Challenger Brands", in three modules. The first is a free preview and the rest are included with Pro. Open it in **Admin → Courses** to see how a course is put together, then change it or delete it. Once deleted, it doesn't come back.

## Make a course

1. Go to **Admin → Courses** and choose **New course**. Give it a title and an address. It starts as a draft with one module.
2. On **Outline**, add modules and lessons with **Add module** and **Add lesson**, rename them in place, and drag lessons into order (or use **Move up** and **Move down**). Mark a lesson as a free preview and set its length in minutes.
3. Adding a lesson creates its page as a draft and opens it in the editor. Write it like any page. Its page settings have a **Lesson** section with its course and module, the free preview switch and its length.
4. On **Details**, write the summary and the introduction, and add a cover, who it's taught by, what learners come away with, an FAQ, what the last screen offers next and how the course looks in search results.
5. On **Access**, choose who can take it.
6. Choose **Preview** to see it as a visitor, then **Publish**.

Admin → Courses lists every course with its lessons, how many people are enrolled and the share who finished.

## Who can take it

On **Access**, under **Who can take it**:

- **Free with an account**: anyone who signs up can enrol. A signed-out visitor signs up and comes back to the same lesson;
- **Free when they join your email list**: they confirm their address (double opt-in), then the course opens;
- **Included with these plans**: members on the plans you tick. Everyone else sees those plans, with a button to subscribe. You can also pick **any plan with this feature**.

The tab says your choice back in a sentence, such as "Included with Pro." With nothing ticked, only people you enrol can take it.

A draft course's lessons open only to your team. When a member's plan ends, its lessons lock again and their progress is kept, so they pick up where they were if they come back.

## What learners see

- `/courses` lists every published course.
- `/courses/<course>` is the course page: the offer, what learners come away with, the full syllabus with lengths and free previews, what's included, the teacher, the FAQ and a closing offer. Its button follows the visitor: **Start the course**, or **Continue** with the lesson and the minute in the video where they stopped.
- `/courses/<course>/<lesson>` opens the lesson in the player. A lesson they can't open shows the course's offer in its place, with the syllabus beside it.

On a computer, the syllabus sits beside the lesson with a tick for each lesson done, and the frame has previous, next and **Mark complete**. The ← and → keys move between lessons, M marks one complete and S opens the syllabus. On a phone, a bar at the bottom holds previous, **Mark complete** or next, and the syllabus. It hides as they scroll down and comes back as they scroll up.

The player saves the place in a video every ten seconds and when they leave, and watching 90% of it completes the lesson. Finishing the last lesson shows the completion screen with what you offer next.

You design the course page and the course list once in the editor, and every course uses them. Course pages are in your sitemap and site search, and enrolments and completions are sent to your [analytics](/docs/analytics-and-the-audience).

## Comments under lessons

Each lesson has a **Comments** section under it. Learners who can open the lesson ask questions and say what helped, reply one level deep, and heart the comments that helped them. Your teachers' comments are marked **Teacher**, and you can pin one to the top. A member's first comment waits for your approval, and you see what waits in **Admin → Comments**, with one-key actions to approve, hide or delete and a way to mute someone. Turn comments off for a course in its **Details** tab, or for the whole site in **Admin → Comments → Settings**. Nothing is deleted when you do. See [Comments on lessons and posts](/docs/comments) for who can comment, what waits for approval and how to moderate.

## Agents

An [agent connected to your site](/docs/agents-and-the-api) can work on your courses with you. It never publishes one. It can:

- list your courses, or read one's outline: each lesson's page, when it opens and how it's completed (`get_course`);
- start a draft course with its modules (`create_course`). It stays closed to everyone until you choose who can take it and publish it;
- add a lesson at the end of a module (`add_lesson`). The lesson is a draft page that the agent writes like any page, and you publish it;
- translate a course page's words, from its title and FAQ to each module's and lesson's title, into your site's other languages (`get_course_text`, `save_course_translation`). The translation waits in the course's **Translations** tab for you to publish. Lessons are pages, so they're translated as pages;
- check a Kajabi or Teachable export before you import it (`check_course_import`): what importing would create, and each row it can't use and why. It writes nothing. Importing is yours to do, with **Import** in **Admin → Courses**.

How a course is doing, from enrolment to the lesson most people stop at, is in [analytics](/docs/analytics-and-the-audience).
