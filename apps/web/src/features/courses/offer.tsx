/*
 * A course's offer (PRD 99, part A): what the visitor can do next, from
 * their own progress. Open: start, or continue where they were. Signed
 * out: an account (with the plan's checkout after it). Free with email:
 * the audience's double opt-in, once the account's own address is
 * verified. A plan: the plans that include it, through
 * the paywall's checkout. Closed: only people the team enrols. The course
 * page's hero and final call to action draw it, and so does a sealed
 * lesson in place of its content.
 */
import {
  type CourseProgress,
  type CourseWords,
  courseAccessSentence,
  courseLessons,
  coursePath,
  courseWords,
  fillWord,
  formatMinutes,
  nextLesson,
  type PaidPlanId,
  type PublicCourse,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Lock, Mail } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ApiError, authClient, unwrap } from "../../lib/auth-client";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { SiteLink } from "../site/kit/editable";
import { signInHref, signUpHref } from "../site/paywall/actions";
import { LockOffer } from "../site/paywall/view";
import { CourseBuy, useCourseSale } from "./buy";
import { CertificateOffer, certificateShown } from "./certificate-offer";
import {
  courseProgressKey,
  courseProgressOptions,
  joinCourse,
} from "./queries";
import { useCourseWords } from "./words";
import "./courses.css";

/** "1:05", "3:12", "1:02:09". */
export function clock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}

/**
 * The visitor's progress in a course, asked in the browser only: it's
 * theirs, so the server's HTML never carries it. Off in the editor.
 */
export function useCourseProgress(
  course: PublicCourse | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const hydrated = useHydrated();
  return useQuery({
    ...courseProgressOptions(course?.slug ?? ""),
    enabled: hydrated && enabled && !!course,
  });
}

/** Where "Start" or "Continue" goes, and its words. */
export function startLink(
  course: PublicCourse,
  progress?: CourseProgress,
  words: CourseWords = courseWords(),
) {
  const lessons = courseLessons(course);
  const first = lessons[0];
  if (!first) return null;
  // Finished: from the start (resume always names a lesson, the first
  // when every one is done).
  if (progress?.completedAt)
    return { href: first.path, label: words.watchAgain, detail: null };
  if (progress?.resume) {
    const seconds = progress.resume.seconds;
    const at = lessons.findIndex((one) => one.id === progress.resume?.lessonId);
    return {
      href: progress.resume.path,
      label: words.continue,
      detail: `${fillWord(words.resumeLesson, {
        number: at + 1,
        title: progress.resume.title,
      })}${
        seconds > 0
          ? ` · ${fillWord(words.resumeFrom, { time: clock(seconds) })}`
          : ""
      }`,
    };
  }
  const next = progress ? nextLesson(course, progress.completed) : first;
  return {
    href: (next ?? first).path,
    label: progress?.completed.length ? words.continue : words.start,
    detail: null,
  };
}

const freePreview = (course: PublicCourse) =>
  courseLessons(course).find((lesson) => lesson.preview) ?? null;

