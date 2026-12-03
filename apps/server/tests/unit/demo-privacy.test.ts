import assert from "node:assert/strict";
import test from "node:test";
import { readsWhole } from "@repo/contracts";
import {
  fullView,
  hiddenInDemo,
  initials,
  maskEmail,
  maskEmailsIn,
  privacyFor,
} from "../../src/lib/demo-privacy.js";
import { maskedAuthRead } from "../../src/middleware/read-only.js";
import { studentLabel } from "../../src/modules/courses/imports.js";
import { scoredAnswersShown } from "../../src/modules/forms/privacy.js";

const viewer = privacyFor({ id: "viewer_1", role: "viewer" });

test("an email keeps its first letters and its top-level domain", () => {
  assert.equal(maskEmail("jane.doe@example.com"), "j•••@e•••.com");
  assert.equal(maskEmail("ünal@mail.co.uk"), "ü•••@m•••.uk");
  assert.equal(maskEmail("root@localhost"), "r•••@l•••");
  assert.equal(maskEmail("not-an-email"), "n•••");
  assert.equal(maskEmail(""), "");
});

test("a name becomes its initials, at most three", () => {
  assert.equal(initials("Jane Doe"), "J. D.");
  assert.equal(initials("  ana  maría   de la cruz "), "A. M. D.");
  assert.equal(initials("Ōsaka Studio"), "Ō. S.");
  // A name that's an email is masked as one.
  assert.equal(initials("jane@example.com"), "j•••@e•••.com");
  // Masking twice changes nothing.
  assert.equal(initials(initials("Jane Doe")), "J. D.");
  assert.equal(maskEmail(maskEmail("jane@example.com")), "j•••@e•••.com");
});

test("emails inside text are masked, the rest left alone", () => {
  assert.equal(
    maskEmailsIn("Emailed jane@example.com and bo+x@work.io."),
    "Emailed j•••@e•••.com and b•••@w•••.io.",
  );
  assert.equal(maskEmailsIn("No address here"), "No address here");
});

test("admins, members and signed-out callers see everything", () => {
  for (const user of [
    null,
    undefined,
    { id: "a", role: "admin" },
    { id: "o", role: "owner" },
    { id: "m", role: null },
  ])
    assert.equal(privacyFor(user), fullView);
  assert.equal(fullView.email("jane@example.com"), "jane@example.com");
  assert.equal(fullView.limitsSearch("jane"), false);
});

test("a viewer sees sample rows and their own whole, everyone else masked", () => {
  assert.equal(viewer.masks, true);
  assert.equal(viewer.shows("sample_user_1"), true);
  assert.equal(viewer.shows("viewer_1"), true);
  assert.equal(viewer.shows("user_2", null, undefined), false);
  assert.equal(viewer.shows("user_2", "sample_org_1"), true);
  assert.equal(viewer.email("jane@example.com", "user_2"), "j•••@e•••.com");
  assert.equal(
    viewer.email("jane@example.com", "sample_x"),
    "jane@example.com",
  );
  assert.equal(viewer.name("Jane Doe", "user_2"), "J. D.");
  assert.equal(viewer.text("Call me on 555", "user_2"), hiddenInDemo);
  assert.equal(viewer.text(null), null);
  assert.equal(viewer.text(""), "");
  assert.equal(viewer.drop("203.0.113.9", "user_2"), null);
  assert.deepEqual(
    viewer.person({
      id: "user_2",
      name: "Jane Doe",
      email: "jane@example.com",
    }),
    { id: "user_2", name: "J. D.", email: "j•••@e•••.com" },
  );
  assert.equal(viewer.limitsSearch("  "), false);
  assert.equal(viewer.limitsSearch("jane"), true);
});

test("scrub masks people, their words and their addresses in any JSON", () => {
  const blob = {
    id: "evt_1",
    customer: { id: "cus_1", name: "Jane Doe", email: "jane@example.com" },
    title: "Spring launch",
    message: "Please call me",
    ipAddress: "203.0.113.9",
    shippingAddress: { line1: "1 High St", city: "Leeds", country: "GB" },
    status: "paid",
    amount: 1900,
    sample: { id: "sample_order_1", note: "Leave at the door" },
  };
  assert.deepEqual(viewer.scrub(blob), {
    id: "evt_1",
    customer: { id: "cus_1", name: "J. D.", email: "j•••@e•••.com" },
    title: "Spring launch",
    message: hiddenInDemo,
    ipAddress: null,
    shippingAddress: { line1: hiddenInDemo, city: hiddenInDemo, country: "GB" },
    status: "paid",
    amount: 1900,
    sample: { id: "sample_order_1", note: "Leave at the door" },
  });
});

