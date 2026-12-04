// Course import (PRD 99, part C2): a course and its students brought over
// from Kajabi or Teachable. A course comes from a CSV of its lessons (the
// platform's export, or a sheet laid out like one) or from a list of video
// links; students come from a people or progress CSV, with the course they
// were enrolled in and how far they got. Everything here is pure: the
// browser and the server read a file the same way, so the dry run the
// owner sees is the import the server runs.
//
// Column names follow each platform's export as documented in their help
// centres (see PRD 99, part C2's notes); a sheet laid out by hand works too,
// because each field takes several names. Nothing here logs or keeps a
// row's contents.

import { z } from "zod";
import { courseLimits, slugify } from "./courses.js";
import { parseVideoUrl } from "./embeds.js";

export const courseImportPlatforms = ["kajabi", "teachable"] as const;
export const courseImportPlatformSchema = z.enum(courseImportPlatforms);
export type CourseImportPlatform = z.infer<typeof courseImportPlatformSchema>;
export const courseImportPlatformNames: Record<CourseImportPlatform, string> = {
  kajabi: "Kajabi",
  teachable: "Teachable",
};

export const courseImportKinds = ["course", "students"] as const;
export const courseImportKindSchema = z.enum(courseImportKinds);
export type CourseImportKind = z.infer<typeof courseImportKindSchema>;

export const courseImportLimits = {
  /** A file's characters: about 60,000 students' rows. */
  bytes: 6 * 1024 * 1024,
  /** Rows in a student file. */
  students: 50_000,
  /** Rows in a course file (lessons). */
  lessons: courseLimits.lessons * 5,
  /** Courses in one course file. */
  courses: 5,
  /** Student rows done in the request itself; more go to the queue. */
  inline: 200,
  /** Rows a dry run lists, and problems it names. */
  sample: 50,
  problems: 200,
  /** A lesson's text, as Markdown. */
  text: 50_000,
} as const;

/** Said of a file over `courseImportLimits.bytes`, wherever it's caught. */
export const courseImportTooLarge = `That file is over ${courseImportLimits.bytes / 1024 / 1024} MB: split it in two`;

/* CSV ------------------------------------------------------------------ */

export type CsvRow = { line: number; cells: string[] };

/**
 * A CSV file as its header and rows (RFC 4180): quoted fields may hold the
 * delimiter, doubled quotes and line breaks; a byte-order mark is dropped;
 * the delimiter is a comma, semicolon or tab, whichever the header uses
 * most. `line` is the line a row starts on, counting the header as 1, so a
 * report can point at it. Blank rows are skipped.
 */
export function parseCsv(text: string): { header: string[]; rows: CsvRow[] } {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = [",", ";", "\t"].reduce((best, candidate) =>
    count(firstLine, candidate) > count(firstLine, best) ? candidate : best,
  );
  const records: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  let touched = false;
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (touched || cells.some((value) => value.trim() !== ""))
      records.push({ line: start, cells });
    cells = [];
    touched = false;
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string;
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (char === "\n") line++;
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
      touched = true;
    } else if (char === delimiter) {
      endCell();
      touched = true;
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      endRow();
      line++;
      start = line;
    } else cell += char;
  }
  if (cell !== "" || cells.length) endRow();
  const [head, ...rows] = records;
  return {
    header: (head?.cells ?? []).map((value) => value.trim()),
    rows: rows.filter((row) => row.cells.some((value) => value.trim() !== "")),
  };
}

function count(text: string, char: string) {
  let n = 0;
  for (const c of text) if (c === char) n++;
  return n;
}

