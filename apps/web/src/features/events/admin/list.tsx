/*
 * Admin → Events (PRD 147, part A): every event, whoever it's for, as rows
 * or a grid of covers like Admin → Pages. Upcoming first (soonest at the
 * top), past and drafts a click away, filtered by who it's for; all of it
 * in the address. A row opens the event's page, where everything about it
 * is edited. Admin → Community → Events (PRD 102, part B) moved here.
 * Designs (`?tab=designs`, PRD 155, part C) lists the designs events'
 * pages are drawn with (./designs).
 */
import {
  type AdminCommunityEvent,
  type EventAudience,
  eventAudienceLabels,
  eventAudiences,
  eventPath,
  eventWhen,
  isPublicAudience,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarDays, LayoutGrid, List, Plus } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { ClickableRow, EmptyRow, ListToolbar } from "../../admin/list";
import { GridCard, GridSection } from "../../admin/pages-grid";
import type { AdminEventsSearch, AdminEventsShow } from "../../admin/search";
import { adminEventsOptions } from "../../community/queries";
import { Cover } from "../../store/admin/products";
import { useReadOnly } from "../../store/admin/shared";
import { addEventPages, eventPagesOptions } from "../queries";
import { EventDesignsTab } from "./designs";
import { EventStatusBadge, selectClass } from "./shared";

const showLabels: Record<AdminEventsShow, string> = {
  upcoming: "Upcoming",
  past: "Past",
  drafts: "Drafts",
};

/** Which list an event is in: drafts, then by whether it's over. */
function showOf(event: AdminCommunityEvent): AdminEventsShow {
  if (!event.published) return "drafts";
  return event.status === "ended" || event.status === "cancelled"
    ? "past"
    : "upcoming";
}

/** Where it's found: its address, or its space. */
function whereOf(event: AdminCommunityEvent) {
  if (isPublicAudience(event.audience) && event.slug)
    return eventPath(event.slug);
  return event.space
    ? `${event.space.emoji ? `${event.space.emoji} ` : ""}${event.space.name}`
    : "";
}

function goingOf(event: AdminCommunityEvent) {
  const places = event.capacity === null ? "" : ` of ${event.capacity}`;
  return `${event.going}${places}`;
}

/** A grid card's picture: the cover, or the date on the site's yellow. */
function CardPreview({ event }: { event: AdminCommunityEvent }) {
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    timeZone: event.timeZone,
  }).format(new Date(event.startsAt));
  const month = new Intl.DateTimeFormat("en-GB", {
    month: "short",
    timeZone: event.timeZone,
  }).format(new Date(event.startsAt));
  return (
    <div className="relative aspect-[16/9] overflow-hidden bg-muted">
      {event.cover ? (
        <img
          src={event.cover.src}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <div className="grid size-full place-content-center bg-[#ffe270] text-center text-[#141b33]">
          <span className="font-[650] text-[28px] leading-none">{day}</span>
          <span className="text-[12px] uppercase tracking-wide">{month}</span>
        </div>
      )}
      <span className="absolute top-2 left-2">
        <Badge variant="neutral">{eventAudienceLabels[event.audience]}</Badge>
      </span>
    </div>
  );
}

/** The Event and Events pages, when the site lacks them. */
function EventPagesAlert() {
  const readOnly = useReadOnly();
  const pages = useQuery(eventPagesOptions);
  const add = useMutation({
    mutationFn: addEventPages,
    onSuccess: (status) => {
      queryClient.setQueryData(eventPagesOptions.queryKey, status);
      toast.success("Added the event pages");
    },
    onError: (error) => toast.error(error.message),
  });
  const status = pages.data;
  if (!status || (status.event && status.list)) return null;
  const missing = [!status.event && "Event", !status.list && "Events"].filter(
    Boolean,
  ) as string[];
  return (
    <Alert
      tone="warning"
      title={`Your site has no ${missing.join(" or ")} page yet`}
      action={
        !readOnly && (
          <Button
            size="sm"
            loading={add.isPending}
            onClick={() => add.mutate()}
          >
            Add {missing.length === 1 ? "it" : "them"}
          </Button>
        )
      }
    >
      Every event for anyone is shown through the Event page, designed once in
      the editor, and /events lists them. Until they're there, those addresses
      answer “not found”.
    </Alert>
  );
}

