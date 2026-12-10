/*
 * The lesson player (PRD 99, part A): a lesson's own page, in the site's
 * styles, inside a quiet frame.
 *
 * - Desktop: the lesson on the left and the syllabus as a sticky rail on
 *   the right, with module progress, ticks, the current lesson and locked
 *   ones. Keys: ← and → for the previous and next lesson, M to mark it
 *   complete, S for the syllabus.
 * - Phone: the lesson full width, and a bottom bar (previous, Mark
 *   complete or Next, the syllabus as a full-height sheet) that hides while
 *   scrolling down and comes back on scrolling up.
 *
 * Opening a lesson enrols someone with access, once. A video's place is
 * saved every ten seconds and on leaving, and picked up on return; 90%
 * watched marks the lesson complete. Every write shows at once and is
 * retried. The next lesson's page is fetched while the browser is idle.
 *
 * Part B1: a lesson on a timer shows when it opens, here and in the
 * syllabus (the server sends none of it until then); a lesson completed by
 * its quiz has the quiz under it instead of Mark complete.
 *
 * Part C2: its words come in the page's language (`site.words`), English
 * where the site hasn't translated one.
 *
 * Under it, members' comments (PRD 101, part B), for those who can open it.
 *
 * PRD 128: the lesson's video (its first library, YouTube or Vimeo video)
 * has the controls and chapters under it (deck.tsx), and every video's
 * place is kept the same way, a YouTube or Vimeo one through its player
 * (site/kit/lesson-media.ts). A `?t=` link or a chapter pressed first
 * starts it there, signed in or not. Coming back to the tab reads the
 * learner's place again, so a lesson left on a phone picks up on a laptop.
 */
import {
  type CourseProgress,
  type CourseWords,
  countWord,
  courseEnrolAnchor,
  courseLessons,
  coursePath,
  courseWords,
  fillWord,
  formatMinutes,
  isReadOnly,
  type LessonChapter,
  linkStart,
  type PublicCourse,
  positionEverySeconds,
  progressWord,
  type QuizResult,
  type SiteCourse,
  watchedShare,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  CloudOff,
  ListOrdered,
  Lock,
  PlayCircle,
  X,
} from "lucide-react";
import {
  type AnchorHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useOnline } from "../../lib/online";
import { sessionOptions } from "../auth/queries";
import { Comments } from "../comments/section";
import { waitingLabel } from "../offline/queue";
import { SaveButton } from "../offline/save-sheet";
import { useOffline } from "../offline/state";
import { supported } from "../offline/store";
import {
  begun,
  EmbedMedia,
  type LessonMedia,
  LessonMediaContext,
  type LessonMediaLike,
} from "../site/kit/lesson-media";
import { siteOptions } from "../site/queries";
import { CertificateOffer, certificateShown } from "./certificate-offer";
import { DeckLessonContext, LessonDeck } from "./deck";
import { LessonQuiz } from "./lesson-quiz";
import { clock, useCourseProgress } from "./offer";
import {
  courseProgressKey,
  courseProgressOptions,
  saveOnLeave,
  useLessonWrites,
} from "./queries";
import { opensLabel } from "./release";
import "./courses.css";

type Lesson = ReturnType<typeof courseLessons>[number];

const noChapters: LessonChapter[] = [];

/** A lesson's video slot: the first Video block to ask has the controls. */
function lessonVideo(): LessonMedia {
  let first: string | null = null;
  return {
    claim: (id) => {
      first ??= id;
      return first === id;
    },
    start: { current: null },
    Deck: LessonDeck,
  };
}

/**
 * A media element, or a YouTube or Vimeo player's event on its block. A
 * muted clip loops on its own: it's no learner's place, and doesn't take a
 * `?t=` start or complete the lesson.
 */
function mediaOf(event: Event): LessonMediaLike | null {
  if (event.target instanceof HTMLMediaElement)
    return event.target.loop ? null : event.target;
  return event instanceof CustomEvent && event.detail instanceof EmbedMedia
    ? event.detail
    : null;
}

