import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  completedLessonIndexes,
  countWord,
  courseImportInputSchema,
  courseTextFields,
  courseWordDefaults,
  courseWords,
  fillWord,
  htmlToMarkdown,
  outdatedCourseKeys,
  type PublicCourse,
  parseCourseFile,
  parseCsv,
  parseStudentFile,
  progressWord,
  readDate,
  readEmail,
  readMinutes,
  readPercent,
  studentInCourse,
  translateCourse,
} from "@repo/contracts";
import { importedLessonContent } from "../../src/modules/courses/imports.js";

// PRD 99, part C2: reading Kajabi and Teachable files (hand-made fixtures
// laid out like the platforms' exports; see the PRD's notes for where the
// columns come from), and a course in a second language.

const fixture = (name: string) =>
  readFileSync(
    new URL(`../fixtures/course-import/${name}`, import.meta.url),
    "utf8",
  );

test("a CSV reads quoted cells, doubled quotes, line breaks and other delimiters", () => {
  const { header, rows } = parseCsv(
    '﻿Name,Note\r\n"Ada, Countess","Said ""hi""\nthen left"\r\n\r\nGrace,plain\n',
  );
  assert.deepEqual(header, ["Name", "Note"]);
  assert.deepEqual(rows, [
    { line: 2, cells: ["Ada, Countess", 'Said "hi"\nthen left'] },
    { line: 5, cells: ["Grace", "plain"] },
  ]);
  // Semicolons (a European spreadsheet's export) and tabs.
  assert.deepEqual(parseCsv("a;b\n1;2").rows[0]?.cells, ["1", "2"]);
  assert.deepEqual(parseCsv("a\tb\n1\t2").rows[0]?.cells, ["1", "2"]);
});

test("values read the ways the platforms write them", () => {
  assert.equal(readMinutes("5:30"), 6);
  assert.equal(readMinutes("1:02:03"), 63);
  assert.equal(readMinutes("12"), 12);
  assert.equal(readMinutes("12 min"), 12);
  assert.equal(readMinutes("1h 5m"), 65);
  assert.equal(readMinutes("330s"), 6);
  assert.equal(readMinutes("forever"), null);
  assert.equal(readMinutes("0"), null);
  assert.equal(readPercent("45"), 45);
  assert.equal(readPercent("45%"), 45);
  assert.equal(readPercent("0.45"), 45);
  assert.equal(readPercent("120"), null);
  assert.equal(readPercent("lots"), null);
  assert.equal(
    readDate("2026-03-01 09:30:00 UTC")?.toISOString(),
    "2026-03-01T09:30:00.000Z",
  );
  assert.equal(readDate("yesterday"), null);
  assert.equal(readDate("1970-01-01T00:00:00Z"), null);
  assert.equal(readEmail(" GRACE@Example.com "), "grace@example.com");
  assert.equal(readEmail("not-an-email"), null);
});

test("lesson text comes over as Markdown, without scripts or unsafe links", () => {
  const markdown = htmlToMarkdown(
    '<h1>Plan</h1><p>Read <a href="https://example.com/a">this</a> and <a href="javascript:alert(1)">that</a>.</p><script>alert(1)</script><ul><li><strong>One</strong></li><li><em>Two</em></li></ul><img src="http://example.com/x.png" alt="A [chart]"><img src="data:image/png;base64,AA">',
  );
  assert.equal(
    markdown,
    "## Plan\n\nRead [this](https://example.com/a) and that.\n\n- **One**\n- *Two*\n\n![A chart](https://example.com/x.png)",
  );
  assert.equal(
    htmlToMarkdown("Fish &amp; chips\n\n\n\nlater"),
    "Fish & chips\n\nlater",
  );
});

