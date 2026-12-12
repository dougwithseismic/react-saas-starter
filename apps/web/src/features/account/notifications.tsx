import {
  type NotificationCategory,
  type NotificationPreference,
  notificationCategoryMeta,
  notificationPreferencesResponseSchema,
} from "@repo/contracts";
import { Card, CardContent, CardHeader, Switch, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loading, QueryError } from "../../components/query-state";
import { post, problemOf } from "../../lib/api";
import {
  notificationPreferencesOptions,
  notificationsKey,
} from "../notifications/queries";

/** Per-category in-app and email notification switches (PRD 168, Part A). */
export function NotificationsTab({ readOnly }: { readOnly: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery(notificationPreferencesOptions);

  const save = useMutation({
    mutationFn: (preferences: NotificationPreference[]) =>
      post(
        "/api/notifications/preferences",
        notificationPreferencesResponseSchema,
        { preferences },
        "PUT",
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        notificationPreferencesOptions.queryKey,
        updated,
      );
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
      toast.success("Notification preferences saved");
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  if (query.isPending) return <Loading />;
  if (query.error) {
    return (
      <QueryError error={query.error} retry={() => void query.refetch()} />
    );
  }

  const preferences = query.data?.preferences ?? [];

  const toggle = (
    category: NotificationCategory,
    channel: "inApp" | "email",
    nextValue: boolean,
  ) => {
    const current = preferences.find((entry) => entry.category === category);
    if (!current) return;
    save.mutate([{ ...current, [channel]: nextValue }]);
  };

  return (
    <Card>
      <CardHeader
        title="Notification preferences"
        description="Choose which notifications appear in your in-app inbox and which also send an email."
      />
      <CardContent className="grid gap-3">
        {readOnly && (
          <p className="text-[12px] text-muted-foreground">
            This demo account is read-only, so preferences cannot be changed.
          </p>
        )}
        <div className="divide-y divide-(--fr-card-border) rounded-xl border border-(--fr-card-border)">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 px-4 py-2.5 font-[550] text-[11px] text-(--fr-text-muted)">
            <span>Category</span>
            <span className="w-14 text-center">In-app</span>
            <span className="w-14 text-center">Email</span>
          </div>
          {preferences.map((pref) => {
            const meta = notificationCategoryMeta[pref.category];
            return (
              <div
                key={pref.category}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 px-4 py-3"
              >
                <div className="grid gap-0.5">
                  <span className="font-[550] text-[13px] text-foreground">
                    {meta.label}
                  </span>
                  <span className="text-[12px] text-muted-foreground leading-[1.45]">
                    {meta.description}
                  </span>
                </div>
                <div className="flex w-14 justify-center">
                  <Switch
                    aria-label={`${meta.label} in-app notifications`}
                    checked={pref.inApp}
                    disabled={readOnly || save.isPending}
                    onCheckedChange={(checked) =>
                      toggle(pref.category, "inApp", checked)
                    }
                  />
                </div>
                <div className="flex w-14 justify-center">
                  <Switch
                    aria-label={`${meta.label} email notifications`}
                    checked={pref.email}
                    disabled={readOnly || save.isPending}
                    onCheckedChange={(checked) =>
                      toggle(pref.category, "email", checked)
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
