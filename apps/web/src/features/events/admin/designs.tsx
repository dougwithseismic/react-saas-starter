/*
 * Admin → Events → Designs (PRD 155, part C): the pages a site draws its
 * events' pages with, as every source's Designs tab (../../designs): each
 * drawn with the next event (or the sample one), with how many events use
 * it; New design also starts from part B's workshop or conference.
 */
import {
  type EventChangeScope,
  type EventDesign,
  type EventDesignUser,
  eventDay,
  eventPath,
  type SiteEvents,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { DesignsTab } from "../../designs/designs-tab";
import type { DesignKind } from "../../designs/queries";
import {
  chooseEventDesign,
  eventDesigns,
  eventPreviewOptions,
  shownEvents,
} from "../queries";
import { useRefreshEvents } from "./shared";

/** The next event as visitors see it, to fill the designs' fields in. */
export function usePreviewEvents(slug?: string): SiteEvents | undefined {
  const shown = useQuery(eventPreviewOptions(slug)).data?.shown;
  return useMemo(() => shownEvents(shown), [shown]);
}

/** Events' designs: a series' date asks whether its later dates take it. */
export const eventDesignKind: DesignKind<
  EventDesign,
  EventDesignUser,
  EventChangeScope
> = {
  source: "event",
  api: eventDesigns,
  choose: (eventId, designId, applyTo) =>
    chooseEventDesign(eventId, {
      designId,
      following: applyTo === "following",
    }),
  usersOf: (design) => design.events,
  detailOf: (event) => eventDay(event.startsAt, event.timeZone),
  useFill: (slug) => ({ events: usePreviewEvents(slug) }),
  useRefreshItems: useRefreshEvents,
  previewing: (slug) => ({ event: slug }),
  pathOf: eventPath,
  examples: "Workshop, Conference",
  chosenText: (chosen, name) =>
    "dates" in chosen && typeof chosen.dates === "number" && chosen.dates > 1
      ? `${chosen.dates} dates use ${name} now`
      : `This event uses ${name} now`,
};

export function EventDesignsTab() {
  return <DesignsTab kind={eventDesignKind} />;
}
