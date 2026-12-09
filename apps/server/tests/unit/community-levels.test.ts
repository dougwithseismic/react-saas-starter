import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccessViewer,
  type CommunityLevels,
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
import type { AuditAlso, Session } from "../../src/lib/context.js";
import { communityTools } from "../../src/modules/agent-tools/community-tools.js";
import {
  type AgentTool,
  AgentToolFailure,
  admit,
  inputJsonSchema,
} from "../../src/modules/agent-tools/registry.js";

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

/* The levels' agent tools ------------------------------------------------ */

/** The tools over levels kept in memory, and what they saved and audited. */
function levelTools(start: CommunityLevels = defaultCommunityLevels) {
  let saved = start;
  const audits: AuditAlso[] = [];
  const corrections: { actorId: string; userId: string; points: number }[] = [];
  const people: Record<string, string> = {
    "ana@example.com": "ana",
    ana: "ana",
  };
  const standing = (userId: string) => ({
    person: { id: userId, name: "Ana", email: "ana@example.com" },
    points: 7,
    level: 2,
    name: "Level 2",
    breakdown: { reaction: 7, answer: 0, course: 0, event: 0, adjustment: 0 },
    adjustments: [],
  });
  const tools = communityTools({
    belonging: {
      adminLevels: async () => saved,
      saveLevels: async (levels) => {
        saved = levels;
        return levels;
      },
      findMember: async (key) => people[key] ?? null,
      memberPoints: async (userId) => standing(userId),
      adjust: async (actorId, userId, input) => {
        corrections.push({ actorId, userId, points: input.points });
        return standing(userId);
      },
    },
  });
  const tool = (name: string) => {
    const found = tools.find((each) => each.name === name);
    assert.ok(found, name);
    return found as AgentTool;
  };
  const as = (role: string) =>
    ({
      user: { id: `${role}-1`, name: role, email: `${role}@example.com`, role },
    }) as unknown as Session;
  const call = (name: string, input: unknown, role = "admin") => {
    const admitted = admit(tool(name), as(role), input);
    if (!admitted.ok) return Promise.reject(admitted);
    return tool(name).handler(admitted.input, {
      session: as(role),
      headers: new Headers(),
      auditAlso: (entry) => audits.push(entry),
    });
  };
  return { tool, call, as, audits, corrections, saved: () => saved };
}

test("the levels' tools are admins'; the demo reads but never writes", () => {
  const { tool, as } = levelTools();
  const read = tool("community_levels");
  const set = tool("community_set_levels");
  const correct = tool("community_correct_points");
  assert.equal(read.annotations.readOnlyHint, true);
  for (const each of [read, set, correct]) {
    assert.equal(each.audience, "admin");
    assert.equal(inputJsonSchema(each.input).type, "object");
    // A member who isn't an admin, and nobody signed out.
    const member = admit(each, as("user"), {});
    assert.equal(!member.ok && member.status, 403, each.name);
    const nobody = admit(each, null, {});
    assert.equal(!nobody.ok && nobody.status, 401, each.name);
  }
  assert.equal(admit(read, as("viewer"), {}).ok, true);
  for (const each of [set, correct]) {
    const demo = admit(each, as("viewer"), {
      reactionCap: 3,
      member: "ana",
      points: 1,
      reason: "Thanks",
    });
    assert.equal(!demo.ok && demo.status, 403, each.name);
  }
});

test("community_set_levels changes what it's given, checked like Admin's form", async () => {
  const { call, audits, saved, tool } = levelTools();
  const input = tool("community_set_levels").input;
  assert.equal(input.safeParse({}).success, false, "nothing to change");
  assert.equal(input.safeParse({ extra: true }).success, false);
  assert.equal(
    input.safeParse({ points: { reaction: 2, likes: 1 } }).success,
    false,
  );
  assert.equal(input.safeParse({ reactionCap: 0 }).success, false);
  assert.equal(
    input.safeParse({ thresholds: [1, 5, 20, 65, 155, 515, 2015, 8015, 33015] })
      .success,
    false,
  );
  const result = (await call("community_set_levels", {
    points: { reaction: 2 },
    reactionCap: 3,
  })) as CommunityLevels & { changed: string[] };
  assert.deepEqual(saved().points, {
    ...defaultCommunityLevels.points,
    reaction: 2,
  });
  assert.equal(saved().reactionCap, 3);
  assert.deepEqual(saved().names, defaultCommunityLevels.names);
  assert.deepEqual(result.changed, ["points", "reactionCap"]);
  assert.deepEqual(audits, [
    {
      action: "community.levels_updated",
      targetType: null,
      targetId: null,
      details: { changed: ["points", "reactionCap"] },
    },
  ]);
  // Nine names, and all of them.
  await assert.rejects(
    call("community_set_levels", { names: ["Newcomer"] }),
    (error: { status: number }) => error.status === 400,
  );
  // Thresholds that climb from 0 are taken whole.
  await call("community_set_levels", {
    thresholds: [0, 10, 30, 90, 200, 600, 2500, 9000, 40000],
  });
  assert.equal(saved().thresholds[1], 10);
});

test("community_levels reads the settings and a member; corrections name one", async () => {
  const { call, corrections, audits } = levelTools();
  const read = (await call("community_levels", {})) as CommunityLevels & {
    standing: unknown;
  };
  assert.deepEqual(read.names, defaultCommunityLevels.names);
  assert.equal(read.standing, null);
  const withMember = (await call("community_levels", {
    member: "ana@example.com",
  })) as { standing: { points: number; level: number } };
  assert.equal(withMember.standing.points, 7);
  await assert.rejects(
    call("community_levels", { member: "nobody@example.com" }),
    (error) => error instanceof AgentToolFailure && error.status === 404,
  );
  await call("community_correct_points", {
    member: "ana",
    points: -2,
    reason: "Traded reactions",
  });
  assert.deepEqual(corrections, [
    { actorId: "admin-1", userId: "ana", points: -2 },
  ]);
  assert.deepEqual(audits.at(-1), {
    action: "community.points_adjusted",
    targetType: "user",
    targetId: "ana",
    details: { points: -2 },
  });
  await assert.rejects(
    call("community_correct_points", { member: "ana", points: 0, reason: "x" }),
    (error: { status: number }) => error.status === 400,
  );
});
