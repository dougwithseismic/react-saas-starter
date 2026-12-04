/*
 * Belonging in the community (PRD 102, part C): points from what others
 * found useful, nine levels the owner names and tunes, spaces and courses
 * that unlock at a level, the member directory and a leaderboard.
 *
 * Points are counted from what happened, never stored as a running total:
 * a reaction from someone else on your post or reply, your reply marked as
 * the answer, a course you finished and an event you said you'd go to,
 * plus an admin's corrections. So removing a post, taking a reaction back
 * or unmarking an answer takes its points with it.
 */
import { z } from "zod";
import {
  profileFieldSchema,
  profileFieldValueSchema,
} from "./member-profiles.js";
import { communityLevelCount } from "./paywalls.js";

/* Points ----------------------------------------------------------------- */

export const communityPointKinds = [
  "reaction",
  "answer",
  "course",
  "event",
] as const;
export type CommunityPointKind = (typeof communityPointKinds)[number];

/** What earns points, as members read it. */
export const communityPointLabels: Record<CommunityPointKind, string> = {
  reaction: "A reaction from someone else on your post or reply",
  answer: "Your reply marked as the answer",
  course: "Finishing a course",
  event: "Going to an event, once it's over",
};

/** "1 point", "-5 points", "1,200 points". */
export const pointsLabel = (points: number) =>
  `${points.toLocaleString("en-GB")} ${Math.abs(points) === 1 ? "point" : "points"}`;

/** What an admin's correction is called beside the earned points. */
export const adjustmentLabel = "Corrections by an admin";

/**
 * Reactions from each other this many times or more in a week, both ways,
 * flag the pair in moderation as a possible reaction ring.
 */
export const pointRingMin = 10;
/** Days a ring is looked for over, and a dismissed one stays dismissed. */
export const pointRingDays = 7;

/* Levels ----------------------------------------------------------------- */

/** Skool's thresholds, the defaults an owner tunes from. */
export const defaultLevelThresholds = [
  0, 5, 20, 65, 155, 515, 2015, 8015, 33015,
] as const;

const levelNameSchema = z
  .string()
  .trim()
  .min(1, "Give each level a name")
  .max(40, "40 characters at most");
const pointValueSchema = z
  .number()
  .int("Whole points only")
  .min(0, "0 or more")
  .max(1000, "1,000 at most");

/**
 * The owner's levels: a name and the points each starts at (level 1 at 0,
 * each higher than the last), what each kind of contribution is worth,
 * how many of one person's reactions count toward another's points in a
 * day (UTC), and whether the leaderboard shows.
 */
export const communityLevelsSchema = z.strictObject({
  names: z.array(levelNameSchema).length(communityLevelCount),
  thresholds: z
    .array(z.number().int().min(0).max(100_000_000))
    .length(communityLevelCount)
    .refine((list) => list[0] === 0, "Level 1 starts at 0 points")
    .refine(
      (list) => list.every((at, i) => i === 0 || at > (list[i - 1] ?? 0)),
      "Each level needs more points than the one before",
    ),
  points: z.strictObject({
    reaction: pointValueSchema,
    answer: pointValueSchema,
    course: pointValueSchema,
    event: pointValueSchema,
  }),
  reactionCap: z.number().int().min(1, "At least 1").max(100, "100 at most"),
  leaderboard: z.boolean(),
});
export type CommunityLevels = z.infer<typeof communityLevelsSchema>;

export const defaultCommunityLevels: CommunityLevels = {
  names: Array.from(
    { length: communityLevelCount },
    (_, i) => `Level ${i + 1}`,
  ),
  thresholds: [...defaultLevelThresholds],
  points: { reaction: 1, answer: 5, course: 10, event: 3 },
  reactionCap: 5,
  leaderboard: true,
};

/** The saved levels, or the defaults when there are none or they can't be read. */
export function readCommunityLevels(value: unknown): CommunityLevels {
  return communityLevelsSchema.safeParse(value).data ?? defaultCommunityLevels;
}

/** The level these points reach, 1 to 9. */
export function levelFor(points: number, thresholds: readonly number[]) {
  let level = 1;
  thresholds.forEach((at, i) => {
    if (points >= at) level = i + 1;
  });
  return level;
}

