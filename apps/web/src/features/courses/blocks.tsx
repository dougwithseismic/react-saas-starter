/*
 * The course blocks (PRD 99, part A), by the names pages store
 * (siteBlockNames in packages/contracts). The Course page lays them out
 * once, and every course's address fills them in from the course: every
 * number is counted from its published lessons, never typed. Away from a
 * course's page the editor shows the sample course; visitors see nothing.
 * Their fixed words come in the page's language (part C2).
 */
import type { UserComponent } from "@craftjs/core";
import {
  authorPath,
  type CourseCard,
  type CourseWords,
  countWord,
  courseAccessSentence,
  courseCatalogueSchema,
  coursePath,
  courseWords,
  fillWord,
  formatMinutes,
  type PublicCourse,
  type SiteCourse,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Layers,
  Lock,
  MonitorSmartphone,
  PlayCircle,
  Unlock,
} from "lucide-react";
import { api } from "../../lib/api";
import { useHydrated } from "../../lib/ssr";
import { cx, PAD_Y, Section, WRAP } from "../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../site/kit/editable";
import { MediaImg } from "../site/kit/media";
import { defineBlock, Kicker } from "../site/kit/ui";
import { CourseOfferBox, useCourseProgress } from "./offer";
import { opensLabel } from "./release";
import { editorSampleCourse, editorSampleSite } from "./sample";
import { useCourseWords } from "./words";
import "./courses.css";

/** The course on screen: the page's, or the editor's sample. */
function useShownCourse(): {
  course: PublicCourse;
  site: SiteCourse;
  sample: boolean;
  editing: boolean;
} | null {
  const { course: site } = useSite();
  const editing = useEditing();
  if (site?.course)
    return { course: site.course, site, sample: false, editing };
  if (editing)
    return {
      course: editorSampleCourse,
      site: editorSampleSite,
      sample: true,
      editing,
    };
  return null;
}

function SampleNote() {
  return (
    <p className="co-note" role="note" contentEditable={false}>
      Each course's address fills this in from Admin → Courses. You're seeing
      the sample course.
    </p>
  );
}

/** "3 modules · 11 lessons · 1 h 25 min". */
export function courseFacts(
  course: Pick<PublicCourse, "totals">,
  words: CourseWords = courseWords(),
) {
  const { totals } = course;
  return [
    totals.modules > 1 ? countWord(words, totals.modules, "module") : null,
    countWord(words, totals.lessons, "lesson"),
    formatMinutes(totals.minutes) || null,
  ].filter(Boolean) as string[];
}

