/*
 * An event block's "Event" (PRD 155, part B), in the editor's panel: this
 * page's own event (the Event page's, or the one it's previewing), then
 * every event with a page, coming up first, drafts and cancelled ones
 * marked. One that's gone since stays listed, marked, so the choice isn't
 * lost silently.
 */
import { type EventPreview, eventDay } from "@repo/contracts";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { eventCardSlug } from "../prefetch";
import { eventPreviewOptions } from "../queries";

/** The page's own event: what an empty choice means. */
const current = "current";

type Listed = EventPreview["events"][number];

/** "Thu 14 Jan 2027 · Draft · Cancelled": a choice's day and marks. */
export function eventChoiceDetail(event: Listed) {
  return [
    eventDay(event.startsAt, event.timeZone),
    !event.published && "Draft",
    event.cancelled && "Cancelled",
  ]
    .filter(Boolean)
    .join(" · ");
}

function Choice({ event }: { event: Listed }) {
  return (
    <SelectItem value={event.slug}>
      <span className="truncate">{event.title}</span>
      <span className="ml-2 shrink-0 text-[11px] text-muted-foreground">
        {eventChoiceDetail(event)}
      </span>
    </SelectItem>
  );
}

export function EventPickSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  /** An event's address (its slug), or empty for this page's. */
  value: string | undefined;
  onChange: (slug: string) => void;
}) {
  const chosen = eventCardSlug(value ?? "") || current;
  const list = useQuery(
    eventPreviewOptions(chosen === current ? undefined : chosen),
  );
  const events = list.data?.events ?? [];
  const known =
    chosen === current || events.some((event) => event.slug === chosen);
  const upcoming = events.filter((event) => !event.past);
  const past = events.filter((event) => event.past);
  return (
    <Select
      value={chosen}
      onValueChange={(next) => onChange(next === current ? "" : next)}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={current}>This page's event</SelectItem>
        {!known && (
          <SelectItem value={chosen}>
            {list.isSuccess
              ? list.data?.hidden
                ? `/events/${chosen}: hidden`
                : `/events/${chosen}: gone or renamed`
              : list.isError
                ? "Couldn't load the events"
                : "Loading…"}
          </SelectItem>
        )}
        {upcoming.length > 0 && (
          <SelectGroup>
            <SelectLabel>Coming up</SelectLabel>
            {upcoming.map((event) => (
              <Choice key={event.slug} event={event} />
            ))}
          </SelectGroup>
        )}
        {past.length > 0 && (
          <SelectGroup>
            <SelectLabel>Past</SelectLabel>
            {past.map((event) => (
              <Choice key={event.slug} event={event} />
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}
