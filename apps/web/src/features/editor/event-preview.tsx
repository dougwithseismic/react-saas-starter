/*
 * Previewing (PRD 155, part A): which event the page editor draws the
 * Event page's design with. Any event with a page (drafts too), or the
 * made-up one. Nothing is saved: the choice is the address's `?event=`, so
 * a link opens the design with the same event.
 */
import {
  type EventPreview,
  eventDay,
  eventPageSlugs,
  type Page,
  type SiteEvents,
} from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { sampleEvent } from "../events/blocks/sample";
import { eventPreviewOptions } from "../events/queries";
import { patchEditorSearch } from "./search";

/** `?event=` for the made-up event: no event's address starts with `_`. */
export const sampleChoice = "_sample";

function useChosenEvent() {
  return useSearch({
    strict: false,
    select: (search: { event?: string }) => search.event,
  });
}

function usePreview(on: boolean) {
  const chosen = useChosenEvent();
  const sample = chosen === sampleChoice;
  const preview = useQuery({
    ...eventPreviewOptions(sample ? undefined : chosen),
    enabled: on,
  });
  return { chosen, sample, preview };
}

/**
 * What the editor's canvas gets as the page's event: the chosen one on the
 * Event page, the made-up one when chosen or when there are none yet, and
 * nothing on any other page.
 */
export function useEventPreview(page: Page): SiteEvents | undefined {
  const on = page.slug === eventPageSlugs.event;
  const { sample, preview } = usePreview(on);
  const shown = preview.data?.shown;
  return useMemo(() => {
    if (!on) return undefined;
    if (!sample && shown)
      return { kind: "event", event: shown.event, preview: shown.preview };
    // While the first answer comes, and with no events, the made-up one.
    return { kind: "event", event: sampleEvent, preview: false };
  }, [on, sample, shown]);
}

/** "Draft", "Cancelled", "Past": what a choice adds to its title. */
function eventMarks(event: EventPreview["events"][number]) {
  return [
    !event.published && "Draft",
    event.cancelled && "Cancelled",
    event.past && "Past",
  ].filter(Boolean) as string[];
}

/** The canvas toolbar's Previewing menu, on the Event page only. */
export function EventPreviewSwitch({ page }: { page: Page }) {
  const on = page.slug === eventPageSlugs.event;
  const navigate = useNavigate();
  const { sample, preview } = usePreview(on);
  if (!on) return null;
  const events = preview.data?.events ?? [];
  const shown = sample ? null : (preview.data?.shown?.event ?? null);
  const value = shown?.slug ?? sampleChoice;
  const label = shown ? shown.title : "Sample event";
  const upcoming = events.filter((event) => !event.past);
  const past = events.filter((event) => event.past);
  const item = (event: EventPreview["events"][number]) => {
    const marks = eventMarks(event).filter((mark) => mark !== "Past");
    return (
      <DropdownMenuRadioItem key={event.slug} value={event.slug}>
        <span className="min-w-0 flex-1 truncate">{event.title}</span>
        <span className="ml-3 shrink-0 text-muted-foreground text-xs">
          {[eventDay(event.startsAt, event.timeZone), ...marks].join(" · ")}
        </span>
      </DropdownMenuRadioItem>
    );
  };
  return (
    <>
      <DropdownMenu>
        <Tooltip
          content="The event the canvas fills this design with. Nothing is saved."
          side="top"
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              aria-label={`Previewing: ${label}`}
              data-event-preview={value}
              className="max-w-56 gap-1.5 px-2.5"
            >
              <CalendarDays aria-hidden="true" />
              <span className="truncate">{label}</span>
              <ChevronDown className="size-2!" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          side="top"
          align="center"
          className="max-h-96 w-80 overflow-y-auto"
        >
          <DropdownMenuLabel>Previewing</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) =>
              patchEditorSearch(navigate, { event: next })
            }
          >
            <DropdownMenuRadioItem value={sampleChoice}>
              <span className="min-w-0 flex-1 truncate">Sample event</span>
              <span className="ml-3 shrink-0 text-muted-foreground text-xs">
                Made up, to design with
              </span>
            </DropdownMenuRadioItem>
            {upcoming.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Upcoming</DropdownMenuLabel>
                {upcoming.map(item)}
              </>
            )}
            {past.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Past</DropdownMenuLabel>
                {past.map(item)}
              </>
            )}
          </DropdownMenuRadioGroup>
          {preview.isSuccess && events.length === 0 && (
            <p className="px-2 py-1.5 text-muted-foreground text-xs">
              No events with a page yet: add one in Admin → Events.
            </p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
    </>
  );
}
