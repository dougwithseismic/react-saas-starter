/*
 * Admin → Community → Events (PRD 102, part B) moved to Admin → Events
 * (PRD 147, part A), where a space's events sit beside public ones. This
 * card says how many of the community's are coming up and links there;
 * the old address (/admin/community#events) goes straight there.
 */
import { Button, SettingsCard } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { useEffect } from "react";
import { adminEventsOptions } from "../queries";

export function EventsCard() {
  const navigate = useNavigate();
  // Links and bookmarks to the old card land on its new home.
  useEffect(() => {
    if (window.location.hash === "#events")
      void navigate({
        to: "/admin/events",
        search: { audience: "space" },
        replace: true,
      });
  }, [navigate]);
  const query = useQuery(adminEventsOptions);
  const coming = (query.data?.events ?? []).filter(
    (event) =>
      event.audience === "space" &&
      (event.status === "upcoming" || event.status === "live"),
  ).length;
  return (
    <section id="events">
      <SettingsCard
        title="Events"
        description="Calls, workshops and meetups for a space's members are in Admin → Events now, beside events for anyone."
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-muted-foreground">
            <CalendarDays aria-hidden className="size-3.5" />
            {query.data
              ? coming === 1
                ? "1 space event coming up"
                : `${coming} space events coming up`
              : "Space events"}
          </span>
          <Button asChild size="sm" variant="secondary">
            <Link to="/admin/events" search={{ audience: "space" }}>
              Open Events
            </Link>
          </Button>
        </div>
      </SettingsCard>
    </section>
  );
}
