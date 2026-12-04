/*
 * What members' home shows in the editor: a sample member with a course
 * under way, a download, a membership, an order and the newsletter, so
 * every section has real words to design with. Visitors never see it.
 */
import {
  type CourseCard,
  coursePath,
  defaultMembersHome,
  type MembersHome,
  type MyProfile,
} from "@repo/contracts";
import { editorSampleCourse } from "../courses/sample";

const course = editorSampleCourse;
const lessons = course.modules.flatMap((module) => module.lessons);
const next = lessons[Math.min(3, Math.max(0, lessons.length - 1))];
const done = Math.min(3, lessons.length);
const day = 24 * 60 * 60 * 1000;
const at = (offset: number) =>
  new Date(Date.parse("2026-12-02T09:00:00.000Z") + offset).toISOString();

const started = {
  id: course.id,
  slug: course.slug,
  title: course.title,
  summary: course.summary,
  cover: course.cover,
  path: coursePath(course.slug),
  lessons: lessons.length,
  done,
  completedAt: null,
  resume: next ? { path: next.path, title: next.title, seconds: 252 } : null,
};

export const editorSampleHome: MembersHome = {
  path: defaultMembersHome.path,
  member: { name: "Sam Rivera", email: "sam@example.com" },
  continue: next
    ? {
        course: {
          id: course.id,
          title: course.title,
          path: started.path,
          cover: course.cover,
        },
        lesson: {
          id: next.id,
          title: next.title,
          path: next.path,
          number: lessons.indexOf(next) + 1,
          minutes: next.minutes,
        },
        seconds: 252,
        lessons: lessons.length,
        done,
      }
    : null,
  courses: [started],
  included: [
    {
      ...started,
      id: "sample-included",
      title: "Another course in your plan",
      done: 0,
      resume: null,
    },
  ],
  downloads: [
    {
      title: "Starter workbook (PDF)",
      url: "#",
      expiresAt: at(day),
      from: "order",
      orderNumber: 1042,
    },
    {
      title: "Launch checklist",
      url: "#",
      expiresAt: null,
      from: "signup",
      orderNumber: null,
    },
  ],
  membership: {
    organization: { id: "sample", name: "Sam's workspace" },
    canManage: true,
    plan: "pro",
    status: "active",
    renewsAt: at(30 * day),
    endsAt: null,
    trialEndsAt: null,
    paymentFailed: false,
    includes: [course.title],
    manage: true,
    cancel: true,
    upgrades: [],
  },
  orders: [
    {
      id: "sample-order",
      number: 1042,
      status: "paid",
      stage: "fulfilled",
      currency: "gbp",
      total: 2900,
      amountRefunded: 0,
      items: 1,
      title: "Starter workbook (PDF)",
      image: null,
      paidAt: at(-3 * day),
      createdAt: at(-3 * day),
    },
  ],
  email: {
    address: "sam@example.com",
    verified: true,
    status: "confirmed",
    topics: null,
    available: [
      { id: "sample-product", slug: "product", name: "Product news" },
      { id: "sample-guides", slug: "guides", name: "Guides" },
    ],
  },
  offers: {
    courses: [course as CourseCard],
    products: [],
    newsletter: true,
  },
};

/**
 * The sample member's profile (PRD 101, part A2), for the Profile section
 * and the profile page in the editor.
 */
export const editorSampleProfile: MyProfile = {
  saved: true,
  handle: "sam-rivera",
  displayName: "Sam Rivera",
  ownDisplayName: "",
  accountName: "Sam Rivera",
  avatar: null,
  bio: "Designer by day, learning to build and sell my own products by night. Ask me about type, colour and shipping small things.",
  location: "Lisbon",
  links: [{ label: "Portfolio", url: "https://example.com" }],
  visibility: "members",
  memberSince: at(-120 * day),
  handleFreeAt: null,
  readOnly: false,
  fields: [],
  fieldDefinitions: [],
  answers: {},
};
