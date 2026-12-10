/*
 * Previewing (PRD 155, part A): which event the page editor draws an
 * event design (the Event page or another, part C) with, in a bar over the
 * canvas: its picture, name and date, a search of every event with a page
 * (drafts too) or the made-up one, and links to its page and to edit it. Nothing is saved: the
 * choice is the address's `?event=`, so a link opens the design with the
 * same event. An event's emails (part E) are previewed with one the same
 * way.
 */
import {
  type EventPreview,
  eventDay,
  eventPath,
  isEventDesignSlug,
  type Page,
  type PublicEvent,
  type SiteEvents,
} from "@repo/contracts";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ExternalLink,
  Pencil,
} from "lucide-react";
import { useMemo, useState } from "react";
import { eventChoiceDetail } from "../events/blocks/pick-field";
import { sampleEvent } from "../events/blocks/sample";
import {
  eventPreviewOptions,
  sampleSiteEvents,
  shownEvents,
} from "../events/queries";
import { patchEditorSearch } from "./search";

/** `?event=` for the made-up event: no event's address starts with `_`. */
const sampleChoice = "_sample";

function usePreview(on: boolean) {
  const chosen = useSearch({
    strict: false,
    select: (search: { event?: string }) => search.event,
  });
  const sample = chosen === sampleChoice;
  const preview = useQuery({
    ...eventPreviewOptions(sample ? undefined : chosen),
    enabled: on,
  });
  return { chosen, sample, preview };
}

/**
 * What the editor's canvas gets as the page's event: the chosen one on an
 * event design, the made-up one when chosen or when there are none yet, and
 * nothing on any other page.
 */
export function useEventPreview(page: Page): SiteEvents | undefined {
  const on = isEventDesignSlug(page.slug);
  const { sample, preview } = usePreview(on);
  const shown = preview.data?.shown;
  return useMemo(() => {
    if (!on) return undefined;
    // While the first answer comes, and with no events, the made-up one.
    return (!sample && shownEvents(shown)) || sampleSiteEvents;
  }, [on, sample, shown]);
}

/**
 * The event an event's email is previewed with (part E): the chosen one,
 * else the soonest upcoming, else the made-up one, as on an event design.
 */
export function usePreviewedEvent(on: boolean): PublicEvent | null {
  const { sample, preview } = usePreview(on);
  if (!on) return null;
  return (!sample && preview.data?.shown?.event) || sampleEvent;
}

type Listed = EventPreview["events"][number];

/** A choice in the search: its name, then its day and marks. */
function EventChoice({
  value,
  title,
  detail,
  chosen,
  onPick,
}: {
  value: string;
  title: string;
  detail: string;
  chosen: boolean;
  onPick: () => void;
}) {
  return (
    <CommandItem value={value} onSelect={onPick}>
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="shrink-0 text-(--fr-text-muted) text-[11px]">
        {detail}
      </span>
      <Check aria-hidden className={chosen ? "text-foreground" : "invisible"} />
    </CommandItem>
  );
}

/** The bar over an event design's canvas, on an event design only. */
export function EventPreviewBar({ page }: { page: Page }) {
  return isEventDesignSlug(page.slug) ? <PreviewingBar /> : null;
}

/**
 * The bar over an event design's canvas, or an event's email's: which
 * event fills its fields in, to change it, and links to that event's page
 * and to edit it.
 */
export function PreviewingBar({
  what = "design",
}: {
  /** What's filled in: "design", "email". */
  what?: string;
}) {
  const navigate = useNavigate();
  const { sample, preview } = usePreview(true);
  const [open, setOpen] = useState(false);
  const events = preview.data?.events ?? [];
  const shown = sample ? null : (preview.data?.shown?.event ?? null);
  const event = shown ?? sampleEvent;
  const value = shown?.slug ?? sampleChoice;
  const label = shown ? shown.title : "Sample event";
  const listed = shown && events.find((each) => each.slug === shown.slug);
  const detail = listed
    ? eventChoiceDetail(listed)
    : [
        eventDay(event.startsAt, event.timeZone),
        ...(shown ? [] : ["made up, to design with"]),
      ].join(" · ");
  const upcoming = events.filter((each) => !each.past);
  const past = events.filter((each) => each.past);
  const choose = (next: string) => {
    setOpen(false);
    patchEditorSearch(navigate, { event: next });
  };
  const choice = (each: Listed) => (
    <EventChoice
      key={each.slug}
      value={`${each.title} ${each.slug}`}
      title={each.title}
      detail={eventChoiceDetail(each)}
      chosen={each.slug === value}
      onPick={() => choose(each.slug)}
    />
  );
  return (
    <div
      data-event-preview-bar=""
      className="flex h-12 min-w-0 items-center gap-2.5 rounded-[10px] bg-[#0099ff1a] py-1.5 pr-1.5 pl-1.5 text-[13px]"
    >
      {event.cover?.src ? (
        <img
          src={event.cover.src}
          alt=""
          className="size-9 shrink-0 rounded-md object-cover"
        />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[#0099ff26] text-[#0b6bcb] dark:text-[#5cb8ff]">
          <CalendarDays aria-hidden className="size-4" />
        </span>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip
          content={`The event this ${what} is filled in with: blue words on the canvas come from it. Nothing is saved.`}
          side="bottom"
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Previewing: ${label}`}
              data-event-preview={value}
              className="flex h-9 min-w-0 flex-col items-start justify-center rounded-md px-2 text-left outline-none hover:bg-[#0099ff1a] focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-[#0099ff1a]"
            >
              <span className="flex min-w-0 max-w-full items-center gap-1.5 font-[550] text-foreground leading-4">
                <span className="shrink-0 text-[#0b6bcb] dark:text-[#5cb8ff]">
                  Previewing
                </span>
                <span className="truncate">{label}</span>
                <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
              </span>
              <span className="max-w-full truncate text-(--fr-text-muted) text-[11px] leading-4">
                {detail}
              </span>
            </button>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent align="start" className="w-96 overflow-hidden p-0">
          <Command>
            <CommandInput
              placeholder="Search events"
              aria-label="Search events"
              className="text-[13px]!"
            />
            <CommandList className="max-h-[min(380px,55vh)]">
              <CommandEmpty>No event matches.</CommandEmpty>
              <CommandGroup>
                <EventChoice
                  value="Sample event made up"
                  title="Sample event"
                  detail="Made up, to design with"
                  chosen={value === sampleChoice}
                  onPick={() => choose(sampleChoice)}
                />
              </CommandGroup>
              {upcoming.length > 0 && (
                <CommandGroup heading="Upcoming">
                  {upcoming.map(choice)}
                </CommandGroup>
              )}
              {past.length > 0 && (
                <CommandGroup heading="Past">{past.map(choice)}</CommandGroup>
              )}
            </CommandList>
            {preview.isSuccess && events.length === 0 && (
              <p className="border-(--fr-menu-separator) border-t px-3 py-2 text-(--fr-text-muted) text-[11px]">
                No events with a page yet: add one in Admin → Events.
              </p>
            )}
          </Command>
        </PopoverContent>
      </Popover>
      {shown && (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Tooltip content="Open this event's page" side="bottom">
            <a
              href={eventPath(shown.slug)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open this event's page"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-[#0099ff1a] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </Tooltip>
          <Tooltip content="Edit this event" side="bottom">
            <Link
              to="/admin/events/$eventId"
              params={{ eventId: shown.id }}
              target="_blank"
              aria-label="Edit this event"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-[#0099ff1a] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
