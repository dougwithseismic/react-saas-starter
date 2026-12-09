/*
 * The Event list block (PRD 147, part A), on the Events system page at
 * /events: its heading and intro, filters by category, online or in
 * person, and month (kept in the address as `category`, `format` and
 * `month`, so a filtered list can be shared and survives a reload), the
 * upcoming events soonest first as cards, and the past ones below.
 *
 * On /events itself the unfiltered list comes with the page; a filtered
 * one, or the block on another page, is fetched (the loader does it first,
 * for the server render). In the editor, with no public events yet, it
 * shows two samples so the design can be seen.
 */
import {
  type EventFormat,
  type EventsList,
  type EventsQuery,
  eventFormatLabels,
  eventFormats,
  eventMonth,
  eventsSearch,
  monthWords,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import { eventListQuery, isFilteredEvents as isFiltered } from "../prefetch";
import { eventsListOptions } from "../queries";
import { sampleEventsList } from "./sample";
import { EventNote, EventTile } from "./shared";

export type EventListProps = {
  heading?: string;
  intro?: string;
  /** The filters; on unless turned off. */
  filters?: boolean;
  /** Past events under the upcoming ones; on unless turned off. */
  past?: boolean;
  /** Only events in this category (for the block on another page). */
  category?: string;
  /** How many upcoming events at most; 0 for all. */
  limit?: number;
};

const filterKeys = ["category", "format", "month"] as const;

/** The filters: in the address on the site; on the canvas in the editor. */
export function useEventFilters(on: boolean) {
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [local, setLocal] = useState<EventsQuery>({});
  const fromUrl = useMemo(
    () => eventsSearch(Object.fromEntries(new URLSearchParams(search))),
    [search],
  );
  const filters: EventsQuery = !on ? {} : editing ? local : fromUrl;
  const hrefFor = (next: EventsQuery) => {
    const params = new URLSearchParams(search);
    for (const key of filterKeys) params.delete(key);
    for (const key of filterKeys) {
      const value = next[key];
      if (value) params.set(key, value);
    }
    const query = params.toString();
    return `${pathname}${query ? `?${query}` : ""}`;
  };
  const set = (next: EventsQuery) => {
    if (editing) return setLocal(next);
    void router.navigate({
      href: hrefFor(next),
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
  return { filters, set, hrefFor };
}

/** The sample list, filtered as the server would. */
function sampleFor(query: EventsQuery): EventsList {
  const keep = (event: EventsList["upcoming"][number]) =>
    (!query.category || event.category === query.category) &&
    (!query.format ||
      event.place === query.format ||
      event.place === "hybrid") &&
    (!query.month ||
      eventMonth(event.startsAt, event.timeZone) === query.month);
  return {
    ...sampleEventsList,
    upcoming: sampleEventsList.upcoming.filter(keep),
  };
}

/**
 * This month and the eleven after it, for the month filter: in UTC, so the
 * server's render and the visitor's agree, plus one the address asks for.
 */
function nextMonths(chosen?: string, now = new Date()) {
  const months = Array.from({ length: 12 }, (_, step) => {
    const at = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + step, 1),
    );
    return at.toISOString().slice(0, 7);
  });
  return chosen && !months.includes(chosen) ? [chosen, ...months] : months;
}

function Filters({
  filters,
  categories,
  set,
  hrefFor,
}: {
  filters: EventsQuery;
  categories: string[];
  set: (next: EventsQuery) => void;
  hrefFor: (next: EventsQuery) => string;
}) {
  const formatId = useId();
  const monthId = useId();
  const months = useMemo(() => nextMonths(filters.month), [filters.month]);
  return (
    <div className="ev-filters">
      {categories.length > 0 && (
        <ul className="ev-filter-chips" aria-label="Categories">
          {[undefined, ...categories].map((category) => (
            <li key={category ?? "all"}>
              <SiteLink
                href={hrefFor({ ...filters, category })}
                className="ev-filter-chip"
                aria-current={
                  filters.category === category ? "true" : undefined
                }
                onClick={(event) => {
                  event.preventDefault();
                  set({ ...filters, category });
                }}
              >
                {category ?? "All"}
              </SiteLink>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={formatId} className="ev-sr">
        Online or in person
      </label>
      <select
        id={formatId}
        className="ev-select"
        value={filters.format ?? ""}
        onChange={(event) =>
          set({
            ...filters,
            format: (event.target.value || undefined) as
              | EventFormat
              | undefined,
          })
        }
      >
        <option value="">Online and in person</option>
        {eventFormats.map((format) => (
          <option key={format} value={format}>
            {eventFormatLabels[format]}
          </option>
        ))}
      </select>
      <label htmlFor={monthId} className="ev-sr">
        Month
      </label>
      <select
        id={monthId}
        className="ev-select"
        value={filters.month ?? ""}
        onChange={(event) =>
          set({ ...filters, month: event.target.value || undefined })
        }
      >
        <option value="">Any month</option>
        {(filters.month && !months.includes(filters.month)
          ? [filters.month, ...months]
          : months
        ).map((month) => (
          <option key={month} value={month}>
            {monthWords(month)}
          </option>
        ))}
      </select>
    </div>
  );
}

function EventListView({
  heading,
  filters: showFilters = true,
  past: showPast = true,
  category = "",
  limit = 0,
}: EventListProps) {
  const editing = useEditing();
  const { events } = useSite();
  const own = events?.kind === "list" ? events.list : null;
  const { filters: chosen, set, hrefFor } = useEventFilters(showFilters);
  // A block fixed to a category shows only that one, and no category chips.
  const filters = eventListQuery({ filters: showFilters, category }, chosen);
  const filtered = isFiltered(filters);
  const query = useQuery({
    ...eventsListOptions(filters),
    initialData: own && !filtered ? own : undefined,
  });
  const empty =
    query.data &&
    !filtered &&
    query.data.upcoming.length === 0 &&
    query.data.past.length === 0;
  const sample = editing && !!empty;
  const list = sample ? sampleFor(filters) : query.data;
  const upcoming = (list?.upcoming ?? []).slice(
    0,
    limit > 0 ? limit : undefined,
  );
  const past = showPast ? (list?.past ?? []) : [];
  const categories = category
    ? []
    : ((sample ? sampleEventsList : list)?.categories ?? []);
  // Off its own page, a list with nothing coming up isn't shown.
  if (!editing && !own && !query.isPending && !upcoming.length && !filtered)
    return null;
  // Cards and "Past events" sit a level under the list's heading: its h1 on
  // /events, its h2 elsewhere (or under the page's own when it has none).
  const under = !own && (heading || editing) ? 3 : 2;
  const cardHeading = `h${under}` as "h2" | "h3";
  const PastHeading = cardHeading;
  const pastCard = `h${under + 1}` as "h3" | "h4";
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <header className="ev-list-head">
          <EText
            path="heading"
            as={own ? "h1" : "h2"}
            multiline
            placeholder="Heading"
            className="t-h2"
          />
          <EText
            path="intro"
            as="p"
            multiline
            placeholder="A line on what's coming up"
            className="t-lg ev-list-intro"
          />
        </header>
        {sample && (
          <EventNote>
            No events for anyone are published yet, so this shows samples. Add
            them in Admin → Events; visitors see what's coming up, soonest
            first.
          </EventNote>
        )}
        {showFilters && (
          <Filters
            filters={chosen}
            categories={categories}
            set={set}
            hrefFor={hrefFor}
          />
        )}
        {filtered && !query.isPending && (
          <p className="ev-count t-sm" aria-live="polite">
            {upcoming.length === 1
              ? "1 event coming up matches"
              : `${upcoming.length} events coming up match`}
          </p>
        )}
        {upcoming.length > 0 ? (
          <ul className="ev-grid">
            {upcoming.map((event) => (
              <li key={event.id} className="flex min-w-0">
                <EventTile event={event} heading={cardHeading} />
              </li>
            ))}
          </ul>
        ) : query.isPending && !sample ? (
          editing ? (
            <EventNote>Loading events…</EventNote>
          ) : null
        ) : query.isError && !sample ? (
          <div className="ev-empty">
            <p className="t-body">The events didn't load. Try again.</p>
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </div>
        ) : filtered && isFiltered(chosen) ? (
          <div className="ev-empty">
            <p className="t-body">Nothing coming up matches.</p>
            <button type="button" className="ev-clear" onClick={() => set({})}>
              Show every event
            </button>
          </div>
        ) : (
          <div className="ev-empty">
            <p className="t-body">
              Nothing's coming up just now. Check back soon.
            </p>
          </div>
        )}
        {past.length > 0 && (
          <section className="ev-past" aria-labelledby="ev-past-heading">
            <PastHeading id="ev-past-heading" className="t-h4">
              Past events
            </PastHeading>
            <ul className="ev-grid">
              {past.map((event) => (
                <li key={event.id} className="flex min-w-0">
                  <EventTile event={event} heading={pastCard} past />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Section>
  );
}

export const EventList = defineBlock(EventListView, {
  label: "Event list",
  fields: [
    { type: "text", key: "heading", label: "Heading", multiline: true },
    { type: "text", key: "intro", label: "Intro", multiline: true },
    { type: "toggle", key: "filters", label: "Filters", fallback: true },
    { type: "toggle", key: "past", label: "Past events", fallback: true },
    {
      type: "text",
      key: "category",
      label: "Only this category",
    },
    {
      type: "number",
      key: "limit",
      label: "How many (0 for all)",
      min: 0,
      max: 48,
      integer: true,
    },
  ],
});