/** A header as a key: lowercase letters and digits, "%" as "percent". */
export const headerKey = (header: string) =>
  header
    .toLowerCase()
    .replace(/%/g, "percent")
    .replace(/\(utc\)|\butc\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/**
 * Which column holds each field: the first header that matches one of the
 * field's names, in the names' order. -1 when none does.
 */
export function columns<Field extends string>(
  header: string[],
  names: Record<Field, readonly string[]>,
): Record<Field, number> {
  const keys = header.map(headerKey);
  const out = {} as Record<Field, number>;
  for (const field of Object.keys(names) as Field[]) {
    out[field] = -1;
    for (const name of names[field]) {
      const at = keys.indexOf(name);
      if (at >= 0) {
        out[field] = at;
        break;
      }
    }
  }
  return out;
}

export const cellOf = (row: CsvRow, at: number) =>
  at < 0 ? "" : (row.cells[at] ?? "").trim();

/* Reading values -------------------------------------------------------- */

const yes = new Set(["true", "yes", "y", "1", "free", "x", "on", "preview"]);
/** "Yes", "TRUE", "1", "free" as true. */
export const readYes = (value: string) => yes.has(value.trim().toLowerCase());

/**
 * A lesson's length in whole minutes, rounded up: "5:30", "1:02:03",
 * "12", "12 min", "1h 5m", "330s". Null when it can't be read or is out of
 * range (1 to 600 minutes).
 */
export function readMinutes(value: string): number | null {
  const text = value.trim().toLowerCase();
  if (!text) return null;
  let seconds: number | null = null;
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?$/.exec(text);
  if (clock) {
    const [, h = "0", m = "0", s = "0"] = clock;
    seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  } else if (/^\d+(?:\.\d+)?$/.test(text)) {
    // A bare number is minutes, unless it's too long to be: then seconds.
    const n = Number(text);
    seconds = n > courseLimits.minutes ? n : n * 60;
  } else {
    const parts =
      /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d+)\s*s(?:ec(?:ond)?s?)?)?$/.exec(
        text,
      );
    if (parts && (parts[1] || parts[2] || parts[3]))
      seconds =
        Number(parts[1] ?? 0) * 3600 +
        Number(parts[2] ?? 0) * 60 +
        Number(parts[3] ?? 0);
  }
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0)
    return null;
  const minutes = Math.ceil(seconds / 60);
  return minutes >= 1 && minutes <= courseLimits.minutes ? minutes : null;
}

/** "45", "45%", "0.45" (a share) as a whole percentage; null otherwise. */
export function readPercent(value: string): number | null {
  const text = value.trim().replace(/\s*%$/, "");
  if (!text || !/^\d+(?:\.\d+)?$/.test(text)) return null;
  let n = Number(text);
  if (!value.includes("%") && n > 0 && n < 1 && text.includes(".")) n *= 100;
  if (n < 0 || n > 100) return null;
  return Math.round(n);
}

/**
 * A date the platforms write ("2026-03-01 09:30:00 UTC", ISO); null
 * otherwise. A time with no zone is UTC, not the server's local time.
 */
export function readDate(value: string): Date | null {
  const text = value
    .trim()
    .replace(/\s+UTC$/i, "Z")
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2")
    .replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/, "$1Z");
  if (!text) return null;
  const at = new Date(text);
  const time = at.getTime();
  // Before 2000 or in the future is a misread, not an enrolment.
  if (Number.isNaN(time) || time < 946_684_800_000 || time > Date.now() + 864e5)
    return null;
  return at;
}

const emailPattern = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
/** An address as it's kept (trimmed, lowercase), or null when it isn't one. */
export function readEmail(value: string): string | null {
  const text = value.trim().toLowerCase();
  return text.length <= 254 && emailPattern.test(text) ? text : null;
}

/** A list in one cell: "A; B", "A | B", "A, B", or one a line. */
export function readList(value: string, commas = false) {
  return value
    .split(commas ? /[;|\n,]/ : /[;|\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/* Lesson text --------------------------------------------------------- */

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};
/** Text with its HTML entities (named and numeric) decoded. */
export function decodeEntities(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1]?.toLowerCase() === "x"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : "";
      }
      return entities[name.toLowerCase()] ?? whole;
    },
  );
}

