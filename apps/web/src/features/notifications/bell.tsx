import {
  type NotificationCategory,
  notificationMarkReadResultSchema,
  notificationUnreadCountSchema,
  type UserNotification,
} from "@repo/contracts";
import { Button, cn, Popover, PopoverContent, PopoverTrigger } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  CheckCheck,
  CreditCard,
  type LucideIcon,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";
import { useState } from "react";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import {
  notificationsKey,
  notificationsOptions,
  notificationUnreadCountOptions,
} from "./queries";

const categoryIcons: Record<NotificationCategory, LucideIcon> = {
  billing: CreditCard,
  team: Users,
  security: Shield,
  product: Sparkles,
  system: Bell,
};

/**
 * Unified app-wide notification bell & inbox popover (PRD 168, Part A).
 * Shows unread count badge, All / Unread filter, mark-read on click with
 * relative navigation, Mark all read, and a shortcut to Account preferences.
 */
export function NotificationBell({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const unread = useQuery(notificationUnreadCountOptions);
  const list = useQuery({
    ...notificationsOptions({ unreadOnly: filter === "unread", limit: 30 }),
    enabled: open,
  });

  const unreadCount = unread.data?.unreadCount ?? list.data?.unreadCount ?? 0;

  const markRead = useMutation({
    mutationFn: (id: string) =>
      post(
        `/api/notifications/${encodeURIComponent(id)}/read`,
        notificationMarkReadResultSchema,
      ),
    onSuccess: (result) => {
      queryClient.setQueryData(notificationUnreadCountOptions.queryKey, {
        unreadCount: result.unreadCount,
      });
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () =>
      post("/api/notifications/read-all", notificationUnreadCountSchema),
    onSuccess: (result) => {
      queryClient.setQueryData(notificationUnreadCountOptions.queryKey, {
        unreadCount: result.unreadCount,
      });
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
    },
  });

  const handleSelect = (item: UserNotification) => {
    if (!item.readAt) {
      markRead.mutate(item.id);
    }
    setOpen(false);
    if (item.href?.startsWith("/") && !item.href.startsWith("//")) {
      void navigate({ to: item.href as never });
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            unreadCount > 0
              ? `Notifications (${unreadCount} unread)`
              : "Notifications"
          }
          className={cn("relative shrink-0", className)}
        >
          <Bell className="size-4!" />
          {unreadCount > 0 && (
            <span
              data-testid="notification-badge"
              className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-tint px-1 font-[600] text-[10px] text-white tabular-nums leading-none"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(360px,calc(100vw-24px))] p-0"
      >
        <div className="flex items-center justify-between gap-2 border-(--fr-card-border) border-b px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <h2 className="font-[600] text-[13px] text-foreground">
              Notifications
            </h2>
            {unreadCount > 0 && (
              <span className="rounded-full bg-tint/15 px-1.5 py-0.5 font-[600] text-[11px] text-tint tabular-nums">
                {unreadCount}
              </span>
            )}
          </div>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
            >
              <CheckCheck className="size-3.5" />
              Mark all read
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1 border-(--fr-card-border) border-b px-3.5 py-1.5">
          {(["all", "unread"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={filter === tab}
              onClick={() => setFilter(tab)}
              className={cn(
                "rounded-md px-2.5 py-1 text-[12px] transition-colors",
                filter === tab
                  ? "bg-button font-[550] text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab === "all" ? "All" : "Unread"}
            </button>
          ))}
        </div>
        <div className="max-h-80 overflow-y-auto">
          {list.isPending ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
              Loading notifications…
            </p>
          ) : list.error ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
              Could not load notifications right now.
            </p>
          ) : (list.data?.items.length ?? 0) === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
              {filter === "unread"
                ? "No unread notifications."
                : "You're all caught up."}
            </p>
          ) : (
            <ul className="divide-y divide-(--fr-card-border)">
              {list.data?.items.map((item) => {
                const Icon = categoryIcons[item.category] ?? Bell;
                const isUnread = !item.readAt;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      className={cn(
                        "flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-button/70",
                        isUnread && "bg-tint/5",
                      )}
                    >
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground">
                        <Icon className="size-3.5" />
                      </span>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-[12px] text-foreground",
                              isUnread ? "font-[600]" : "font-[500]",
                            )}
                          >
                            {item.title}
                          </span>
                          {isUnread && (
                            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-tint">
                              <span className="sr-only">Unread</span>
                            </span>
                          )}
                        </span>
                        {item.body && (
                          <span className="line-clamp-2 text-[11px] text-muted-foreground leading-[1.45]">
                            {item.body}
                          </span>
                        )}
                        <span className="text-[10px] text-(--fr-text-muted)">
                          {[item.actorName, relativeTime(item.createdAt)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-(--fr-card-border) border-t px-3.5 py-2">
          <Link
            to="/account"
            search={{ tab: "notifications" }}
            onClick={() => setOpen(false)}
            className="block text-center font-[500] text-[12px] text-tint no-underline hover:underline"
          >
            Notification settings
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