test("people masks emails and names but leaves other text", () => {
  assert.deepEqual(
    viewer.people({
      user: { id: "u", name: "Jane Doe" },
      message: "Sent to jane@example.com",
      page: { name: "Pricing" },
    }),
    {
      user: { id: "u", name: "J. D." },
      message: "Sent to j•••@e•••.com",
      page: { name: "Pricing" },
    },
  );
});

test("who masks only who did what, never the content", () => {
  const page = {
    title: "Contact",
    content: { address: "1 High St", email: "hello@site.example" },
    publishedBy: "Jane Doe",
    updatedBy: { id: "u", name: "Jane Doe", email: "jane@example.com" },
    author: { id: "sample_user_1", name: "Sam Sample" },
  };
  assert.deepEqual(viewer.who(page), {
    title: "Contact",
    content: { address: "1 High St", email: "hello@site.example" },
    publishedBy: "J. D.",
    updatedBy: { id: "u", name: "J. D.", email: "j•••@e•••.com" },
    author: { id: "sample_user_1", name: "Sam Sample" },
  });
});

test("an imported student's address is masked for a viewer only", () => {
  const student = { email: "jane.doe@example.com" };
  assert.equal(studentLabel(student), "jane.doe@example.com");
  assert.equal(studentLabel(student, fullView), "jane.doe@example.com");
  assert.equal(studentLabel(student, viewer), "j•••@e•••.com");
});

test("scrub keeps a code under a free-text key and hides what someone wrote", () => {
  assert.deepEqual(
    viewer.scrub({
      state: "active",
      reason: "hard_bounce",
      ban: { reason: "Kept posting Margot's number" },
      message: "Call me on 07700 900461",
    }),
    {
      state: "active",
      reason: "hard_bounce",
      ban: { reason: hiddenInDemo },
      message: hiddenInDemo,
    },
  );
});

test("a real person's avatar goes with their name, a sample one's stays", () => {
  assert.deepEqual(
    viewer.who({
      people: [
        { id: "u", name: "Margot Fielding", image: "https://x.io/m.jpg" },
        {
          id: "sample_user_1",
          name: "Sam Sample",
          image: "https://x.io/s.jpg",
        },
      ],
      page: { image: "https://x.io/hero.jpg" },
    }),
    {
      people: [
        { id: "u", name: "M. F.", image: null },
        {
          id: "sample_user_1",
          name: "Sam Sample",
          image: "https://x.io/s.jpg",
        },
      ],
      page: { image: "https://x.io/hero.jpg" },
    },
  );
});

test("a sample record's own fields read whole, a real person inside it doesn't", () => {
  assert.deepEqual(
    viewer.scrub({
      id: "sample_post_1",
      title: "Welcome",
      author: { id: "user_real", name: "Margot Fielding", email: "m@x.io" },
      replies: [{ id: "reply_real", body: "My number is 07700 900461" }],
    }),
    {
      id: "sample_post_1",
      title: "Welcome",
      author: { id: "user_real", name: "M. F.", email: "m•••@x•••.io" },
      replies: [{ id: "reply_real", body: hiddenInDemo }],
    },
  );
});

test("details keep ids, numbers and codes, and hide every other string", () => {
  const details = {
    reason: "hard_bounce",
    banReason: "Harassing Margot",
    note: "Asked by phone, 07700 900461",
    name: "Margot Fielding",
    email: "margot@example.com",
    tokenId: "tok_1",
    userIds: ["u_1", "u_2"],
    count: 3,
    banned: true,
    detail: "Bounced for margot@example.com",
    from: "user",
    to: "admin",
    status: "Margot's status",
    changes: { title: "Margot's launch", position: 2 },
  };
  assert.deepEqual(viewer.details(details), {
    reason: "hard_bounce",
    banReason: hiddenInDemo,
    note: hiddenInDemo,
    name: "M. F.",
    email: "m•••@e•••.com",
    tokenId: "tok_1",
    userIds: ["u_1", "u_2"],
    count: 3,
    banned: true,
    detail: hiddenInDemo,
    from: "user",
    to: "admin",
    status: hiddenInDemo,
    changes: { title: hiddenInDemo, position: 2 },
  });
  // The demo's own target reads whole, and admins read everything.
  assert.deepEqual(viewer.details(details, "sample_user_1"), details);
  assert.deepEqual(fullView.details(details), details);
});

