/*
 * Admin → Community → Events (PRD 102, part B): add and change events,
 * see who answered, cancel or delete one, and after it ends turn its
 * recording into a lesson in a course's module. An agent's events
 * (`create_community_event`) wait here as drafts until published.
 *
 * Part E: a new event can repeat every week, every two weeks or every
 * month, until a last date or with no end. A date in a series is changed,
 * cancelled or deleted alone or with the ones after it, the way calendars
 * do; a change to the following dates sends only the fields that changed.
 */
import {
  type AdminCommunity,
  type AdminCommunityEvent,
  type AdminCommunityEvents,
  type CommunityEventEdit,
  type CommunityEventInput,
  communityEventLimits,
  type EventChangeScope,
  type EventPlace,
  type EventRepeat,
  eventChangeScopeLabels,
  eventChangeScopes,
  eventPlaceLabels,
  eventPlaces,
  eventRepeatLabels,
  eventRepeats,
  eventWhen,
  type RsvpState,
  rsvpLabels,
  seriesLabel,
  seriesUntilLabel,
  timeZoneOptions,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Images, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { MediaPicker } from "../../media/picker";
import { ImageField } from "../../store/admin/shared";
import {
  adminEvents,
  adminEventsOptions,
  attendeesOptions,
  eventKey,
  eventsOptions,
} from "../queries";

const selectClass =
  "h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[5px] text-(--fr-input-text) outline-none focus:border-(--fr-input-border-active)";

const hour = 3_600_000;

/** Admin's list, and what members read: the events and each event's page. */
function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [adminEventsOptions.queryKey, eventsOptions.queryKey, eventKey].map(
        (queryKey) => client.invalidateQueries({ queryKey }),
      ),
    );
}

const statusLabels: Record<AdminCommunityEvent["status"], string> = {
  upcoming: "Upcoming",
  live: "On now",
  ended: "Ended",
  cancelled: "Cancelled",
};
const statusOf = (event: AdminCommunityEvent) =>
  event.published ? statusLabels[event.status] : "Draft";

/* The editor ------------------------------------------------------------------ */

type Draft = {
  title: string;
  spaceId: string;
  description: string;
  cover: string;
  coverAlt: string;
  start: string;
  end: string;
  timeZone: string;
  place: EventPlace;
  meetingUrl: string;
  streamUrl: string;
  address: string;
  hostId: string;
  capacity: string;
  published: boolean;
  notes: string;
  chatSummary: string;
  recording: string;
  /** A new event's repeat, or a series' (which can't change); "" for none. */
  repeat: EventRepeat | "";
  /** The series' last date ("2027-03-31"), "" for no end. */
  until: string;
  /** A series' date: change it alone, or with the ones after it. */
  applyTo: EventChangeScope;
};

function draftOf(
  event: AdminCommunityEvent | null,
  community: AdminCommunity,
  zone: string,
): Draft {
  if (event)
    return {
      title: event.title,
      spaceId: event.spaceId,
      description: event.description,
      cover: event.cover?.src ?? "",
      coverAlt: event.cover?.alt ?? "",
      start: zonedPickerValue(event.startsAt, event.timeZone),
      end: zonedPickerValue(event.endsAt, event.timeZone),
      timeZone: event.timeZone,
      place: event.place,
      meetingUrl: event.meetingUrl,
      streamUrl: event.streamUrl,
      address: event.address ?? "",
      hostId: event.hostId ?? "",
      capacity: event.capacity === null ? "" : String(event.capacity),
      published: event.published,
      notes: event.notes,
      chatSummary: event.chatSummary,
      recording: event.recording,
      repeat: event.series?.every ?? "",
      until: event.series?.until ?? "",
      applyTo: "this",
    };
  // Tomorrow at six in the evening, for an hour.
  const tomorrow = zonedPickerValue(new Date(Date.now() + 24 * hour), zone);
  const start = `${tomorrow.slice(0, 10)}T18:00`;
  return {
    title: "",
    spaceId: community.spaces[0]?.id ?? "",
    description: "",
    cover: "",
    coverAlt: "",
    start,
    end: `${tomorrow.slice(0, 10)}T19:00`,
    timeZone: zone,
    place: "online",
    meetingUrl: "",
    streamUrl: "",
    address: "",
    hostId: "",
    capacity: "",
    published: true,
    notes: "",
    chatSummary: "",
    recording: "",
    repeat: "",
    until: "",
    applyTo: "this",
  };
}

