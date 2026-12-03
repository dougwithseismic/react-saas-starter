import assert from "node:assert/strict";
import test from "node:test";
import {
  fullView,
  hiddenInDemo,
  initials,
  maskEmail,
  maskEmailsIn,
  privacyFor,
} from "../../src/lib/demo-privacy.js";
import { studentLabel } from "../../src/modules/courses/imports.js";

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