function EmptyState({ readOnly }: { readOnly: boolean }) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <CalendarDays className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Run an event on your site
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A meetup, a workshop or a talk, online or in person. Open it to anyone
        with free registration at /events, share it by link only, or keep it for
        a community space.
      </p>
      {!readOnly && (
        <Button asChild>
          <Link to="/admin/events/$eventId" params={{ eventId: "new" }}>
            <Plus />
            New event
          </Link>
        </Button>
      )}
    </div>
  );
}

export default function AdminEventsPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/events" });
  const readOnly = useReadOnly();
  const query = useQuery(adminEventsOptions);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const set = (next: Partial<AdminEventsSearch>) =>
    void navigate({
      to: "/admin/events",
      search: (prev) => ({ ...prev, ...next }),
      replace: true,
    });
  const openEvent = (event: AdminCommunityEvent) =>
    void navigate({
      to: "/admin/events/$eventId",
      params: { eventId: event.id },
    });
  const data = query.data;
  const all = data?.events ?? [];
  const designs = search.tab === "designs";
  const show = search.show ?? "upcoming";
  const grid = search.layout === "grid";
  const term = search.q?.toLowerCase() ?? "";
  const matching = all.filter(
    (event) =>
      (!search.audience || event.audience === search.audience) &&
      (!term ||
        event.title.toLowerCase().includes(term) ||
        (event.slug ?? "").includes(term) ||
        event.category.toLowerCase().includes(term)),
  );
  const counts = Object.fromEntries(
    (Object.keys(showLabels) as AdminEventsShow[]).map((key) => [
      key,
      matching.filter((event) => showOf(event) === key).length,
    ]),
  ) as Record<AdminEventsShow, number>;
  // The list is newest first; what's coming reads soonest first.
  const shown = matching.filter((event) => showOf(event) === show);
  if (show === "upcoming") shown.reverse();
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Events"
        total={data?.events.length}
        titleOnPhones={false}
        search={designs ? undefined : search.q}
        onSearch={
          all.length && !designs ? (q) => set({ q: q || undefined }) : undefined
        }
      >
        <Segmented
          type="single"
          aria-label="Show"
          value={designs ? "designs" : "events"}
          className="w-auto shrink-0"
          onValueChange={(value) =>
            value && set({ tab: value === "designs" ? "designs" : undefined })
          }
        >
          <SegmentedItem value="events" className="px-2.5">
            Events
          </SegmentedItem>
          <SegmentedItem value="designs" className="px-2.5">
            Designs
          </SegmentedItem>
        </Segmented>
        {all.length > 0 && !designs && (
          <Segmented
            type="single"
            aria-label="Show events as"
            value={grid ? "grid" : "list"}
            className="w-auto shrink-0"
            onValueChange={(value) =>
              value && set({ layout: value === "grid" ? "grid" : undefined })
            }
          >
            <SegmentedItem
              value="list"
              aria-label="List"
              title="List"
              className="w-8 flex-none"
            >
              <List />
            </SegmentedItem>
            <SegmentedItem
              value="grid"
              aria-label="Grid"
              title="Grid"
              className="w-8 flex-none"
            >
              <LayoutGrid />
            </SegmentedItem>
          </Segmented>
        )}
        {!readOnly && !designs && (
          <Button asChild aria-label="New event">
            <Link to="/admin/events/$eventId" params={{ eventId: "new" }}>
              <Plus />
              <span className="max-sm:hidden">New event</span>
            </Link>
          </Button>
        )}
      </ListToolbar>
      {designs ? (
        <>
          <div className="grid gap-3 px-5 pt-4 empty:hidden">
            <EventPagesAlert />
          </div>
          <EventDesignsTab />
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid gap-3 px-5 pt-4 empty:hidden">
            <EventPagesAlert />
          </div>
          {query.isError ? (
            <div className="p-5">
              <QueryError error={query.error} retry={() => query.refetch()} />
            </div>
          ) : !data ? (
            <div className="p-5">
              <Loading />
            </div>
          ) : all.length === 0 ? (
            <EmptyState readOnly={readOnly} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2.5 px-5 pt-4">
                <Segmented
                  type="single"
                  aria-label="Which events"
                  value={show}
                  className="w-auto"
                  onValueChange={(value) =>
                    value &&
                    set({
                      show:
                        value === "upcoming"
                          ? undefined
                          : (value as AdminEventsShow),
                    })
                  }
                >
                  {(Object.keys(showLabels) as AdminEventsShow[]).map((key) => (
                    <SegmentedItem
                      key={key}
                      value={key}
                      className="gap-1.5 px-2.5"
                    >
                      {showLabels[key]}
                      <span className="text-(--fr-text-muted)">
                        {counts[key]}
                      </span>
                    </SegmentedItem>
                  ))}
                </Segmented>
                <label className="flex items-center gap-2">
                  <span className="text-muted-foreground">For</span>
                  <select
                    aria-label="Who it's for"
                    className={`${selectClass} w-auto`}
                    value={search.audience ?? ""}
                    onChange={(change) =>
                      set({
                        audience:
                          (change.target.value as EventAudience) || undefined,
                      })
                    }
                  >
                    <option value="">Everyone</option>
                    {eventAudiences.map((audience) => (
                      <option key={audience} value={audience}>
                        {eventAudienceLabels[audience]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {grid ? (
                <div className="grid gap-6 p-5">
                  <GridSection
                    id={show}
                    title={showLabels[show]}
                    total={shown.length}
                    open={open[show] ?? true}
                    onToggle={() =>
                      setOpen((was) => ({
                        ...was,
                        [show]: !(was[show] ?? true),
                      }))
                    }
                  >
                    {shown.map((event) => (
                      <GridCard
                        key={event.id}
                        title={event.title}
                        detail={eventWhen(event.startsAt, event.timeZone)}
                        status={<EventStatusBadge event={event} />}
                        preview={<CardPreview event={event} />}
                        label={`Open ${event.title}`}
                        onOpen={() => openEvent(event)}
                      />
                    ))}
                  </GridSection>
                  {shown.length === 0 && (
                    <p className="text-muted-foreground">
                      No {showLabels[show].toLowerCase()} events match.
                    </p>
                  )}
                </div>
              ) : (
                <Table className="mt-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Event</TableHead>
                      <TableHead className="max-md:hidden">When</TableHead>
                      <TableHead className="max-lg:hidden">For</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Going</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.length === 0 && (
                      <EmptyRow columns={5}>
                        No {showLabels[show].toLowerCase()} events match.
                      </EmptyRow>
                    )}
                    {shown.map((event) => (
                      <ClickableRow
                        key={event.id}
                        onActivate={() => openEvent(event)}
                      >
                        <TableCell className="w-[45%] max-w-0">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Cover src={event.cover?.src ?? null} />
                            <span className="grid min-w-0">
                              <Link
                                to="/admin/events/$eventId"
                                params={{ eventId: event.id }}
                                className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                              >
                                {event.title}
                              </Link>
                              <span className="truncate text-(--fr-text-muted) text-[11px]">
                                {whereOf(event)}
                                {event.series ? ` · ${event.series.label}` : ""}
                              </span>
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap max-md:hidden">
                          {eventWhen(event.startsAt, event.timeZone)}
                        </TableCell>
                        <TableCell className="max-lg:hidden">
                          {eventAudienceLabels[event.audience]}
                        </TableCell>
                        <TableCell>
                          <EventStatusBadge event={event} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {goingOf(event)}
                          {event.waitlist > 0 && (
                            <span className="text-(--fr-text-muted)">
                              {" "}
                              +{event.waitlist}
                            </span>
                          )}
                        </TableCell>
                      </ClickableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