/** The draft as the server takes it; a problem to show when it can't be. */
function inputOf(draft: Draft): CommunityEventInput | string {
  const startsAt = zonedPickerMoment(draft.start, draft.timeZone);
  const endsAt = zonedPickerMoment(draft.end, draft.timeZone);
  if (!draft.title.trim()) return "Give the event a title";
  if (!draft.spaceId) return "Choose a space";
  if (!startsAt) return "Choose when it starts";
  if (!endsAt) return "Choose when it ends";
  const capacity = draft.capacity.trim() ? Number(draft.capacity) : null;
  if (capacity !== null && !(Number.isInteger(capacity) && capacity >= 1))
    return "Places is a whole number, or empty for no limit";
  return {
    spaceId: draft.spaceId,
    title: draft.title.trim(),
    description: draft.description.trim(),
    cover: draft.cover.trim()
      ? { src: draft.cover.trim(), alt: draft.coverAlt.trim() }
      : null,
    startsAt,
    endsAt,
    timeZone: draft.timeZone,
    place: draft.place,
    meetingUrl: draft.place === "online" ? draft.meetingUrl.trim() : "",
    streamUrl: draft.place === "online" ? draft.streamUrl.trim() : "",
    address: draft.place === "in_person" ? draft.address.trim() : "",
    hostId: draft.hostId || null,
    capacity,
    published: draft.published,
    notes: draft.notes.trim(),
    chatSummary: draft.chatSummary.trim(),
    recording: draft.recording.trim(),
    repeat: draft.repeat
      ? { every: draft.repeat, until: draft.until || null }
      : null,
  };
}

/**
 * A change to an event as the server takes it: only the fields that
 * changed, so a change to a series' following dates leaves the rest of
 * each date alone. Null when nothing changed; a problem to show when the
 * draft can't be saved.
 */
function editOf(
  before: Draft,
  draft: Draft,
): CommunityEventEdit | string | null {
  const was = inputOf(before);
  const next = inputOf(draft);
  if (typeof next === "string") return next;
  const { repeat: _, ...fields } = next;
  const edit: Record<string, unknown> = Object.fromEntries(
    Object.entries(fields).filter(
      ([key, value]) =>
        typeof was === "string" ||
        JSON.stringify(was[key as keyof CommunityEventInput]) !==
          JSON.stringify(value),
    ),
  );
  if (draft.applyTo === "following" && draft.until !== before.until)
    edit.repeatUntil = draft.until || null;
  if (Object.keys(edit).length === 0) return null;
  if (before.repeat) edit.applyTo = draft.applyTo;
  return edit as CommunityEventEdit;
}

/** How a new series repeats, from its first date: "Every week on Thursday". */
function repeatPreview(draft: Draft) {
  const anchorAt = zonedPickerMoment(draft.start, draft.timeZone);
  return draft.repeat && anchorAt
    ? seriesLabel({ every: draft.repeat, anchorAt, timeZone: draft.timeZone })
    : "";
}

/** A choice of which of a series' dates: this one, or it and the rest. */
function ScopeChoice({
  value,
  onChange,
  legend,
}: {
  value: EventChangeScope;
  onChange: (value: EventChangeScope) => void;
  legend: string;
}) {
  const name = useId();
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1 font-[550] text-foreground">{legend}</legend>
      {eventChangeScopes.map((scope) => (
        <label
          key={scope}
          className="flex cursor-pointer items-center gap-2.5 text-foreground"
        >
          <input
            type="radio"
            name={name}
            value={scope}
            checked={value === scope}
            onChange={() => onChange(scope)}
            className="size-3.5 shrink-0 accent-(--fr-tint)"
          />
          {eventChangeScopeLabels[scope]}
        </label>
      ))}
    </fieldset>
  );
}

