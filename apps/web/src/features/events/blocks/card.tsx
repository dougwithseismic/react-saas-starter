/*
 * The Event card block (PRD 147, part A): one event for anyone, picked by
 * its address in the panel, as /events lists it: its cover or date, title,
 * when and where. For featuring an event on any page.
 */
import { useQuery } from "@tanstack/react-query";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { useEditing } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import { eventCardSlug } from "../prefetch";
import { publicEventOptions } from "../queries";
import { EventNote, EventTile } from "./shared";

export type EventCardProps = {
  /** The event's address at /events/…, from the panel. */
  event?: string;
};

function EventCardView({ event: typed = "" }: EventCardProps) {
  const editing = useEditing();
  // A pasted link or address works as well as the bare slug.
  const slug = eventCardSlug(typed);
  const found = useQuery({ ...publicEventOptions(slug), enabled: !!slug });
  if (!found.data && !editing) return null;
  const body = !slug ? (
    <EventNote warn>
      Type an event's address in the panel (the part after /events/). It shows
      as /events lists it.
    </EventNote>
  ) : found.data ? (
    <EventTile event={found.data} heading="h2" />
  ) : found.isPending ? (
    <EventNote>Loading the event…</EventNote>
  ) : (
    <EventNote warn>
      No published event for anyone is at /events/{slug}. Check its address in
      Admin → Events.
    </EventNote>
  );
  return (
    <Section style={{ background: "#fff" }}>
      <div className={cx(WRAP, PAD_Y)}>
        <div className="mx-auto flex w-full max-w-[400px]">{body}</div>
      </div>
    </Section>
  );
}

export const EventCard = defineBlock(EventCardView, {
  label: "Event card",
  fields: [{ type: "text", key: "event", label: "Event address" }],
});
