/*
 * The event blocks (PRD 147, part A), by the names pages store: an event's
 * page, the list at /events, and one event's card for any page.
 */
import type { UserComponent } from "@craftjs/core";
import { EventCard } from "./card";
import { EventDetails } from "./details";
import { EventList } from "./list";

export const eventBlockNames = [
  "EventDetails",
  "EventList",
  "EventCard",
] as const;

export const eventBlocks: Record<
  (typeof eventBlockNames)[number],
  UserComponent<never>
> = {
  EventDetails: EventDetails as UserComponent<never>,
  EventList: EventList as UserComponent<never>,
  EventCard: EventCard as UserComponent<never>,
};