function RecordingField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  return (
    <Field
      label="Recording"
      htmlFor={id}
      optional
      hint="A video from the media library, or a YouTube, Vimeo or Loom link. It plays in the replay lesson."
      labelAction={
        <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
          <Images />
          Choose from library
        </Button>
      }
    >
      <Input
        id={id}
        value={value}
        placeholder="https://"
        maxLength={communityEventLimits.url}
        onChange={(event) => onChange(event.target.value)}
      />
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind="video"
        onPick={(asset) => {
          onChange(asset.url);
          setPicking(false);
        }}
      />
    </Field>
  );
}

function EventDialog({
  community,
  data,
  event,
  onClose,
}: {
  community: AdminCommunity;
  data: AdminCommunityEvents;
  /** The event to change, "new" for a new one, null when closed. */
  event: AdminCommunityEvent | "new" | null;
  onClose: () => void;
}) {
  const open = event !== null;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[min(640px,calc(100%-32px))] overflow-y-auto">
        {open && (
          <EventForm
            key={event === "new" ? "new" : event.id}
            community={community}
            data={data}
            event={event === "new" ? null : event}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EventForm({
  community,
  data,
  event,
  onClose,
}: {
  community: AdminCommunity;
  data: AdminCommunityEvents;
  event: AdminCommunityEvent | null;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const ids = {
    title: useId(),
    space: useId(),
    description: useId(),
    alt: useId(),
    start: useId(),
    end: useId(),
    zone: useId(),
    place: useId(),
    meeting: useId(),
    stream: useId(),
    address: useId(),
    host: useId(),
    capacity: useId(),
    published: useId(),
    notes: useId(),
    chat: useId(),
    repeat: useId(),
    until: useId(),
  };
  const zones = useMemo(() => timeZoneOptions(), []);
  const [before] = useState(() => draftOf(event, community, data.timeZone));
  const [draft, setDraft] = useState(before);
  const series = event?.series ?? null;
  const following = !!series && draft.applyTo === "following";
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((before) => ({ ...before, [key]: value }));
    setError(null);
  };
  /** A new start keeps the event's length. */
  const moveStart = (start: string) =>
    setDraft((before) => {
      const was = zonedPickerMoment(before.start, before.timeZone);
      const end = zonedPickerMoment(before.end, before.timeZone);
      const next = zonedPickerMoment(start, before.timeZone);
      if (!was || !end || !next) return { ...before, start };
      const length = Math.max(Date.parse(end) - Date.parse(was), 15 * 60_000);
      return {
        ...before,
        start,
        end: zonedPickerValue(
          new Date(Date.parse(next) + length),
          before.timeZone,
        ),
      };
    });
  const save = useMutation({
    mutationFn: (input: CommunityEventInput | CommunityEventEdit) =>
      event
        ? adminEvents.update(event.id, input as CommunityEventEdit)
        : adminEvents.create(input as CommunityEventInput),
    onSuccess: (saved) => {
      void refresh();
      toast.success(
        event
          ? following
            ? "Saved this date and the ones after it"
            : "Saved the event"
          : saved.published
            ? draft.repeat
              ? "Added the series"
              : "Added the event"
            : "Added the event as a draft",
      );
      onClose();
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  const ended = event?.status === "ended";
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(submit) => {
        submit.preventDefault();
        const input = event ? editOf(before, draft) : inputOf(draft);
        if (typeof input === "string") return setError(input);
        if (input === null) return onClose();
        save.mutate(input);
      }}
    >
      <div className="grid gap-1 pr-8">
        <DialogTitle>{event ? "Edit event" : "New event"}</DialogTitle>
        <DialogDescription>
          {series
            ? `${series.label}${series.until ? `, until ${seriesUntilLabel(series.until)}` : ""}. Each date keeps its own answers and reminders.`
            : "Members who can read its space see it in the community's events, and answer going, maybe or can't go."}
        </DialogDescription>
      </div>
      {series && (
        <ScopeChoice
          legend="Change"
          value={draft.applyTo}
          onChange={(value) => set("applyTo", value)}
        />
      )}
      <Field label="Title" htmlFor={ids.title}>
        <Input
          id={ids.title}
          autoFocus
          maxLength={communityEventLimits.title}
          value={draft.title}
          onChange={(change) => set("title", change.target.value)}
        />
      </Field>
      <Field
        label="Space"
        htmlFor={ids.space}
        hint="Who can read the space can see the event and answer."
      >
        <select
          id={ids.space}
          className={selectClass}
          value={draft.spaceId}
          onChange={(change) => set("spaceId", change.target.value)}
        >
          {community.spaces.length === 0 && (
            <option value="">Add a space first</option>
          )}
          {community.spaces.map((space) => (
            <option key={space.id} value={space.id}>
              {space.emoji ? `${space.emoji} ` : ""}
              {space.name}
            </option>
          ))}
        </select>
      </Field>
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
      <Field
        label="Time zone"
        htmlFor={ids.zone}
        hint="The times above are in this zone. Members see the event in their own."
      >
        <select
          id={ids.zone}
          className={selectClass}
          value={draft.timeZone}
          onChange={(change) => set("timeZone", change.target.value)}
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </Field>
      {!event && (
        <Field
          label="Repeats"
          htmlFor={ids.repeat}
          hint={
            draft.repeat
              ? `${repeatPreview(draft)}. Dates are added ${communityEventLimits.seriesAhead} ahead as it goes on, and each keeps its own answers and reminders. Members can answer one date or every date.`
              : undefined
          }
        >
          <select
            id={ids.repeat}
            className={selectClass}
            value={draft.repeat}
            onChange={(change) =>
              set("repeat", change.target.value as EventRepeat | "")
            }
          >
            <option value="">Doesn't repeat</option>
            {eventRepeats.map((every) => (
              <option key={every} value={every}>
                {eventRepeatLabels[every]}
              </option>
            ))}
          </select>
        </Field>
      )}
      {(draft.repeat && !event) || following ? (
        <Field
          label="Last date"
          htmlFor={ids.until}
          optional
          hint={
            following
              ? "Empty for no end. An earlier last date takes the dates after it away; one people answered is cancelled, so they're told."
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
      <Field label="Where" htmlFor={ids.place}>
        <select
          id={ids.place}
          className={selectClass}
          value={draft.place}
          onChange={(change) => set("place", change.target.value as EventPlace)}
        >
          {eventPlaces.map((place) => (
            <option key={place} value={place}>
              {eventPlaceLabels[place]}
            </option>
          ))}
        </select>
      </Field>
      {draft.place === "online" ? (
        <>
          <Field
            label="Meeting link"
            htmlFor={ids.meeting}
            optional
            hint="Zoom, Meet or Teams. It shows to who's going, the host and moderators from 15 minutes before; never in calendar files or emails."
          >
            <Input
              id={ids.meeting}
              value={draft.meetingUrl}
              placeholder="https://"
              maxLength={communityEventLimits.url}
              onChange={(change) => set("meetingUrl", change.target.value)}
            />
          </Field>
          <Field
            label="Live stream"
            htmlFor={ids.stream}
            optional
            hint="A stream anyone who sees the event can open."
          >
            <Input
              id={ids.stream}
              value={draft.streamUrl}
              placeholder="https://"
              maxLength={communityEventLimits.url}
              onChange={(change) => set("streamUrl", change.target.value)}
            />
          </Field>
        </>
      ) : (
        <Field label="Address" htmlFor={ids.address}>
          <Input
            id={ids.address}
            value={draft.address}
            maxLength={communityEventLimits.address}
            onChange={(change) => set("address", change.target.value)}
          />
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Host" htmlFor={ids.host} optional>
          <select
            id={ids.host}
            className={selectClass}
            value={draft.hostId}
            onChange={(change) => set("hostId", change.target.value)}
          >
            <option value="">No host shown</option>
            {data.hosts.map((host) => (
              <option key={host.id} value={host.id}>
                {host.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Places"
          htmlFor={ids.capacity}
          optional
          hint="Empty for no limit. When it's full, “going” joins a waitlist."
        >
          <Input
            id={ids.capacity}
            type="number"
            inputMode="numeric"
            min={1}
            max={communityEventLimits.capacity}
            value={draft.capacity}
            onChange={(change) => set("capacity", change.target.value)}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor={ids.description} optional>
        <Textarea
          id={ids.description}
          rows={5}
          maxLength={communityEventLimits.description}
          value={draft.description}
          placeholder="What it's about, who it's for, what to bring. Markdown works."
          onChange={(change) => set("description", change.target.value)}
        />
      </Field>
      <ImageField
        label="Cover"
        hint="Wide images work best. Shown at the top of the event's page."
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
            onChange={(change) => set("coverAlt", change.target.value)}
          />
        </Field>
      )}
      {event && (
        <fieldset className="grid gap-3 border-(--fr-panel-divider) border-t pt-3">
          <legend className="pt-3 font-[550] text-foreground">
            After it ends
          </legend>
          <p className="text-muted-foreground">
            For the replay: the recording, what was covered and the chat's
            summary{series ? ", for this date only" : ""}.{" "}
            {ended
              ? "Make the lesson from the event's Replay button."
              : "The Replay button shows once it has ended."}
          </p>
          <RecordingField
            value={draft.recording}
            onChange={(value) => set("recording", value)}
          />
          <Field label="Notes" htmlFor={ids.notes} optional>
            <Textarea
              id={ids.notes}
              rows={4}
              maxLength={communityEventLimits.notes}
              value={draft.notes}
              onChange={(change) => set("notes", change.target.value)}
            />
          </Field>
          <Field label="The chat's summary" htmlFor={ids.chat} optional>
            <Textarea
              id={ids.chat}
              rows={3}
              maxLength={communityEventLimits.notes}
              value={draft.chatSummary}
              onChange={(change) => set("chatSummary", change.target.value)}
            />
          </Field>
        </fieldset>
      )}
      <label htmlFor={ids.published} className="flex items-start gap-2.5">
        <Switch
          id={ids.published}
          checked={draft.published}
          onCheckedChange={(on) => set("published", on)}
          className="mt-0.5"
        />
        <span className="grid gap-0.5">
          <span className="font-[550] text-foreground">Published</span>
          <span className="text-muted-foreground">
            Off keeps it a draft only admins see.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="secondary" type="button" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          {event ? "Save" : "Add event"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/* Who answered ------------------------------------------------------------- */

const rsvpStateLabels: Record<RsvpState, string> = {
  ...rsvpLabels,
  waitlist: "Waitlist",
};

function AttendeesDialog({
  event,
  onClose,
}: {
  event: AdminCommunityEvent | null;
  onClose: () => void;
}) {
  const list = useQuery({
    ...attendeesOptions(event?.id ?? ""),
    enabled: !!event,
  });
  const people = list.data?.attendees ?? [];
  const going = people.filter((person) => person.rsvp === "going");
  const came = people.filter((person) => person.came).length;
  return (
    <Dialog open={!!event} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <div className="grid gap-1 pr-8">
          <DialogTitle>Who answered and came</DialogTitle>
          <DialogDescription>{event?.title}</DialogDescription>
        </div>
        {list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : list.isPending ? (
          <Loading />
        ) : people.length === 0 ? (
          <p className="text-muted-foreground">No one has answered yet.</p>
        ) : (
          <>
            {event?.place === "online" && (
              <p className="text-muted-foreground">
                {came === 1
                  ? "1 member came to the live room."
                  : `${came} members came to the live room.`}
              </p>
            )}
            <ul className="grid divide-y divide-(--fr-panel-divider)">
              {people.map((person) => (
                <li
                  key={person.userId}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="grid min-w-0">
                    <span className="truncate font-[550] text-foreground">
                      {person.name}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {person.email}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {person.came && <Badge variant="tint">Came</Badge>}
                    {person.rsvp ? (
                      <Badge
                        variant={person.rsvp === "going" ? "tint" : "neutral"}
                      >
                        {rsvpStateLabels[person.rsvp]}
                      </Badge>
                    ) : (
                      <Badge variant="neutral">No answer</Badge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {going.length > 0 && (
              <Button
                variant="secondary"
                className="justify-self-start"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(going.map((person) => person.email).join(", "))
                    .then(() => toast.success("Copied who's going"))
                    .catch(() => toast.error("Couldn't copy"))
                }
              >
                Copy who's going
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* The replay ------------------------------------------------------------------ */

function ReplayDialog({
  data,
  event,
  base,
  onClose,
}: {
  data: AdminCommunityEvents;
  event: AdminCommunityEvent | null;
  base: string;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const ids = { course: useId(), module: useId() };
  const courses = data.courses.filter((course) => course.modules.length > 0);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const course = courses.find((each) => each.id === courseId);
  const [moduleId, setModuleId] = useState(course?.modules[0]?.id ?? "");
  const make = useMutation({
    mutationFn: () => {
      if (!event) throw new Error("Choose an event");
      return adminEvents.replay(event.id, { courseId, moduleId });
    },
    onSuccess: (saved) => {
      void refresh();
      toast.success("Added the replay lesson", {
        action: saved.replay
          ? {
              label: "Open",
              onClick: () => window.open(saved.replay?.href, "_blank"),
            }
          : undefined,
      });
      onClose();
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <Dialog open={!!event} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(submit) => {
            submit.preventDefault();
            if (courseId && moduleId) make.mutate();
          }}
        >
          <div className="grid gap-1 pr-8">
            <DialogTitle>Make the replay a lesson</DialogTitle>
            <DialogDescription>
              A published lesson at the end of the module: the recording, then
              the notes and the chat's summary. The event's page links to it.
            </DialogDescription>
          </div>
          {courses.length === 0 ? (
            <p className="text-muted-foreground">
              Add a course with a module first, in Admin → Courses.
            </p>
          ) : (
            <>
              <Field label="Course" htmlFor={ids.course}>
                <select
                  id={ids.course}
                  className={selectClass}
                  value={courseId}
                  onChange={(change) => {
                    setCourseId(change.target.value);
                    setModuleId(
                      courses.find((each) => each.id === change.target.value)
                        ?.modules[0]?.id ?? "",
                    );
                  }}
                >
                  {courses.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Module" htmlFor={ids.module}>
                <select
                  id={ids.module}
                  className={selectClass}
                  value={moduleId}
                  onChange={(change) => setModuleId(change.target.value)}
                >
                  {course?.modules.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.title}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <p className="text-muted-foreground">
            Members find it at {base} → Events too.
          </p>
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={make.isPending}
              disabled={!courseId || !moduleId}
            >
              Make the lesson
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* The card --------------------------------------------------------------------- */

type Confirm = {
  kind: "cancel" | "delete";
  event: AdminCommunityEvent;
  applyTo: EventChangeScope;
};

/** What a cancellation or a deletion does, for its confirmation. */
function confirmText({ kind, event, applyTo }: Confirm) {
  const rest = !!event.series && applyTo === "following";
  if (kind === "cancel")
    return rest
      ? "This date and the ones after it stay listed as cancelled, answers close, the series makes no more dates, and everyone who answered is told in the bell and by email."
      : "It stays listed as cancelled, answers close, and everyone who answered is told in the bell and by email.";
  return rest
    ? "This date and the ones after it go from the community with their answers, and the series makes no more dates. If people answered one still to come, cancel it first so they're told."
    : "It goes from the community with its answers. If people answered and it's still to come, cancel it first so they're told.";
}

export function EventsCard({
  community,
  readOnly,
}: {
  community: AdminCommunity;
  readOnly: boolean;
}) {
  const query = useQuery(adminEventsOptions);
  const refresh = useRefresh();
  const [editing, setEditing] = useState<AdminCommunityEvent | "new" | null>(
    null,
  );
  const [attendees, setAttendees] = useState<AdminCommunityEvent | null>(null);
  const [replaying, setReplaying] = useState<AdminCommunityEvent | null>(null);
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const act = useMutation({
    mutationFn: async ({ kind, event, applyTo }: Confirm) => {
      if (kind === "cancel") await adminEvents.cancel(event.id, applyTo);
      else await adminEvents.remove(event.id, applyTo);
    },
    onSuccess: (_result, { kind, applyTo }) => {
      void refresh();
      toast.success(
        `${kind === "cancel" ? "Cancelled" : "Deleted"} ${applyTo === "following" ? "this date and the ones after it" : "the event"}`,
      );
    },
    onError: (failure) => toast.error(failure.message),
  });
  const data = query.data;
  return (
    <section id="events">
      <SettingsCard
        title="Events"
        description="Calls, workshops and meetups members answer. Reminders go a day and an hour before; a new time or a cancellation tells everyone who answered."
      >
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !data ? (
          <Loading />
        ) : (
          <>
            {data.events.length === 0 ? (
              <p className="text-muted-foreground">No events yet.</p>
            ) : (
              <ul className="grid divide-y divide-(--fr-panel-divider)">
                {data.events.map((event) => {
                  const over =
                    event.status === "ended" || event.status === "cancelled";
                  const replayable =
                    event.status === "ended" &&
                    !!event.recording &&
                    !event.replayLessonId;
                  return (
                    <li key={event.id} className="grid gap-1.5 py-2.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            event.published &&
                            (event.status === "upcoming" ||
                              event.status === "live")
                              ? "tint"
                              : "neutral"
                          }
                        >
                          {statusOf(event)}
                        </Badge>
                        <Badge variant="neutral">
                          {event.space.emoji ? `${event.space.emoji} ` : ""}
                          {event.space.name}
                        </Badge>
                        <span className="text-(--fr-text-muted)">
                          {eventWhen(event.startsAt, event.timeZone)}
                          {event.series && ` · ${event.series.label}`}
                        </span>
                      </span>
                      <span className="font-[550] text-foreground">
                        {event.title}
                      </span>
                      <span className="text-muted-foreground">
                        {event.going} going
                        {event.capacity !== null && ` of ${event.capacity}`}
                        {event.maybe ? ` · ${event.maybe} maybe` : ""}
                        {event.waitlist ? ` · ${event.waitlist} waiting` : ""}
                        {event.replay && ` · Replay: ${event.replay.title}`}
                      </span>
                      <span className="flex flex-wrap gap-2">
                        {!readOnly && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setEditing(event)}
                          >
                            Edit
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAttendees(event)}
                        >
                          Who answered
                        </Button>
                        {event.published && (
                          <Button size="sm" variant="ghost" asChild>
                            <a
                              href={event.href}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open
                            </a>
                          </Button>
                        )}
                        {!readOnly && replayable && (
                          <Button size="sm" onClick={() => setReplaying(event)}>
                            Replay as a lesson
                          </Button>
                        )}
                        {!readOnly && !over && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setConfirming({
                                kind: "cancel",
                                event,
                                applyTo: "this",
                              })
                            }
                          >
                            Cancel event
                          </Button>
                        )}
                        {!readOnly && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setConfirming({
                                kind: "delete",
                                event,
                                applyTo: "this",
                              })
                            }
                          >
                            Delete
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {!readOnly && (
              <Button
                size="sm"
                variant="secondary"
                className="justify-self-start"
                disabled={community.spaces.length === 0}
                onClick={() => setEditing("new")}
              >
                <Plus />
                New event
              </Button>
            )}
            <EventDialog
              community={community}
              data={data}
              event={editing}
              onClose={() => setEditing(null)}
            />
            <AttendeesDialog
              event={attendees}
              onClose={() => setAttendees(null)}
            />
            <ReplayDialog
              key={replaying?.id ?? "none"}
              data={data}
              event={replaying}
              base={community.settings.path}
              onClose={() => setReplaying(null)}
            />
          </>
        )}
      </SettingsCard>
      <AlertDialog
        open={!!confirming}
        onOpenChange={(open) => !open && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            {confirming?.kind === "cancel"
              ? `Cancel ${confirming.event.title}?`
              : `Delete ${confirming?.event.title}?`}
          </AlertDialogTitle>
          {confirming?.event.series && (
            <ScopeChoice
              legend={confirming.kind === "cancel" ? "Cancel" : "Delete"}
              value={confirming.applyTo}
              onChange={(applyTo) => setConfirming({ ...confirming, applyTo })}
            />
          )}
          <AlertDialogDescription>
            {confirming && confirmText(confirming)}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) act.mutate(confirming);
                setConfirming(null);
              }}
            >
              {confirming?.kind === "cancel" ? "Cancel the event" : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
