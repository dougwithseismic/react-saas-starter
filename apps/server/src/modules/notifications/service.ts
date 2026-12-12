import { randomUUID } from "node:crypto";
import {
  type CreateNotificationInput,
  createNotificationInputSchema,
  type EmailData,
  isSampleData,
  type NotificationCategory,
  type NotificationList,
  type NotificationPreference,
  notificationCategories,
  notificationCategorySchema,
  realtimeTopic,
  type UserNotification,
} from "@repo/contracts";
import { and, count, type Database, desc, eq, isNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { Realtime } from "../realtime/hub.js";

const { userNotifications, notificationPreferences, user: userTable } = schema;

export type TemplateEmailSender = (
  template: string,
  to: string,
  data?: Partial<EmailData>,
) => Promise<void>;

export type NotificationsOptions = {
  realtime?: Pick<Realtime, "publish">;
  templateEmail?: TemplateEmailSender | null;
  appUrl?: string;
  logger?: Pick<Logger, "warn">;
};

export type NotifyResult = {
  notification: UserNotification | null;
  emailed: boolean;
};

type NotificationRow = typeof userNotifications.$inferSelect;

function toDto(row: NotificationRow): UserNotification {
  const category = notificationCategorySchema.safeParse(row.category).success
    ? (row.category as NotificationCategory)
    : "system";
  return {
    id: row.id,
    userId: row.userId,
    organizationId: row.organizationId,
    category,
    title: row.title,
    body: row.body,
    href: row.href,
    actorName: row.actorName,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createNotifications(
  db: Database,
  options: NotificationsOptions = {},
) {
  const { realtime, templateEmail, appUrl = "", logger } = options;

  async function preferenceFor(
    userId: string,
    category: NotificationCategory,
  ): Promise<{ inApp: boolean; email: boolean }> {
    const [row] = await db
      .select({
        inApp: notificationPreferences.inApp,
        email: notificationPreferences.email,
      })
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.userId, userId),
          eq(notificationPreferences.category, category),
        ),
      )
      .limit(1);
    return row ?? { inApp: true, email: true };
  }

  async function unreadCountFor(userId: string): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(userNotifications)
      .where(
        and(
          eq(userNotifications.userId, userId),
          isNull(userNotifications.readAt),
        ),
      );
    return Number(row?.total ?? 0);
  }

  async function publishSafe(
    userId: string,
    event:
      | {
          type: "notification.created";
          notificationId: string;
          category: string;
        }
      | { type: "notification.read"; notificationId: string | null },
  ) {
    if (!realtime) return;
    try {
      const topic = [realtimeTopic.user(userId)];
      if (event.type === "notification.created") {
        await realtime.publish(topic, "notification.created", {
          notificationId: event.notificationId,
          category: event.category,
        });
      } else {
        await realtime.publish(topic, "notification.read", {
          notificationId: event.notificationId,
        });
      }
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Notifications: failed to publish real-time event",
      );
    }
  }

  async function getPreferences(userId: string): Promise<{
    preferences: NotificationPreference[];
  }> {
    const rows = await db
      .select({
        category: notificationPreferences.category,
        inApp: notificationPreferences.inApp,
        email: notificationPreferences.email,
      })
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId));
    const saved = new Map(rows.map((row) => [row.category, row]));
    return {
      preferences: notificationCategories.map((category) => {
        const entry = saved.get(category);
        return {
          category,
          inApp: entry?.inApp ?? true,
          email: entry?.email ?? true,
        };
      }),
    };
  }

  return {
    /**
     * Creates an in-app notification and optionally sends a notice email,
     * respecting the recipient's per-category notification preferences.
     */
    async notify(rawInput: CreateNotificationInput): Promise<NotifyResult> {
      const input = createNotificationInputSchema.parse(rawInput);
      const pref = await preferenceFor(input.userId, input.category);

      let notification: UserNotification | null = null;
      if (pref.inApp) {
        const id = `ntf_${randomUUID().replaceAll("-", "")}`;
        const [inserted] = await db
          .insert(userNotifications)
          .values({
            id,
            userId: input.userId,
            organizationId: input.organizationId ?? null,
            category: input.category,
            title: input.title,
            body: input.body ?? "",
            href: input.href ?? null,
            actorName: input.actorName ?? null,
            metadata: input.metadata ?? null,
          })
          .returning();
        if (inserted) {
          notification = toDto(inserted);
          await publishSafe(input.userId, {
            type: "notification.created",
            notificationId: inserted.id,
            category: inserted.category,
          });
        }
      }

      let emailed = false;
      if (input.sendEmail && pref.email && templateEmail) {
        try {
          const [recipient] = await db
            .select({
              id: userTable.id,
              email: userTable.email,
              name: userTable.name,
              emailVerified: userTable.emailVerified,
            })
            .from(userTable)
            .where(eq(userTable.id, input.userId))
            .limit(1);
          if (
            recipient?.emailVerified &&
            !isSampleData(recipient.id) &&
            !isSampleData(recipient.email)
          ) {
            const origin = appUrl.replace(/\/+$/, "");
            const targetUrl = input.href
              ? `${origin}${input.href}`
              : origin || undefined;
            await templateEmail("notice", recipient.email, {
              name: recipient.name,
              subject: input.title,
              body: input.body || input.title,
              ...(input.href ? { cta: "View details" } : {}),
              ...(targetUrl ? { url: targetUrl } : {}),
            });
            emailed = true;
          }
        } catch (error) {
          logger?.warn(
            {
              userId: input.userId,
              category: input.category,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Notifications: best-effort notice email failed",
          );
        }
      }

      return { notification, emailed };
    },

    async list(
      userId: string,
      options: {
        limit?: number;
        unreadOnly?: boolean;
        category?: NotificationCategory;
      } = {},
    ): Promise<NotificationList> {
      const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
      const conditions = [eq(userNotifications.userId, userId)];
      if (options.unreadOnly) {
        conditions.push(isNull(userNotifications.readAt));
      }
      if (options.category) {
        conditions.push(eq(userNotifications.category, options.category));
      }
      const [rows, unreadCount] = await Promise.all([
        db
          .select()
          .from(userNotifications)
          .where(and(...conditions))
          .orderBy(desc(userNotifications.createdAt))
          .limit(limit),
        unreadCountFor(userId),
      ]);
      return { items: rows.map(toDto), unreadCount };
    },

    async unreadCount(userId: string) {
      return { unreadCount: await unreadCountFor(userId) };
    },

    async markRead(userId: string, id: string) {
      const [existing] = await db
        .select({
          id: userNotifications.id,
          readAt: userNotifications.readAt,
        })
        .from(userNotifications)
        .where(
          and(
            eq(userNotifications.id, id),
            eq(userNotifications.userId, userId),
          ),
        )
        .limit(1);
      if (!existing) {
        throw new HTTPException(404, { message: "Notification not found" });
      }
      const readAt = existing.readAt ?? new Date();
      if (!existing.readAt) {
        await db
          .update(userNotifications)
          .set({ readAt })
          .where(
            and(
              eq(userNotifications.id, id),
              eq(userNotifications.userId, userId),
              isNull(userNotifications.readAt),
            ),
          );
        await publishSafe(userId, {
          type: "notification.read",
          notificationId: id,
        });
      }
      return {
        id,
        readAt: readAt.toISOString(),
        unreadCount: await unreadCountFor(userId),
      };
    },

    async markAllRead(userId: string) {
      const updated = await db
        .update(userNotifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(userNotifications.userId, userId),
            isNull(userNotifications.readAt),
          ),
        )
        .returning({ id: userNotifications.id });
      if (updated.length > 0) {
        await publishSafe(userId, {
          type: "notification.read",
          notificationId: null,
        });
      }
      return { unreadCount: 0 };
    },

    getPreferences,

    async updatePreferences(
      userId: string,
      preferences: NotificationPreference[],
    ) {
      const now = new Date();
      for (const pref of preferences) {
        await db
          .insert(notificationPreferences)
          .values({
            userId,
            category: pref.category,
            inApp: pref.inApp,
            email: pref.email,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              notificationPreferences.userId,
              notificationPreferences.category,
            ],
            set: {
              inApp: pref.inApp,
              email: pref.email,
              updatedAt: now,
            },
          });
      }
      return getPreferences(userId);
    },
  };
}

export type Notifications = ReturnType<typeof createNotifications>;
