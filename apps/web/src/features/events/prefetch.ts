/*
 * Loads what a page's event blocks show (PRD 147, part A), for a server
 * render and before a navigation shows the page: a filtered or fixed list,
 * a featured event's card, and an event block's picked event. /events' own
 * unfiltered list and an event's page come with the page. A failure leaves
 * the block to fetch it itself.
 */
import {
  type EventsQuery,
  eventsAddress,
  eventsSearch,
  isEventPieceBlock,
  type SiteEvents,
} from "@repo/contracts";
import { queryClient } from "../../lib/query-client";
import { eventsListOptions, publicEventOptions } from "./queries";

type Node = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
};

/** An Event card's event: a bare address, /events/<slug> or a full link. */
export function eventCardSlug(typed: string) {
  const bare = typed.trim().replace(/^https?:\/\/[^/]+/, "");
  const at = eventsAddress(bare.startsWith("/") ? bare : `/events/${bare}`);
  return at?.kind === "event" ? at.slug : "";
}

/** An Event list's filters: the address's, and its own fixed category. */
export function eventListQuery(
  props: { filters?: unknown; category?: unknown },
  chosen: EventsQuery,
): EventsQuery {
  const category = typeof props.category === "string" ? props.category : "";
  const own = props.filters === false ? {} : chosen;
  return category ? { ...own, category } : own;
}

export const isFilteredEvents = (query: EventsQuery) =>
  Boolean(query.category || query.format || query.month);

export function prefetchEvents(
  content: unknown,
  events: SiteEvents | undefined,
  search: string,
) {
  if (!content || typeof content !== "object") return [];
  const jobs: Promise<unknown>[] = [];
  const chosen = eventsSearch(Object.fromEntries(new URLSearchParams(search)));
  for (const node of Object.values(content as Record<string, Node>)) {
    const name = node?.type?.resolvedName;
    const props = node?.props ?? {};
    if (name === "EventList") {
      const query = eventListQuery(props, chosen);
      if (events?.kind === "list" && !isFilteredEvents(query)) continue;
      jobs.push(
        queryClient
          .ensureQueryData(eventsListOptions(query))
          .catch(() => undefined),
      );
    } else if (name === "EventCard" || isEventPieceBlock(name)) {
      // A card's address, or an event block's picked event (PRD 155,
      // part B): with none, a block shows the page's own.
      const slug = eventCardSlug(
        typeof props.event === "string" ? props.event : "",
      );
      if (slug)
        jobs.push(
          queryClient
            .ensureQueryData(publicEventOptions(slug))
            .catch(() => undefined),
        );
    }
  }
  return jobs;
}
