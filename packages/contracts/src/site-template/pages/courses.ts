// The courses' two system pages (PRD 99, part A): how every course's page
// looks, and the list at /courses, designed once in the editor. Neither has
// an address of its own: the course page shows at /courses/<slug>.
import { coursePageSlugs } from "../../courses.js";
import type { TemplatePage } from "../build.js";

export const coursePage: TemplatePage = {
  slug: coursePageSlugs.course,
  title: "Course",
  description:
    "How every course's page looks: the offer, what you'll learn, the syllabus, the teacher and the questions people ask.",
  sections: [
    {
      block: "CourseHero",
      name: "Course hero",
      props: { kicker: "Course", showTeacher: true },
    },
    {
      block: "CourseOutcomes",
      name: "What you'll learn",
      props: { heading: "What you'll be able to do" },
    },
    {
      block: "CourseSyllabus",
      name: "Syllabus",
      props: { heading: "Syllabus", open: "first" },
    },
    {
      block: "CourseIncluded",
      name: "What's included",
      props: { heading: "What's included" },
    },
    {
      block: "CourseTeacher",
      name: "Teacher",
      props: { heading: "Your teacher" },
    },
    // The course's verified reviews (PRD 129): nothing shows until a
    // student who finished it has written one.
    {
      block: "Reviews",
      name: "Reviews",
      props: {
        of: "current",
        heading: "What students say",
        limit: 6,
        layout: "grid",
        showSummary: true,
        allowWriting: true,
      },
    },
    {
      block: "CourseFaq",
      name: "Questions",
      props: { heading: "Questions" },
    },
    {
      block: "CourseOffer",
      name: "Final call to action",
      props: { heading: "Ready to start?" },
    },
  ],
};

export const courseListPage: TemplatePage = {
  slug: coursePageSlugs.list,
  title: "Courses",
  description: "The course list at /courses: every published course.",
  sections: [
    {
      block: "CourseList",
      name: "Courses",
      props: {
        kicker: "Courses",
        heading: "Learn it properly",
        intro:
          "Short, practical courses. Every lesson ends with something to try.",
        columns: 3,
      },
    },
  ],
};
