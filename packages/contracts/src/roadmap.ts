import { z } from "zod";
import { planCurrency } from "./billing.js";

// Public roadmap & MRR-weighted feature voting board (PRD 167).
export const roadmapStatuses = [
  "under_review",
  "planned",
  "in_progress",
  "shipped",
  "declined",
] as const;
export const roadmapStatusSchema = z.enum(roadmapStatuses);
export type RoadmapStatus = z.infer<typeof roadmapStatusSchema>;

export const publicRoadmapStatuses = [
  "under_review",
  "planned",
  "in_progress",
  "shipped",
] as const satisfies readonly RoadmapStatus[];
export type PublicRoadmapStatus = (typeof publicRoadmapStatuses)[number];

export const roadmapStatusLabels: Record<RoadmapStatus, string> = {
  under_review: "Under review",
  planned: "Planned",
  in_progress: "In progress",
  shipped: "Shipped",
  declined: "Declined",
};

export const roadmapCategories = [
  "feature",
  "improvement",
  "integration",
  "bug",
] as const;
export const roadmapCategorySchema = z.enum(roadmapCategories);
export type RoadmapCategory = z.infer<typeof roadmapCategorySchema>;

export const roadmapCategoryLabels: Record<RoadmapCategory, string> = {
  feature: "Feature",
  improvement: "Improvement",
  integration: "Integration",
  bug: "Bug",
};

export const roadmapSorts = ["votes", "newest"] as const;
export const roadmapSortSchema = z.enum(roadmapSorts);
export type RoadmapSort = z.infer<typeof roadmapSortSchema>;

export const roadmapItemIdSchema = z.string().min(1).max(120);

export const roadmapCommentSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  authorName: z.string(),
  isOfficial: z.boolean(),
  body: z.string(),
  createdAt: z.string(),
});
export type RoadmapComment = z.infer<typeof roadmapCommentSchema>;

export const roadmapItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  description: z.string(),
  status: roadmapStatusSchema,
  category: roadmapCategorySchema,
  voteCount: z.number().int().nonnegative(),
  commentCount: z.number().int().nonnegative(),
  isPinned: z.boolean(),
  isPublic: z.boolean(),
  votedByMe: z.boolean(),
  authorName: z.string().nullable(),
  shippedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RoadmapItem = z.infer<typeof roadmapItemSchema>;

export const roadmapItemDetailSchema = z.object({
  item: roadmapItemSchema,
  comments: z.array(roadmapCommentSchema),
});
export type RoadmapItemDetail = z.infer<typeof roadmapItemDetailSchema>;

export const roadmapPublicQuerySchema = z.object({
  status: roadmapStatusSchema.optional(),
  category: roadmapCategorySchema.optional(),
  q: z.string().trim().max(120).optional(),
  sort: roadmapSortSchema.optional(),
});
export type RoadmapPublicQuery = z.infer<typeof roadmapPublicQuerySchema>;

export const roadmapPublicListSchema = z.object({
  items: z.array(roadmapItemSchema),
  counts: z.object({
    total: z.number().int().nonnegative(),
    underReview: z.number().int().nonnegative(),
    planned: z.number().int().nonnegative(),
    inProgress: z.number().int().nonnegative(),
    shipped: z.number().int().nonnegative(),
  }),
});
export type RoadmapPublicList = z.infer<typeof roadmapPublicListSchema>;

export const roadmapAdminItemSchema = roadmapItemSchema.extend({
  voterMrrPence: z.number().int().nonnegative(),
  payingVoterCount: z.number().int().nonnegative(),
});
export type RoadmapAdminItem = z.infer<typeof roadmapAdminItemSchema>;

export const roadmapAdminBoardSchema = z.object({
  items: z.array(roadmapAdminItemSchema),
  summary: z.object({
    totalItems: z.number().int().nonnegative(),
    plannedOrInProgress: z.number().int().nonnegative(),
    shippedItems: z.number().int().nonnegative(),
    totalVotes: z.number().int().nonnegative(),
    totalVoterMrrPence: z.number().int().nonnegative(),
  }),
});
export type RoadmapAdminBoard = z.infer<typeof roadmapAdminBoardSchema>;

export const roadmapSubmitInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Enter a short title (at least 3 characters)")
    .max(140, "Keep the title under 140 characters"),
  description: z
    .string()
    .trim()
    .max(4000, "Keep the description under 4,000 characters")
    .default(""),
  category: roadmapCategorySchema.default("feature"),
});
export type RoadmapSubmitInput = z.infer<typeof roadmapSubmitInputSchema>;

export const roadmapAdminCreateInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Enter a short title (at least 3 characters)")
    .max(140, "Keep the title under 140 characters"),
  description: z
    .string()
    .trim()
    .max(4000, "Keep the description under 4,000 characters")
    .default(""),
  status: roadmapStatusSchema.default("planned"),
  category: roadmapCategorySchema.default("feature"),
  isPinned: z.boolean().default(false),
  isPublic: z.boolean().default(true),
});
export type RoadmapAdminCreateInput = z.infer<
  typeof roadmapAdminCreateInputSchema
>;

export const roadmapAdminUpdateInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Enter a short title (at least 3 characters)")
      .max(140, "Keep the title under 140 characters")
      .optional(),
    description: z
      .string()
      .trim()
      .max(4000, "Keep the description under 4,000 characters")
      .optional(),
    status: roadmapStatusSchema.optional(),
    category: roadmapCategorySchema.optional(),
    isPinned: z.boolean().optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });
export type RoadmapAdminUpdateInput = z.infer<
  typeof roadmapAdminUpdateInputSchema
>;

export const roadmapAdminUpdateResultSchema = z.object({
  item: roadmapAdminItemSchema,
  notifiedVoters: z.number().int().nonnegative(),
});
export type RoadmapAdminUpdateResult = z.infer<
  typeof roadmapAdminUpdateResultSchema
>;

export const roadmapVoteResultSchema = z.object({
  itemId: z.string(),
  voted: z.boolean(),
  voteCount: z.number().int().nonnegative(),
});
export type RoadmapVoteResult = z.infer<typeof roadmapVoteResultSchema>;

export const roadmapCommentInputSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Write a comment before posting")
    .max(2000, "Keep comments under 2,000 characters"),
});
export type RoadmapCommentInput = z.infer<typeof roadmapCommentInputSchema>;

/** Format voter MRR in minor units (pence) as e.g. `£0`, `£15/mo`, or `£24.50/mo`. */
export function formatRoadmapMrr(pence: number): string {
  if (pence <= 0) return "£0";
  const whole = pence % 100 === 0;
  const formatted = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: planCurrency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(pence / 100);
  return `${formatted}/mo`;
}
