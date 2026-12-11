// The course pages' and the player's fixed words (PRD 99, part C2): English
// by default, one set per language for the whole site, and the counts and
// names a course page shows with them. Apart from the translations' API
// (course-translations.ts) so the page fields (data-fields.ts) can read
// them anywhere in the contracts' import graph.

import { formatMinutes, type PublicCourse } from "./courses.js";

/* The fixed words ------------------------------------------------------------- */

/**
 * The words the lesson player and the course pages write themselves, in
 * English. `{name}` marks a value filled in where it shows.
 */
export const courseWordDefaults = {
  moduleLesson: "Module {module} · Lesson {lesson}",
  freePreview: "Free preview",
  markComplete: "Mark complete",
  completed: "Completed",
  orPressM: "or press M",
  previousLesson: "Previous lesson",
  nextLesson: "Next lesson",
  lastLesson: "That's the last lesson",
  backToCourse: "Back to the course",
  syllabus: "Syllabus",
  closeSyllabus: "Close the syllabus",
  lessonDone: "Lesson done.",
  lessonDoneLeft: "Lesson done. {left} left.",
  markedNotDone: "Marked as not done.",
  notSaved: "That didn't save. Check your connection and try again.",
  quizPassed: "Quiz passed. Lesson done.",
  previewNote: "This lesson is a free preview.",
  keepGoing: "Enrol to keep going.",
  keepGoingMore: "Enrol to keep going: {count} more.",
  enrol: "Enrol",
  pickedUp: "Picked up where you left off, at {time}.",
  done: "Done",
  notOpenYet: "Not open yet",
  locked: "Locked",
  lessonOne: "{count} lesson",
  lessonMany: "{count} lessons",
  moduleOne: "{count} module",
  moduleMany: "{count} modules",
  progress: "{done} of {total}",
  free: "Free",
  freeWithEmail: "Free with email",
  with: "With {names}",
  alsoTeaches: "Also teaches:",
  noCourses: "No courses yet. Check back soon.",
  comingSoon: "The first lessons are on their way.",
  start: "Start the course",
  continue: "Continue",
  watchAgain: "Watch again",
  enrolled: "You're enrolled.",
  finished: "You've finished this course.",
  openToYou: "This course is open to you.",
  watchFree: "Watch a free lesson: {title}",
  courseComplete: "Course complete",
  youFinished: "You finished {title}",
  progressStays:
    "{progress} done. Your progress stays here whenever you want to come back to a lesson.",
  stayHere: "Stay on this lesson",
  checkBack: "Check back soon.",
  moduleProgress: "{done} of {total} done",
  resumeLesson: "Lesson {number}, {title}",
  resumeFrom: "from {time}",
  includedMinutes: "{time} of lessons",
  includedLessons: "{lessons} in {modules}",
  includedPreviewOne: "{count} free preview lesson, open to anyone",
  includedPreviewMany: "{count} free preview lessons, open to anyone",
  includedCertificate:
    "A certificate of completion when you finish, with a link anyone can check",
  includedPlace:
    "Your place is saved, so you pick up where you left off on any device",
  // The lesson's controls under its video (PRD 128).
  lessonControls: "Lesson controls",
  back15: "Back 15 seconds",
  forward15: "Forward 15 seconds",
  play: "Play",
  pause: "Pause",
  speed: "Speed",
  listen: "Listen",
  listening:
    "Playing as audio: it keeps going with the screen off, and the lock screen has its controls.",
  chapters: "Chapters",
} as const;
export type CourseWordKey = keyof typeof courseWordDefaults;
export type CourseWords = Record<CourseWordKey, string>;
export const courseWordKeys = Object.keys(
  courseWordDefaults,
) as CourseWordKey[];