export const nextLevelSchema = z.object({
  level: z.number().int(),
  name: z.string(),
  at: z.number().int(),
});

/** Where these points stand: the level, its name and the next one. */
export function levelProgress(points: number, levels: CommunityLevels) {
  const level = levelFor(points, levels.thresholds);
  const at = levels.thresholds[level];
  return {
    level,
    name: levels.names[level - 1] ?? `Level ${level}`,
    next:
      at === undefined
        ? null
        : {
            level: level + 1,
            name: levels.names[level] ?? `Level ${level + 1}`,
            at,
          },
  };
}

/* What members see ------------------------------------------------------- */

export const pointBreakdownSchema = z.object({
  reaction: z.number().int(),
  answer: z.number().int(),
  course: z.number().int(),
  event: z.number().int(),
  adjustment: z.number().int(),
});
export type PointBreakdown = z.infer<typeof pointBreakdownSchema>;

export const leaderboardWindows = ["week", "month", "all"] as const;
export const leaderboardWindowSchema = z.enum(leaderboardWindows);
export type LeaderboardWindow = z.infer<typeof leaderboardWindowSchema>;
export const leaderboardWindowLabels: Record<LeaderboardWindow, string> = {
  week: "7 days",
  month: "30 days",
  all: "All time",
};
export const leaderboardWindowDays: Record<LeaderboardWindow, number | null> = {
  week: 7,
  month: 30,
  all: null,
};
/** How many members the leaderboard lists. */
export const leaderboardSize = 10;

/** A member as the directory and the leaderboard show them. */
export const communityMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  /** Their profile's page, when the viewer may open it. */
  path: z.string().nullable(),
  level: z.number().int().min(1).max(communityLevelCount),
});
export type CommunityMember = z.infer<typeof communityMemberSchema>;

export const leaderboardRowSchema = communityMemberSchema.extend({
  rank: z.number().int(),
  points: z.number().int(),
});
export type LeaderboardRow = z.infer<typeof leaderboardRowSchema>;

export const levelUnlockSchema = z.object({
  kind: z.enum(["space", "course"]),
  name: z.string(),
  href: z.string(),
});
export type LevelUnlock = z.infer<typeof levelUnlockSchema>;

/**
 * The levels page: each level with what it unlocks (the spaces and courses
 * the member can see the names of), what earns points, the member's own
 * standing, and the leaderboard unless the owner turned it off.
 */
export const communityLevelsViewSchema = z.object({
  levels: z.array(
    z.object({
      level: z.number().int(),
      name: z.string(),
      at: z.number().int(),
      unlocks: z.array(levelUnlockSchema),
    }),
  ),
  points: communityLevelsSchema.shape.points,
  reactionCap: z.number().int(),
  /** The member's own standing (the page is for members only). */
  me: z.object({
    points: z.number().int(),
    level: z.number().int(),
    name: z.string(),
    next: nextLevelSchema.nullable(),
    breakdown: pointBreakdownSchema,
  }),
  leaderboard: z
    .object({
      window: leaderboardWindowSchema,
      rows: z.array(leaderboardRowSchema),
      /** The member's own place, also when they're not in the top ten. */
      me: z.object({
        rank: z.number().int().nullable(),
        points: z.number().int(),
        /** Whether they're one of `rows`. */
        listed: z.boolean(),
      }),
    })
    .nullable(),
});
export type CommunityLevelsView = z.infer<typeof communityLevelsViewSchema>;

/* The member directory --------------------------------------------------- */

export const directoryJoined = ["any", "week", "month", "year"] as const;
export const directoryJoinedSchema = z.enum(directoryJoined);
export type DirectoryJoined = z.infer<typeof directoryJoinedSchema>;
export const directoryJoinedLabels: Record<DirectoryJoined, string> = {
  any: "Any time",
  week: "This week",
  month: "This month",
  year: "This year",
};
export const directoryJoinedDays: Record<DirectoryJoined, number | null> = {
  any: null,
  week: 7,
  month: 30,
  year: 365,
};
/** Members a page of the directory lists. */
export const directoryPageSize = 24;
/** Recent posts a card shows. */
export const directoryRecentPosts = 3;

/**
 * A profile field's answer to filter the directory by (PRD 124): the
 * field's id and the answer, as `id:answer`. One or several.
 */
