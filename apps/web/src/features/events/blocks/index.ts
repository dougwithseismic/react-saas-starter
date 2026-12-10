/*
 * The event blocks (PRD 147, part A), by the names pages store: an event's
 * page, the list at /events, and one event's card for any page; and an
 * event's page in pieces (PRD 155, part B: ./pieces).
 */
import type { UserComponent } from "@craftjs/core";
import { eventPieceBlockNames } from "@repo/contracts";
import { EventCard } from "./card";
import { EventDetails } from "./details";
import { EventList } from "./list";
import {
  EventAgenda,
  EventCalendar,
  EventCountdown,
  EventHosts,
  EventQuestions,
  EventRegister,
  EventText,
  EventVenue,
} from "./pieces";

export const eventBlockNames = [
  "EventDetails",
  "EventList",
  "EventCard",
  ...eventPieceBlockNames,
] as const;

export const eventBlocks: Record<
  (typeof eventBlockNames)[number],
  UserComponent<never>
> = {
  EventDetails: EventDetails as UserComponent<never>,
  EventList: EventList as UserComponent<never>,
  EventCard: EventCard as UserComponent<never>,
  EventRegister: EventRegister as UserComponent<never>,
  EventCalendar: EventCalendar as UserComponent<never>,
  EventHosts: EventHosts as UserComponent<never>,
  EventAgenda: EventAgenda as UserComponent<never>,
  EventVenue: EventVenue as UserComponent<never>,
  EventQuestions: EventQuestions as UserComponent<never>,
  EventText: EventText as UserComponent<never>,
  EventCountdown: EventCountdown as UserComponent<never>,
};
