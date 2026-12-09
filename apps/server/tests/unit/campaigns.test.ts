/*
 * Campaigns (PRD 145, part C): what a new one takes, what stops one being
 * sent, and how each reason someone is left out reads.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  campaignCreateSchema,
  leftOutReasonLabels,
  leftOutReasons,
  postIssues,
} from "@repo/contracts";

test("a new campaign: a name, a segment or none yet, a template's words", () => {
  assert.deepEqual(campaignCreateSchema.parse({ title: "Spring sale" }), {
    title: "Spring sale",
    segmentId: null,
  });
  const started = campaignCreateSchema.parse({
    title: "Spring sale",
    segmentId: "seg_1",
    start: { subject: "Twenty percent off", preheader: "", body: "Words" },
  });
  assert.equal(started.segmentId, "seg_1");
  assert.equal(started.start?.subject, "Twenty percent off");
  // Nothing about the site: no delivery, address or lock.
  assert.equal(
    campaignCreateSchema.safeParse({ title: "x", delivery: "web" }).success,
    false,
  );
  assert.equal(campaignCreateSchema.safeParse({ title: "" }).success, false);
});

test("a campaign isn't sent without its name, its words and its segment", () => {
  const base = {
    title: "Spring sale",
    body: "Everything is twenty percent off.",
    paidBody: "",
    access: null,
  };
  assert.equal(postIssues({ ...base, campaign: { segmentId: "seg_1" } }), null);
  assert.equal(
    postIssues({ ...base, title: " ", campaign: { segmentId: "seg_1" } }),
    "Name the campaign before sending it.",
  );
  assert.equal(
    postIssues({ ...base, body: "", campaign: { segmentId: "seg_1" } }),
    "Write the email before sending it.",
  );
  assert.equal(
    postIssues({ ...base, campaign: { segmentId: null } }),
    "Pick the segment it goes to before sending it.",
  );
  // A post has no segment to pick.
  assert.equal(postIssues(base), null);
});

test("each reason someone is left out reads as a sentence's end", () => {
  for (const reason of leftOutReasons) {
    const label = leftOutReasonLabels[reason];
    assert.ok(label.length > 0, reason);
    assert.equal(label, label.trim());
    assert.doesNotMatch(label, /[.A-Z]$|^[A-Z]/, reason);
  }
});
