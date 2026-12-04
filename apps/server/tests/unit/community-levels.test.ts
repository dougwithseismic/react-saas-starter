import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccessViewer,
  communityAddress,
  communityDirectoryQuerySchema,
  communityHref,
  communityLevelsSchema,
  courseAccessSentence,
  courseIsOpen,
  courseLockRule,
  defaultCommunityLevels,
  levelFor,
  levelProgress,
  pointAdjustmentInputSchema,
  readCommunityLevels,
  readCourseAccess,
  rulesOpen,
  spaceAccessSchema,
  spaceAccessSentence,
  spaceLockText,
  spaceOpens,
} from "@repo/contracts";

/* Belonging (PRD 102, part C): levels from points, and what they open. */

const thresholds = defaultCommunityLevels.thresholds;

test("a level is the highest one the points reach", () => {
  assert.equal(levelFor(0, thresholds), 1);
  assert.equal(levelFor(4, thresholds), 1);
  assert.equal(levelFor(5, thresholds), 2);
  assert.equal(levelFor(64, thresholds), 3);
  assert.equal(levelFor(65, thresholds), 4);
  assert.equal(levelFor(1_000_000, thresholds), 9);
  // A correction can take someone below 0: still level 1.
  assert.equal(levelFor(-20, thresholds), 1);
});

test("progress names the level and the next one", () => {
  assert.deepEqual(levelProgress(23, defaultCommunityLevels), {
    level: 3,
    name: "Level 3",
    next: { level: 4, name: "Level 4", at: 65 },
  });
  const named = {
    ...defaultCommunityLevels,
    names: defaultCommunityLevels.names.map((name, i) =>
      i === 8 ? "Legend" : name,
    ),
  };
  assert.deepEqual(levelProgress(40_000, named), {
    level: 9,
    name: "Legend",
    next: null,
  });
});

test("the owner's levels: nine names, climbing thresholds from 0", () => {
  assert.equal(
    communityLevelsSchema.safeParse(defaultCommunityLevels).success,
    true,
  );
  const bad = (change: object) =>
    communityLevelsSchema.safeParse({ ...defaultCommunityLevels, ...change })
      .success;
  assert.equal(bad({ names: ["One"] }), false);
  assert.equal(
    bad({ names: defaultCommunityLevels.names.map(() => " ") }),
    false,
  );
  assert.equal(bad({ thresholds: [5, 10, 20, 30, 40, 50, 60, 70, 80] }), false);
  assert.equal(bad({ thresholds: [0, 10, 10, 30, 40, 50, 60, 70, 80] }), false);
  assert.equal(bad({ reactionCap: 0 }), false);
  assert.equal(
    bad({ points: { reaction: -1, answer: 5, course: 10, event: 3 } }),
    false,
  );
  assert.equal(bad({ extra: true }), false);
  // Saved ones that can't be read fall back to the defaults.
  assert.deepEqual(readCommunityLevels(null), defaultCommunityLevels);
  assert.deepEqual(
    readCommunityLevels({ names: ["Only one"] }),
    defaultCommunityLevels,
  );
});

test("a correction is whole points, not 0, with a reason", () => {
  assert.equal(
    pointAdjustmentInputSchema.safeParse({ points: -5, reason: "Spam" })
      .success,
    true,
  );
  for (const input of [
    { points: 0, reason: "Nothing" },
    { points: 1.5, reason: "Half" },
    { points: 5, reason: "  " },
  ])
    assert.equal(pointAdjustmentInputSchema.safeParse(input).success, false);
});

test("the directory's query reads the address", () => {
  assert.deepEqual(
    communityDirectoryQuerySchema.parse({ level: "3", page: "2" }),
    { q: "", location: "", field: [], level: 3, joined: "any", page: 2 },
  );
  // PRD 124: one field filter or several, each the field's id and answer.
  assert.deepEqual(
    communityDirectoryQuerySchema.parse({ field: "f1:Selling" }).field,
    ["f1:Selling"],
  );
  assert.deepEqual(
    communityDirectoryQuerySchema.parse({ field: ["f1:a", "f2:b:c"] }).field,
    ["f1:a", "f2:b:c"],
  );
  assert.equal(
    communityDirectoryQuerySchema.safeParse({ field: "no-colon" }).success,
    false,
  );
  assert.equal(
    communityDirectoryQuerySchema.safeParse({ level: "10" }).success,
    false,
  );
  assert.equal(
    communityDirectoryQuerySchema.safeParse({ joined: "decade" }).success,
    false,
  );
});

test("a space at a level opens from that level, for members", () => {
  const access = spaceAccessSchema.parse({ level: 3 });
  const member = (level?: number): AccessViewer => ({
    signedIn: true,
    plans: ["free"],
    staff: false,
    ...(level ? { level } : {}),
  });
  assert.equal(spaceOpens(access, member()), false);
  assert.equal(spaceOpens(access, member(2)), false);
  assert.equal(spaceOpens(access, member(3)), true);
  assert.equal(spaceOpens(access, member(9)), true);
  assert.equal(
    spaceOpens(access, { signedIn: false, plans: [], staff: false, level: 9 }),
    false,
  );
  assert.equal(
    spaceOpens(access, { signedIn: true, plans: [], staff: true }),
    true,
  );
  assert.match(spaceLockText(access, { signedIn: true }), /level 3/);
  assert.equal(spaceAccessSentence(access), "Members at level 3 and above.");
  // Level 1 is everyone: not a rule.
  assert.equal(spaceAccessSchema.safeParse({ level: 1 }).success, false);
  assert.equal(spaceAccessSchema.safeParse({ level: 10 }).success, false);
});

test("a course at a level opens from that level", () => {
  const access = readCourseAccess({
    free: false,
    email: false,
    plans: [],
    feature: null,
    level: 4,
  });
  const at = (level: number): AccessViewer => ({
    signedIn: true,
    plans: ["free"],
    staff: false,
    level,
  });
  assert.equal(rulesOpen(access, at(3)), false);
  assert.equal(rulesOpen(access, at(4)), true);
  assert.equal(courseIsOpen(access), true);
  assert.deepEqual(courseLockRule(access), { signedIn: true });
  assert.equal(
    courseAccessSentence(access),
    "Open to community members at level 4 and above.",
  );
  // Saved before levels: none.
  assert.equal(
    readCourseAccess({ free: false, email: false, plans: [], feature: null })
      .level,
    null,
  );
});

test("the directory and the leaderboard have their own addresses", () => {
  assert.deepEqual(communityAddress("/community", "/community/members"), {
    view: "members",
  });
  assert.deepEqual(
    communityAddress("/community", "/community/leaderboard?window=week"),
    { view: "leaderboard" },
  );
  assert.equal(communityHref.members("/club"), "/club/members");
  assert.equal(communityHref.leaderboard("/club"), "/club/leaderboard");
});
