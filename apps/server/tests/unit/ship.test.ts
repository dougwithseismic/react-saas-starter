import assert from "node:assert/strict";
import test from "node:test";
import {
  compareComponentSideSchema,
  reviewBoardCreateSchema,
  reviewBoardState,
  reviewChangesRequestSchema,
  reviewShotFile,
  reviewShotFilePattern,
  reviewShotsMetaSchema,
  shipChangeId,
  shipChangeKind,
  shipChangeLinks,
  shipChangeRef,
  shipFrames,
  shipPublishSchema,
  shipPullRequestCreateSchema,
  shipSettingsUpdateSchema,
} from "@repo/contracts";

// Ship (PRD 112): where a board stands, what a change draws and links to,
// and what the screens may send.

test("an approval covers the version it was given on, while every draft still matches", () => {
  const approve = (version: number) => ({
    version,
    decision: "approved" as const,
  });
  const ask = (version: number) => ({
    version,
    decision: "changes_requested" as const,
  });
  const state = (
    version: number,
    decisions: {
      version: number;
      decision: "approved" | "changes_requested";
    }[],
    changed = false,
    published = false,
  ) => reviewBoardState({ version, published, changed, decisions });

  assert.equal(state(1, []), "in_review");
  assert.equal(state(1, [approve(1)]), "approved");
  // A draft moved after the approval.
  assert.equal(state(1, [approve(1)], true), "changed");
  // A new version: the earlier approval doesn't carry over.
  assert.equal(state(2, [approve(1)]), "changed");
  assert.equal(state(2, [approve(2), approve(1)]), "approved");
  // Newest first: the latest decision on this version counts.
  assert.equal(state(2, [ask(2), approve(2)]), "changes_requested");
  assert.equal(state(2, [approve(2), ask(2)]), "approved");
  // Changes asked for on an earlier version: back in review.
  assert.equal(state(2, [ask(1)]), "in_review");
  assert.equal(state(3, [approve(3)], false, true), "published");
});

test("a change's ref names its kind and id", () => {
  assert.equal(shipChangeRef("styles"), "styles");
  assert.equal(shipChangeRef("page", "p1"), "page:p1");
  assert.equal(shipChangeKind("component:abc-1"), "component");
  assert.equal(shipChangeKind("styles"), "styles");
  assert.equal(shipChangeId("page:p1"), "p1");
  assert.equal(shipChangeId("styles"), "");
});

test("a change draws its live copy and its draft, and links where it's edited", () => {
  assert.deepEqual(shipFrames({ kind: "page", id: "p1", live: true }), {
    before: { page: "p1", side: "live" },
    after: { page: "p1", side: "draft" },
  });
  assert.deepEqual(shipFrames({ kind: "page", id: "p1", live: false }), {
    before: null,
    after: { page: "p1", side: "draft" },
  });
  assert.deepEqual(shipFrames({ kind: "component", id: "c1", live: true }), {
    before: { component: "c1", live: true },
    after: { component: "c1" },
  });
  // Styles with no published page to draw them on.
  assert.deepEqual(shipFrames({ kind: "styles", id: "", live: false }), {
    before: null,
    after: null,
  });
  assert.equal(
    shipChangeLinks({ kind: "component", id: "c1", live: true }).open,
    "/admin/design/c/component%3Ac1",
  );
  const page = shipChangeLinks({ kind: "page", id: "p1", live: true });
  assert.equal(page.open, "/admin/pages/p1/edit");
  assert.equal(
    page.compare,
    "/admin/design/compare?page=p1&before=live&after=draft",
  );
  assert.equal(
    shipChangeLinks({ kind: "page", id: "p1", live: false }).compare,
    null,
  );
});

test("a board's screenshots are named by change, side and width only", () => {
  assert.equal(reviewShotFile(2, "after", 1280), "2-after-1280.webp");
  assert.ok(reviewShotFilePattern.test("0-before-390.webp"));
  for (const name of [
    "8-after-390.webp",
    "0-after-391.webp",
    "0-middle-390.webp",
    "../0-after-390.webp",
    "0-after-390.webp.png",
  ])
    assert.ok(!reviewShotFilePattern.test(name), name);
  assert.ok(
    reviewShotsMetaSchema.safeParse([{ side: "after", width: 768 }]).success,
  );
  assert.ok(
    !reviewShotsMetaSchema.safeParse([{ side: "after", width: 800 }]).success,
  );
});

test("what Submit, Request changes and Publish may send", () => {
  assert.ok(
    reviewBoardCreateSchema.safeParse({
      title: "New hero",
      changes: ["styles", "page:p1"],
    }).success,
  );
  for (const changes of [[], ["page:p1", "page:p1"], ["pages:p1"]])
    assert.ok(
      !reviewBoardCreateSchema.safeParse({ title: "x", changes }).success,
      JSON.stringify(changes),
    );
  assert.ok(
    !reviewChangesRequestSchema.safeParse({ version: 1, comment: "  " })
      .success,
  );
  assert.ok(
    shipPublishSchema.safeParse({ board: "a".repeat(32), version: 2 }).success,
  );
  assert.ok(
    !shipPublishSchema.safeParse({ board: "a".repeat(32) }).success,
    "a board's publish names the version it's for",
  );
  assert.ok(shipPublishSchema.safeParse({ changes: ["styles"] }).success);
  assert.ok(
    !shipPublishSchema.safeParse({
      board: "a".repeat(32),
      version: 2,
      changes: ["styles"],
    }).success,
  );
  // A component's live side, for a board's before.
  assert.ok(compareComponentSideSchema.safeParse("live").success);
});

test("what Open a pull request and Ship's settings may send", () => {
  assert.deepEqual(shipPullRequestCreateSchema.parse({}), { note: "" });
  assert.deepEqual(
    shipPullRequestCreateSchema.parse({ board: "a".repeat(32), note: " x " }),
    { board: "a".repeat(32), note: "x" },
  );
  for (const bad of [
    { board: "not-a-board" },
    { note: "x".repeat(5000) },
    { board: "a".repeat(32), url: "https://github.com" },
  ])
    assert.ok(
      !shipPullRequestCreateSchema.safeParse(bad).success,
      JSON.stringify(bad),
    );
  assert.ok(
    shipSettingsUpdateSchema.safeParse({ requireApproval: true }).success,
  );
  assert.ok(!shipSettingsUpdateSchema.safeParse({}).success);
  assert.ok(
    !shipSettingsUpdateSchema.safeParse({ requireApproval: "yes" }).success,
  );
  assert.ok(
    !shipSettingsUpdateSchema.safeParse({ requireApproval: true, other: 1 })
      .success,
  );
});