export function CourseOfferBox({
  course,
  sample = false,
  path,
  align = "start",
  certificate = true,
}: {
  course: PublicCourse;
  /** The editor's sample, or the editor itself: buttons that do nothing. */
  sample?: boolean;
  /** Where sign-up and checkout come back to: this page. */
  path?: string;
  /** Centred in the offer band; at the start in the hero and a lesson. */
  align?: "start" | "center";
  /** A finished learner's certificate (part B2): once per page, in the hero. */
  certificate?: boolean;
}) {
  const progress = useCourseProgress(course, { enabled: !sample });
  const words = useCourseWords();
  const back = path ?? coursePath(course.slug);
  const preview = freePreview(course);
  const sentence = courseAccessSentence(course.access);
  const empty = course.totals.lessons === 0;
  const state = sample ? undefined : progress.data;
  return (
    <div className="co-offer" data-align={align}>
      <p className="co-offer-access">
        {state?.state === "open" ? (
          <>
            <Check aria-hidden="true" />
            {state.completedAt
              ? words.finished
              : state.enrolled
                ? words.enrolled
                : words.openToYou}
          </>
        ) : (
          <>
            {course.access.free ? null : <Lock aria-hidden="true" />}
            {sentence}
          </>
        )}
      </p>
      {empty ? (
        <p className="co-offer-note">
          {words.comingSoon} {words.checkBack}
        </p>
      ) : sample || progress.isPending || !state ? (
        // The server's HTML and the editor: the layout without anyone's
        // own state, so nothing jumps when it arrives.
        <div className="co-offer-actions" aria-busy={!sample || undefined}>
          <span
            className="site-btn co-offer-start"
            data-ghost={!sample || undefined}
          >
            {sample ? words.start : " "}
          </span>
        </div>
      ) : (
        <OfferActions
          course={course}
          progress={state}
          back={back}
          words={words}
        />
      )}
      {certificate && state && certificateShown(course, state) && (
        <CertificateOffer course={course} progress={state} align={align} />
      )}
      {preview && state?.state !== "open" && !empty && (
        <SiteLink href={preview.path} className="co-offer-preview">
          {fillWord(words.watchFree, { title: preview.title })}
          {preview.minutes ? ` (${formatMinutes(preview.minutes)})` : ""}
          <ArrowRight aria-hidden="true" />
        </SiteLink>
      )}
    </div>
  );
}

function OfferActions({
  course,
  progress,
  back,
  words,
}: {
  course: PublicCourse;
  progress: CourseProgress;
  back: string;
  words: CourseWords;
}) {
  const sale = useCourseSale(course.id, course.access.free);
  // Sold in the store (PRD 99, part C1): Buy first, then any other way in.
  if (sale && progress.state !== "open") {
    const other =
      progress.state === "plan" ||
      (progress.state === "sign-in" && progress.plans.length > 0) ? (
        <PlanActions course={course} plans={progress.plans} back={back} />
      ) : progress.state === "email" || progress.state === "email-sent" ? (
        <EmailJoin course={course} progress={progress} />
      ) : progress.state === "verify" ? (
        <VerifyFirst back={back} join={course.access.email} />
      ) : null;
    return (
      <>
        <CourseBuy sale={sale} signedIn={progress.signedIn} back={back} />
        {other && <p className="co-offer-or">Or</p>}
        {other}
      </>
    );
  }
  switch (progress.state) {
    case "open": {
      const link = startLink(course, progress, words);
      if (!link) return null;
      return (
        <div className="co-offer-actions">
          <SiteLink href={link.href} className="site-btn co-offer-start">
            {link.label}
          </SiteLink>
          {link.detail && <p className="co-offer-resume">{link.detail}</p>}
        </div>
      );
    }
    case "sign-in":
      if (progress.plans.length && !course.access.free && !course.access.email)
        return (
          <PlanActions course={course} plans={progress.plans} back={back} />
        );
      return (
        <div className="co-offer-actions">
          <a href={signUpHref(back)} className="site-btn co-offer-start">
            {course.access.free ? "Enrol free" : "Create a free account"}
          </a>
          <p className="co-offer-signin">
            Already have an account? <a href={signInHref(back)}>Sign in</a>
          </p>
        </div>
      );
    case "email":
    case "email-sent":
      return <EmailJoin course={course} progress={progress} />;
    case "verify":
      return <VerifyFirst back={back} join={course.access.email} />;
    case "plan":
      return <PlanActions course={course} plans={progress.plans} back={back} />;
    default:
      return (
        <p className="co-offer-note">
          {course.access.level !== null
            ? `It unlocks at community level ${course.access.level}. Members earn points when others find their posts and replies useful.`
            : "This course is open to people the team enrols. If you should have access, ask them to add you."}
        </p>
      );
  }
}

