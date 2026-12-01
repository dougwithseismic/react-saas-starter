/*
 * A lesson that arrived sealed (PRD 99, part A): the server left none of
 * its content in the page, so the course's offer shows in its place. It
 * names the lesson and how the course opens; signing in, joining the list
 * or a plan's checkout comes back here.
 */
import { courseLessons, formatMinutes } from "@repo/contracts";
import { Lock } from "lucide-react";
import { useSite } from "../site/kit/editable";
import { CourseOfferBox } from "./offer";
import "./courses.css";

export function SealedLesson({ path }: { path?: string }) {
  const { course: site } = useSite();
  const course = site?.course;
  if (!course)
    return (
      <div className="co-sealed">
        <p className="t-body">This lesson is for enrolled students.</p>
      </div>
    );
  const lesson = courseLessons(course).find(
    (one) => one.id === site?.lesson?.id,
  );
  return (
    <div className="co-sealed" data-block="locked" data-sealed="">
      <span className="co-sealed-mark" aria-hidden="true">
        <Lock />
      </span>
      <p className="t-sm co-muted">
        {lesson?.minutes ? `${formatMinutes(lesson.minutes)} · ` : ""}Part of{" "}
        {course.title}
      </p>
      <h1 className="t-h3">{lesson?.title ?? "This lesson"}</h1>
      <p className="t-body co-muted">
        Enrol in the course to watch this lesson and keep your place in every
        one of them.
      </p>
      <CourseOfferBox course={course} path={path} />
    </div>
  );
}