test("a read-only account reads only sample rows and its own whole", () => {
  const demo = { id: "viewer_1", role: "viewer" };
  assert.equal(readsWhole(demo, "sample_user_1"), true);
  assert.equal(readsWhole(demo, "viewer_1"), true);
  assert.equal(readsWhole(demo, "user_real"), false);
  assert.equal(readsWhole(demo, null), false);
  assert.equal(readsWhole({ id: "a", role: "admin" }, "user_real"), true);
});

test("Better Auth's organisation reads mask other members and invitees", () => {
  const full = {
    id: "org_real",
    name: "Margot's team",
    slug: "margots-team",
    logo: "https://cdn.example/margot.png",
    metadata: { plan: "pro", note: "Margot's phone 07700 900461" },
    createdAt: "2026-12-01T10:00:00.000Z",
    members: [
      {
        id: "mem_1",
        organizationId: "org_real",
        userId: "user_real",
        role: "owner",
        user: {
          id: "user_real",
          name: "Margot Fielding",
          email: "margot@example.com",
          image: "https://cdn.example/face.png",
        },
      },
      {
        id: "mem_2",
        organizationId: "org_real",
        userId: "viewer_1",
        role: "admin",
        user: {
          id: "viewer_1",
          name: "Demo Viewer",
          email: "demo@site.example",
          image: null,
        },
      },
    ],
    invitations: [
      {
        id: "inv_1",
        organizationId: "org_real",
        email: "friend@example.com",
        role: "member",
        status: "pending",
        inviterId: "user_real",
      },
      {
        id: "inv_2",
        organizationId: "org_real",
        email: "DEMO@site.example",
        role: "member",
        status: "pending",
        inviterId: "user_real",
      },
    ],
  };
  assert.deepEqual(maskedAuthRead(full, viewer, "demo@site.example"), {
    ...full,
    name: "M. T.",
    slug: "m•••",
    logo: null,
    metadata: { plan: "pro", note: hiddenInDemo },
    members: [
      {
        ...full.members[0],
        user: {
          id: "user_real",
          name: "M. F.",
          email: "m•••@e•••.com",
          image: null,
        },
      },
      full.members[1],
    ],
    invitations: [
      { ...full.invitations[0], email: "f•••@e•••.com" },
      // An invitation to the viewer's own address reads whole.
      full.invitations[1],
    ],
  });
  assert.deepEqual(
    maskedAuthRead(
      {
        id: "inv_3",
        email: "demo@site.example",
        inviterId: "user_real",
        organizationId: "org_real",
        organizationName: "Margot's team",
        organizationSlug: "margots-team",
        inviterEmail: "margot@example.com",
      },
      viewer,
      "demo@site.example",
    ),
    {
      id: "inv_3",
      email: "demo@site.example",
      inviterId: "user_real",
      organizationId: "org_real",
      organizationName: "M. T.",
      organizationSlug: "m•••",
      inviterEmail: "m•••@e•••.com",
    },
  );
  // A sample organisation reads whole.
  const sample = { id: "sample_demo_org", name: "Acme", slug: "acme" };
  assert.deepEqual(maskedAuthRead(sample, viewer, "x@y.z"), sample);
});

test("a form's scores count real answers without what people typed", () => {
  const fields = [
    { key: "score", type: "rating" as const },
    { key: "why", type: "textarea" as const },
    { key: "found", type: "radio" as const },
    { key: "tools", type: "checkboxes" as const },
  ];
  const answers = {
    score: 9,
    why: "Margot told me, 07700 900461",
    found: "other:Margot at the gym",
    tools: ["figma", "other:Margot's spreadsheet"],
  };
  assert.deepEqual(scoredAnswersShown(answers, "sub_real", fields, viewer), {
    score: 9,
    why: hiddenInDemo,
    found: `other:${hiddenInDemo}`,
    tools: ["figma", `other:${hiddenInDemo}`],
  });
  assert.deepEqual(
    scoredAnswersShown(answers, "sample_sub_1", fields, viewer),
    answers,
  );
  assert.deepEqual(
    scoredAnswersShown(answers, "sub_real", fields, fullView),
    answers,
  );
});
