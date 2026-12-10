// A course's fields (PRD 156, part C1): what `{course.price}`, its lessons
// and its instructor fill in on the Course page, from the published
// outline and the store's sale only.
import assert from "node:assert/strict";
import test from "node:test";
import {
  courseFields,
  courseFieldValue,
  coursePageData,
  courseTotals,
  dataSources,
  emptyFieldsIn,
  hiddenNote,
  type PageCourse,
  type PublicCourse,
  type PublicModule,
  resolveFieldTokens,
} from "@repo/contracts";

const modules: PublicModule[] = [
  {
    id: "m1",
    title: "Find the customer",
    lessons: [
      {
        id: "l1",
        title: "Pick the customer",
        path: "/courses/growth/pick",
        minutes: 8,
        preview: true,
      },
      {
        id: "l2",
        title: "Price on value",
        path: "/courses/growth/price",
        minutes: 9,
        preview: false,
      },
    ],
  },
  {
    id: "m2",
    title: "Sell it",
    lessons: [
      {
        id: "l3",
        title: "The first call",
        path: "/courses/growth/call",
        minutes: 70,
        preview: false,
      },
    ],
  },
];

const course: PublicCourse = {
  id: "course_growth",
  slug: "growth",
  title: "Growth for *challengers*",
  summary: "Win the right customer.",
  about: "Three weeks of practice.",
  cover: { src: "/site/growth.webp", alt: "A whiteboard" },
  teachers: [
    {
      slug: "ada",
      name: "Ada Lovelace",
      role: "Founder",
      bio: "Sold the first thousand.",
      photoUrl: "/site/ada.webp",
      courses: [],
    },
    {
      slug: "grace",
      name: "Grace Hopper",
      role: "",
      bio: "",
      photoUrl: "",
      courses: [],
    },
  ],
  outcomes: ["Price on value"],
  faq: [],
  followUp: null,
  certificates: true,
  access: {
    free: false,
    email: false,
    plans: ["pro"],
    feature: null,
    level: null,
  },
  seoTitle: "",
  seoDescription: "",
  modules,
  totals: courseTotals(modules),
  updatedAt: "2026-12-10T00:00:00.000Z",
};

const sold: PageCourse = {
  course,
  sale: {
    productId: "p_growth",
    slug: "growth",
    variantId: "v_growth",
    price: 4900,
    compareAtPrice: 6900,
    currency: "GBP",
    checkout: true,
    checkoutPreview: false,
    instalments: { payments: 3, price: 1700 },
  },
};

test("every course field has a value, with no duplicate keys", () => {
  const keys = courseFields.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(dataSources.course.fields, courseFields);
  for (const field of courseFields)
    assert.equal(typeof courseFieldValue(sold, field.key), "string", field.key);
  assert.equal(courseFieldValue(sold, "nope"), undefined);
});

test("a sold course's fields read as its page shows them", () => {
  const value = (key: string) => courseFieldValue(sold, key);
  assert.equal(
    resolveFieldTokens("{course.title}: {course.price}", { course: sold }),
    "Growth for *challengers*: £49.00",
  );
  assert.equal(
    resolveFieldTokens("{course.title}", { course: sold }, "inline"),
    "Growth for \\*challengers\\*",
  );
  assert.equal(value("facts"), "2 modules · 3 lessons · 1 h 27 min");
  assert.equal(value("lessons"), "3 lessons");
  assert.equal(value("modules"), "2 modules");
  assert.equal(value("length"), "1 h 27 min");
  assert.equal(value("previews"), "1 free preview lesson, open to anyone");
  assert.equal(value("access"), "Included with Pro.");
  assert.equal(value("certificate"), "Certificate of completion");
  assert.equal(value("compareAt"), "£69.00");
  assert.equal(value("saving"), "Save £20.00");
  assert.equal(
    value("instalments"),
    "or 3 monthly payments of £17.00 (£51.00 in all)",
  );
  assert.equal(value("instructor"), "Ada Lovelace");
  assert.equal(value("instructorRole"), "Founder");
  assert.equal(value("instructorPhoto"), "/site/ada.webp");
  assert.equal(value("instructorUrl"), "/authors/ada");
  assert.equal(value("teachers"), "Ada Lovelace and Grace Hopper");
  assert.equal(value("cover"), "/site/growth.webp");
  assert.equal(value("coverAlt"), "A whiteboard");
  assert.equal(value("url"), "/courses/growth");
  assert.equal(value("enrol"), "#enrol");
  assert.equal(value("buy"), "#enrol");
  assert.equal(value("preview"), "/courses/growth/pick");
});

test("a course not sold alone, a free one and an empty one", () => {
  // Only a plan opens it: no price, nothing to buy.
  const planOnly: PageCourse = { course };
  assert.equal(courseFieldValue(planOnly, "price"), "");
  assert.equal(courseFieldValue(planOnly, "buy"), "");
  assert.equal(courseFieldValue(planOnly, "enrol"), "#enrol");
  // On sale while checkout is off: nothing to pay with, so no price either.
  const off: PageCourse = {
    ...sold,
    sale: sold.sale && { ...sold.sale, checkout: false },
  };
  assert.equal(courseFieldValue(off, "price"), "");
  assert.equal(courseFieldValue(off, "buy"), "");
  assert.equal(
    courseFieldValue(
      { ...off, sale: off.sale && { ...off.sale, checkoutPreview: true } },
      "price",
    ),
    "£49.00",
  );
  const empty = emptyFieldsIn("From {course.price}", { course: planOnly });
  assert.match(
    hiddenNote(empty),
    /^Hidden on the site: this course isn't sold on its own/,
  );
  // Free: "Free", whatever the store says.
  const free: PageCourse = {
    ...sold,
    course: { ...course, access: { ...course.access, free: true, plans: [] } },
  };
  assert.equal(courseFieldValue(free, "price"), "Free");
  for (const key of ["compareAt", "saving", "instalments", "buy"])
    assert.equal(courseFieldValue(free, key), "", key);
  // No lessons published yet, no teacher, no cover.
  const bare: PageCourse = {
    course: {
      ...course,
      teachers: [],
      cover: null,
      certificates: false,
      modules: [],
      totals: courseTotals([]),
    },
  };
  for (const key of [
    "facts",
    "lessons",
    "length",
    "previews",
    "enrol",
    "preview",
    "instructor",
    "teachers",
    "instructorUrl",
    "cover",
    "certificate",
  ])
    assert.equal(courseFieldValue(bare, key), "", key);
});

test("only a course's own page fills course fields", () => {
  assert.deepEqual(coursePageData(undefined), {});
  assert.deepEqual(coursePageData({ kind: "list", courses: [] }), {});
  // A lesson's page carries its course for the player: no fields there.
  assert.deepEqual(
    coursePageData({
      kind: "lesson",
      course,
      lesson: { id: "l2", moduleId: "m1" },
    }),
    {},
  );
  const shown = coursePageData({ kind: "course", course, sale: sold.sale });
  assert.equal(shown.course?.course, course);
  assert.equal(shown.course?.sale, sold.sale);
});