/** Whether a key press belongs to a field, a video or a menu, not the player. */
function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, video, audio, [role=dialog]")
  );
}

export function LessonPlayer({
  site,
  sealed,
  children,
}: {
  site: SiteCourse;
  /** The lesson arrived sealed: the course's offer shows in its place. */
  sealed: boolean;
  children: ReactNode;
}) {
  const course = site.course;
  const lessons = course ? courseLessons(course) : [];
  const at = lessons.findIndex((one) => one.id === site.lesson?.id);
  const lesson = lessons[at];
  if (!course || !lesson)
    // A draft lesson an admin previews: not in the syllabus yet.
    return (
      <div className="site co-player" data-alone="">
        {course && (
          <p className="co-note co-player-note site-wrap" role="note">
            This lesson isn't published yet, so it isn't in{" "}
            <Go href={coursePath(course.slug)}>{course.title}</Go>'s syllabus.
          </p>
        )}
        {children}
      </div>
    );
  return (
    <Player
      course={course}
      lessons={lessons}
      at={at}
      lesson={lesson}
      sealed={sealed}
      words={courseWords(site.words)}
      chapters={site.lesson?.chapters ?? noChapters}
    >
      {children}
    </Player>
  );
}

function Player({
  course,
  lessons,
  at,
  lesson,
  sealed,
  words,
  chapters,
  children,
}: {
  course: PublicCourse;
  lessons: Lesson[];
  at: number;
  lesson: Lesson;
  sealed: boolean;
  words: CourseWords;
  chapters: LessonChapter[];
  children: ReactNode;
}) {
  const client = useQueryClient();
  const progress = useCourseProgress(course);
  const writes = useLessonWrites(course.slug);
  const state = progress.data;
  const signedIn = !!state?.signedIn;
  const open = state?.state === "open";
  const done = new Set(state?.completed ?? []);
  const complete = done.has(lesson.id);
  const prev = lessons[at - 1] ?? null;
  const next = lessons[at + 1] ?? null;
  const module = course.modules.find((one) => one.id === lesson.moduleId);
  const moduleIndex = course.modules.findIndex(
    (one) => one.id === lesson.moduleId,
  );
  const lessonIndex =
    module?.lessons.findIndex((one) => one.id === lesson.id) ?? 0;
  // What a learner may do here: tick it, keep their place.
  const tracks = signedIn && !sealed;
  // A quiz lesson is done by passing its quiz, never by a tick (part B1).
  // Its form is named only in the progress of someone it's open to.
  const quizLesson = lesson.completeWhen === "quiz";
  const quizFormId = quizLesson ? (state?.quizzes?.[lesson.id] ?? null) : null;
  const marks = tracks && !quizLesson;
  // Lessons on a timer that haven't opened for them yet, with when.
  const opensAt = state?.opensAt ?? {};
  const [sheet, setSheet] = useState(false);
  const [rail, setRail] = useState(true);
  const [finished, setFinished] = useState(false);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  // Saved for offline (PRD 137): the lesson's mark, and offline, which
  // lessons open and the note that progress waits for the connection.
  const online = useOnline();
  const offline = useOffline();
  const session = useQuery(sessionOptions);
  const courseSaves = useMemo(
    () => offline.saves.filter((one) => one.course.slug === course.slug),
    [offline.saves, course.slug],
  );
  const savedPaths = useMemo(
    () => new Set(courseSaves.flatMap((one) => one.paths)),
    [courseSaves],
  );
  const savedHere = savedPaths.has(lesson.path);
  const saver = session.data?.user.id ?? courseSaves[0]?.userId ?? null;
  const saves =
    open &&
    !!saver &&
    !isReadOnly(session.data?.user.role) &&
    offline.ready &&
    supported();
  const waitingNote = waitingLabel(
    offline.queue.filter((entry) => entry.slug === course.slug).length,
  );
  const saveCourse = saves && saver && (
    <SaveButton course={course} userId={saver} />
  );
  const saveModule =
    saves && saver && course.modules.length > 1
      ? (one: PublicCourse["modules"][number]) => (
          <SaveButton
            course={course}
            module={{ id: one.id, title: one.title }}
            userId={saver}
          />
        )
      : undefined;

  // Opened: enrols someone with access, once, and keeps it as their place.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!tracks || opened.current === lesson.id) return;
    opened.current = lesson.id;
    writes.open(lesson.id).catch(() => {
      // Their place stays where it was; the lesson still plays.
    });
  }, [tracks, lesson.id, writes]);

  const setComplete = useCallback(
    async (on: boolean) => {
      if (!marks) return;
      setProblem(null);
      const before = client.getQueryData<CourseProgress>(
        courseProgressKey(course.slug),
      );
      try {
        const after = await writes.save(lesson.id, { complete: on });
        if (after.completedAt && !before?.completedAt) setFinished(true);
        else if (on) {
          const left = course.totals.lessons - after.completed.length;
          setSaid(
            left > 0
              ? fillWord(words.lessonDoneLeft, {
                  left: countWord(words, left, "lesson"),
                })
              : words.lessonDone,
          );
        } else setSaid(words.markedNotDone);
      } catch {
        setProblem(words.notSaved);
      }
    },
    [marks, client, course, lesson.id, writes, words],
  );

  // A quiz passed completes the lesson on the server: read progress again.
  const quizScored = useCallback(
    async (result: QuizResult) => {
      if (!result.passed) return;
      const before = client.getQueryData<CourseProgress>(
        courseProgressKey(course.slug),
      );
      try {
        const after = await client.fetchQuery({
          ...courseProgressOptions(course.slug),
          staleTime: 0,
        });
        if (after.completedAt && !before?.completedAt) setFinished(true);
        else setSaid(words.quizPassed);
      } catch {
        // The tick shows on the next read.
      }
    },
    [client, course.slug, words],
  );

  // The video's place: picked up on return, saved as it plays and on leaving.
  const lessonBox = useRef<HTMLDivElement>(null);
  const completeRef = useRef(complete);
  completeRef.current = complete;
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  // The lesson's video and its controls (PRD 128).
  const [video, setVideo] = useState(lessonVideo);
  const start = video.start;
  // Another lesson: its own messages, set while rendering so none flash.
  const [shown, setShown] = useState(lesson.id);
  if (shown !== lesson.id) {
    setShown(lesson.id);
    setResumeAt(null);
    setSaid("");
    setVideo(lessonVideo());
  }
  // A link to a moment (`?t=2m15s`) starts the video there.
  useEffect(() => {
    start.current = linkStart(window.location.search);
  }, [start]);
  const deck = useMemo(
    () => ({
      title: lesson.title,
      course: course.title,
      chapters,
      words,
      start,
    }),
    [lesson.title, course.title, chapters, words, start],
  );
  useEffect(() => {
    const root = lessonBox.current;
    if (!root) return;
    const sought = new WeakSet<LessonMediaLike>();
    let current: LessonMediaLike | null = null;
    let lastSaved = -1;
    let marked = false;
    const savedPlace = () =>
      (tracks &&
        client.getQueryData<CourseProgress>(courseProgressKey(course.slug))
          ?.positions[lesson.id]) ||
      0;
    const seek = (video: LessonMediaLike) => {
      if (sought.has(video)) return;
      sought.add(video);
      // A chapter, a skip or a link asked for a second: that, as it is.
      const asked = start.current;
      start.current = null;
      if (asked !== null) {
        video.currentTime = asked;
        return;
      }
      const place = savedPlace();
      if (place < 5) return;
      if (Number.isFinite(video.duration) && place > video.duration - 5) return;
      if (video.currentTime > 1) return;
      video.currentTime = place;
      setResumeAt(place);
    };
    const onMeta = (event: Event) => {
      const video = mediaOf(event);
      if (video) seek(video);
    };
    const onPlay = (event: Event) => {
      const video = mediaOf(event);
      if (!video) return;
      current = video;
      seek(video);
    };
    const save = (video: LessonMediaLike) => {
      const seconds = Math.floor(video.currentTime);
      if (!tracks || seconds === lastSaved) return;
      lastSaved = seconds;
      writes.save(lesson.id, { seconds }).catch(() => {});
    };
    const onTime = (event: Event) => {
      const video = mediaOf(event);
      if (!video) return;
      current = video;
      const seconds = Math.floor(video.currentTime);
      if (
        !video.paused &&
        Math.abs(seconds - lastSaved) >= positionEverySeconds
      )
        save(video);
      if (
        tracks &&
        !marked &&
        !completeRef.current &&
        !quizLesson &&
        Number.isFinite(video.duration) &&
        video.duration > 0 &&
        video.currentTime / video.duration >= watchedShare
      ) {
        marked = true;
        void setComplete(true);
      }
    };
    const onPause = (event: Event) => {
      const video = mediaOf(event);
      if (video) save(video);
    };
    const leave = () => {
      if (!tracks || !current) return;
      lastSaved = Math.floor(current.currentTime);
      saveOnLeave(lesson.id, lastSaved);
    };
    // Back on the tab: their place again, from wherever they listened last.
    const back = async () => {
      if (!tracks) return;
      const fresh = await client.fetchQuery({
        ...courseProgressOptions(course.slug),
        staleTime: 0,
      });
      const place = fresh.positions[lesson.id] ?? 0;
      const video = current;
      if (!video?.paused || !begun(video) || place === lastSaved) return;
      if (Math.abs(place - video.currentTime) < 5) return;
      lastSaved = place;
      video.currentTime = place;
      setResumeAt(place);
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") leave();
      else back().catch(() => {});
    };
    root.addEventListener("loadedmetadata", onMeta, true);
    root.addEventListener("play", onPlay, true);
    root.addEventListener("timeupdate", onTime, true);
    root.addEventListener("pause", onPause, true);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      // Moving to another lesson keeps this one's place too.
      if (current && !current.paused) save(current);
      root.removeEventListener("loadedmetadata", onMeta, true);
      root.removeEventListener("play", onPlay, true);
      root.removeEventListener("timeupdate", onTime, true);
      root.removeEventListener("pause", onPause, true);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [
    tracks,
    client,
    course.slug,
    lesson.id,
    writes,
    setComplete,
    quizLesson,
    start,
  ]);

  // The next lesson loads while the browser has nothing else to do.
  const prefetch = useCallback(
    (path: string) => void client.prefetchQuery(siteOptions(path)),
    [client],
  );
  useEffect(() => {
    if (!next || typeof window === "undefined") return;
    const idle =
      window.requestIdleCallback ??
      ((run: () => void) => window.setTimeout(run, 1200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => prefetch(next.path));
    return () => cancel(handle);
  }, [next, prefetch]);

  // Keys: ← → for the lessons, M to mark complete, S for the syllabus.
  const go = useCallback((path: string) => {
    const link = document.querySelector<HTMLAnchorElement>(
      `a[data-co-go="${CSS.escape(path)}"]`,
    );
    link?.click();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      if (event.defaultPrevented || typing(event.target)) return;
      if (event.key === "ArrowLeft" && prev) go(prev.path);
      else if (event.key === "ArrowRight" && next) go(next.path);
      else if (event.key.toLowerCase() === "m" && marks)
        void setComplete(!completeRef.current);
      else if (event.key.toLowerCase() === "s") {
        if (window.matchMedia("(min-width: 992px)").matches)
          setRail((shown) => !shown);
        else setSheet(true);
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, marks, go, setComplete]);

  // The phone's bar hides while scrolling down and comes back going up.
  const [barHidden, setBarHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setBarHidden(y > last && y > 120);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const where = fillWord(words.moduleLesson, {
    module: moduleIndex + 1,
    lesson: lessonIndex + 1,
  });
  const count = state?.enrolled
    ? progressWord(words, state.completed.length, course.totals.lessons)
    : null;
  const share = state?.enrolled
    ? state.completed.length / Math.max(1, course.totals.lessons)
    : 0;
  // A preview someone can't keep going from: the quiet enrol bar.
  const enrol = !sealed && !open && lesson.preview && !!state;
  const enrolHref = `${coursePath(course.slug)}#${courseEnrolAnchor}`;

  const markButton = (className: string) => (
    <button
      type="button"
      className={className}
      data-done={complete || undefined}
      aria-pressed={complete}
      aria-keyshortcuts="M"
      onClick={() => void setComplete(!complete)}
    >
      {complete ? (
        <CircleCheck aria-hidden="true" />
      ) : (
        <Check aria-hidden="true" />
      )}
      {complete ? words.completed : words.markComplete}
    </button>
  );
  const more = course.totals.lessons - course.totals.previews;

  return (
    <div
      className="site co-player"
      data-rail={rail || undefined}
      data-spot="courses"
    >
      <div className="co-player-grid site-wrap">
        <div className="co-player-main">
          <div className="co-frame">
            <div className="co-frame-where">
              <Go href={coursePath(course.slug)} className="co-frame-course">
                <ArrowLeft aria-hidden="true" />
                <span>{course.title}</span>
              </Go>
              <span className="co-frame-lesson">
                {where}
                {lesson.minutes ? ` · ${formatMinutes(lesson.minutes)}` : ""}
                {lesson.preview && !open ? ` · ${words.freePreview}` : ""}
                {savedHere && (
                  <>
                    {" · "}
                    <span className="ol-mark">
                      <CircleCheck aria-hidden="true" /> Saved
                    </span>
                  </>
                )}
              </span>
            </div>
            <div className="co-frame-actions">
              <NavLink
                lesson={prev}
                dir="prev"
                words={words}
                onPrefetch={prefetch}
              />
              <NavLink
                lesson={next}
                dir="next"
                words={words}
                onPrefetch={prefetch}
              />
              {marks && markButton("co-mark")}
              {tracks && quizLesson && complete && (
                <span className="co-mark" data-done="">
                  <CircleCheck aria-hidden="true" /> {words.completed}
                </span>
              )}
            </div>
          </div>
          {enrol && (
            <p className="co-enrol" role="note">
              <span>
                {words.previewNote}{" "}
                {more > 0
                  ? fillWord(words.keepGoingMore, {
                      count: countWord(words, more, "lesson"),
                    })
                  : words.keepGoing}
              </span>
              <Go href={enrolHref} className="co-enrol-link">
                {words.enrol} <ArrowRight aria-hidden="true" />
              </Go>
            </p>
          )}
          {!online && (saves || courseSaves.length > 0) && (
            <p className="ol-note" role="status">
              <CloudOff aria-hidden="true" />
              <span>
                {savedHere
                  ? "You're offline. This lesson is saved on this phone; your progress is sent when you're back online."
                  : "You're offline, and this lesson isn't saved on this phone, so some of it may not show."}
                {waitingNote ? ` ${waitingNote}.` : ""}
              </span>
            </p>
          )}
          {resumeAt !== null && (
            <p className="co-resumed" role="status">
              {fillWord(words.pickedUp, { time: clock(resumeAt) })}
            </p>
          )}
          <div ref={lessonBox} className="co-lesson">
            <LessonMediaContext.Provider value={video}>
              <DeckLessonContext.Provider value={deck}>
                {children}
              </DeckLessonContext.Provider>
            </LessonMediaContext.Provider>
          </div>
          {quizLesson && !sealed && (
            <LessonQuiz
              slug={course.slug}
              lessonId={lesson.id}
              formId={quizFormId}
              signedIn={signedIn}
              loading={!state && !progress.isError}
              onScored={(result) => void quizScored(result)}
            />
          )}
          <div className="co-after">
            {/* Done, it stays here to undo: on a phone, the only place. */}
            {marks && (
              <div className="co-after-mark">
                {complete
                  ? markButton("co-mark")
                  : markButton("site-btn co-after-btn")}
                {!complete && (
                  <span className="t-sm co-muted">{words.orPressM}</span>
                )}
              </div>
            )}
            {next ? (
              <Go
                href={next.path}
                className="co-next-card"
                onMouseEnter={() => prefetch(next.path)}
                onFocus={() => prefetch(next.path)}
              >
                <span className="t-sm co-muted">
                  {words.nextLesson}
                  {next.id in opensAt
                    ? ` · ${opensLabel(opensAt[next.id] ?? null)}`
                    : ""}
                </span>
                <span className="t-h6">{next.title}</span>
                <ArrowRight aria-hidden="true" className="co-next-arrow" />
              </Go>
            ) : (
              <Go href={coursePath(course.slug)} className="co-next-card">
                <span className="t-sm co-muted">{words.lastLesson}</span>
                <span className="t-h6">{words.backToCourse}</span>
                <ArrowRight aria-hidden="true" className="co-next-arrow" />
              </Go>
            )}
          </div>
          {/* Members' comments (PRD 101, part B), behind the lesson's access. */}
          {!sealed && online && <Comments kind="lesson" id={lesson.id} />}
          <p className="co-sr" aria-live="polite">
            {said}
          </p>
          {problem && (
            <p className="co-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
        <aside className="co-rail" aria-label={words.syllabus} hidden={!rail}>
          <div className="co-rail-box">
            <RailHead
              course={course}
              count={count}
              share={share}
              words={words}
              save={saveCourse}
            />
            <Syllabus
              course={course}
              current={lesson.id}
              done={done}
              open={open}
              opensAt={opensAt}
              words={words}
              saved={online ? null : savedPaths}
              moduleAction={saveModule}
              onPrefetch={prefetch}
            />
          </div>
        </aside>
      </div>

      <nav
        className="co-bar"
        aria-label="Lesson"
        data-hidden={(barHidden && !sheet) || undefined}
      >
        {prev ? (
          <Go
            href={prev.path}
            className="co-bar-btn"
            aria-label={`${words.previousLesson}: ${prev.title}`}
          >
            <ChevronLeft aria-hidden="true" />
          </Go>
        ) : (
          <span className="co-bar-btn" aria-hidden="true" data-off="" />
        )}
        {enrol ? (
          <Go href={enrolHref} className="co-bar-main" data-accent="">
            {words.keepGoing.replace(/\.$/, "")}
          </Go>
        ) : marks && !complete ? (
          <button
            type="button"
            className="co-bar-main"
            onClick={() => void setComplete(true)}
          >
            <Check aria-hidden="true" /> {words.markComplete}
          </button>
        ) : next ? (
          <Go
            href={next.path}
            className="co-bar-main"
            onTouchStart={() => prefetch(next.path)}
          >
            {words.nextLesson} <ChevronRight aria-hidden="true" />
          </Go>
        ) : (
          <Go href={coursePath(course.slug)} className="co-bar-main">
            {words.backToCourse}
          </Go>
        )}
        <button
          type="button"
          className="co-bar-btn"
          aria-label={words.syllabus}
          aria-haspopup="dialog"
          onClick={() => setSheet(true)}
        >
          <ListOrdered aria-hidden="true" />
        </button>
      </nav>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={course.title}
        words={words}
      >
        <RailHead
          course={course}
          count={count}
          share={share}
          words={words}
          save={saveCourse}
        />
        <Syllabus
          course={course}
          current={lesson.id}
          done={done}
          open={open}
          opensAt={opensAt}
          words={words}
          saved={online ? null : savedPaths}
          moduleAction={saveModule}
          onPrefetch={prefetch}
          onPick={() => setSheet(false)}
        />
      </Sheet>

      {finished && (
        <Completion
          course={course}
          words={words}
          onClose={() => setFinished(false)}
        />
      )}
    </div>
  );
}

function NavLink({
  lesson,
  dir,
  words,
  onPrefetch,
}: {
  lesson: Lesson | null;
  dir: "prev" | "next";
  words: CourseWords;
  onPrefetch: (path: string) => void;
}) {
  const label = dir === "prev" ? words.previousLesson : words.nextLesson;
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  if (!lesson)
    return (
      <span className="co-nav" aria-hidden="true" data-off="">
        <Icon />
      </span>
    );
  return (
    <Go
      href={lesson.path}
      className="co-nav"
      data-co-go={lesson.path}
      aria-label={`${label}: ${lesson.title}`}
      aria-keyshortcuts={dir === "prev" ? "ArrowLeft" : "ArrowRight"}
      title={`${label} (${dir === "prev" ? "←" : "→"})`}
      onMouseEnter={() => onPrefetch(lesson.path)}
    >
      <Icon aria-hidden="true" />
    </Go>
  );
}

function RailHead({
  course,
  count,
  share,
  words,
  save,
}: {
  course: PublicCourse;
  count: string | null;
  share: number;
  words: CourseWords;
  /** Save for offline (PRD 137), for a member it's open to. */
  save?: ReactNode;
}) {
  return (
    <div className="co-rail-head">
      <Go href={coursePath(course.slug)} className="t-h6 co-rail-title">
        {course.title}
      </Go>
      {count ? (
        <>
          <span className="t-sm co-muted">{count}</span>
          <span className="co-progress" aria-hidden="true">
            <span style={{ width: `${Math.round(share * 100)}%` }} />
          </span>
        </>
      ) : (
        <span className="t-sm co-muted">
          {countWord(words, course.totals.lessons, "lesson")}
          {course.totals.minutes
            ? ` · ${formatMinutes(course.totals.minutes)}`
            : ""}
        </span>
      )}
      {save}
    </div>
  );
}

function Syllabus({
  course,
  current,
  done,
  open,
  opensAt,
  words,
  saved,
  moduleAction,
  onPrefetch,
  onPick,
}: {
  course: PublicCourse;
  current: string;
  done: Set<string>;
  open: boolean;
  /** Lessons on a timer not open to them yet (part B1), with when. */
  opensAt: Record<string, string | null>;
  words: CourseWords;
  /** Offline: the pages saved on this device (PRD 137); null online. */
  saved: Set<string> | null;
  /** Beside each module's name: its Save for offline. */
  moduleAction?: (module: PublicCourse["modules"][number]) => ReactNode;
  onPrefetch: (path: string) => void;
  onPick?: () => void;
}) {
  let number = 0;
  return (
    <ol className="co-rail-modules">
      {course.modules.map((module, index) => {
        const finished = module.lessons.filter((one) =>
          done.has(one.id),
        ).length;
        return (
          <li key={module.id}>
            <p className="co-rail-module">
              <span>
                {index + 1}. {module.title}
              </span>
              <span className="ol-module-end">
                <span className="co-muted">
                  {finished}/{module.lessons.length}
                </span>
                {moduleAction?.(module)}
              </span>
            </p>
            <ol className="co-rail-lessons">
              {module.lessons.map((lesson) => {
                number += 1;
                const here = lesson.id === current;
                const ticked = done.has(lesson.id);
                const waiting = lesson.id in opensAt;
                const playable = (open || lesson.preview) && !waiting;
                const unsaved = saved !== null && !saved.has(lesson.path);
                const mark = ticked ? (
                  <CircleCheck aria-label={words.done} />
                ) : waiting ? (
                  <Clock aria-label={words.notOpenYet} />
                ) : playable ? (
                  <PlayCircle aria-hidden="true" />
                ) : (
                  <Lock aria-label={words.locked} />
                );
                return (
                  <li key={lesson.id}>
                    <Go
                      href={lesson.path}
                      className="co-rail-lesson"
                      aria-current={here ? "page" : undefined}
                      data-done={ticked || undefined}
                      data-locked={playable ? undefined : ""}
                      data-unsaved={unsaved || undefined}
                      onMouseEnter={() => onPrefetch(lesson.path)}
                      onClick={() => onPick?.()}
                    >
                      <span className="co-rail-mark">{mark}</span>
                      <span className="co-rail-name">
                        <span className="co-muted">{number}.</span>{" "}
                        {lesson.title}
                        {waiting && (
                          <span className="co-rail-opens">
                            {opensLabel(opensAt[lesson.id] ?? null)}
                          </span>
                        )}
                        {unsaved && playable && (
                          <span className="ol-unsaved">Not saved</span>
                        )}
                      </span>
                      {lesson.minutes ? (
                        <span className="co-rail-minutes">
                          {lesson.minutes}m
                        </span>
                      ) : null}
                    </Go>
                  </li>
                );
              })}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

/** The phone's syllabus: a full-height sheet, closed with Escape or ✕. */
function Sheet({
  open,
  onClose,
  title,
  words,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  words: CourseWords;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="co-sheet"
      aria-label={`${title}: ${words.syllabus.toLowerCase()}`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="co-sheet-box">
        <div className="co-sheet-top">
          <span className="t-sm co-muted">{words.syllabus}</span>
          <button
            type="button"
            className="co-bar-btn"
            aria-label={words.closeSyllabus}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}

/** The last lesson done: what's next, honestly. */
function Completion({
  course,
  words,
  onClose,
}: {
  course: PublicCourse;
  words: CourseWords;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const follow = course.followUp;
  // Its certificate (part B2), when the course gives one.
  const progress = useQuery(courseProgressOptions(course.slug)).data;
  return (
    <dialog
      ref={ref}
      className="co-done"
      aria-labelledby="co-done-title"
      onClose={onClose}
    >
      <div className="co-done-box">
        <span className="co-done-mark" aria-hidden="true">
          <Check />
        </span>
        <p className="t-sm co-muted">{words.courseComplete}</p>
        <h2 id="co-done-title" className="t-h3">
          {fillWord(words.youFinished, { title: course.title })}
        </h2>
        <p className="t-body co-muted">
          {fillWord(words.progressStays, {
            progress: progressWord(
              words,
              course.totals.lessons,
              course.totals.lessons,
            ),
          })}
        </p>
        {progress && certificateShown(course, progress) && (
          <CertificateOffer
            course={course}
            progress={progress}
            align="center"
          />
        )}
        {follow && (
          <div className="co-done-next">
            <p className="t-h6">{follow.heading}</p>
            {follow.text && <p className="t-body">{follow.text}</p>}
            <Go href={follow.href} className="site-btn">
              {follow.label}
            </Go>
          </div>
        )}
        <div className="co-done-actions">
          <Go href={coursePath(course.slug)} className="co-done-link">
            {words.backToCourse}
          </Go>
          <button type="button" className="co-done-link" onClick={onClose}>
            {words.stayHere}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * A link in the player. The player sits around the page's content, outside
 * its (read-only) editor, so it can't use the blocks' SiteLink; a link on
 * the site goes through the router like theirs do.
 */
function Go({
  href,
  children,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const router = useRouter();
  return (
    <a
      href={href}
      {...rest}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          !href.startsWith("/") ||
          href.startsWith("//")
        )
          return;
        event.preventDefault();
        void router.navigate({ href });
      }}
    >
      {children}
    </a>
  );
}