function Teachers({ course }: { course: PublicCourse }) {
  const words = useCourseWords();
  if (!course.teachers.length) return null;
  const names = course.teachers.map((teacher) => teacher.name);
  return (
    <p className="co-hero-teacher">
      <Avatar
        name={course.teachers[0]?.name ?? ""}
        src={course.teachers[0]?.photoUrl ?? ""}
        size="s"
      />
      <span>
        {fillWord(words.with, {
          names:
            names.length === 1
              ? (names[0] ?? "")
              : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`,
        })}
      </span>
    </p>
  );
}

function Avatar({
  name,
  src,
  size = "m",
}: {
  name: string;
  src: string;
  size?: "s" | "m";
}) {
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span className="co-avatar" data-size={size} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : initials}
    </span>
  );
}

// --- Hero ------------------------------------------------------------------

type HeroProps = {
  kicker?: string;
  showTeacher?: boolean;
  showCover?: boolean;
};

function CourseHeroView({ showTeacher = true, showCover = true }: HeroProps) {
  const shown = useShownCourse();
  const words = useCourseWords();
  if (!shown) return null;
  const { course, sample, site } = shown;
  const Title = sample ? "h2" : "h1";
  return (
    <Section className="co-section co-hero-section">
      <div className={cx(WRAP, "co-hero-pad")}>
        {sample && <SampleNote />}
        {site.preview && (
          <p className="co-note" role="note">
            A draft course: only admins see this page until it's published.
          </p>
        )}
        <div
          className="co-hero"
          data-cover={(showCover && !!course.cover) || undefined}
        >
          <div className="co-hero-text">
            <Kicker path="kicker" />
            <Title className="t-h2 co-hero-title">{course.title}</Title>
            {course.summary && (
              <p className="t-body co-hero-summary">{course.summary}</p>
            )}
            <ul className="co-facts" aria-label="About the course">
              {courseFacts(course, words).map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
            {showTeacher && <Teachers course={course} />}
            <CourseOfferBox course={course} sample={sample || shown.editing} />
          </div>
          {showCover && course.cover && (
            <div className="co-hero-cover">
              <MediaImg
                src={course.cover.src}
                alt={course.cover.alt}
                sizes="(max-width: 810px) 100vw, 50vw"
              />
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

export const CourseHero = defineBlock(CourseHeroView, {
  label: "Course hero",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "toggle", key: "showTeacher", label: "Teacher", fallback: true },
    { type: "toggle", key: "showCover", label: "Cover", fallback: true },
  ],
});

// --- Outcomes --------------------------------------------------------------

type HeadingProps = { heading?: string };

function CourseOutcomesView(_: HeadingProps) {
  const shown = useShownCourse();
  if (!shown) return null;
  const { course, editing } = shown;
  if (!course.outcomes.length && !editing) return null;
  return (
    <Section className="co-section">
      <div className={cx(WRAP, PAD_Y)}>
        <EText
          path="heading"
          as="h2"
          className="t-h3 co-head"
          placeholder="Add a heading"
        />
        {course.about && <p className="t-body co-about">{course.about}</p>}
        {course.outcomes.length ? (
          <ul className="co-outcomes">
            {course.outcomes.map((outcome) => (
              <li key={outcome}>
                <Check aria-hidden="true" />
                <span>{outcome}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="co-note">
            Add what students will be able to do in Admin → Courses → Details.
            Visitors don't see this section until you do.
          </p>
        )}
      </div>
    </Section>
  );
}

export const CourseOutcomes = defineBlock(CourseOutcomesView, {
  label: "Course outcomes",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

// --- Syllabus --------------------------------------------------------------

type SyllabusProps = HeadingProps & { open?: "first" | "all" | "none" };

function CourseSyllabusView({ open = "first" }: SyllabusProps) {
  const shown = useShownCourse();
  const progress = useCourseProgress(shown?.course, {
    enabled: !!shown && !shown.sample && !shown.editing,
  });
  const words = useCourseWords();
  if (!shown) return null;
  const { course, editing } = shown;
  const done = new Set(progress.data?.completed ?? []);
  const opens = progress.data?.state === "open";
  // Lessons on a timer not open to them yet (part B1), with when.
  const opensAt = progress.data?.opensAt ?? {};
  let number = 0;
  return (
    <Section className="co-section" id="syllabus">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="co-head-row">
          <EText
            path="heading"
            as="h2"
            className="t-h3 co-head"
            placeholder="Add a heading"
          />
          <p className="t-sm co-muted">
            {courseFacts(course, words).join(" · ")}
          </p>
        </div>
        {course.modules.length === 0 ? (
          <p className="co-note">
            {editing
              ? "No published lessons yet. Add them in Admin → Courses → Outline and publish them in the editor."
              : words.comingSoon}
          </p>
        ) : (
          <ol className="co-modules">
            {course.modules.map((module, index) => {
              const minutes = module.lessons.reduce(
                (sum, lesson) => sum + (lesson.minutes ?? 0),
                0,
              );
              const finished = module.lessons.filter((lesson) =>
                done.has(lesson.id),
              ).length;
              return (
                <li key={module.id}>
                  <details
                    className="co-module"
                    open={open === "all" || (open === "first" && index === 0)}
                  >
                    <summary>
                      <span className="co-module-index">{index + 1}</span>
                      <span className="co-module-title">{module.title}</span>
                      <span className="co-module-meta">
                        {progress.data?.enrolled
                          ? fillWord(words.moduleProgress, {
                              done: finished,
                              total: module.lessons.length,
                            })
                          : [
                              countWord(words, module.lessons.length, "lesson"),
                              formatMinutes(minutes),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className="co-module-chevron"
                      />
                    </summary>
                    <ol className="co-lessons">
                      {module.lessons.map((lesson) => {
                        number += 1;
                        const complete = done.has(lesson.id);
                        const waiting = lesson.id in opensAt;
                        const playable = (opens || lesson.preview) && !waiting;
                        const body = (
                          <>
                            <span
                              className="co-lesson-mark"
                              data-done={complete || undefined}
                            >
                              {complete ? (
                                <CircleCheck aria-label={words.done} />
                              ) : waiting ? (
                                <Clock aria-label={words.notOpenYet} />
                              ) : playable ? (
                                <PlayCircle aria-hidden="true" />
                              ) : (
                                <Lock aria-label={words.locked} />
                              )}
                            </span>
                            <span className="co-lesson-title">
                              <span className="co-muted">{number}.</span>{" "}
                              {lesson.title}
                            </span>
                            {lesson.preview && !opens && (
                              <span className="co-chip">
                                {words.freePreview}
                              </span>
                            )}
                            {waiting && (
                              <span className="co-lesson-opens">
                                {opensLabel(opensAt[lesson.id] ?? null)}
                              </span>
                            )}
                            {lesson.minutes ? (
                              <span className="co-lesson-minutes">
                                {formatMinutes(lesson.minutes)}
                              </span>
                            ) : null}
                          </>
                        );
                        return (
                          <li key={lesson.id}>
                            {playable ? (
                              <SiteLink
                                href={lesson.path}
                                className="co-lesson-row"
                              >
                                {body}
                              </SiteLink>
                            ) : (
                              <span className="co-lesson-row" data-locked="">
                                {body}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </details>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Section>
  );
}

export const CourseSyllabus = defineBlock(CourseSyllabusView, {
  label: "Course syllabus",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    {
      type: "choice",
      key: "open",
      label: "Modules open",
      options: [
        ["first", "First"],
        ["all", "All"],
        ["none", "None"],
      ],
    },
  ],
});

// --- What's included ---------------------------------------------------------

function CourseIncludedView(_: HeadingProps) {
  const shown = useShownCourse();
  const words = useCourseWords();
  if (!shown) return null;
  const { course } = shown;
  const { totals } = course;
  const lessons = countWord(words, totals.lessons, "lesson");
  const items = [
    totals.minutes
      ? {
          icon: Clock,
          text: fillWord(words.includedMinutes, {
            time: formatMinutes(totals.minutes),
          }),
        }
      : null,
    {
      icon: Layers,
      text:
        totals.modules > 1
          ? fillWord(words.includedLessons, {
              lessons,
              modules: countWord(words, totals.modules, "module"),
            })
          : lessons,
    },
    totals.previews
      ? {
          icon: Unlock,
          text: fillWord(
            totals.previews === 1
              ? words.includedPreviewOne
              : words.includedPreviewMany,
            { count: totals.previews },
          ),
        }
      : null,
    { icon: Lock, text: courseAccessSentence(course.access) },
    course.certificates
      ? { icon: Award, text: words.includedCertificate }
      : null,
    { icon: MonitorSmartphone, text: words.includedPlace },
  ].filter(Boolean) as { icon: typeof Clock; text: string }[];
  return (
    <Section className="co-section">
      <div className={cx(WRAP, PAD_Y)}>
        <EText
          path="heading"
          as="h2"
          className="t-h3 co-head"
          placeholder="Add a heading"
        />
        <ul className="co-included">
          {items.map(({ icon: Icon, text }) => (
            <li key={text}>
              <Icon aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

export const CourseIncluded = defineBlock(CourseIncludedView, {
  label: "Course included",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

// --- Teacher -------------------------------------------------------------------

function CourseTeacherView(_: HeadingProps) {
  const shown = useShownCourse();
  if (!shown) return null;
  const { course, editing } = shown;
  if (!course.teachers.length && !editing) return null;
  return (
    <Section className="co-section">
      <div className={cx(WRAP, PAD_Y)}>
        <EText
          path="heading"
          as="h2"
          className="t-h3 co-head"
          placeholder="Add a heading"
        />
        {course.teachers.length === 0 ? (
          <p className="co-note">
            Choose the teacher in Admin → Courses → Details: any author from the
            answers library.
          </p>
        ) : (
          <div className="co-teachers">
            {course.teachers.map((teacher) => (
              <article key={teacher.slug} className="co-teacher">
                <Avatar name={teacher.name} src={teacher.photoUrl} />
                <div className="grid gap-2">
                  <h3 className="t-h5">
                    <SiteLink href={authorPath(teacher.slug)}>
                      {teacher.name}
                    </SiteLink>
                  </h3>
                  {teacher.role && (
                    <p className="t-sm co-muted">{teacher.role}</p>
                  )}
                  {teacher.bio && <p className="t-body">{teacher.bio}</p>}
                  {teacher.courses.length > 0 && (
                    <p className="t-sm co-muted">
                      Also teaches:{" "}
                      {teacher.courses.map((other, index) => (
                        <span key={other.slug}>
                          {index > 0 && ", "}
                          <SiteLink href={coursePath(other.slug)}>
                            {other.title}
                          </SiteLink>
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

export const CourseTeacher = defineBlock(CourseTeacherView, {
  label: "Course teacher",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

// --- FAQ -------------------------------------------------------------------------

function CourseFaqView(_: HeadingProps) {
  const shown = useShownCourse();
  if (!shown) return null;
  const { course, editing } = shown;
  if (!course.faq.length && !editing) return null;
  return (
    <Section className="co-section">
      <div className={cx(WRAP, PAD_Y)}>
        <EText
          path="heading"
          as="h2"
          className="t-h3 co-head"
          placeholder="Add a heading"
        />
        {course.faq.length === 0 ? (
          <p className="co-note">
            Add questions in Admin → Courses → Details. Visitors don't see this
            section until you do.
          </p>
        ) : (
          <div className="co-faq">
            {course.faq.map((item) => (
              <details key={item.question} className="co-faq-item">
                <summary>
                  <span>{item.question}</span>
                  <ChevronDown aria-hidden="true" />
                </summary>
                <p className="t-body">{item.answer}</p>
              </details>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

export const CourseFaq = defineBlock(CourseFaqView, {
  label: "Course FAQ",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

// --- Offer ---------------------------------------------------------------------

type OfferProps = HeadingProps & { text?: string };

function CourseOfferView(_: OfferProps) {
  const shown = useShownCourse();
  const words = useCourseWords();
  if (!shown) return null;
  const { course, sample, editing } = shown;
  return (
    <Section className="co-section co-offer-section" id="enrol">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="co-offer-band">
          <EText
            path="heading"
            as="h2"
            className="t-h3"
            placeholder="Add a heading"
          />
          <EText
            path="text"
            as="p"
            className="t-body co-offer-text"
            placeholder="Add a line (optional)"
            multiline
          />
          <p className="t-sm co-offer-facts">
            {courseFacts(course, words).join(" · ")}
          </p>
          <CourseOfferBox
            course={course}
            sample={sample || editing}
            align="center"
            certificate={false}
          />
        </div>
      </div>
    </Section>
  );
}

export const CourseOffer = defineBlock(CourseOfferView, {
  label: "Course offer",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    { type: "text", key: "text", label: "Text", multiline: true },
  ],
});

// --- The list at /courses -------------------------------------------------------

type ListProps = {
  kicker?: string;
  heading?: string;
  intro?: string;
  columns?: number;
};

const catalogueOptions = {
  queryKey: ["courses"],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api("/api/courses", courseCatalogueSchema, signal),
  staleTime: 60_000,
};

/** A course's access in a word or two, for its card. */
function accessLabel(card: CourseCard, words: CourseWords) {
  if (card.access.free) return words.free;
  if (card.access.email) return words.freeWithEmail;
  return null;
}

function CourseListView({ columns = 3 }: ListProps) {
  const { course: site } = useSite();
  const words = useCourseWords();
  const editing = useEditing();
  const hydrated = useHydrated();
  const onList = site?.kind === "list";
  // Away from /courses (a list on the home page), the published courses
  // are asked in the browser.
  const catalogue = useQuery({
    ...catalogueOptions,
    enabled: hydrated && !onList,
  });
  const cards = onList ? (site.courses ?? []) : (catalogue.data?.courses ?? []);
  const shownCards =
    cards.length || !editing ? cards : [editorSampleCourse as CourseCard];
  if (!editing && !shownCards.length && !onList) return null;
  const cols = Math.min(4, Math.max(1, Math.round(Number(columns)) || 3));
  return (
    <Section className="co-section">
      <div className={cx(WRAP, onList ? "co-list-pad" : PAD_Y)}>
        <div className="co-list-head">
          <Kicker path="kicker" />
          <EText
            path="heading"
            as={onList ? "h1" : "h2"}
            className="t-h2"
            placeholder="Add a heading"
          />
          <EText
            path="intro"
            as="p"
            className="t-body co-muted"
            placeholder="Add an intro"
            multiline
          />
        </div>
        {editing && !cards.length && (
          <p className="co-note">
            No published courses yet, so this shows the sample. Publish one in
            Admin → Courses.
          </p>
        )}
        {shownCards.length === 0 ? (
          <p className="t-body co-muted">{words.noCourses}</p>
        ) : (
          <ul className="co-cards" style={{ "--co-cols": cols } as never}>
            {shownCards.map((card) => {
              const label = accessLabel(card, words);
              return (
                <li key={card.id}>
                  <SiteLink
                    href={card.path ?? coursePath(card.slug)}
                    className="co-card"
                  >
                    <span className="co-card-cover">
                      {card.cover ? (
                        <MediaImg
                          src={card.cover.src}
                          alt=""
                          sizes="(max-width: 480px) 100vw, (max-width: 810px) 50vw, 33vw"
                        />
                      ) : null}
                      {label && (
                        <span className="co-chip co-card-chip">{label}</span>
                      )}
                    </span>
                    <span className="grid gap-2">
                      <span className="t-h5 co-card-title">{card.title}</span>
                      {card.summary && (
                        <span className="t-sm co-muted line-clamp-3">
                          {card.summary}
                        </span>
                      )}
                      <span className="t-sm co-card-facts">
                        {courseFacts(card, words).join(" · ")}
                      </span>
                    </span>
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}

export const CourseList = defineBlock(CourseListView, {
  label: "Course list",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "heading", label: "Heading" },
    { type: "text", key: "intro", label: "Intro", multiline: true },
    { type: "number", key: "columns", label: "Columns", min: 1, max: 4 },
  ],
});

export const courseBlocks = {
  CourseHero: CourseHero as UserComponent<never>,
  CourseOutcomes: CourseOutcomes as UserComponent<never>,
  CourseSyllabus: CourseSyllabus as UserComponent<never>,
  CourseIncluded: CourseIncluded as UserComponent<never>,
  CourseTeacher: CourseTeacher as UserComponent<never>,
  CourseFaq: CourseFaq as UserComponent<never>,
  CourseOffer: CourseOffer as UserComponent<never>,
  CourseList: CourseList as UserComponent<never>,
};