/** One profile field filter (PRD 124): the field's id, a colon, the answer. */
export const directoryFieldFilterSchema = z
  .string()
  .max(200)
  .regex(
    /^[^:]{1,100}:.+$/,
    "A field filter is the field's id, a colon and the answer",
  );
/** As many as there can be fields. */
export const directoryFieldFilterLimit = 12;

const directoryFieldFilters = z.preprocess(
  (value) => (value === undefined ? [] : [value].flat()),
  z.array(directoryFieldFilterSchema).max(directoryFieldFilterLimit),
);

/** A field filter for the address: `fieldId:answer`. */
export const directoryFieldFilterOf = (fieldId: string, value: string) =>
  `${fieldId}:${value}`;

/** The `id:answer` filters, read. */
export function directoryFieldFilterPairs(filters: readonly string[]) {
  return filters.map((each) => {
    const at = each.indexOf(":");
    return { fieldId: each.slice(0, at), value: each.slice(at + 1) };
  });
}

export const communityDirectoryQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  location: z.string().trim().max(100).default(""),
  /** PRD 124: answers to the owner's list fields. */
  field: directoryFieldFilters.default([]),
  /** This level and above. */
  level: z.coerce.number().int().min(1).max(communityLevelCount).optional(),
  joined: directoryJoinedSchema.default("any"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type CommunityDirectoryQuery = z.infer<
  typeof communityDirectoryQuerySchema
>;

export const directoryCardSchema = communityMemberSchema.extend({
  location: z.string(),
  bio: z.string(),
  joinedAt: z.string(),
  role: z.enum(["admin", "moderator", "member"]),
  /** Their newest posts in spaces the viewer can read. */
  posts: z.array(z.object({ title: z.string(), href: z.string() })),
  /** PRD 124: the owner's fields they filled in, not private ones. */
  fields: z.array(profileFieldValueSchema),
});
export type DirectoryCard = z.infer<typeof directoryCardSchema>;

export const communityDirectorySchema = z.object({
  members: z.array(directoryCardSchema),
  /** PRD 124: the owner's fields that show here (not private), to filter by. */
  fields: z.array(profileFieldSchema),
  /** How many match, counted. */
  total: z.number().int(),
  page: z.number().int(),
  pages: z.number().int(),
});
export type CommunityDirectory = z.infer<typeof communityDirectorySchema>;

/* Admin ------------------------------------------------------------------ */

export const pointFlagSchema = z.object({
  a: z.object({ id: z.string(), name: z.string() }),
  b: z.object({ id: z.string(), name: z.string() }),
  /** Reactions a gave b's posts and replies this week, and the other way round. */
  aToB: z.number().int(),
  bToA: z.number().int(),
});
export type PointFlag = z.infer<typeof pointFlagSchema>;

/** Pairs reacting to each other enough to look like a ring, for admins. */
export const pointFlagsSchema = z.object({ flags: z.array(pointFlagSchema) });
export type PointFlags = z.infer<typeof pointFlagsSchema>;

export const adminMemberPointsSchema = z.object({
  person: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  points: z.number().int(),
  level: z.number().int(),
  name: z.string(),
  breakdown: pointBreakdownSchema,
  adjustments: z.array(
    z.object({
      id: z.string(),
      points: z.number().int(),
      reason: z.string(),
      by: z.string().nullable(),
      at: z.string(),
    }),
  ),
});
export type AdminMemberPoints = z.infer<typeof adminMemberPointsSchema>;

export const adminPointsSearchSchema = z.object({
  people: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      points: z.number().int(),
      level: z.number().int(),
    }),
  ),
});
export type AdminPointsSearch = z.infer<typeof adminPointsSearchSchema>;

export const pointAdjustmentInputSchema = z.strictObject({
  points: z
    .number()
    .int("Whole points only")
    .min(-100_000)
    .max(100_000)
    .refine((points) => points !== 0, "Add or take away at least 1 point"),
  reason: z
    .string()
    .trim()
    .min(1, "Say why, for the audit log")
    .max(200, "200 characters at most"),
});
export type PointAdjustmentInput = z.infer<typeof pointAdjustmentInputSchema>;

export const pointFlagDismissSchema = z.strictObject({
  a: z.string().min(1).max(100),
  b: z.string().min(1).max(100),
});
