/*
 * The community's events (PRD 102, part B), at `<base>/events`: a month's
 * calendar on wide screens and an agenda on phones (what's coming, by
 * day), then past events; and an event's own page, with the answers so
 * far, add to calendar, the meeting's link once it opens and its replay.
 * Times show in the member's own time zone. Counts are real answers.
 *
 * Part E: a date in a series says how it repeats, and a member answers
 * this date or every date. After it ends, its page shows the notes and the
 * chat's summary. The join, stream and replay buttons sit in the page's
 * stage (`EventStage`), the one place a live room would go.
 *
 * What's on now or starts within 15 minutes leads: above the calendar, and
 * above the community's feed (`OnNowInFeed`). While an event is on, its
 * page no longer asks who's going.
 */
import {
  type CalendarEvent,
  type CommunityEvent,
  type CommunityOverview,
  calendarLinks,
  communityHref,
  eventPlaceLabels,
  joinOpensAt,
  type RsvpChoice,
  rsvpChoices,
  rsvpLabels,
  seriesUntilLabel,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  PlayCircle,
  Radio,
  Repeat,
  Video,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import {
  Agenda as EventAgenda,
  Faqs,
  Hosts,
  RefundPolicy,
  VenueNotes,
} from "../events/blocks/shared";
import { SiteLink } from "../site/kit/editable";
import { signInHref } from "../site/paywall/actions";
import { Avatar, CommunityMarkdown } from "./body";
import {
  dayKey,
  eventDays,
  eventRange,
  eventZoneNote,
  monthFrom,
  monthKey,
  monthStep,
  monthWeeks,
  ownZone,
  startTime,
} from "./event-time";
import { SignInCard } from "./gate";
import {
  eventIcsHref,
  eventOptions,
  eventsOptions,
  problemOf,
  rsvpEvent,
} from "./queries";
import { LiveRoom, roomShows, useNow } from "./room";

/* Small parts --------------------------------------------------------------- */

function Crumbs({ base, title }: { base: string; title?: string }) {
  return (
    <nav className="cm-crumbs" aria-label="Breadcrumb">
      <SiteLink href={communityHref.home(base)}>Community</SiteLink>
      <span aria-hidden="true">/</span>
      {title ? (
        <>
          <SiteLink href={communityHref.events(base)}>Events</SiteLink>
          <span aria-hidden="true">/</span>
          <span>{title}</span>
        </>
      ) : (
        <span>Events</span>
      )}
    </nav>
  );
}

/**
 * On now, or starting within 15 minutes (when an online event's doors
 * open), by this browser's clock, so it shows without waiting for a read.
 */
export function onNow(event: CommunityEvent, at: number) {
  if (event.status !== "upcoming" && event.status !== "live") return false;
  return (
    at >= joinOpensAt(event.startsAt).getTime() &&
    at < new Date(event.endsAt).getTime()
  );
}

/** `at`: where a list knows the time, an event about to start says so. */
function StatusFlag({ event, at }: { event: CommunityEvent; at?: number }) {
  const soon = at !== undefined && onNow(event, at);
  if (
    event.status === "live" ||
    (soon && at >= new Date(event.startsAt).getTime())
  )
    return (
      <span className="cm-flag" data-tone="good">
        On now
      </span>
    );
  if (soon)
    return (
      <span className="cm-flag" data-tone="new">
        Starting soon
      </span>
    );
  if (event.status === "cancelled")
    return (
      <span className="cm-flag" data-tone="removed">
        Cancelled
      </span>
    );
  if (event.status === "ended")
    return event.replay ? (
      <span className="cm-flag" data-tone="new">
        Replay
      </span>
    ) : (
      <span className="cm-flag">Ended</span>
    );
  return null;
}

/** Where it is: online, or its address. */
function placeOf(event: CommunityEvent) {
  const venue = event.venue?.name || event.address;
  if (event.place === "online") return eventPlaceLabels.online;
  if (event.place === "hybrid")
    return venue ? `${venue} and online` : eventPlaceLabels.hybrid;
  return venue || eventPlaceLabels.in_person;
}

/** "12 going · 3 maybe · 2 waiting", from the answers. */
function counts(event: CommunityEvent) {
  return [
    `${event.going} going`,
    event.maybe ? `${event.maybe} maybe` : "",
    event.waitlist ? `${event.waitlist} waiting` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function EventCard({ event, at }: { event: CommunityEvent; at?: number }) {
  const start = new Date(event.startsAt);
  return (
    <article className="cm-card cm-event-card">
      <p className="cm-event-date" aria-hidden="true">
        <span>{start.toLocaleDateString(undefined, { month: "short" })}</span>
        <strong>{start.getDate()}</strong>
      </p>
      <div className="cm-event-card-body">
        <div className="cm-flags">
          <StatusFlag event={event} at={at} />
        </div>
        <h3 className="cm-card-title">
          <SiteLink href={event.href} className="cm-card-link">
            {event.title}
          </SiteLink>
        </h3>
        <p className="cm-meta-text">
          {eventRange(event.startsAt, event.endsAt)} · {placeOf(event)}
          {event.series && <> · {event.series.label}</>}
        </p>
        <p className="cm-meta-text">
          {event.space &&
            `${event.space.emoji ? `${event.space.emoji} ` : ""}${event.space.name}`}
          {event.status !== "cancelled" && (
            <>
              {event.space && " · "}
              {counts(event)}
            </>
          )}
        </p>
      </div>
    </article>
  );
}

/* The calendar ----------------------------------------------------------------- */

/** A month on wide screens: each day with its events' times and titles. */
function MonthCalendar({
  events,
  base,
  monthParam,
}: {
  events: CommunityEvent[];
  base: string;
  monthParam: string | null;
}) {
  const { year, month } = monthFrom(monthParam);
  const weeks = monthWeeks(year, month);
  const byDay = new Map<string, CommunityEvent[]>();
  for (const event of events)
    for (const day of eventDays(event.startsAt, event.endsAt))
      byDay.set(day, [...(byDay.get(day) ?? []), event]);
  const today = dayKey(new Date());
  const title = new Date(year, month, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const href = (key: string) => `${communityHref.events(base)}?month=${key}`;
  const thisMonth = monthKey(new Date());
  const shownKey = monthKey(new Date(year, month, 1));
  const inMonth = [...byDay.keys()].some((day) => day.startsWith(shownKey));
  const next = events.find(
    (event) =>
      event.status !== "cancelled" &&
      new Date(event.endsAt) > new Date() &&
      dayKey(new Date(event.startsAt)) > `${shownKey}-31`,
  );
  return (
    <section className="cm-month" aria-labelledby="cm-month-title">
      <div className="cm-month-head">
        <h2 id="cm-month-title" className="cm-section-title">
          {title}
        </h2>
        <div className="cm-month-nav">
          <SiteLink
            href={href(monthStep(year, month, -1))}
            className="cm-icon-button"
            aria-label="The month before"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </SiteLink>
          {shownKey !== thisMonth && (
            <SiteLink href={href(thisMonth)} className="cm-tool">
              This month
            </SiteLink>
          )}
          <SiteLink
            href={href(monthStep(year, month, 1))}
            className="cm-icon-button"
            aria-label="The month after"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </SiteLink>
        </div>
      </div>
      <table className="cm-month-grid">
        <thead>
          <tr>
            {weeks[0]?.map((day) => (
              <th key={day.getDay()} scope="col">
                <abbr
                  title={day.toLocaleDateString(undefined, { weekday: "long" })}
                >
                  {day.toLocaleDateString(undefined, { weekday: "short" })}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={dayKey(week[0] as Date)}>
              {week.map((day) => {
                const key = dayKey(day);
                const on = byDay.get(key) ?? [];
                return (
                  <td
                    key={key}
                    className="cm-day"
                    data-other={day.getMonth() !== month || undefined}
                    data-today={key === today || undefined}
                    aria-current={key === today ? "date" : undefined}
                  >
                    <span className="cm-day-num">
                      <span className="cm-sr">
                        {day.toLocaleDateString(undefined, {
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                        })}
                      </span>
                      <span aria-hidden="true">{day.getDate()}</span>
                    </span>
                    {on.map((event) => (
                      <SiteLink
                        key={event.id}
                        href={event.href}
                        className="cm-day-event"
                        data-status={event.status}
                      >
                        {dayKey(new Date(event.startsAt)) === key && (
                          <span className="cm-day-time">
                            {startTime(event.startsAt)}
                          </span>
                        )}
                        {event.title}
                        {event.status === "cancelled" && (
                          <span className="cm-sr"> (cancelled)</span>
                        )}
                      </SiteLink>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!inMonth && (
        <p className="cm-muted cm-small">
          {next ? (
            <>
              Nothing this month. Next:{" "}
              <SiteLink href={next.href} className="cm-link-button">
                {next.title}
              </SiteLink>
              , {eventRange(next.startsAt, next.endsAt)}.
            </>
          ) : (
            "Nothing this month."
          )}
        </p>
      )}
    </section>
  );
}

/** What's on and coming up, by day: the calendar on a phone. */
function Agenda({
  events,
  others,
}: {
  events: CommunityEvent[];
  /** Something is on now, above. */
  others: boolean;
}) {
  const days = new Map<string, CommunityEvent[]>();
  for (const event of events) {
    const key = dayKey(new Date(event.startsAt));
    days.set(key, [...(days.get(key) ?? []), event]);
  }
  return (
    <section className="cm-agenda" aria-labelledby="cm-agenda-title">
      <h2 id="cm-agenda-title" className="cm-section-title">
        Coming up
      </h2>
      {events.length === 0 ? (
        <p className="cm-muted">
          {others ? "Nothing else is planned yet." : "Nothing's planned yet."}
        </p>
      ) : (
        [...days].map(([key, list]) => (
          <div key={key} className="cm-agenda-day">
            <h3 className="cm-strong cm-small">
              {new Date(list[0]?.startsAt ?? key).toLocaleDateString(
                undefined,
                { weekday: "long", day: "numeric", month: "long" },
              )}
            </h3>
            <div className="cm-list">
              {list.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

/** What's on now or about to start, ahead of everything else. */
function OnNow({ events, at }: { events: CommunityEvent[]; at: number }) {
  const titleId = useId();
  return (
    <section className="cm-on-now" aria-labelledby={titleId}>
      <h2 id={titleId} className="cm-section-title">
        On now
      </h2>
      <div className="cm-list">
        {events.map((event) => (
          <EventCard key={event.id} event={event} at={at} />
        ))}
      </div>
    </section>
  );
}

/** The same above the community's feed, when anything is on. */
export function OnNowInFeed() {
  const events = useQuery(eventsOptions);
  const at = useNow();
  const on = (events.data?.upcoming ?? []).filter((event) => onNow(event, at));
  return on.length ? <OnNow events={on} at={at} /> : null;
}

export function EventsView({
  base,
  overview,
}: {
  base: string;
  overview: CommunityOverview;
}) {
  const events = useQuery(eventsOptions);
  const at = useNow();
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const monthParam = new URLSearchParams(searchStr).get("month");
  const head = (
    <header className="cm-space-head">
      <h1 className="cm-space-title">Events</h1>
      <p className="cm-muted cm-small">
        Calls, workshops and meetups. Times are in your time zone (
        {ownZone().replace(/_/g, " ")}).
      </p>
    </header>
  );
  if (!overview.signedIn && (events.data?.upcoming.length ?? 0) === 0)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        {head}
        <SignInCard
          path={communityHref.events(base)}
          text="Sign in to see the community's events and answer."
        />
      </div>
    );
  if (events.isPending)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        {head}
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading the events</span>
        </div>
      </div>
    );
  if (events.isError)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        {head}
        <div className="cm-empty" role="alert">
          <p>{problemOf(events.error)}</p>
          <button
            type="button"
            className="site-btn"
            data-variant="outline-dark"
            onClick={() => void events.refetch()}
          >
            Try again
          </button>
        </div>
      </div>
    );
  const { upcoming, past } = events.data;
  const on = upcoming.filter((event) => onNow(event, at));
  const later = upcoming.filter((event) => !onNow(event, at));
  return (
    <div className="cm-thread cm-events">
      <Crumbs base={base} />
      {head}
      {upcoming.length === 0 && past.length === 0 ? (
        <div className="cm-empty">
          <p>No events yet. When the team plans one, it shows here.</p>
        </div>
      ) : (
        <>
          {on.length > 0 && <OnNow events={on} at={at} />}
          <MonthCalendar
            events={[...upcoming, ...past]}
            base={base}
            monthParam={monthParam}
          />
          <Agenda events={later} others={on.length > 0} />
          {past.length > 0 && (
            <section className="cm-replies-section" aria-labelledby="cm-past">
              <h2 id="cm-past" className="cm-section-title">
                Past events
              </h2>
              <div className="cm-list">
                {past.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* An event ------------------------------------------------------------------- */

function Fact({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="cm-fact">
      <dt>
        <span aria-hidden="true">{icon}</span>
        <span className="cm-sr">{label}</span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A series' date: answer for this date, or for every date. */
function AnswerFor({
  every,
  onChange,
}: {
  every: boolean;
  onChange: (every: boolean) => void;
}) {
  const name = useId();
  return (
    <fieldset className="cm-answer-for">
      <legend className="cm-small cm-muted">Answer for</legend>
      {[
        { value: false, label: "This date" },
        { value: true, label: "Every date" },
      ].map((choice) => (
        <label key={choice.label} className="cm-small">
          <input
            type="radio"
            name={name}
            checked={every === choice.value}
            onChange={() => onChange(choice.value)}
          />{" "}
          {choice.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Answering an event (or every date of its series), on its page and the list. */
function useAnswer(event: CommunityEvent, forSeries = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (choice: RsvpChoice) => rsvpEvent(event.id, choice, forSeries),
    onSuccess: (updated) => {
      client.setQueryData(eventOptions(event.id).queryKey, updated);
      void client.invalidateQueries({ queryKey: eventsOptions.queryKey });
    },
  });
}

const isFull = (event: CommunityEvent) =>
  event.capacity !== null && event.going >= event.capacity;

/** The waitlist place of someone on it. */
function WaitlistNote({ event }: { event: CommunityEvent }) {
  if (event.rsvp !== "waitlist" || event.position === null) return null;
  return (
    <p className="cm-note" role="status">
      It's full, so you're{" "}
      {event.position === 1 ? "next" : `number ${event.position}`} on the
      waitlist. If a place opens, it's yours and the community tells you.
    </p>
  );
}

function Answers({
  event,
  overview,
}: {
  event: CommunityEvent;
  overview: CommunityOverview;
}) {
  const series = event.series;
  // A series: answer this date, or every date (the default once they have).
  const [every, setEvery] = useState(!!series?.rsvp);
  const forSeries = !!series && every;
  const answer = useAnswer(event, forSeries);
  const over = event.status === "ended" || event.status === "cancelled";
  // While it's on, the page doesn't ask: joining in is the stage's button.
  const on = event.status === "live";
  const full = isFull(event);
  const left =
    event.capacity === null ? null : Math.max(0, event.capacity - event.going);
  const label = (choice: RsvpChoice) =>
    choice !== "going" || forSeries
      ? rsvpLabels[choice]
      : event.rsvp === "waitlist"
        ? "On the waitlist"
        : full && event.rsvp !== "going"
          ? "Join the waitlist"
          : rsvpLabels.going;
  return (
    <section className="cm-rsvp-section" aria-labelledby="cm-rsvp-title">
      <h2 id="cm-rsvp-title" className="cm-strong">
        {over ? "Who came" : on ? "Who's going" : "Are you going?"}
      </h2>
      <p className="cm-muted cm-small">
        {counts(event)}
        {left !== null &&
          !over &&
          (left === 0
            ? " · full"
            : ` · ${left} ${left === 1 ? "place" : "places"} left`)}
      </p>
      {over ? null : on ? (
        !overview.signedIn && event.online?.meeting ? (
          <SignInCard path={event.href} text="Sign in to join in." />
        ) : (
          <WaitlistNote event={event} />
        )
      ) : !overview.signedIn ? (
        <SignInCard path={event.href} text="Sign in to answer." />
      ) : overview.readOnly ? (
        <p className="cm-note">This account can look but not answer.</p>
      ) : (
        <>
          {series && <AnswerFor every={every} onChange={setEvery} />}
          {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons */}
          <div className="cm-rsvp" role="group" aria-label="Your answer">
            {rsvpChoices.map((choice) => {
              const pressed = forSeries
                ? series?.rsvp === choice
                : event.rsvp === choice ||
                  (choice === "going" && event.rsvp === "waitlist");
              return (
                <button
                  key={choice}
                  type="button"
                  className="cm-rsvp-button"
                  aria-pressed={pressed}
                  disabled={!event.canRsvp || answer.isPending}
                  onClick={() => !pressed && answer.mutate(choice)}
                >
                  {label(choice)}
                </button>
              );
            })}
          </div>
          {forSeries && (
            <p className="cm-muted cm-small" role="status">
              {series?.rsvp
                ? `You answered ${rsvpLabels[series.rsvp]} for every date, and the dates still to be added. You can still change one date.`
                : "Your answer goes on every date still to come, and the dates added later. When a date is full, Going joins its waitlist."}
            </p>
          )}
          <WaitlistNote event={event} />
          {answer.isError && (
            <p role="alert" className="cm-problem">
              {problemOf(answer.error)}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function AddToCalendar({ event }: { event: CommunityEvent }) {
  const url = new URL(event.href, window.location.origin).toString();
  const calendar: CalendarEvent = {
    id: event.id,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: event.address ?? url,
    url,
  };
  const links = calendarLinks(calendar);
  return (
    <div className="cm-calendar-links">
      <p className="cm-strong cm-small">Add to your calendar</p>
      <div className="cm-calendar-row">
        <a href={eventIcsHref(event.id)} className="cm-tool" download>
          <CalendarDays size={16} aria-hidden="true" />
          Calendar file (.ics)
        </a>
        <a
          href={links.google}
          className="cm-tool"
          target="_blank"
          rel="noreferrer noopener"
        >
          Google
        </a>
        <a
          href={links.outlook}
          className="cm-tool"
          target="_blank"
          rel="noreferrer noopener"
        >
          Outlook
        </a>
      </div>
    </div>
  );
}

/**
 * Online: the meeting's link once it opens, the stream (unless the live
 * room plays it), or when it opens. While it's on, a member who hasn't
 * answered Going joins in here, which answers it and shows the link.
 */
function Online({
  event,
  inRoom,
  overview,
}: {
  event: CommunityEvent;
  inRoom: boolean;
  overview: CommunityOverview;
}) {
  const answer = useAnswer(event);
  const online = event.online;
  if (!online || event.status === "cancelled" || event.status === "ended")
    return null;
  const going = event.rsvp === "going";
  const live = event.status === "live";
  const joinIn =
    live &&
    online.meeting &&
    !online.join &&
    overview.signedIn &&
    !overview.readOnly &&
    event.canRsvp &&
    event.rsvp !== "waitlist";
  return (
    <div className="cm-join">
      {online.join ? (
        <a
          href={online.join}
          className="site-btn"
          data-variant="dark"
          target="_blank"
          rel="noreferrer noopener"
        >
          <Video size={16} aria-hidden="true" /> Join the meeting
        </a>
      ) : joinIn ? (
        <>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            disabled={answer.isPending}
            onClick={() => answer.mutate("going")}
          >
            <Video size={16} aria-hidden="true" />
            {isFull(event) ? "Join the waitlist" : "Join in"}
          </button>
          <p className="cm-muted cm-small">
            {isFull(event)
              ? "It's on now, and full. If a place opens, it's yours and the meeting's link shows here."
              : "It's on now. Join in and the meeting's link shows here."}
          </p>
          {answer.isError && (
            <p role="alert" className="cm-problem">
              {problemOf(answer.error)}
            </p>
          )}
        </>
      ) : online.meeting ? (
        <p className="cm-note">
          {going
            ? `The meeting's link shows here from ${startTime(online.opensAt)}, 15 minutes before it starts.`
            : live
              ? "It's on now. Members who join in get the meeting's link here."
              : "Answer Going and the meeting's link shows here 15 minutes before it starts."}
        </p>
      ) : !online.stream ? (
        <p className="cm-note">
          {live
            ? "The host hasn't added the meeting's link yet."
            : "The host hasn't added the meeting's link yet. Answer Going and it shows here 15 minutes before it starts, once they have."}
        </p>
      ) : null}
      {online.stream && !inRoom && (
        <a
          href={online.stream}
          className="site-btn"
          data-variant="outline-dark"
          target="_blank"
          rel="noreferrer noopener"
        >
          <Radio size={16} aria-hidden="true" /> Watch the stream
        </a>
      )}
    </div>
  );
}

/**
 * The event's stage: how to take part (the meeting, and from 15 minutes
 * before until the end, the live room with its stream, PRD 118 part C)
 * and, after it, the replay.
 */
function EventStage({
  event,
  overview,
}: {
  event: CommunityEvent;
  overview: CommunityOverview;
}) {
  const live = roomShows(event, useNow());
  return (
    <div className="cm-event-stage">
      <Online event={event} inRoom={live} overview={overview} />
      {live && <LiveRoom event={event} />}
      {event.replay && (
        <SiteLink href={event.replay.href} className="cm-link-card">
          <span className="cm-strong">
            <PlayCircle size={16} aria-hidden="true" /> Watch the replay
          </span>
          <span className="cm-small">{event.replay.title}</span>
        </SiteLink>
      )}
    </div>
  );
}

/** After it ends: what was covered, and the chat's summary. */
function Recap({ recap }: { recap: NonNullable<CommunityEvent["recap"]> }) {
  return (
    <section className="cm-recap" aria-labelledby="cm-recap-title">
      <h2 id="cm-recap-title" className="cm-strong">
        What was covered
      </h2>
      {recap.notes && <CommunityMarkdown body={recap.notes} names={{}} />}
      {recap.chatSummary && (
        <>
          <h3 className="cm-strong cm-small">From the chat</h3>
          <CommunityMarkdown body={recap.chatSummary} names={{}} />
        </>
      )}
    </section>
  );
}

export function EventPage({
  base,
  eventId,
  overview,
}: {
  base: string;
  eventId: string;
  overview: CommunityOverview;
}) {
  const query = useQuery(eventOptions(eventId));
  if (query.isPending)
    return (
      <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
        <span className="cm-sr">Loading the event</span>
      </div>
    );
  if (query.isError) {
    const status =
      query.error instanceof ApiError ? query.error.status : undefined;
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        <div className="cm-empty">
          <p>
            {status === 404
              ? "This event isn't here. It may have been removed."
              : problemOf(query.error)}
          </p>
          {status === 401 && (
            <SiteLink
              href={signInHref(communityHref.event(base, eventId))}
              className="site-btn"
              data-variant="dark"
            >
              Sign in
            </SiteLink>
          )}
          <SiteLink
            href={communityHref.events(base)}
            className="cm-link-button"
          >
            All events
          </SiteLink>
        </div>
      </div>
    );
  }
  const event = query.data;
  const note = eventZoneNote(event.startsAt, event.timeZone);
  return (
    <div className="cm-thread">
      <Crumbs base={base} title={event.title} />
      <article className="cm-post cm-event">
        {event.cover && (
          <img
            src={event.cover.src}
            alt={event.cover.alt}
            className="cm-card-image"
          />
        )}
        <div className="cm-flags">
          <StatusFlag event={event} />
          <span className="cm-flag">{eventPlaceLabels[event.place]}</span>
        </div>
        <h1 className="cm-post-title">{event.title}</h1>
        {event.status === "cancelled" && (
          <p className="cm-removed">This event is cancelled.</p>
        )}
        <dl className="cm-facts">
          <Fact icon={<CalendarDays size={16} />} label="When">
            {eventRange(event.startsAt, event.endsAt)}
            {note && (
              <span className="cm-muted cm-small">
                {" "}
                ({note} where it's run)
              </span>
            )}
          </Fact>
          <Fact
            icon={
              event.place === "online" ? (
                <Video size={16} />
              ) : (
                <MapPin size={16} />
              )
            }
            label="Where"
          >
            {placeOf(event)}
            {event.venue?.mapUrl && (
              <>
                {" · "}
                <a
                  href={event.venue.mapUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Map
                </a>
              </>
            )}
          </Fact>
          {event.series && (
            <Fact icon={<Repeat size={16} />} label="Repeats">
              {event.series.label}
              {event.series.until &&
                `, until ${seriesUntilLabel(event.series.until)}`}
            </Fact>
          )}
          {event.host && (
            <Fact icon={<Avatar author={event.host} size={20} />} label="Host">
              Hosted by {event.host.name}
            </Fact>
          )}
          {event.space && (
            <Fact icon={<span>#</span>} label="Space">
              <SiteLink href={communityHref.space(base, event.space.slug)}>
                {event.space.emoji ? `${event.space.emoji} ` : ""}
                {event.space.name}
              </SiteLink>
            </Fact>
          )}
        </dl>
        <EventStage event={event} overview={overview} />
        {event.description && (
          <CommunityMarkdown body={event.description} names={{}} />
        )}
        {/* The same page parts as an event for anyone (PRD 147). */}
        <Hosts hosts={event.hosts} />
        <EventAgenda
          agenda={event.agenda}
          timeZone={event.timeZone}
          startsAt={event.startsAt}
        />
        {event.venue && <VenueNotes venue={event.venue} />}
        <Faqs faqs={event.faqs} />
        <RefundPolicy text={event.refundPolicy} />
        {event.recap && <Recap recap={event.recap} />}
        <Answers event={event} overview={overview} />
        {event.status === "upcoming" && <AddToCalendar event={event} />}
      </article>
    </div>
  );
}