/** Where each word shows, for the person translating them. */
export const courseWordLabels: Record<CourseWordKey, string> = {
  moduleLesson: "Above a lesson",
  freePreview: "A preview lesson's mark",
  markComplete: "The player's button",
  completed: "The player's button, once done",
  orPressM: "Beside the button",
  previousLesson: "The previous lesson's link",
  nextLesson: "The next lesson's link",
  lastLesson: "After the last lesson",
  backToCourse: "The link back to the course",
  syllabus: "The syllabus",
  closeSyllabus: "Closes the syllabus on a phone",
  lessonDone: "Said when a lesson is done",
  lessonDoneLeft: "Said when a lesson is done, with lessons left",
  markedNotDone: "Said when a lesson is unticked",
  notSaved: "When progress doesn't save",
  quizPassed: "When a quiz is passed",
  previewNote: "Over a preview lesson",
  keepGoing: "Over a preview lesson",
  keepGoingMore: "Over a preview lesson, with how many more",
  enrol: "The enrol link",
  pickedUp: "When a video carries on",
  done: "A done lesson in the syllabus",
  notOpenYet: "A lesson that opens later",
  locked: "A locked lesson",
  lessonOne: "One lesson",
  lessonMany: "Several lessons",
  moduleOne: "One module",
  moduleMany: "Several modules",
  progress: "Progress, like 3 of 9",
  free: "A free course",
  freeWithEmail: "A course free with email",
  with: "The teachers",
  alsoTeaches: "A teacher's other courses",
  noCourses: "The course list, empty",
  comingSoon: "A course with no lessons yet",
  start: "The start button",
  continue: "The continue button",
  watchAgain: "A finished course's button",
  enrolled: "An enrolled learner's note",
  finished: "A finished learner's note",
  openToYou: "A course that's open",
  watchFree: "The free lesson link",
  courseComplete: "Over the course's last lesson done",
  youFinished: "The course done",
  progressStays: "Under it",
  stayHere: "Closes it",
  checkBack: "After a course with no lessons yet",
  moduleProgress: "A module's progress in the syllabus",
  resumeLesson: "Under Continue: the lesson they're on",
  resumeFrom: "Under Continue: where the video stopped",
  includedMinutes: "What's included: its length",
  includedLessons: "What's included: lessons in modules",
  includedPreviewOne: "What's included: one free preview",
  includedPreviewMany: "What's included: several free previews",
  includedCertificate: "What's included: the certificate",
  includedPlace: "What's included: progress kept",
  lessonControls: "The controls under a lesson's video, for screen readers",
  back15: "The controls: back 15 seconds",
  forward15: "The controls: forward 15 seconds",
  play: "The controls: play",
  pause: "The controls: pause",
  speed: "The controls: playback speed",
  listen: "The controls: play the video as audio",
  listening: "Said while the video plays as audio",
  chapters: "The video's chapters, under it",
};

/** The site's words in a language: its translation, English where it has none. */
export function courseWords(
  words?: Partial<Record<string, string>> | null,
): CourseWords {
  const out = { ...courseWordDefaults } as CourseWords;
  if (!words) return out;
  for (const key of courseWordKeys) {
    const text = words[key];
    if (typeof text === "string" && text.trim()) out[key] = text;
  }
  return out;
}

/** A word with its `{values}` filled in. */
export function fillWord(
  template: string,
  values: Record<string, string | number>,
) {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

/** "1 lesson", "4 lessons", in the words given. */
export const countWord = (
  words: CourseWords,
  count: number,
  kind: "lesson" | "module",
) =>
  fillWord(
    count === 1
      ? words[kind === "lesson" ? "lessonOne" : "moduleOne"]
      : words[kind === "lesson" ? "lessonMany" : "moduleMany"],
    { count },
  );

/** "1 free preview lesson, open to anyone", in the words given. */
export const previewWord = (words: CourseWords, count: number) =>
  fillWord(count === 1 ? words.includedPreviewOne : words.includedPreviewMany, {
    count,
  });

/** "6 of 18 lessons", in the words given. */
export const progressWord = (words: CourseWords, done: number, total: number) =>
  fillWord(words.progress, { done, total: countWord(words, total, "lesson") });

/**
 * "3 modules", "11 lessons" and "1 h 25 min": a course page's facts, from
 * its published lessons (the modules only when there's more than one).
 */
export function courseFacts(
  course: Pick<PublicCourse, "totals">,
  words: CourseWords = courseWords(),
) {
  const { totals } = course;
  return [
    totals.modules > 1 ? countWord(words, totals.modules, "module") : null,
    countWord(words, totals.lessons, "lesson"),
    formatMinutes(totals.minutes) || null,
  ].filter((fact): fact is string => !!fact);
}

/** "Ada Lovelace", "Ada, Grace and Alan": a course's teachers, named. */
export function teacherNames(course: Pick<PublicCourse, "teachers">) {
  const names = course.teachers.map((teacher) => teacher.name);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "");
}