/** The plans that include the course, through the paywall's checkout. */
function PlanActions({
  course,
  plans,
  back,
}: {
  course: PublicCourse;
  plans: PaidPlanId[];
  back: string;
}) {
  return (
    <div className="co-offer-plans">
      <LockOffer
        lock={{
          rule: { plans },
          paywall: "",
          lock: "page",
          pageTitle: course.title,
          path: back,
        }}
      />
    </div>
  );
}

/**
 * Free with email, and the account's own address isn't verified: that
 * comes first. Its link brings them back here, where they can join. An
 * imported student's place (part C2) waits for it the same way.
 */
function VerifyFirst({ back, join }: { back: string; join: boolean }) {
  const session = useQuery(sessionOptions);
  const email = session.data?.user.email;
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function resend() {
    if (!email) return;
    setBusy(true);
    setProblem(null);
    try {
      unwrap(
        await authClient.sendVerificationEmail({
          email,
          callbackURL: `${window.location.origin}${back}`,
        }),
      );
      setSent(true);
    } catch (error) {
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : "That didn't send. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="co-offer-actions" role="status">
      <p className="co-offer-sent">
        <Mail aria-hidden="true" />
        <span>
          {sent
            ? `Sent. Open the link in the email${email ? ` to ${email}` : ""}, then come back to ${join ? "join" : "start"}.`
            : `Confirm your email address${email ? ` (${email})` : ""} first, then ${join ? "you can join free" : "your place in the course opens"}.`}
        </span>
      </p>
      <button
        type="button"
        className="co-offer-link"
        disabled={busy || !email}
        onClick={() => void resend()}
      >
        {busy ? "Sending…" : sent ? "Send it again" : "Send the confirmation"}
      </button>
      {problem && (
        <p role="alert" className="co-offer-problem">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Free with email: the account's address, with consent, then confirm. */
function EmailJoin({
  course,
  progress,
}: {
  course: PublicCourse;
  progress: CourseProgress;
}) {
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  const email = session.data?.user.email;
  const id = useId();
  const shownAt = useRef(Date.now());
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(progress.state === "email-sent");
  const consent =
    "Send me this course's emails. I can unsubscribe at any time.";
  async function join() {
    setBusy(true);
    setProblem(null);
    try {
      const { state } = await joinCourse(course.slug, {
        consent,
        elapsedMs: Date.now() - shownAt.current,
      });
      if (state === "email-sent") setSent(true);
      await client.invalidateQueries({
        queryKey: courseProgressKey(course.slug),
      });
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? error.message
          : "That didn't send. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div className="co-offer-actions" role="status">
        <p className="co-offer-sent">
          <Mail aria-hidden="true" />
          <span>
            Check your inbox{email ? ` at ${email}` : ""}. Confirm your address
            and the course opens.
          </span>
        </p>
        <button
          type="button"
          className="co-offer-link"
          disabled={busy}
          onClick={() => void join()}
        >
          {busy ? "Sending…" : "Send it again"}
        </button>
        {problem && (
          <p role="alert" className="co-offer-problem">
            {problem}
          </p>
        )}
      </div>
    );
  return (
    <form
      className="co-offer-actions"
      onSubmit={(event) => {
        event.preventDefault();
        if (agreed) void join();
      }}
    >
      <label htmlFor={id} className="co-offer-consent">
        <input
          id={id}
          type="checkbox"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
          required
        />
        <span>{consent}</span>
      </label>
      <button
        type="submit"
        className="site-btn co-offer-start"
        disabled={busy || !agreed}
        aria-busy={busy || undefined}
      >
        {busy ? "Joining…" : "Join free"}
      </button>
      {email && (
        <p className="co-offer-signin">We'll send a confirmation to {email}.</p>
      )}
      {problem && (
        <p role="alert" className="co-offer-problem">
          {problem}
        </p>
      )}
    </form>
  );
}