/** An https (or site) address, or null: no script or data links come over. */
function safeHref(href: string) {
  const value = decodeEntities(href.trim());
  if (/^https:\/\//i.test(value) || /^\/(?![/\\])/.test(value))
    return value.replace(/[()\s]/g, encodeURIComponent);
  if (/^http:\/\//i.test(value))
    return `https://${value.slice(7)}`.replace(/[()\s]/g, encodeURIComponent);
  return null;
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(2)
    .find((value) => value !== undefined) ?? "";

/**
 * A lesson's text from the platform (HTML, or plain text) as Markdown:
 * paragraphs, headings (as level 2 and 3), bold, italic, links and images
 * over https, lists and quotes. Scripts, styles and every other tag are
 * dropped, their words kept.
 */
export function htmlToMarkdown(html: string): string {
  if (!/<[a-z!/]/i.test(html))
    return decodeEntities(html)
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  let text = html
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\n+/g, " ");
  text = text
    .replace(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi, "\n\n## $1\n\n")
    .replace(/<h[3-6]\b[^>]*>([\s\S]*?)<\/h[3-6]>/gi, "\n\n### $1\n\n")
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner: string) =>
      inner.trim() ? `**${inner.trim()}**` : "",
    )
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner: string) =>
      inner.trim() ? `*${inner.trim()}*` : "",
    )
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner) => {
      const href = safeHref(attr(`<a ${attrs}>`, "href"));
      const words = String(inner)
        .replace(/<[^>]+>/g, "")
        .trim();
      return href && words ? `[${words}](${href})` : words;
    })
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = safeHref(attr(tag, "src"));
      return src?.startsWith("https://")
        ? `\n\n![${attr(tag, "alt").replace(/[[\]]/g, "")}](${src})\n\n`
        : "";
    })
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(ul|ol)>/gi, "\n\n")
    .replace(
      /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,
      (_, inner) =>
        `\n\n> ${String(inner)
          .replace(/<[^>]+>/g, "")
          .trim()}\n\n`,
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|h\d|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((row) => row.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* Courses ----------------------------------------------------------------- */

/**
 * The names each course field takes, as header keys (`headerKey`), the
 * platform's own first. Kajabi: product, category, subcategory, post.
 * Teachable: course, section, lecture.
 */
const courseColumns = {
  kajabi: {
    course: [
      "product",
      "producttitle",
      "productname",
      "course",
      "coursename",
      "coursetitle",
    ],
    module: [
      "category",
      "categorytitle",
      "categoryname",
      "module",
      "moduletitle",
      "section",
    ],
    submodule: ["subcategory", "subcategorytitle", "subcategoryname"],
    lesson: [
      "post",
      "posttitle",
      "postname",
      "lesson",
      "lessontitle",
      "title",
      "name",
    ],
    text: [
      "postbody",
      "body",
      "postcontent",
      "content",
      "description",
      "text",
      "html",
    ],
    video: [
      "videourl",
      "video",
      "videolink",
      "postvideo",
      "media",
      "mediaurl",
      "url",
      "embedurl",
    ],
    minutes: [
      "duration",
      "videoduration",
      "length",
      "minutes",
      "durationminutes",
    ],
    preview: ["preview", "freepreview", "ispreview", "free", "sample"],
  },
  teachable: {
    course: ["course", "coursename", "coursetitle", "product", "productname"],
    module: [
      "section",
      "sectiontitle",
      "sectionname",
      "module",
      "moduletitle",
      "chapter",
      "category",
    ],
    submodule: [],
    lesson: [
      "lecture",
      "lecturetitle",
      "lecturename",
      "lesson",
      "lessontitle",
      "title",
      "name",
    ],
    text: ["lecturetext", "text", "body", "content", "description", "html"],
    video: [
      "videourl",
      "video",
      "videolink",
      "lecturevideo",
      "media",
      "mediaurl",
      "url",
      "embedurl",
    ],
    minutes: [
      "duration",
      "videoduration",
      "length",
      "minutes",
      "durationminutes",
    ],
    preview: ["freepreview", "preview", "ispreview", "free", "sample"],
  },
} as const satisfies Record<
  CourseImportPlatform,
  Record<string, readonly string[]>
>;

export type ImportedLesson = {
  /** The lesson's place in its platform, for re-runs: platform:course/module/lesson. */
  key: string;
  line: number;
  title: string;
  /** Its text as Markdown. */
  text: string;
  /** A YouTube, Vimeo or Loom link the lesson plays, or null. */
  video: string | null;
  /** Any other video link, kept as a link in the text. */
  link: string | null;
  minutes: number | null;
  preview: boolean;
};
export type ImportedModule = {
  key: string;
  title: string;
  lessons: ImportedLesson[];
};
export type ImportedCourse = {
  key: string;
  title: string;
  modules: ImportedModule[];
};
export type ImportProblem = {
  line: number;
  message: string;
  /** Skipped: the row brought nothing over. Otherwise it came with a note. */
  skipped: boolean;
};

const looksLikeUrl = (value: string) => /^(https?:\/\/|www\.)\S+$/i.test(value);

/** A slug for a key: the title's, or "untitled". */
const keyPart = (title: string) => slugify(title, 60) || "untitled";

/** "Lesson" names in a file, kept unique per module with "-2", "-3". */
function uniqueKey(base: string, taken: Set<string>) {
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  taken.add(key);
  return key;
}

/**
 * A course file as the courses in it: modules in the order they first
 * appear, lessons in file order. A plain list of video links (one a line,
 * no header) is one course of lessons named by number, titled `title`.
 */
export function parseCourseFile(
  platform: CourseImportPlatform,
  text: string,
  { title = "" }: { title?: string } = {},
): { courses: ImportedCourse[]; problems: ImportProblem[]; rows: number } {
  const problems: ImportProblem[] = [];
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((row) => row.trim());
  const filled = lines.filter(Boolean);
  // Video links, one a line.
  if (filled.length && filled.every((row) => looksLikeUrl(row))) {
    const courseTitle = title.trim() || "Imported course";
    const ck = `${platform}:${keyPart(courseTitle)}`;
    const lessons: ImportedLesson[] = [];
    const taken = new Set<string>();
    lines.forEach((row, index) => {
      if (!row) return;
      const lesson = lessonOf({
        line: index + 1,
        title: `Lesson ${lessons.length + 1}`,
        text: "",
        video: row,
        minutes: "",
        preview: "",
        problems,
      });
      lessons.push({
        ...lesson,
        key: `${ck}/lessons/${uniqueKey(`lesson-${lessons.length + 1}`, taken)}`,
      });
    });
    return {
      courses: lessons.length
        ? [
            {
              key: ck,
              title: courseTitle.slice(0, courseLimits.title),
              modules: [{ key: `${ck}/lessons`, title: "Lessons", lessons }],
            },
          ]
        : [],
      problems,
      rows: filled.length,
    };
  }
  const { header, rows } = parseCsv(text);
  const at = columns(header, courseColumns[platform]);
  if (at.lesson < 0) {
    problems.push({
      line: 1,
      message: `No lesson column. ${courseImportPlatformNames[platform]}'s export names it ${platform === "kajabi" ? '"Post Title"' : '"Lecture"'}; a "Title" column works too.`,
      skipped: true,
    });
    return { courses: [], problems, rows: rows.length };
  }
  const courses = new Map<string, ImportedCourse>();
  const modulesOf = new Map<string, Map<string, ImportedModule>>();
  const lessonKeys = new Map<string, Set<string>>();
  for (const row of rows.slice(0, courseImportLimits.lessons)) {
    const lessonTitle = cellOf(row, at.lesson);
    if (!lessonTitle) {
      problems.push({
        line: row.line,
        message: "No lesson title, so this row was skipped.",
        skipped: true,
      });
      continue;
    }
    const courseTitle = (
      cellOf(row, at.course) ||
      title.trim() ||
      "Imported course"
    ).slice(0, courseLimits.title);
    const ck = `${platform}:${keyPart(courseTitle)}`;
    let course = courses.get(ck);
    if (!course) {
      if (courses.size >= courseImportLimits.courses) {
        problems.push({
          line: row.line,
          message: `A file brings at most ${courseImportLimits.courses} courses; this row's course was skipped.`,
          skipped: true,
        });
        continue;
      }
      course = { key: ck, title: courseTitle, modules: [] };
      courses.set(ck, course);
      modulesOf.set(ck, new Map());
    }
    const sub = cellOf(row, at.submodule);
    const moduleTitle = (
      [cellOf(row, at.module), sub].filter(Boolean).join(": ") || "Lessons"
    ).slice(0, courseLimits.moduleTitle);
    const mk = `${ck}/${keyPart(moduleTitle)}`;
    const modules = modulesOf.get(ck) as Map<string, ImportedModule>;
    let module = modules.get(mk);
    if (!module) {
      if (modules.size >= courseLimits.modules) {
        problems.push({
          line: row.line,
          message: `A course holds at most ${courseLimits.modules} modules; this row was skipped.`,
          skipped: true,
        });
        continue;
      }
      module = { key: mk, title: moduleTitle, lessons: [] };
      modules.set(mk, module);
      course.modules.push(module);
    }
    const count = course.modules.reduce(
      (sum, one) => sum + one.lessons.length,
      0,
    );
    if (count >= courseLimits.lessons) {
      problems.push({
        line: row.line,
        message: `A course holds at most ${courseLimits.lessons} lessons; this row was skipped.`,
        skipped: true,
      });
      continue;
    }
    const lesson = lessonOf({
      line: row.line,
      title: lessonTitle,
      text: cellOf(row, at.text),
      video: cellOf(row, at.video),
      minutes: cellOf(row, at.minutes),
      preview: cellOf(row, at.preview),
      problems,
    });
    const taken = lessonKeys.get(mk) ?? new Set<string>();
    lessonKeys.set(mk, taken);
    module.lessons.push({
      ...lesson,
      key: `${mk}/${uniqueKey(keyPart(lesson.title), taken)}`,
    });
  }
  if (rows.length > courseImportLimits.lessons)
    problems.push({
      line: (rows[courseImportLimits.lessons]?.line ?? 0) as number,
      message: `Only the first ${courseImportLimits.lessons} rows are read.`,
      skipped: true,
    });
  return { courses: [...courses.values()], problems, rows: rows.length };
}

function lessonOf({
  line,
  title,
  text,
  video,
  minutes,
  preview,
  problems,
}: {
  line: number;
  title: string;
  text: string;
  video: string;
  minutes: string;
  preview: string;
  problems: ImportProblem[];
}): Omit<ImportedLesson, "key"> {
  const markdown = htmlToMarkdown(text).slice(0, courseImportLimits.text);
  const href = video
    ? safeHref(video.startsWith("www.") ? `https://${video}` : video)
    : null;
  const plays = href && parseVideoUrl(href) ? href : null;
  if (video && !href)
    problems.push({
      line,
      message: "The video link isn't a web address, so it was left out.",
      skipped: false,
    });
  else if (href && !plays)
    problems.push({
      line,
      message:
        "Only YouTube, Vimeo and Loom videos play in a lesson; this one is kept as a link in the lesson's text.",
      skipped: false,
    });
  const length = readMinutes(minutes);
  if (minutes && length === null)
    problems.push({
      line,
      message: `Couldn't read the length "${minutes.slice(0, 20)}"; set it in the outline.`,
      skipped: false,
    });
  return {
    line,
    title: title.slice(0, courseLimits.lessonTitle),
    text: markdown,
    video: plays,
    link: href && !plays ? href : null,
    minutes: length,
    preview: preview ? readYes(preview) : false,
  };
}

/* Students ---------------------------------------------------------------- */

/**
 * The names each student field takes. Kajabi's people export: Name,
 * Email, Products, Created At, Last Activity; its progress report adds
 * Progress and Completed At. Teachable's student export: Name, Email,
 * Course, Enrolled At, Percent Complete, Completed At.
 */
const studentColumns = {
  email: ["email", "emailaddress", "studentemail", "useremail", "contactemail"],
  name: ["name", "fullname", "studentname", "username", "contactname"],
  first: ["firstname", "givenname"],
  last: ["lastname", "surname", "familyname"],
  course: [
    "products",
    "product",
    "course",
    "courses",
    "coursename",
    "coursetitle",
    "producttitle",
    "enrolledcourses",
    "offers",
    "offer",
  ],
  enrolledAt: [
    "enrolledat",
    "enrolleddate",
    "enrollmentdate",
    "enrolmentdate",
    "dateenrolled",
    "grantedat",
    "purchasedat",
    "joined",
    "joinedat",
    "signedup",
    "signupdate",
    "createdat",
  ],
  percent: [
    "percentcomplete",
    "percentcompleted",
    "progress",
    "progresspercent",
    "completion",
    "completionpercent",
    "percentagecomplete",
    "coursecompletion",
    "courseprogress",
    "completedpercent",
  ],
  completedAt: [
    "completedat",
    "completeddate",
    "completiondate",
    "datecompleted",
    "finishedat",
  ],
  completedLessons: [
    "completedlectures",
    "completedposts",
    "completedlessons",
    "lecturescompleted",
    "postscompleted",
    "lessonscompleted",
  ],
} as const;

export type ImportedStudent = {
  line: number;
  email: string;
  name: string;
  /** The courses (products) the row names; empty when the file has none. */
  courses: string[];
  enrolledAt: Date | null;
  /** How far they got, 0 to 100; null when the file doesn't say. */
  percent: number | null;
  completedAt: Date | null;
  /** Lesson titles they finished, when the file lists them. */
  completed: string[];
};

/**
 * A student file as its students, one per address (a second row for an
 * address already read is skipped and named), with what's wrong with each
 * row that couldn't be read.
 */
export function parseStudentFile(
  _platform: CourseImportPlatform,
  text: string,
): {
  students: ImportedStudent[];
  problems: ImportProblem[];
  rows: number;
  /** Whether the file says which course each row is for. */
  hasCourse: boolean;
  /** The courses the file names, most rows first. */
  courseNames: string[];
} {
  const problems: ImportProblem[] = [];
  const { header, rows } = parseCsv(text);
  const at = columns(header, studentColumns);
  if (at.email < 0) {
    problems.push({
      line: 1,
      message: 'No email column: the file needs one named "Email".',
      skipped: true,
    });
    return {
      students: [],
      problems,
      rows: rows.length,
      hasCourse: false,
      courseNames: [],
    };
  }
  const seen = new Map<string, number>();
  const students: ImportedStudent[] = [];
  const names = new Map<string, number>();
  for (const row of rows.slice(0, courseImportLimits.students)) {
    const raw = cellOf(row, at.email);
    const email = readEmail(raw);
    if (!email) {
      problems.push({
        line: row.line,
        message: raw
          ? "That isn't an email address, so this row was skipped."
          : "No email address, so this row was skipped.",
        skipped: true,
      });
      continue;
    }
    const earlier = seen.get(email);
    if (earlier !== undefined) {
      problems.push({
        line: row.line,
        message: `The same address as line ${earlier}, so this row was skipped.`,
        skipped: true,
      });
      continue;
    }
    seen.set(email, row.line);
    const name = (
      cellOf(row, at.name) ||
      [cellOf(row, at.first), cellOf(row, at.last)].filter(Boolean).join(" ")
    ).slice(0, 120);
    const courses = readList(cellOf(row, at.course), true);
    for (const course of courses)
      names.set(course, (names.get(course) ?? 0) + 1);
    const percentCell = cellOf(row, at.percent);
    const percent = percentCell ? readPercent(percentCell) : null;
    if (percentCell && percent === null)
      problems.push({
        line: row.line,
        message: `Couldn't read the progress "${percentCell.slice(0, 20)}"; they're enrolled without it.`,
        skipped: false,
      });
    const enrolledCell = cellOf(row, at.enrolledAt);
    const enrolledAt = enrolledCell ? readDate(enrolledCell) : null;
    const completedCell = cellOf(row, at.completedAt);
    const completedAt = completedCell ? readDate(completedCell) : null;
    if ((enrolledCell && !enrolledAt) || (completedCell && !completedAt))
      problems.push({
        line: row.line,
        message: "Couldn't read a date, so today's is used.",
        skipped: false,
      });
    students.push({
      line: row.line,
      email,
      name,
      courses,
      enrolledAt,
      percent,
      completedAt,
      completed: readList(cellOf(row, at.completedLessons)),
    });
  }
  if (rows.length > courseImportLimits.students)
    problems.push({
      line: rows[courseImportLimits.students]?.line ?? 0,
      message: `Only the first ${courseImportLimits.students.toLocaleString("en")} rows are read; import the rest as a second file.`,
      skipped: true,
    });
  return {
    students,
    problems,
    rows: rows.length,
    hasCourse: at.course >= 0,
    courseNames: [...names.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([course]) => course)
      .slice(0, 50),
  };
}

/** Whether a row's courses include the one the owner matched it to. */
export function studentInCourse(student: ImportedStudent, match: string) {
  if (!match) return true;
  const wanted = match.trim().toLowerCase();
  return student.courses.some((course) => course.toLowerCase() === wanted);
}

/**
 * The lessons a student finished, as indexes into the course's lessons in
 * order: the ones the file names by title, else the first share of them
 * their percentage covers (100% is every one). Never more than there are.
 */
export function completedLessonIndexes(
  student: Pick<ImportedStudent, "percent" | "completed" | "completedAt">,
  titles: readonly string[],
): number[] {
  if (student.completed.length) {
    const wanted = new Set(
      student.completed.map((t) => t.trim().toLowerCase()),
    );
    return titles.flatMap((title, index) =>
      wanted.has(title.trim().toLowerCase()) ? [index] : [],
    );
  }
  const percent = student.completedAt ? 100 : (student.percent ?? 0);
  const count = Math.min(
    titles.length,
    Math.floor((percent / 100) * titles.length + 1e-9),
  );
  return Array.from({ length: count }, (_, index) => index);
}

/* The API ----------------------------------------------------------------- */

export const courseImportInputSchema = z
  .object({
    platform: courseImportPlatformSchema,
    kind: courseImportKindSchema,
    /** The file's text, read in the browser. */
    file: z
      .string()
      .min(1, "Choose a file")
      .max(courseImportLimits.bytes, courseImportTooLarge),
    /** A course file without a course column, or a list of video links: its title. */
    title: z.string().trim().max(courseLimits.title).optional(),
    /** Students: the course they're enrolled in. */
    courseId: z.string().min(1).max(200).optional(),
    /** Students: only rows naming this course (the file's own name for it). */
    match: z.string().trim().max(200).optional(),
    /**
     * Students: email each one an invitation to sign in, through the course
     * emails with their opt-outs. Off unless the owner turns it on.
     */
    invite: z.boolean().default(false),
  })
  .superRefine((input, ctx) => {
    if (input.kind === "students" && !input.courseId)
      ctx.addIssue({
        code: "custom",
        path: ["courseId"],
        message: "Choose the course they're enrolled in",
      });
    if (input.kind === "course" && input.invite)
      ctx.addIssue({
        code: "custom",
        path: ["invite"],
        message: "Invitations are for students",
      });
  });
export type CourseImportInput = z.infer<typeof courseImportInputSchema>;

/** A row that was skipped or needs a look, in any import's report. */
export const courseImportProblemSchema = z.object({
  line: z.number().int(),
  message: z.string(),
  skipped: z.boolean(),
});

/** One row of a dry run or report: what it is and what happens to it. */
export const courseImportRowSchema = z.object({
  line: z.number().int(),
  /** A lesson's or module's title, or a student's address (masked for viewers). */
  label: z.string(),
  action: z.enum(["create", "update", "unchanged", "skip", "error"]),
  detail: z.string(),
});
export type CourseImportRow = z.infer<typeof courseImportRowSchema>;

export const courseImportCountsSchema = z.object({
  courses: z.number().int().default(0),
  modules: z.number().int().default(0),
  lessons: z.number().int().default(0),
  accounts: z.number().int().default(0),
  enrolments: z.number().int().default(0),
  progress: z.number().int().default(0),
  completed: z.number().int().default(0),
  invited: z.number().int().default(0),
  unchanged: z.number().int().default(0),
  skipped: z.number().int().default(0),
  failed: z.number().int().default(0),
});
export type CourseImportCounts = z.infer<typeof courseImportCountsSchema>;
export const emptyImportCounts = (): CourseImportCounts =>
  courseImportCountsSchema.parse({});

/** A dry run: what applying would do. Nothing has been written. */
export const courseImportCheckSchema = z.object({
  platform: courseImportPlatformSchema,
  kind: courseImportKindSchema,
  rows: z.number().int(),
  /** What applying adds (accounts and enrolments new to the site). */
  counts: courseImportCountsSchema,
  /** Students: queued for the background, past the inline limit. */
  queued: z.boolean(),
  courses: z.array(
    z.object({
      title: z.string(),
      /** The course already here from an earlier import, if any. */
      courseId: z.string().nullable(),
      modules: z.number().int(),
      lessons: z.number().int(),
    }),
  ),
  /** Students: the courses the file names, to match against. */
  courseNames: z.array(z.string()),
  sample: z.array(courseImportRowSchema),
  problems: z.array(courseImportProblemSchema),
  /** Problems past the list's cap. */
  moreProblems: z.number().int(),
  /** Whether course emails can send invitations here. */
  invitesReady: z.boolean(),
});
export type CourseImportCheck = z.infer<typeof courseImportCheckSchema>;

export const courseImportStatuses = [
  "queued",
  "running",
  "done",
  "failed",
] as const;
export const courseImportStatusSchema = z.enum(courseImportStatuses);

/** An import as its report lists it. */
export const courseImportSchema = z.object({
  id: z.string(),
  platform: courseImportPlatformSchema,
  kind: courseImportKindSchema,
  status: courseImportStatusSchema,
  courseId: z.string().nullable(),
  courseTitle: z.string().nullable(),
  total: z.number().int(),
  done: z.number().int(),
  counts: courseImportCountsSchema,
  invite: z.boolean(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  /** Rows that were skipped or failed, with why (first 200). */
  problems: z.array(courseImportRowSchema),
  moreProblems: z.number().int(),
});
export type CourseImport = z.infer<typeof courseImportSchema>;
export const courseImportListSchema = z.object({
  imports: z.array(
    courseImportSchema.omit({ problems: true, moreProblems: true }),
  ),
});
