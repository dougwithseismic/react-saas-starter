import { z } from "zod";
import { planIdSchema } from "./billing.js";

// "viewer" sees everything an admin sees and changes nothing: a shared demo
// account, or someone who only needs the reports.
export const userRoles = ["user", "viewer", "admin"] as const;
export const userRoleSchema = z.enum(userRoles);
export type UserRole = z.infer<typeof userRoleSchema>;

/** Admins and viewers open the admin panel. */
export function opensAdmin(role: string | null | undefined): boolean {
  return role === "admin" || role === "viewer";
}

/** Viewers can't change anything, their own account included. */
export function isReadOnly(role: string | null | undefined): boolean {
  return role === "viewer";
}

export const readOnlyMessage =
  "This account is read-only, so it can look around but not change anything";

export const adminListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

const paged = {
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
};

export const adminOverviewSchema = z.object({
  users: z.number().int(),
  admins: z.number().int(),
  newUsers30d: z.number().int(),
  organisations: z.number().int(),
  activeSubscriptions: z.number().int(),
  pastDueSubscriptions: z.number().int(),
  affiliates: z.number().int(),
  pendingApplications: z.number().int(),
  pages: z.number().int(),
  publishedPages: z.number().int(),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: userRoleSchema,
  organisations: z.number().int(),
  createdAt: z.string(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserListSchema = z.object({
  users: z.array(adminUserSchema),
  ...paged,
});

export const adminUserDetailSchema = adminUserSchema.extend({
  memberships: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      slug: z.string(),
      role: z.string(),
    }),
  ),
  activeSessions: z.number().int(),
  lastSeenAt: z.string().nullable(),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

export const adminRoleInputSchema = z.object({ role: userRoleSchema });

export const adminOrganisationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  members: z.number().int(),
  plan: planIdSchema.nullable(),
  subscriptionStatus: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminOrganisation = z.infer<typeof adminOrganisationSchema>;

export const adminOrganisationListSchema = z.object({
  organisations: z.array(adminOrganisationSchema),
  ...paged,
});

export const adminSubscriptionSchema = z.object({
  id: z.string(),
  organisationId: z.string(),
  organisationName: z.string(),
  plan: planIdSchema.nullable(),
  status: z.string(),
  cancelAtPeriodEnd: z.boolean(),
  currentPeriodEnd: z.string().nullable(),
  paymentFailedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminSubscription = z.infer<typeof adminSubscriptionSchema>;

export const adminSubscriptionListSchema = z.object({
  subscriptions: z.array(adminSubscriptionSchema),
  ...paged,
});