test("a Kajabi course file: products, categories and posts, with each bad row named", () => {
  const { courses, problems, rows } = parseCourseFile(
    "kajabi",
    fixture("kajabi-course.csv"),
  );
  assert.equal(rows, 5);
  assert.equal(courses.length, 1);
  const [course] = courses;
  assert.ok(course);
  assert.equal(course.title, "Launch Week");
  assert.equal(course.key, "kajabi:launch-week");
  assert.deepEqual(
    course.modules.map((module) => [module.title, module.lessons.length]),
    [
      ["Getting started", 2],
      ["The build: Day one", 1],
      ["The build: Day two", 1],
    ],
  );
  const [welcome, onePage] = course.modules[0]?.lessons ?? [];
  assert.ok(welcome && onePage);
  assert.equal(welcome.key, "kajabi:launch-week/getting-started/welcome");
  assert.equal(welcome.line, 2);
  assert.equal(welcome.video, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(welcome.minutes, 6);
  assert.equal(welcome.preview, true);
  assert.match(welcome.text, /\*\*Launch Week\*\*/);
  assert.match(welcome.text, /- Pick a date/);
  assert.equal(onePage.minutes, 12);
  assert.equal(onePage.preview, false);
  assert.match(onePage.text, /\[the guide\]\(https:\/\/example\.com\/guide\)/);
  assert.doesNotMatch(onePage.text, /alert/);
  const setUp = course.modules[1]?.lessons[0];
  assert.equal(setUp?.video, null);
  assert.equal(setUp?.link, "https://fast.wistia.net/medias/abc123");
  assert.equal(setUp?.minutes, 63);
  const shipping = course.modules[2]?.lessons[0];
  assert.equal(shipping?.line, 6);
  assert.equal(shipping?.text, "Plain text body\non two lines.");
  assert.equal(shipping?.video, null);
  assert.equal(shipping?.link, null);
  assert.deepEqual(
    problems.map((problem) => [problem.line, problem.skipped]),
    [
      [4, false], // Wistia: kept as a link
      [5, true], // no title
      [6, false], // a javascript: link, left out
      [6, false], // "forever" isn't a length
    ],
  );
  assert.match(problems[1]?.message ?? "", /No lesson title/);
});

test("a Teachable course file: sections and lectures, same titles kept apart", () => {
  const { courses, problems } = parseCourseFile(
    "teachable",
    fixture("teachable-course.csv"),
  );
  assert.deepEqual(problems, []);
  const [course] = courses;
  assert.equal(course?.key, "teachable:pricing-clinic");
  assert.deepEqual(
    course?.modules.map((module) => module.title),
    ["Section 1: Basics", "Section 2: Practice"],
  );
  const [price, anchors] = course?.modules[0]?.lessons ?? [];
  assert.equal(price?.minutes, 9);
  assert.equal(price?.preview, true);
  assert.equal(price?.text, "A price is a *promise*.");
  assert.equal(
    anchors?.video,
    "https://www.loom.com/share/0123456789abcdef0123456789abcdef",
  );
  assert.equal(anchors?.preview, false);
  assert.deepEqual(
    course?.modules[1]?.lessons.map((lesson) => lesson.key),
    [
      "teachable:pricing-clinic/section-2-practice/your-first-test",
      "teachable:pricing-clinic/section-2-practice/your-first-test-2",
    ],
  );
});

test("a list of video links is one course of numbered lessons", () => {
  const { courses, rows } = parseCourseFile(
    "teachable",
    fixture("video-links.txt"),
    { title: "Office hours" },
  );
  assert.equal(rows, 3);
  assert.equal(courses[0]?.title, "Office hours");
  assert.deepEqual(
    courses[0]?.modules[0]?.lessons.map((lesson) => [
      lesson.title,
      lesson.line,
      lesson.video !== null,
    ]),
    [
      ["Lesson 1", 1],
      ["Lesson 2", 2],
      ["Lesson 3", 4],
    ].map(([title, line]) => [title, line, true]),
  );
});

test("a file without a lesson column says what's missing", () => {
  const { courses, problems } = parseCourseFile("kajabi", "Product,Body\nA,B");
  assert.deepEqual(courses, []);
  assert.match(problems[0]?.message ?? "", /Post Title/);
});

test("Kajabi's people export: one student per address, each bad row named", () => {
  const { students, problems, rows, hasCourse, courseNames } = parseStudentFile(
    "kajabi",
    fixture("kajabi-people.csv"),
  );
  assert.equal(rows, 6);
  assert.equal(hasCourse, true);
  assert.deepEqual(
    students.map((student) => [student.line, student.email, student.name]),
    [
      [2, "ada@example.com", "Ada Lovelace"],
      [3, "grace@example.com", "Grace Hopper"],
      [4, "alan@example.com", "Alan Turing"],
    ],
  );
  assert.deepEqual(students[0]?.courses, ["Launch Week", "Pricing Clinic"]);
  assert.equal(
    students[0]?.enrolledAt?.toISOString(),
    "2026-03-01T09:30:00.000Z",
  );
  assert.equal(students[0]?.percent, null);
  assert.deepEqual(courseNames, ["Launch Week", "Pricing Clinic"]);
  assert.deepEqual(
    problems.map((problem) => [problem.line, problem.skipped]),
    [
      [5, true],
      [6, true],
      [7, true],
    ],
  );
  assert.match(problems[0]?.message ?? "", /No email address/);
  assert.match(problems[1]?.message ?? "", /isn't an email address/);
  assert.match(problems[2]?.message ?? "", /same address as line 2/);
  // Nothing in a problem repeats the row's address.
  for (const problem of problems)
    assert.doesNotMatch(problem.message, /@|not-an-email/);
  assert.equal(studentInCourse(students[1] as never, "launch week"), true);
  assert.equal(studentInCourse(students[2] as never, "Launch Week"), false);
  assert.equal(studentInCourse(students[2] as never, ""), true);
});

test("Teachable's student report: progress and completion carried, bad values noted", () => {
  const { students, problems } = parseStudentFile(
    "teachable",
    fixture("teachable-students.csv"),
  );
  assert.deepEqual(
    students.map((student) => [student.email, student.percent]),
    [
      ["ada@example.com", 100],
      ["grace@example.com", 50],
      ["alan@example.com", null],
      ["katherine@example.com", 0],
    ],
  );
  assert.equal(
    students[0]?.completedAt?.toISOString(),
    "2026-03-01T10:00:00.000Z",
  );
  // Alan's row comes over, with what couldn't be read named.
  assert.deepEqual(
    problems.map((problem) => [problem.line, problem.skipped]),
    [
      [4, false],
      [4, false],
    ],
  );
  const titles = ["One", "Two", "Three", "Four"];
  assert.deepEqual(
    completedLessonIndexes(students[0] as never, titles),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    completedLessonIndexes(students[1] as never, titles),
    [0, 1],
  );
  assert.deepEqual(completedLessonIndexes(students[3] as never, titles), []);
  assert.deepEqual(
    completedLessonIndexes(
      { percent: null, completedAt: null, completed: ["three", "Nope"] },
      titles,
    ),
    [2],
  );
  assert.deepEqual(
    completedLessonIndexes({ percent: 99, completedAt: null, completed: [] }, [
      "A",
      "B",
      "C",
    ]),
    [0, 1],
  );
});

test("a student file needs an email column", () => {
  const { students, problems } = parseStudentFile("teachable", "Name\nAda");
  assert.deepEqual(students, []);
  assert.match(problems[0]?.message ?? "", /No email column/);
});

test("the import's input: students need a course, and invitations are opt-in", () => {
  const course = courseImportInputSchema.parse({
    platform: "kajabi",
    kind: "course",
    file: "x",
  });
  assert.equal(course.invite, false);
  assert.equal(
    courseImportInputSchema.safeParse({
      platform: "kajabi",
      kind: "students",
      file: "x",
    }).success,
    false,
  );
  assert.equal(
    courseImportInputSchema.safeParse({
      platform: "teachable",
      kind: "course",
      file: "x",
      invite: true,
    }).success,
    false,
  );
  assert.equal(
    courseImportInputSchema.safeParse({
      platform: "thinkific",
      kind: "course",
      file: "x",
    }).success,
    false,
  );
});

test("an imported lesson's page: its video, then its words, a link for other videos", () => {
  const played = importedLessonContent(
    {
      title: "Welcome",
      text: "Hello.",
      video: "https://vimeo.com/76979871",
      link: null,
    },
    "Module 1 · Lesson 1",
  );
  const tree = JSON.stringify(played);
  assert.match(tree, /VideoEmbed/);
  assert.match(tree, /"Article"/);
  assert.ok(tree.indexOf("VideoEmbed") < tree.indexOf("Hello."));
  const linked = importedLessonContent(
    {
      title: "Setting up",
      text: "",
      video: null,
      link: "https://fast.wistia.net/medias/abc123",
    },
    "Module 2 · Lesson 1",
  );
  const json = JSON.stringify(linked);
  assert.doesNotMatch(json, /VideoEmbed/);
  assert.match(json, /\[Watch the video\]\(https:\/\/fast\.wistia\.net/);
});

const course = {
  id: "c1",
  slug: "launch-week",
  title: "Launch Week",
  summary: "Ship in a week.",
  about: "All about it.",
  cover: null,
  teachers: [],
  outcomes: ["A plan", "A page"],
  faq: [{ question: "How long?", answer: "A week." }],
  followUp: null,
  seoTitle: "",
  seoDescription: "Launch in a week",
  modules: [
    {
      id: "m1",
      title: "Getting started",
      lessons: [
        { id: "l1", title: "Welcome", path: "/courses/launch-week/welcome" },
      ],
    },
  ],
} as unknown as PublicCourse;

test("a course's words to translate, and the course in another language", () => {
  const fields = courseTextFields(course);
  assert.deepEqual(
    fields.map((field) => field.key),
    [
      "title",
      "summary",
      "about",
      "outcomes.0",
      "outcomes.1",
      "faq.0.question",
      "faq.0.answer",
      "module.m1",
      "lesson.l1",
      "seoDescription",
    ],
  );
  const french = translateCourse(
    course,
    {
      title: "Semaine de lancement",
      "outcomes.1": "Une page",
      "lesson.l1": "Bienvenue",
      summary: "  ",
    },
    new Map([["l1", "/fr/courses/launch-week/welcome"]]),
  );
  assert.equal(french.title, "Semaine de lancement");
  assert.equal(french.summary, "Ship in a week.");
  assert.deepEqual(french.outcomes, ["A plan", "Une page"]);
  assert.equal(french.modules[0]?.lessons[0]?.title, "Bienvenue");
  assert.equal(
    french.modules[0]?.lessons[0]?.path,
    "/fr/courses/launch-week/welcome",
  );
  assert.equal(french.modules[0]?.title, "Getting started");
  // A field changed since it was translated.
  assert.deepEqual(
    outdatedCourseKeys(
      { title: "Launch Week", summary: "Ship in two weeks." },
      fields,
    ),
    ["summary"],
  );
});

test("the player's fixed words: a language's own, English where it has none", () => {
  const words = courseWords({
    markComplete: "Marquer comme terminé",
    next: "x",
    nextLesson: " ",
  });
  assert.equal(words.markComplete, "Marquer comme terminé");
  assert.equal(words.nextLesson, courseWordDefaults.nextLesson);
  assert.equal("next" in words, false);
  const fr = courseWords({
    lessonOne: "{count} leçon",
    lessonMany: "{count} leçons",
    progress: "{done} sur {total}",
  });
  assert.equal(countWord(fr, 1, "lesson"), "1 leçon");
  assert.equal(countWord(fr, 3, "lesson"), "3 leçons");
  assert.equal(progressWord(fr, 2, 9), "2 sur 9 leçons");
  assert.equal(progressWord(courseWords(), 1, 1), "1 of 1 lesson");
  assert.equal(
    fillWord("Lesson {number}, {title} {missing}", { number: 2, title: "Hi" }),
    "Lesson 2, Hi {missing}",
  );
});
