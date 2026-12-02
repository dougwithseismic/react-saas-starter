/*
 * A lesson that arrived sealed (PRD 99, part A): the server left none of
 * its content in the page, so the course's offer shows in its place. It
 * names the lesson and how the course opens; signing in, joining the list
 * or a plan's checkout comes back here. Someone who has the course but
 * whose lesson is on a timer (part B1) is told when it opens instead.
 */
import { courseLessons, formatMinutes } from "@repo/contracts";
import { Clock, Lock } from "lucide-react";
import { useSite } from "../site/kit/editable";
import { CourseOfferBox, useCourseProgress } from "./offer";
import { opensLabel } from "./release";
import "./courses.css";

export function SealedLesson({ path }: { path?: string }) {
  const { course: site } = useSite();
  const course = site?.course;
  const progress = useCourseProgress(course);
  if (!course)
    return (
      <div className="co-sealed">
        <p className="t-body">This lesson is for enrolled students.</p>
      </div>
    );
  const lesson = courseLessons(course).find(
    (one) => one.id === site?.lesson?.id,
  );
  const state = progress.data;
  const opensAt = state?.opensAt ?? {};
  const waiting = state?.state === "open" && !!lesson && lesson.id in opensAt;
  const facts = (
    <p className="t-sm co-muted">
      {lesson?.minutes ? `${formatMinutes(lesson.minutes)} · ` : ""}Part of{" "}
      {course.title}
    </p>
  );
  // A timed lesson for someone who may have the course: neither "Enrol"
  // nor a date until their progress says which.
  if (lesson?.release && progress.isPending)
    return (
      <div className="co-sealed" data-block="locked" data-sealed="" aria-busy>
        <span className="co-sealed-mark" aria-hidden="true">
          <Clock />
        </span>
        {facts}
        <h1 className="t-h3">{lesson.title}</h1>
        <p className="t-body co-muted">Checking when this lesson opens…</p>
      </div>
    );
  if (waiting && lesson) {
    const at = opensAt[lesson.id] ?? null;
    return (
      <div
        className="co-sealed"
        data-block="locked"
        data-sealed=""
        data-waiting=""
      >
        <span className="co-sealed-mark" aria-hidden="true">
          <Clock />
        </span>
        {facts}
        <h1 className="t-h3">{lesson.title}</h1>
        <p className="t-body co-opens">{opensLabel(at)}</p>
        <p className="t-body co-muted">
          This lesson isn't open yet. Come back then: your place in the course
          is kept.
        </p>
      </div>
    );
  }
  return (
    <div className="co-sealed" data-block="locked" data-sealed="">
      <span className="co-sealed-mark" aria-hidden="true">
        <Lock />
      </span>
      {facts}
      <h1 className="t-h3">{lesson?.title ?? "This lesson"}</h1>
      <p className="t-body co-muted">
        Enrol in the course to watch this lesson and keep your place in every
        one of them.
      </p>
      <CourseOfferBox course={course} path={path} />
    </div>
  );
}
