/*
 * An event in Admin → Events (PRD 147, part A), on its own page: who it's
 * for (anyone at /events, unlisted, or a community space's members), what
 * it is, when and where, its hosts, agenda, questions, places and refund
 * policy, and after it ends the recording and notes for its replay. A new
 * event saves as a draft or publishes straight away; a published one can
 * be unpublished, cancelled (everyone registered is emailed) or deleted.
 * The People tab lists who registered or answered, with the door's page
 * and staff link and the list's filters and CSV (part C1, ./people); the
 * Tickets tab (part B) sells tickets instead of free registration
 * (./tickets). The Report tab (part C3, ./report) is its sales, sources
 * and check-in. The description, notes and chat's summary are Markdown,
 * written in the rich text editor (PRD 155, part D); the venue's notes,
 * answers, refund policy and hosts' lines are plain text, as shown. The
 * Page design card (part C, ./design-card) chooses the design its page is
 * drawn with.
 */
import {
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type CommunityEventEdit,
  type CommunityEventInput,
  communityEventLimits,
  type EventAudience,
  type EventPlace,
  type EventRepeat,
  eventAudienceHints,
  eventAudienceLabels,
  eventAudiences,
  eventPath,
  eventPlaceLabels,
  eventPlaces,
  eventRepeatLabels,
  eventRepeats,
  isPublicAudience,
  placeHasVenue,
  placeIsOnline,
  seriesUntilLabel,
  timeZoneOptions,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Field,
  Input,
  PrefixedInput,
  RadioCards,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  ExternalLink,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import {
  adminCommunityOptions,
  adminEvents,
  adminEventsOptions,
} from "../../community/queries";
import { ShareButton } from "../../links/share";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import {
  finalSlug,
  ImageField,
  typedSlug,
  useReadOnly,
} from "../../store/admin/shared";
import { PageDesignCard } from "./design-card";
import {
  type Draft,
  draftOf,
  editOf,
  type HostDraft,
  inputOf,
  repeatPreview,
} from "./draft";
import { PeopleTab } from "./people";
import { EventReportTab } from "./report";
import {
  type Confirm,
  ConfirmDialog,
  EventStatusBadge,
  RecordingField,
  ReplayDialog,
  ScopeChoice,
  useRefreshEvents,
} from "./shared";
import { EventTickets } from "./tickets";

type Space = { id: string; name: string; emoji: string | null };

/** A row of a list the editor builds (hosts, agenda, questions). */
function ListRow({
  index,
  total,
  label,
  onMove,
  onRemove,
  children,
}: {
  index: number;
  total: number;
  label: string;
  onMove: (to: number) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <li className="grid gap-3 rounded-lg border border-(--fr-card-border) p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-[550] text-foreground">{label}</span>
        <span className="flex gap-0.5">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Move ${label} up`}
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Move ${label} down`}
            disabled={index === total - 1}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDown />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Remove ${label}`}
            onClick={onRemove}
          >
            <X />
          </Button>
        </span>
      </div>
      {children}
    </li>
  );
}

/** A list's item moved from one place to another. */
function moved<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

function AudienceChoice({
  value,
  onChange,
}: {
  value: EventAudience;
  onChange: (value: EventAudience) => void;
}) {
  const label = useId();
  return (
    <div className="grid gap-2">
      <span id={label} className="mb-1.5 font-[550] text-foreground">
        Who it's for
      </span>
      <RadioCards
        aria-labelledby={label}
        columns={3}
        value={value}
        onValueChange={(next) => onChange(next as EventAudience)}
        options={eventAudiences.map((audience) => ({
          value: audience,
          label: eventAudienceLabels[audience],
          description: eventAudienceHints[audience],
        }))}
      />
    </div>
  );
}

function EventEditor({
  event,
  data,
  spaces,
  base,
  tab,
}: {
  event: AdminCommunityEvent | null;
  data: AdminCommunityEvents;
  spaces: Space[];
  /** The community's address, for a space's event. */
  base: string;
  tab: "people" | "tickets" | "report" | undefined;
}) {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const refresh = useRefreshEvents();
  const zones = useMemo(() => timeZoneOptions(), []);
  const ids = {
    title: useId(),
    slug: useId(),
    space: useId(),
    summary: useId(),
    description: useId(),
    alt: useId(),
    category: useId(),
    tags: useId(),
    start: useId(),
    end: useId(),
    doors: useId(),
    zone: useId(),
    repeat: useId(),
    until: useId(),
    place: useId(),
    meeting: useId(),
    stream: useId(),
    venue: useId(),
    address: useId(),
    map: useId(),
    directions: useId(),
    accessibility: useId(),
    host: useId(),
    capacity: useId(),
    refund: useId(),
    notes: useId(),
    chat: useId(),
  };
  const [before, setBefore] = useState(() =>
    draftOf(event, {
      timeZone: data.timeZone,
      spaceId: spaces[0]?.id ?? "",
      audience: "anyone",
    }),
  );
  const [draft, setDraft] = useState(before);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const [replaying, setReplaying] = useState(false);
  const leaving = useRef(false);
  const series = event?.series ?? null;
  const following = !!series && draft.applyTo === "following";
  const open = isPublicAudience(draft.audience);
  const dirty = JSON.stringify(before) !== JSON.stringify(draft);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((was) => ({ ...was, [key]: value }));
    setError(null);
  };
  /** A new start keeps the event's length, and the doors their lead. */
  const moveStart = (start: string) =>
    setDraft((was) => {
      const at = zonedPickerMoment(was.start, was.timeZone);
      const end = zonedPickerMoment(was.end, was.timeZone);
      const next = zonedPickerMoment(start, was.timeZone);
      if (!at || !end || !next) return { ...was, start };
      const length = Math.max(Date.parse(end) - Date.parse(at), 15 * 60_000);
      const doors = was.doors
        ? zonedPickerMoment(was.doors, was.timeZone)
        : null;
      return {
        ...was,
        start,
        end: zonedPickerValue(
          new Date(Date.parse(next) + length),
          was.timeZone,
        ),
        doors: doors
          ? zonedPickerValue(
              new Date(Date.parse(next) - (Date.parse(at) - Date.parse(doors))),
              was.timeZone,
            )
          : "",
      };
    });

  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !readOnly && !leaving.current,
    enableBeforeUnload: () => dirty && !readOnly && !leaving.current,
    withResolver: true,
  });

  const save = useMutation({
    mutationFn: (input: CommunityEventInput | CommunityEventEdit) =>
      event
        ? adminEvents.update(event.id, input as CommunityEventEdit)
        : adminEvents.create(input as CommunityEventInput),
    onSuccess: (saved, input) => {
      void refresh();
      const published = "published" in input ? input.published : undefined;
      toast.success(
        !event
          ? saved.published
            ? "Published the event"
            : "Saved the event as a draft"
          : published === true
            ? "Published the event"
            : published === false
              ? "Unpublished the event"
              : following
                ? "Saved this date and the ones after it"
                : "Saved the event",
      );
      if (!event) {
        // Its page reads the list: it's there before the list reloads.
        queryClient.setQueryData(adminEventsOptions.queryKey, (list) =>
          list ? { ...list, events: [saved, ...list.events] } : list,
        );
        leaving.current = true;
        void navigate({
          to: "/admin/events/$eventId",
          params: { eventId: saved.id },
          replace: true,
        });
        return;
      }
      const next = draftOf(saved, {
        timeZone: data.timeZone,
        spaceId: spaces[0]?.id ?? "",
        audience: saved.audience,
      });
      setBefore(next);
      setDraft(next);
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });

  /** Saves the draft, published or not as asked (else as it is). */
  const submit = (published?: boolean) => {
    const next = published === undefined ? draft : { ...draft, published };
    const input = event ? editOf(before, next) : inputOf(next);
    if (typeof input === "string") return setError(input);
    if (input === null) return;
    save.mutate(input);
  };

  const over = event?.status === "ended" || event?.status === "cancelled";
  const replayable =
    event?.status === "ended" && !!event.recording && !event.replayLessonId;
  const pageHref = event
    ? isPublicAudience(event.audience) && event.slug
      ? eventPath(event.slug)
      : event.href
    : null;
  const updateHost = (index: number, change: Partial<HostDraft>) =>
    set(
      "hosts",
      draft.hosts.map((host, at) =>
        at === index ? { ...host, ...change } : host,
      ),
    );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* On a phone the tabs take a row of their own under the title and
          actions, which together are wider than the screen. */}
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5 max-sm:h-auto max-sm:flex-wrap max-sm:py-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All events">
          <Link to="/admin/events">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="min-w-16 flex-1 truncate font-[550] text-[12px] text-foreground">
          {event?.title || "New event"}
        </h1>
        {event && (
          <span className="max-sm:hidden">
            <EventStatusBadge event={event} />
          </span>
        )}
        {event && (
          <Segmented
            type="single"
            aria-label="Show"
            value={tab ?? "details"}
            className="w-auto shrink-0 max-sm:order-last max-sm:w-full"
            onValueChange={(value) =>
              value &&
              void navigate({
                to: "/admin/events/$eventId",
                params: { eventId: event.id },
                search: {
                  tab:
                    value === "people" ||
                    value === "tickets" ||
                    value === "report"
                      ? value
                      : undefined,
                },
                replace: true,
              })
            }
          >
            <SegmentedItem value="details" className="px-2.5">
              Details
            </SegmentedItem>
            {isPublicAudience(event.audience) && (
              <SegmentedItem value="tickets" className="px-2.5">
                Tickets
              </SegmentedItem>
            )}
            <SegmentedItem value="people" className="gap-1.5 px-2.5">
              People
              <span className="text-(--fr-text-muted)">{event.going}</span>
            </SegmentedItem>
            {isPublicAudience(event.audience) && (
              <SegmentedItem value="report" className="px-2.5">
                Report
              </SegmentedItem>
            )}
          </Segmented>
        )}
        {pageHref && (
          <Button asChild variant="ghost" size="sm">
            <a href={pageHref} target="_blank" rel="noreferrer">
              <ExternalLink />
              <span className="max-sm:hidden">
                {event?.published ? "View" : "Preview"}
              </span>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        )}
        {event && isPublicAudience(event.audience) && event.slug && (
          <ShareButton kind="event" id={event.id} title={event.title} />
        )}
        {event && !readOnly && !over && event.published && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel event"
            title="Cancel event"
            onClick={() =>
              setConfirming({ kind: "cancel", event, applyTo: "this" })
            }
          >
            <Ban />
          </Button>
        )}
        {event && !readOnly && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete event"
            title="Delete event"
            onClick={() =>
              setConfirming({ kind: "delete", event, applyTo: "this" })
            }
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {event && tab === "tickets" ? (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10">
            <EventTickets event={event} />
          </div>
        ) : event && tab === "people" ? (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10">
            <PeopleTab event={event} />
          </div>
        ) : event && tab === "report" ? (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10">
            <EventReportTab event={event} />
          </div>
        ) : (
          <form
            noValidate
            className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10"
            onSubmit={(submitted) => {
              submitted.preventDefault();
              submit();
            }}
          >
            <fieldset disabled={readOnly} className="contents">
              <legend className="sr-only">{event?.title ?? "New event"}</legend>
              {event?.status === "cancelled" && (
                <Alert tone="warning" title="This event is cancelled">
                  It stays listed as cancelled and takes no registrations.
                </Alert>
              )}
              <SettingsCard title="Audience">
                <AudienceChoice
                  value={draft.audience}
                  onChange={(audience) => set("audience", audience)}
                />
                {open ? (
                  <Field
                    label="Address"
                    htmlFor={ids.slug}
                    optional
                    hint={
                      event?.published && event.slug
                        ? "Changing it breaks links to the old address."
                        : "Made from the title when left empty."
                    }
                  >
                    <PrefixedInput
                      id={ids.slug}
                      prefix="/events/"
                      maxLength={communityEventLimits.slug}
                      value={draft.slug}
                      spellCheck={false}
                      onBlur={() => set("slug", finalSlug(draft.slug))}
                      onChange={(change) =>
                        set("slug", typedSlug(change.target.value))
                      }
                    />
                  </Field>
                ) : draft.audience === "space" ? (
                  <Field
                    label="Space"
                    htmlFor={ids.space}
                    hint="Who can read the space sees the event and answers."
                  >
                    <Select
                      value={draft.spaceId || "__none__"}
                      onValueChange={(value) =>
                        set("spaceId", value === "__none__" ? "" : value)
                      }
                    >
                      <SelectTrigger id={ids.space} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {spaces.length === 0 && (
                          <SelectItem value="__none__">
                            Add a space first
                          </SelectItem>
                        )}
                        {spaces.map((space) => (
                          <SelectItem key={space.id} value={space.id}>
                            {space.emoji ? `${space.emoji} ` : ""}
                            {space.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Category"
                    htmlFor={ids.category}
                    optional
                    hint="Meetup, Workshop, Talk… /events filters by it."
                  >
                    <Input
                      id={ids.category}
                      maxLength={communityEventLimits.category}
                      value={draft.category}
                      onChange={(change) =>
                        set("category", change.target.value)
                      }
                    />
                  </Field>
                  <Field
                    label="Tags"
                    htmlFor={ids.tags}
                    optional
                    hint="Separated by commas."
                  >
                    <Input
                      id={ids.tags}
                      value={draft.tags}
                      onChange={(change) => set("tags", change.target.value)}
                    />
                  </Field>
                </div>
              </SettingsCard>

              {open && <PageDesignCard event={event} />}

              <SettingsCard title="Event">
                <Field label="Title" htmlFor={ids.title}>
                  <Input
                    id={ids.title}
                    autoFocus={!event}
                    maxLength={communityEventLimits.title}
                    value={draft.title}
                    onChange={(change) => set("title", change.target.value)}
                  />
                </Field>
                <Field
                  label="Summary"
                  htmlFor={ids.summary}
                  optional
                  hint="A line or two for its card on /events and when it's shared."
                >
                  <Textarea
                    id={ids.summary}
                    rows={2}
                    maxLength={communityEventLimits.summary}
                    value={draft.summary}
                    onChange={(change) => set("summary", change.target.value)}
                  />
                </Field>
                <Field label="Description" htmlFor={ids.description} optional>
                  <MarkdownEditor
                    id={ids.description}
                    kind="event-description"
                    label="Description"
                    self={pageHref ?? undefined}
                    value={draft.description}
                    limit={communityEventLimits.description}
                    readOnly={readOnly}
                    minHeight={160}
                    placeholder="What it's about, who it's for, what to bring"
                    onChange={(markdown) => set("description", markdown)}
                  />
                </Field>
                <ImageField
                  label="Cover"
                  hint="Wide images work best. Shown at the top of its page and on its card."
                  value={draft.cover}
                  onChange={(value) => set("cover", value)}
                />
                {draft.cover.trim() && (
                  <Field label="Cover description" htmlFor={ids.alt} optional>
                    <Input
                      id={ids.alt}
                      value={draft.coverAlt}
                      maxLength={300}
                      placeholder="What the image shows, for screen readers"
                      onChange={(change) =>
                        set("coverAlt", change.target.value)
                      }
                    />
                  </Field>
                )}
              </SettingsCard>

              <SettingsCard
                title="When"
                description={
                  series
                    ? `${series.label}${series.until ? `, until ${seriesUntilLabel(series.until)}` : ""}. Each date keeps its own registrations and reminders.`
                    : "Visitors see the times in the event's zone, with theirs alongside when it's different."
                }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Starts" htmlFor={ids.start}>
                    <Input
                      id={ids.start}
                      type="datetime-local"
                      value={draft.start}
                      onChange={(change) => {
                        moveStart(change.target.value);
                        setError(null);
                      }}
                    />
                  </Field>
                  <Field label="Ends" htmlFor={ids.end}>
                    <Input
                      id={ids.end}
                      type="datetime-local"
                      value={draft.end}
                      min={draft.start}
                      onChange={(change) => set("end", change.target.value)}
                    />
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Time zone" htmlFor={ids.zone}>
                    <Select
                      value={draft.timeZone}
                      onValueChange={(value) => set("timeZone", value)}
                    >
                      <SelectTrigger id={ids.zone} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {zones.map((zone) => (
                          <SelectItem key={zone} value={zone}>
                            {zone.replace(/_/g, " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field
                    label="Doors open"
                    htmlFor={ids.doors}
                    optional
                    hint={
                      placeHasVenue(draft.place)
                        ? undefined
                        : "For an event with a venue."
                    }
                  >
                    <Input
                      id={ids.doors}
                      type="datetime-local"
                      value={draft.doors}
                      max={draft.start}
                      onChange={(change) => set("doors", change.target.value)}
                    />
                  </Field>
                </div>
                {!event && (
                  <Field
                    label="Repeats"
                    htmlFor={ids.repeat}
                    hint={
                      draft.repeat
                        ? `${repeatPreview(draft)}. Dates are added ${communityEventLimits.seriesAhead} ahead as it goes on, and each keeps its own registrations and reminders.`
                        : undefined
                    }
                  >
                    <Select
                      value={draft.repeat || "__none__"}
                      onValueChange={(value) =>
                        set(
                          "repeat",
                          value === "__none__" ? "" : (value as EventRepeat),
                        )
                      }
                    >
                      <SelectTrigger id={ids.repeat} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Doesn't repeat</SelectItem>
                        {eventRepeats.map((every) => (
                          <SelectItem key={every} value={every}>
                            {eventRepeatLabels[every]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                {(draft.repeat && !event) || following ? (
                  <Field
                    label="Last date"
                    htmlFor={ids.until}
                    optional
                    hint={
                      following
                        ? "Empty for no end. An earlier last date takes the dates after it away; one people registered for is cancelled, so they're told."
                        : "Empty for no end."
                    }
                  >
                    <Input
                      id={ids.until}
                      type="date"
                      value={draft.until}
                      min={draft.start.slice(0, 10)}
                      onChange={(change) => set("until", change.target.value)}
                    />
                  </Field>
                ) : null}
              </SettingsCard>

              <SettingsCard title="Where">
                <Field label="Place" htmlFor={ids.place}>
                  <Select
                    value={draft.place}
                    onValueChange={(value) => set("place", value as EventPlace)}
                  >
                    <SelectTrigger id={ids.place} className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {eventPlaces.map((place) => (
                        <SelectItem key={place} value={place}>
                          {eventPlaceLabels[place]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {placeHasVenue(draft.place) && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Venue" htmlFor={ids.venue} optional>
                        <Input
                          id={ids.venue}
                          maxLength={communityEventLimits.venueName}
                          value={draft.venueName}
                          onChange={(change) =>
                            set("venueName", change.target.value)
                          }
                        />
                      </Field>
                      <Field
                        label="Map link"
                        htmlFor={ids.map}
                        optional
                        hint="Google Maps, Apple Maps or OpenStreetMap."
                      >
                        <Input
                          id={ids.map}
                          value={draft.mapUrl}
                          placeholder="https://"
                          maxLength={communityEventLimits.url}
                          onChange={(change) =>
                            set("mapUrl", change.target.value)
                          }
                        />
                      </Field>
                    </div>
                    <Field label="Address" htmlFor={ids.address}>
                      <Input
                        id={ids.address}
                        maxLength={communityEventLimits.address}
                        value={draft.address}
                        onChange={(change) =>
                          set("address", change.target.value)
                        }
                      />
                    </Field>
                    <Field
                      label="Getting there"
                      htmlFor={ids.directions}
                      optional
                      hint="Transport, parking, which door, who to ask for."
                    >
                      <Textarea
                        id={ids.directions}
                        rows={3}
                        maxLength={communityEventLimits.directions}
                        value={draft.directions}
                        onChange={(change) =>
                          set("directions", change.target.value)
                        }
                      />
                    </Field>
                    <Field
                      label="Accessibility"
                      htmlFor={ids.accessibility}
                      optional
                      hint="Step-free access, toilets, seating, quiet space."
                    >
                      <Textarea
                        id={ids.accessibility}
                        rows={3}
                        maxLength={communityEventLimits.accessibility}
                        value={draft.accessibility}
                        onChange={(change) =>
                          set("accessibility", change.target.value)
                        }
                      />
                    </Field>
                  </>
                )}
                {placeIsOnline(draft.place) && (
                  <>
                    <Field
                      label="Meeting link"
                      htmlFor={ids.meeting}
                      optional
                      hint="Zoom, Meet or Teams. Only who registered sees it, from 15 minutes before; never on the page or in calendar files."
                    >
                      <Input
                        id={ids.meeting}
                        value={draft.meetingUrl}
                        placeholder="https://"
                        maxLength={communityEventLimits.url}
                        onChange={(change) =>
                          set("meetingUrl", change.target.value)
                        }
                      />
                    </Field>
                    <Field
                      label="Live stream"
                      htmlFor={ids.stream}
                      optional
                      hint="A stream who registered can watch."
                    >
                      <Input
                        id={ids.stream}
                        value={draft.streamUrl}
                        placeholder="https://"
                        maxLength={communityEventLimits.url}
                        onChange={(change) =>
                          set("streamUrl", change.target.value)
                        }
                      />
                    </Field>
                  </>
                )}
              </SettingsCard>

              <SettingsCard
                title="Hosts and speakers"
                description="Shown on its page with a photo, their name and a line about them."
              >
                {draft.hosts.length > 0 && (
                  <ul className="grid gap-3">
                    {draft.hosts.map((host, index) => (
                      <ListRow
                        // Hosts have no ids; their place is who they are.
                        // biome-ignore lint/suspicious/noArrayIndexKey: see above
                        key={index}
                        index={index}
                        total={draft.hosts.length}
                        label={host.name || `Host ${index + 1}`}
                        onMove={(to) =>
                          set("hosts", moved(draft.hosts, index, to))
                        }
                        onRemove={() =>
                          set(
                            "hosts",
                            draft.hosts.filter((_, at) => at !== index),
                          )
                        }
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Name" htmlFor={`${ids.host}-n${index}`}>
                            <Input
                              id={`${ids.host}-n${index}`}
                              maxLength={communityEventLimits.hostName}
                              value={host.name}
                              onChange={(change) =>
                                updateHost(index, { name: change.target.value })
                              }
                            />
                          </Field>
                          <Field
                            label="Line"
                            htmlFor={`${ids.host}-l${index}`}
                            optional
                          >
                            <Input
                              id={`${ids.host}-l${index}`}
                              maxLength={communityEventLimits.hostLine}
                              value={host.line}
                              placeholder="Founder, Acme"
                              onChange={(change) =>
                                updateHost(index, { line: change.target.value })
                              }
                            />
                          </Field>
                        </div>
                        <ImageField
                          label="Photo"
                          value={host.photo}
                          onChange={(value) =>
                            updateHost(index, { photo: value })
                          }
                        />
                      </ListRow>
                    ))}
                  </ul>
                )}
                {draft.hosts.length < communityEventLimits.hosts && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    onClick={() =>
                      set("hosts", [
                        ...draft.hosts,
                        { name: "", line: "", photo: "" },
                      ])
                    }
                  >
                    <Plus />
                    Add a host
                  </Button>
                )}
                {draft.audience === "space" && (
                  <Field
                    label="Member who hosts"
                    htmlFor={ids.host}
                    optional
                    hint="Shown in the community, and they can start the live room."
                  >
                    <Select
                      value={draft.hostId || "__none__"}
                      onValueChange={(value) =>
                        set("hostId", value === "__none__" ? "" : value)
                      }
                    >
                      <SelectTrigger id={ids.host} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">No host shown</SelectItem>
                        {data.hosts.map((host) => (
                          <SelectItem key={host.id} value={host.id}>
                            {host.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </SettingsCard>

              <SettingsCard
                title="Agenda"
                description="What happens when, in the event's time zone."
              >
                {draft.agenda.length > 0 && (
                  <ul className="grid gap-3">
                    {draft.agenda.map((item, index) => (
                      <ListRow
                        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
                        key={index}
                        index={index}
                        total={draft.agenda.length}
                        label={item.title || `Part ${index + 1}`}
                        onMove={(to) =>
                          set("agenda", moved(draft.agenda, index, to))
                        }
                        onRemove={() =>
                          set(
                            "agenda",
                            draft.agenda.filter((_, at) => at !== index),
                          )
                        }
                      >
                        <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                          <Field
                            label="Time"
                            htmlFor={`${ids.host}-t${index}`}
                            optional
                          >
                            <Input
                              id={`${ids.host}-t${index}`}
                              type="time"
                              value={item.time}
                              onChange={(change) =>
                                set(
                                  "agenda",
                                  draft.agenda.map((each, at) =>
                                    at === index
                                      ? { ...each, time: change.target.value }
                                      : each,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <Field label="What" htmlFor={`${ids.host}-w${index}`}>
                            <Input
                              id={`${ids.host}-w${index}`}
                              maxLength={communityEventLimits.agendaTitle}
                              value={item.title}
                              onChange={(change) =>
                                set(
                                  "agenda",
                                  draft.agenda.map((each, at) =>
                                    at === index
                                      ? { ...each, title: change.target.value }
                                      : each,
                                  ),
                                )
                              }
                            />
                          </Field>
                        </div>
                        <Field
                          label="Details"
                          htmlFor={`${ids.host}-d${index}`}
                          optional
                        >
                          <Input
                            id={`${ids.host}-d${index}`}
                            maxLength={communityEventLimits.agendaDetails}
                            value={item.details}
                            onChange={(change) =>
                              set(
                                "agenda",
                                draft.agenda.map((each, at) =>
                                  at === index
                                    ? { ...each, details: change.target.value }
                                    : each,
                                ),
                              )
                            }
                          />
                        </Field>
                      </ListRow>
                    ))}
                  </ul>
                )}
                {draft.agenda.length < communityEventLimits.agenda && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    onClick={() =>
                      set("agenda", [
                        ...draft.agenda,
                        { time: "", title: "", details: "" },
                      ])
                    }
                  >
                    <Plus />
                    Add to the agenda
                  </Button>
                )}
              </SettingsCard>

              <SettingsCard
                title="Questions"
                description="Answers to what people ask before they register."
              >
                {draft.faqs.length > 0 && (
                  <ul className="grid gap-3">
                    {draft.faqs.map((faq, index) => (
                      <ListRow
                        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
                        key={index}
                        index={index}
                        total={draft.faqs.length}
                        label={faq.question || `Question ${index + 1}`}
                        onMove={(to) =>
                          set("faqs", moved(draft.faqs, index, to))
                        }
                        onRemove={() =>
                          set(
                            "faqs",
                            draft.faqs.filter((_, at) => at !== index),
                          )
                        }
                      >
                        <Field
                          label="Question"
                          htmlFor={`${ids.host}-q${index}`}
                        >
                          <Input
                            id={`${ids.host}-q${index}`}
                            maxLength={communityEventLimits.question}
                            value={faq.question}
                            onChange={(change) =>
                              set(
                                "faqs",
                                draft.faqs.map((each, at) =>
                                  at === index
                                    ? { ...each, question: change.target.value }
                                    : each,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Answer" htmlFor={`${ids.host}-a${index}`}>
                          <Textarea
                            id={`${ids.host}-a${index}`}
                            rows={3}
                            maxLength={communityEventLimits.answer}
                            value={faq.answer}
                            onChange={(change) =>
                              set(
                                "faqs",
                                draft.faqs.map((each, at) =>
                                  at === index
                                    ? { ...each, answer: change.target.value }
                                    : each,
                                ),
                              )
                            }
                          />
                        </Field>
                      </ListRow>
                    ))}
                  </ul>
                )}
                {draft.faqs.length < communityEventLimits.faqs && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    onClick={() =>
                      set("faqs", [...draft.faqs, { question: "", answer: "" }])
                    }
                  >
                    <Plus />
                    Add a question
                  </Button>
                )}
              </SettingsCard>

              <SettingsCard title="Places and refunds">
                <Field
                  label="Places"
                  htmlFor={ids.capacity}
                  optional
                  hint="Empty for no limit. When it's full, people join a waitlist and are emailed when a place frees up."
                >
                  <Input
                    id={ids.capacity}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={communityEventLimits.capacity}
                    value={draft.capacity}
                    className="max-w-40"
                    onChange={(change) => set("capacity", change.target.value)}
                  />
                </Field>
                <Field
                  label="Refund policy"
                  htmlFor={ids.refund}
                  optional
                  hint="Shown on its page. For a free event, how to cancel and give the place back."
                >
                  <Textarea
                    id={ids.refund}
                    rows={3}
                    maxLength={communityEventLimits.refundPolicy}
                    value={draft.refundPolicy}
                    onChange={(change) =>
                      set("refundPolicy", change.target.value)
                    }
                  />
                </Field>
              </SettingsCard>

              {event && (
                <SettingsCard
                  title="After it ends"
                  description={`For the replay: the recording, what was covered and the chat's summary${series ? ", for this date only" : ""}.`}
                >
                  <RecordingField
                    value={draft.recording}
                    onChange={(value) => set("recording", value)}
                  />
                  <Field label="Notes" htmlFor={ids.notes} optional>
                    <MarkdownEditor
                      id={ids.notes}
                      kind="event-notes"
                      label="Notes"
                      self={pageHref ?? undefined}
                      value={draft.notes}
                      limit={communityEventLimits.notes}
                      readOnly={readOnly}
                      minHeight={140}
                      placeholder="What was covered"
                      onChange={(markdown) => set("notes", markdown)}
                    />
                  </Field>
                  <Field label="The chat's summary" htmlFor={ids.chat} optional>
                    <MarkdownEditor
                      id={ids.chat}
                      kind="event-chat-summary"
                      label="The chat's summary"
                      self={pageHref ?? undefined}
                      value={draft.chatSummary}
                      limit={communityEventLimits.notes}
                      readOnly={readOnly}
                      minHeight={120}
                      placeholder="What people asked and shared"
                      onChange={(markdown) => set("chatSummary", markdown)}
                    />
                  </Field>
                  {event.replay ? (
                    <p className="text-muted-foreground">
                      Replay:{" "}
                      <a
                        href={event.replay.href}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-4"
                      >
                        {event.replay.title}
                      </a>
                    </p>
                  ) : replayable && !dirty ? (
                    <Button
                      type="button"
                      size="sm"
                      className="justify-self-start"
                      onClick={() => setReplaying(true)}
                    >
                      Make the replay a lesson
                    </Button>
                  ) : (
                    <p className="text-muted-foreground">
                      {event.status === "ended"
                        ? "Save a recording to make the replay a lesson."
                        : `Once it has ended, the replay can become a lesson${base ? ` members find at ${base}` : ""}.`}
                    </p>
                  )}
                </SettingsCard>
              )}
            </fieldset>

            {!readOnly && (
              <div className="sticky bottom-4 z-10 grid gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
                {series && dirty && (
                  <ScopeChoice
                    legend="Change"
                    value={draft.applyTo}
                    onChange={(value) => set("applyTo", value)}
                  />
                )}
                {error && (
                  <p role="alert" className="text-destructive">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-muted-foreground" aria-live="polite">
                    {!event
                      ? "Not saved yet."
                      : dirty
                        ? "You have unsaved changes."
                        : event.published
                          ? "Published. All changes saved."
                          : "A draft only admins see. All changes saved."}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {event && dirty && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setDraft(before);
                          setError(null);
                        }}
                      >
                        Discard
                      </Button>
                    )}
                    {event?.published ? (
                      <>
                        {!over && (
                          <Button
                            type="button"
                            variant="secondary"
                            loading={save.isPending}
                            onClick={() => submit(false)}
                          >
                            Unpublish
                          </Button>
                        )}
                        <Button
                          type="submit"
                          loading={save.isPending}
                          disabled={!dirty}
                        >
                          Save
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          loading={save.isPending}
                          disabled={!!event && !dirty}
                          onClick={() => submit(false)}
                        >
                          {event ? "Save draft" : "Save as draft"}
                        </Button>
                        <Button
                          type="button"
                          loading={save.isPending}
                          onClick={() => submit(true)}
                        >
                          Publish
                        </Button>
                      </>
                    )}
                  </span>
                </div>
              </div>
            )}
          </form>
        )}
      </div>
      {event && (
        <ReplayDialog
          key={replaying ? "open" : "closed"}
          data={data}
          event={replaying ? event : null}
          onClose={() => setReplaying(false)}
        />
      )}
      <ConfirmDialog
        confirming={confirming}
        onChange={setConfirming}
        onDone={(done) => {
          if (done.kind !== "delete") return;
          leaving.current = true;
          void navigate({ to: "/admin/events" });
        }}
      />
      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(next) => !next && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to “{event?.title || "the new event"}” haven't been
            saved and will be lost.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Keep editing
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function AdminEventPage() {
  const { eventId } = useParams({ from: "/admin/events/$eventId" });
  const { tab } = useSearch({ from: "/admin/events/$eventId" });
  const events = useQuery(adminEventsOptions);
  const community = useQuery({ ...adminCommunityOptions, retry: false });
  if (events.isError)
    return (
      <div className="p-5">
        <QueryError error={events.error} retry={() => events.refetch()} />
      </div>
    );
  // The spaces are only needed for a space's event; a site without a
  // community still edits its public ones.
  if (!events.data || community.isPending)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const event =
    eventId === "new"
      ? null
      : (events.data.events.find((each) => each.id === eventId) ?? undefined);
  if (event === undefined)
    return (
      <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
        <h1 className="font-[550] text-[14px] text-foreground">
          This event isn't here
        </h1>
        <p className="text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="secondary">
          <Link to="/admin/events">All events</Link>
        </Button>
      </div>
    );
  return (
    <EventEditor
      key={event?.id ?? "new"}
      event={event}
      data={events.data}
      spaces={community.data?.spaces ?? []}
      base={community.data?.settings.path ?? ""}
      tab={tab}
    />
  );
}
