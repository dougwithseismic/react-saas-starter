import { z } from "zod";

// Unified app-wide notification center (PRD 168, Part A).
export const notificationCategories = [
  "billing",
  "team",
  "security",
  "product",
  "system",
] as const;
export type NotificationCategory = (typeof notificationCategories)[number];
export const notificationCategorySchema = z.enum(notificationCategories);

export const notificationCategoryMeta: Record<
  NotificationCategory,
  { label: string; description: string }
> = {
  billing: {
    label: "Billing",
    description:
      "Invoices, failed payment alerts, trial reminders and plan changes.",
  },
  team: {
    label: "Team",
    description:
      "Workspace invitations, role changes and collaborator updates.",
  },
  security: {
    label: "Security",
    description:
      "New sign-ins, passkey or password updates and access token events.",
  },
  product: {
    label: "Product",
    description: "Activity from your workspace features and workflows.",
  },
  system: {
    label: "System",
    description: "Service notices, scheduled maintenance and exports.",
  },
};

export const notificationHrefSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^\/(?!\/)[^\s\\]*$/, "Use a relative app path starting with /");

export const userNotificationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  organizationId: z.string().nullable(),
  category: notificationCategorySchema,
  title: z.string(),
  body: z.string(),
  href: z.string().nullable(),
  actorName: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type UserNotification = z.infer<typeof userNotificationSchema>;

export const notificationListSchema = z.object({
  items: z.array(userNotificationSchema),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const notificationUnreadCountSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationUnreadCount = z.infer<
  typeof notificationUnreadCountSchema
>;

export const notificationMarkReadResultSchema = z.object({
  id: z.string(),
  readAt: z.string(),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationMarkReadResult = z.infer<
  typeof notificationMarkReadResultSchema
>;

export const notificationPreferenceSchema = z.object({
  category: notificationCategorySchema,
  inApp: z.boolean(),
  email: z.boolean(),
});
export type NotificationPreference = z.infer<
  typeof notificationPreferenceSchema
>;

export const notificationPreferencesResponseSchema = z.object({
  preferences: z.array(notificationPreferenceSchema),
});
export type NotificationPreferencesResponse = z.infer<
  typeof notificationPreferencesResponseSchema
>;

export const notificationPreferencesUpdateSchema = z.object({
  preferences: z
    .array(notificationPreferenceSchema)
    .min(1, "Provide at least one category preference")
    .max(notificationCategories.length),
});
export type NotificationPreferencesUpdate = z.infer<
  typeof notificationPreferencesUpdateSchema
>;

export const createNotificationInputSchema = z.object({
  userId: z.string().min(1).max(200),
  organizationId: z.string().min(1).max(200).nullable().optional(),
  category: notificationCategorySchema,
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(2000).optional(),
  href: notificationHrefSchema.nullable().optional(),
  actorName: z.string().trim().max(120).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  sendEmail: z.boolean().optional(),
});
export type CreateNotificationInput = z.infer<
  typeof createNotificationInputSchema
>;

export const notificationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  unreadOnly: z
    .enum(["true", "false", "1", "0"])
    .transform((value) => value === "true" || value === "1")
    .optional(),
  category: notificationCategorySchema.optional(),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
